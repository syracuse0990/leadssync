use super::*;
use crate::attachments::cleanup_one;
use axum::http::HeaderMap;

const PNG: &[u8] = b"\x89PNG\r\n\x1a\nsample";

async fn fixture(app: &Router) -> (Client, String, String, String) {
    let mut client = Client::new(app);
    client.sign_in("register", registration("owner")).await;
    let project = client
        .check(
            "POST",
            "projects",
            json!({
                "name":"Work", "key":"WK", "color":"#452252", "description":""
            }),
            200,
        )
        .await
        .1;
    let project_id = project["id"].as_str().unwrap();
    let module = client
        .check(
            "POST",
            &format!("projects/{project_id}/modules"),
            json!({"name":"Billing", "methodology":"dex"}),
            200,
        )
        .await
        .1;
    (
        client,
        project_id.into(),
        project["modules"][0]["id"].as_str().unwrap().into(),
        module["id"].as_str().unwrap().into(),
    )
}

async fn upload(
    client: &Client,
    module: &str,
    query: &str,
    bytes: impl Into<Body>,
    status: u16,
) -> Value {
    let req = Request::post(format!("/api/modules/{module}/files?{query}"))
        .header("X-LeadsSync", "1")
        .header(header::ORIGIN, ORIGIN)
        .header(header::COOKIE, &client.cookie)
        .header(header::CONTENT_TYPE, "image/png")
        .body(bytes.into())
        .unwrap();
    let res = client.router.clone().oneshot(req).await.unwrap();
    let actual = res.status().as_u16();
    let bytes = to_bytes(res.into_body(), 4096).await.unwrap();
    let result = serde_json::from_slice(&bytes).unwrap();
    assert_eq!(actual, status, "{result}");
    result
}

async fn get(client: &Client, path: &str, status: u16) -> (HeaderMap, Vec<u8>) {
    let req = Request::get(format!("/api/{path}"))
        .header(header::COOKIE, &client.cookie)
        .body(Body::empty())
        .unwrap();
    let res = client.router.clone().oneshot(req).await.unwrap();
    assert_eq!(res.status().as_u16(), status);
    let (head, body) = res.into_parts();
    (head.headers, to_bytes(body, 4096).await.unwrap().to_vec())
}

#[sqlx::test]
#[ignore = "requires a disposable PostgreSQL instance"]
async fn drafts_obey_visibility_quota_expiry_and_module_cleanup(db: PgPool) {
    let app = api(db.clone());
    let (owner, project, general, module) = fixture(&app).await;
    let mut member = Client::new(&app);
    let mut join = registration("member");
    join["inviteToken"] = owner.check("POST", "invites", json!({}), 200).await.1["token"].clone();
    member.sign_in("register", join).await;
    let visitor = Client::new(&app);
    let query = "name=evidence.png";
    upload(&visitor, &module, query, PNG, 401).await;
    upload(&owner, &general, query, PNG, 404).await;
    upload(&owner, &module, "name=..%2Fbad", PNG, 422).await;
    upload(&owner, &module, query, "", 422).await;

    let file = upload(&member, &module, query, "<html>", 200).await;
    assert_eq!(file["mimeType"], "application/octet-stream");
    let path = format!("module-files/{}", file["id"].as_str().unwrap());
    get(&visitor, &path, 401).await;
    get(&owner, &path, 404).await;
    let (headers, bytes) = get(&member, &path, 200).await;
    assert_eq!(bytes, b"<html>");
    assert!(
        headers[header::CONTENT_DISPOSITION]
            .to_str()
            .unwrap()
            .starts_with("attachment;")
    );

    sqlx::query("UPDATE projects SET visible_to_all = false")
        .execute(&db)
        .await
        .unwrap();
    get(&member, &path, 404).await;
    upload(&member, &module, query, PNG, 404).await;
    assert!(!cleanup_one(&db).await.unwrap());
    sqlx::query("UPDATE dex_files SET created_at = now() - interval '25 hours'")
        .execute(&db)
        .await
        .unwrap();
    assert!(cleanup_one(&db).await.unwrap());

    upload(&owner, &module, query, PNG, 200).await;
    // Simulate a workspace with only one byte left before this pending draft.
    sqlx::query(
        "INSERT INTO attachment_cleanup(id,workspace_id,size,available_at)
         SELECT gen_random_uuid(), workspace_id, 16777216 - (n=1)::int, now()+interval '1 hour'
         FROM projects CROSS JOIN generate_series(1,32) n",
    )
    .execute(&db)
    .await
    .unwrap();
    upload(&owner, &module, query, "x", 409).await;
    owner
        .check(
            "DELETE",
            &format!("projects/{project}/modules/{module}"),
            Value::Null,
            204,
        )
        .await;
    assert!(cleanup_one(&db).await.unwrap());
    assert!(!cleanup_one(&db).await.unwrap());
}

#[sqlx::test]
#[ignore = "requires a disposable PostgreSQL instance"]
async fn public_review_files_are_revision_scoped_and_cannot_expose_evidence(db: PgPool) {
    let app = api(db.clone());
    let (owner, _, _, module) = fixture(&app).await;
    let visitor = Client::new(&app);
    let path = format!("modules/{module}/dex");
    let evidence = upload(&owner, &module, "name=interview.png", PNG, 200).await;
    let design = upload(&owner, &module, "name=screen.png&purpose=design", PNG, 200).await;
    let first = owner
        .check(
            "POST",
            &path,
            json!({
                "version":0, "action":"stakeholder", "kind":"person",
                "name":"Manager", "need":"", "contact":""
            }),
            200,
        )
        .await
        .1;
    let reviewer = &first["state"]["stakeholders"][0]["id"];
    let second = owner
        .check(
            "POST",
            &path,
            json!({
                "version":1, "action":"requirement", "title":"Billing", "details":"Invoice number",
                "evidence":"Interview", "stakeholderId":reviewer, "fileIds":[evidence["id"]]
            }),
            200,
        )
        .await
        .1;
    assert_eq!(second["state"]["requirements"][0]["files"][0], evidence);
    let mut save = json!({
        "version":2, "action":"design", "title":"Portal", "flow":"View invoice", "notes":"Billing screen",
        "url":"", "fileIds":[evidence["id"]]
    });
    owner.check("POST", &path, save.clone(), 422).await;
    save["fileIds"] = json!([design["id"]]);
    let third = owner.check("POST", &path, save, 200).await.1;
    assert_eq!(third["state"]["designs"][0]["files"][0], design);
    let share = owner
        .check(
            "POST",
            &path,
            json!({
                "version":3, "action":"share", "stakeholderId":reviewer, "durationHours":1
            }),
            200,
        )
        .await
        .1;
    let base = format!("shared/ui/{}/files", share["token"].as_str().unwrap());
    let ui = format!("{base}/{}", design["id"].as_str().unwrap());
    let private = format!("{base}/{}", evidence["id"].as_str().unwrap());
    get(&visitor, &private, 404).await;
    let (headers, bytes) = get(&visitor, &ui, 200).await;
    assert_eq!(bytes, PNG);
    assert_eq!(headers[header::CONTENT_TYPE], "image/png");
    assert_eq!(headers[header::CACHE_CONTROL], "no-store");
    assert_eq!(headers["x-robots-tag"], "noindex, nofollow, noarchive");
    let (headers, _) = get(&visitor, &format!("{ui}?download=1"), 200).await;
    assert!(
        headers[header::CONTENT_DISPOSITION]
            .to_str()
            .unwrap()
            .starts_with("attachment;")
    );

    // Even a malformed whitelist cannot promote evidence into a design.
    sqlx::query("UPDATE dex_shares SET file_ids = ARRAY(SELECT id FROM dex_files)")
        .execute(&db)
        .await
        .unwrap();
    get(&visitor, &private, 404).await;
    sqlx::query("UPDATE dex_shares SET expires_at = now() - interval '1 minute'")
        .execute(&db)
        .await
        .unwrap();
    get(&visitor, &ui, 404).await;
}

#[sqlx::test]
#[ignore = "requires a disposable PostgreSQL instance"]
async fn evidence_must_match_module_and_draft_owner_then_cleans_on_unlink(db: PgPool) {
    let app = api(db.clone());
    let (owner, project, _, module) = fixture(&app).await;
    let mut member = Client::new(&app);
    let mut join = registration("member");
    join["inviteToken"] = owner.check("POST", "invites", json!({}), 200).await.1["token"].clone();
    member.sign_in("register", join).await;
    let other = owner
        .check(
            "POST",
            &format!("projects/{project}/modules"),
            json!({"name":"Shipping", "methodology":"dex"}),
            200,
        )
        .await
        .1;
    let path = format!("modules/{module}/dex");
    let first = owner
        .check(
            "POST",
            &path,
            json!({
                "version":0, "action":"stakeholder", "kind":"department",
                "name":"Sales", "need":"", "contact":""
            }),
            200,
        )
        .await
        .1;
    let query = "name=interview.png";
    let wrong = upload(&owner, other["id"].as_str().unwrap(), query, PNG, 200).await;
    let file = upload(&member, &module, query, PNG, 200).await;
    let mut requirement = json!({
        "version":1, "action":"requirement", "title":"Review", "details":"Confirm billing",
        "evidence":"Interview", "stakeholderId":first["state"]["stakeholders"][0]["id"],
        "fileIds":[wrong["id"]]
    });
    owner.check("POST", &path, requirement.clone(), 422).await;
    requirement["fileIds"] = json!([file["id"]]);
    owner.check("POST", &path, requirement.clone(), 422).await;
    let saved = member.check("POST", &path, requirement, 200).await.1;
    let linked = format!("module-files/{}", file["id"].as_str().unwrap());
    get(&owner, &linked, 200).await;
    owner
        .check(
            "POST",
            &path,
            json!({
                "version":2, "action":"removeRequirement",
                "id": saved["state"]["requirements"][0]["id"]
            }),
            200,
        )
        .await;
    get(&member, &linked, 404).await;
    assert!(cleanup_one(&db).await.unwrap());
    assert!(!cleanup_one(&db).await.unwrap());
}
