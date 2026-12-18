use super::*;

struct Module {
    owner: Client,
    path: String,
    settings: String,
    access: String,
}

async fn fixture(app: &Router) -> Module {
    let mut owner = Client::new(app);
    owner.sign_in("register", registration("owner")).await;
    let project = owner
        .check(
            "POST",
            "projects",
            json!({"name":"Portal","key":"PT","description":"","color":"#7761e7"}),
            200,
        )
        .await
        .1;
    let project_id = project["id"].as_str().unwrap();
    let id = project["modules"][0]["id"].as_str().unwrap();
    let path = format!("modules/{id}/dex");
    let settings = format!("projects/{project_id}/modules/{id}");
    let access = format!("projects/{project_id}/access");
    let empty = owner.check("GET", &path, Value::Null, 200).await.1;
    assert_eq!(empty["version"], 0);
    assert_eq!(empty["stage"], "discovery");
    owner.check("POST", &path, stakeholder(), 409).await;
    owner
        .check(
            "PUT",
            &settings,
            json!({"name":"Intake","methodology":"dex"}),
            200,
        )
        .await;
    Module {
        owner,
        path,
        settings,
        access,
    }
}

fn stakeholder() -> Value {
    json!({"version":0,"action":"stakeholder","kind":"department","name":"Operations",
           "contact":"private@company.test","need":"internal request"})
}

fn design(version: i32) -> Value {
    json!({"version":version,"action":"design","title":"Intake","flow":"Review, then save",
           "notes":"Design notes","url":"https://example.org/screens","fileIds":[]})
}

fn share(version: i32, id: &Value) -> Value {
    json!({"version":version,"action":"share","stakeholderId":id,"durationHours":1})
}

fn url(response: Value) -> String {
    let token = response["token"].as_str().unwrap();
    assert_eq!(token.len(), 64);
    format!("shared/ui/{token}")
}

fn review(design: &Value, kind: &str, text: &str) -> Value {
    json!({"kind":kind, "designId":design["id"], "author":"Taylor", "text":text})
}

fn step(version: i32, step: &str) -> Value {
    json!({"version":version,"action":"deliver","step":step,"text":"Revision tested"})
}

fn plan(version: i32, timeline: Value) -> Value {
    json!({"version":version,"action":"timeline","timeline":timeline})
}

async fn publish(owner: &Client, path: &str) -> (Value, Value) {
    let id =
        owner.check("POST", path, stakeholder(), 200).await.1["state"]["stakeholders"][0]["id"]
            .clone();
    owner.check("POST",path,json!({"version":1,"action":"requirement","stakeholderId":id,"title":"Forms","details":"private details","evidence":"private evidence","fileIds":[]}),200).await;
    let result = owner.check("POST", path, design(2), 200).await.1;
    assert_eq!(result["state"]["stage"], "review");
    let latest = result["state"]["designs"][0].clone();
    (id, latest)
}

#[sqlx::test]
#[ignore = "requires a disposable PostgreSQL instance"]
async fn timeline_can_change_independently_of_private_requirements_and_design_review(db: PgPool) {
    let app = api(db);
    let Module { owner, path, .. } = fixture(&app).await;
    let guest = Client::new(&app);
    for invalid in [
        json!({"startDate":"2027-02-29"}),
        json!({"startDate":"2027-05-20","targetDate":"2027-05-19"}),
        json!({"designDate":"2027-05-20","qaDate":"2027-05-18"}),
        json!({"qaDate":"2027-06-01","targetDate":"2027-05-31"}),
        json!({"other":"2027-06-01"}),
    ] {
        owner.check("POST", &path, plan(0, invalid), 422).await;
    }
    let id =
        owner.check("POST", &path, stakeholder(), 200).await.1["state"]["stakeholders"][0]["id"]
            .clone();
    let mut request = json!({
        "version": 1, "action": "requirement", "stakeholderId": id, "title": "Intake",
        "details": "", "evidence": "", "fileIds": [], "priority": "high", "neededBy": "2027-04-31"
    });
    owner.check("POST", &path, request.clone(), 422).await;
    request["neededBy"] = json!("2027-04-30");
    request["priority"] = json!("urgent");
    owner.check("POST", &path, request.clone(), 422).await;
    request["priority"] = json!("high");
    owner.check("POST", &path, request.clone(), 200).await;
    let revision =
        owner.check("POST", &path, design(2), 200).await.1["state"]["designs"][0].clone();
    let link = url(owner.check("POST", &path, share(3, &id), 200).await.1);

    let dates = json!({
        "startDate": "2027-05-01", "designDate": "2027-05-01",
        "qaDate": "2027-05-10", "targetDate": "2027-05-12"
    });
    owner
        .check("POST", &path, plan(4, dates.clone()), 200)
        .await;
    owner.check("POST", &path, plan(4, json!({})), 409).await;
    let state = owner.check("GET", &path, Value::Null, 200).await.1;
    assert_eq!(state["timeline"], dates);
    assert_eq!(state["requirements"][0]["priority"], "high");
    assert_eq!(state["requirements"][0]["neededBy"], "2027-04-30");
    assert_eq!(state["stage"], "review");
    assert_eq!(state["review"]["stakeholderId"], id);
    let public = guest.check("GET", &link, Value::Null, 200).await.1;
    assert!(public.get("timeline").is_none());
    assert!(public.get("requirements").is_none());
    guest
        .check("POST", &link, review(&revision, "approve", ""), 200)
        .await;

    let revised = json!({"targetDate":"2027-06-02"});
    let res = owner
        .check("POST", &path, plan(6, revised.clone()), 200)
        .await
        .1;
    assert_eq!(res["state"]["timeline"], revised);
    assert_eq!(res["state"]["stage"], "development");
    request["version"] = json!(7);
    request["id"] = state["requirements"][0]["id"].clone();
    request["priority"] = json!("low");
    owner.check("POST", &path, request, 409).await;
    let cleared = owner.check("POST", &path, plan(7, json!({})), 200).await.1;
    assert!(cleared["state"].get("timeline").is_none());
    assert_eq!(
        cleared["state"]["designs"][0]["feedback"][0]["kind"],
        "approve"
    );
}

#[sqlx::test]
#[ignore = "requires a disposable PostgreSQL instance"]
async fn review_is_version_specific_and_signoff_gates_the_entire_qa_and_release_cycle(db: PgPool) {
    let app = api(db);
    let Module { owner, path, .. } = fixture(&app).await;
    let guest = Client::new(&app);
    owner.check("POST", &path, design(0), 409).await;
    let (id, revision) = publish(&owner, &path).await;
    owner.check("POST", &path, step(3, "submit"), 409).await;
    owner
        .check(
            "POST",
            &path,
            json!({"version":3,"action":"comment","text":"internal QA note"}),
            200,
        )
        .await;
    let link = url(owner.check("POST", &path, share(4, &id), 200).await.1);
    let public = guest.check("GET", &link, Value::Null, 200).await.1;
    assert_eq!(public["design"], revision);
    assert_eq!(public["reviewer"], "Operations");
    assert_eq!(public["moduleName"], "Intake");
    assert_eq!(public["projectName"], "Portal");
    assert!(!public.to_string().contains("private"));
    assert!(public["requirements"].is_null());
    assert!(public["stakeholders"].is_null());
    guest
        .check(
            "POST",
            &link,
            review(&revision, "changes", "More contrast"),
            200,
        )
        .await;
    // A pending internal edit must not erase a concurrent review.
    owner.check("POST", &path, design(5), 409).await;
    guest
        .check("POST", &link, review(&revision, "approve", ""), 409)
        .await;
    owner.check("POST", &path, share(6, &id), 409).await;
    let revised = owner.check("POST", &path, design(6), 200).await.1;
    assert_eq!(
        revised["state"]["designs"][0]["feedback"]
            .as_array()
            .unwrap()
            .len(),
        2
    );
    let second = &revised["state"]["designs"][1];
    assert_eq!(second["version"], 2);
    guest.check("GET", &link, Value::Null, 404).await;
    let link = url(owner.check("POST", &path, share(7, &id), 200).await.1);
    guest
        .check("POST", &link, review(&revision, "approve", ""), 409)
        .await;
    guest
        .check("POST", &link, review(second, "approve", ""), 200)
        .await;
    guest
        .check("POST", &link, review(second, "comment", "late note"), 409)
        .await;
    let approved = owner.check("GET", &path, Value::Null, 200).await.1;
    assert_eq!(approved["stage"], "development");
    assert_eq!(approved["designs"][1]["feedback"][0]["author"], "Taylor");
    owner.check("POST", &path, step(9, "release"), 409).await;
    owner
        .check(
            "POST",
            &path,
            json!({"version":9,"action":"journey","text":"Early"}),
            409,
        )
        .await;
    owner.check("POST",&path,json!({"version":9,"action":"removeRequirement","id":approved["requirements"][0]["id"]}),409).await;
    for (index, (action, stage)) in [
        ("submit", "qa"),
        ("return", "development"),
        ("submit", "qa"),
        ("pass", "staging"),
        ("return", "development"),
        ("submit", "qa"),
        ("pass", "staging"),
        ("stage", "production"),
        ("release", "journey"),
    ]
    .iter()
    .enumerate()
    {
        let result = owner
            .check("POST", &path, step(index as i32 + 9, action), 200)
            .await
            .1;
        assert_eq!(result["state"]["stage"], *stage);
    }
    owner.check("POST", &path, step(18, "finish"), 409).await;
    owner.check("POST", &path, step(18, "return"), 409).await;
    owner.check("POST", &path, plan(18, json!({})), 409).await;
    owner
        .check(
            "POST",
            &path,
            json!({"action":"journey","version":18,"text":"Open the form and submit."}),
            200,
        )
        .await;
    let result = owner.check("POST", &path, step(19, "finish"), 200).await.1;
    assert_eq!(result["state"]["stage"], "complete");
    owner.check("POST", &path, plan(20, json!({})), 409).await;
    assert_eq!(result["state"]["history"].as_array().unwrap().len(), 10);
    owner
        .check(
            "POST",
            &path,
            json!({"action":"journey","version":20,"text":"Updated instructions"}),
            200,
        )
        .await;
    let review = guest.check("GET", &link, Value::Null, 200).await.1;
    assert!(review["design"]["feedback"][0]["reviewer"].is_null());
    assert_eq!(
        approved["designs"][1]["feedback"][0]["reviewer"],
        "Operations"
    );
    assert!(review["journey"].is_null());
    assert!(review["history"].is_null());
}

#[sqlx::test]
#[ignore = "requires a disposable PostgreSQL instance"]
async fn grants_expire_rotate_and_do_not_survive_scope_or_methodology_changes(db: PgPool) {
    let app = api(db.clone());
    let Module {
        owner,
        path,
        settings,
        ..
    } = fixture(&app).await;
    let guest = Client::new(&app);
    let (id, revision) = publish(&owner, &path).await;
    let first = url(owner.check("POST", &path, share(3, &id), 200).await.1);
    let second = url(owner.check("POST", &path, share(4, &id), 200).await.1);
    guest.check("GET", &first, Value::Null, 404).await;
    let state = owner.check("GET", &path, Value::Null, 200).await.1;
    assert_eq!(state["review"]["stakeholderId"], id);
    assert!(!state.to_string().contains("token"));
    sqlx::query("UPDATE dex_shares SET expires_at=now()-interval '1 minute'")
        .execute(&db)
        .await
        .unwrap();
    guest.check("GET", &second, Value::Null, 404).await;
    guest
        .check("POST", &second, review(&revision, "approve", ""), 404)
        .await;
    let link = url(owner.check("POST", &path, share(5, &id), 200).await.1);
    owner
        .check("POST", &path, json!({"action":"revoke","version":6}), 200)
        .await;
    guest.check("GET", &link, Value::Null, 404).await;
    let link = url(owner.check("POST", &path, share(7, &id), 200).await.1);
    owner.check("DELETE", &settings, Value::Null, 409).await;
    for methodology in ["default", "dex"] {
        owner
            .check(
                "PUT",
                &settings,
                json!({"name":"Intake","methodology":methodology}),
                200,
            )
            .await;
        guest.check("GET", &link, Value::Null, 404).await;
    }
    let link = url(owner.check("POST", &path, share(10, &id), 200).await.1);
    owner
        .check(
            "POST",
            &path,
            json!({"version":11,"action":"removeStakeholder","id":id}),
            409,
        )
        .await;
    guest.check("GET", &link, Value::Null, 200).await;
    let state = owner
        .check(
            "POST",
            &path,
            json!({"version":11,"action":"removeRequirement","id":state["requirements"][0]["id"]}),
            200,
        )
        .await
        .1;
    assert_eq!(state["state"]["stage"], "discovery");
    guest.check("GET", &link, Value::Null, 404).await;
    owner
        .check(
            "POST",
            &path,
            json!({"version":12,"action":"removeStakeholder","id":id}),
            200,
        )
        .await;
}

#[sqlx::test]
#[ignore = "requires a disposable PostgreSQL instance"]
async fn dex_checks_tenant_project_role_and_review_issuer_access(db: PgPool) {
    let app = api(db);
    let Module {
        owner,
        path,
        settings,
        access,
    } = fixture(&app).await;
    let guest = Client::new(&app);
    let mut outsider = Client::new(&app);
    let mut member = Client::new(&app);
    outsider.sign_in("register", registration("outsider")).await;
    let mut invite = registration("member");
    invite["inviteToken"] = owner.check("POST", "invites", json!({}), 200).await.1["token"].clone();
    member.sign_in("register", invite).await;
    guest.check("GET", &path, Value::Null, 401).await;
    outsider.check("GET", &path, Value::Null, 404).await;
    outsider.check("POST", &path, stakeholder(), 404).await;
    let (id, revision) = publish(&owner, &path).await;
    let link = url(member.check("POST", &path, share(3, &id), 200).await.1);
    owner
        .check(
            "PUT",
            &access,
            json!({"visibleToAll":false,"memberIds":[]}),
            204,
        )
        .await;
    guest.check("GET", &link, Value::Null, 404).await;
    member.check("GET", &path, Value::Null, 404).await;
    owner
        .check(
            "PUT",
            &access,
            json!({"visibleToAll":true,"memberIds":[]}),
            204,
        )
        .await;
    let owner_id = owner.snapshot().await["user"]["id"].clone();
    owner
        .check(
            "PUT",
            &settings,
            json!({"name":"Intake","developerId":owner_id,"qaId":owner_id}),
            200,
        )
        .await;
    let link = url(owner.check("POST", &path, share(4, &id), 200).await.1);
    guest
        .check("POST", &link, review(&revision, "approve", "Approved"), 200)
        .await;
    member.check("POST", &path, step(6, "submit"), 403).await;
    owner.check("POST", &path, step(6, "submit"), 200).await;
    member.check("POST", &path, step(7, "pass"), 403).await;
    owner.check("POST", &path, step(7, "pass"), 200).await;
    owner.check("POST", &path, step(8, "stage"), 200).await;
    member.check("POST", &path, step(9, "return"), 403).await;
    let mut empty = step(9, "return");
    empty["text"] = json!("  ");
    owner.check("POST", &path, empty, 422).await;
    let result = owner.check("POST", &path, step(9, "return"), 200).await.1;
    assert_eq!(result["state"]["stage"], "development");
    owner.check("POST", &path, step(10, "release"), 409).await;
    owner.check("POST", &path, design(10), 200).await;
    guest.check("GET", &link, Value::Null, 404).await;
    owner.check("POST", &path, step(11, "submit"), 409).await;
}

#[sqlx::test]
#[ignore = "requires a disposable PostgreSQL instance"]
async fn invalid_or_forged_commands_do_not_change_or_publish_a_design(db: PgPool) {
    let app = api(db);
    let Module { owner, path, .. } = fixture(&app).await;
    let (id, _) = publish(&owner, &path).await;
    for url in [
        "javascript:alert(1)",
        "https://user:password@example.org",
        "data:image/bmp,ABC",
    ] {
        let mut bad = design(3);
        bad["url"] = json!(url);
        owner.check("POST", &path, bad, 422).await;
    }
    let mut bad = share(3, &id);
    bad["durationHours"] = json!(0);
    owner.check("POST", &path, bad, 422).await;
    let mut bad = design(3);
    bad["feedback"] = json!([{"kind":"approve"}]);
    owner.check("POST", &path, bad, 422).await;
    let saved = owner.check("GET", &path, Value::Null, 200).await.1;
    assert_eq!(saved["version"], 3);
    assert!(saved["review"].is_null());
}
