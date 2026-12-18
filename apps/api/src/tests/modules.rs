use super::*;

async fn account(app: &Router, name: &str) -> Client {
    let mut owner = Client::new(app);
    owner.sign_in("register", registration(name)).await;
    owner
}

async fn project(client: &Client, name: &str, key: &str) -> Value {
    let body = json!({"name":name,"key":key,"color":"#334466","description":""});
    client.check("POST", "projects", body, 200).await.1
}

fn id(row: &Value) -> &str {
    row["id"].as_str().unwrap()
}

async fn module(client: &Client, project: &Value, name: &str) -> Value {
    let path = format!("projects/{}/modules", id(project));
    client
        .check("POST", &path, json!({"name":name}), 200)
        .await
        .1
}

#[sqlx::test]
#[ignore = "requires a disposable PostgreSQL instance"]
async fn module_settings_survive_renames_and_reject_external_roles(db: PgPool) {
    let app = api(db);
    let owner = account(&app, "owner").await;
    let other = account(&app, "other").await;
    let project = project(&owner, "Portal", "CP").await;
    let url = format!("projects/{}/modules", id(&project));
    let analyst = owner.snapshot().await["user"]["id"].clone();
    let settings = json!({"name":"Sales","methodology":"dex","analystId":analyst,"qaId":analyst,"description":"New sales flow"});
    let created = owner.check("POST", &url, settings, 200).await.1;
    let path = format!("{url}/{}", id(&created));
    owner
        .check(
            "PUT",
            &path,
            json!({"name":"test","methodology":"unknown"}),
            422,
        )
        .await;
    owner
        .check(
            "PUT",
            &path,
            json!({"name":"test","developerId":other.snapshot().await["user"]["id"]}),
            422,
        )
        .await;
    let saved = owner
        .check("PUT", &path, json!({"name":"CRM","qaId":null}), 200)
        .await
        .1;
    assert_eq!(saved["methodology"], "dex");
    assert_eq!(saved["analystId"], analyst);
    assert!(saved["qaId"].is_null());
    assert_eq!(saved["description"], "New sales flow");
    let modules = &owner.snapshot().await["projects"][0]["modules"];
    assert_eq!(modules[0]["methodology"], "default");
    assert_eq!(modules[1], saved);
}

#[sqlx::test]
#[ignore = "requires a disposable PostgreSQL instance"]
async fn slugs_follow_names_and_are_unique_within_their_scope(db: PgPool) {
    let app = api(db);
    let user = account(&app, "owner").await;
    let mut first = project(&user, " Digisaka Mobile ", "DM").await;
    assert_eq!(first["slug"], "digisaka-mobile");
    assert_eq!(first["modules"][0]["slug"], "general");
    let second = project(&user, "DIGISAKA -- Móbilé!", "ALT").await;
    assert_eq!(second["slug"], "digisaka-mobile-2");
    assert_eq!(project(&user, "API", "TEST").await["slug"], "api-2");
    assert_eq!(project(&user, "🦁", "XX").await["slug"], "project");
    let other = account(&app, "other").await;
    assert_eq!(
        project(&other, "Digisaka Mobile", "DM").await["slug"],
        first["slug"]
    );

    let login = module(&user, &first, "  login Page  ").await;
    assert_eq!(
        login,
        json!({"id":id(&login),"name":"Login Page","slug":"login-page",
        "description":"","methodology":"default","analystId":null,"developerId":null,"qaId":null})
    );
    assert_eq!(
        module(&user, &second, "Login Page").await["slug"],
        "login-page"
    );
    let duplicate = module(&user, &first, "Login page").await;
    assert_eq!(duplicate["slug"], "login-page-2");
    assert_eq!(module(&user, &first, "註冊").await["slug"], "module");
    let long = "a".repeat(80);
    assert_eq!(module(&user, &first, &long).await["slug"], long);
    assert_eq!(
        module(&user, &first, &long).await["slug"],
        format!("{}-2", "a".repeat(78))
    );

    let path = format!("projects/{}", id(&first));
    let rename = format!("{path}/modules/{}", id(&duplicate));
    user.check(
        "DELETE",
        &format!("{path}/modules/{}", id(&login)),
        Value::Null,
        204,
    )
    .await;
    let kept = user
        .check("PUT", &rename, json!({"name":"Login Page!"}), 200)
        .await
        .1;
    assert_eq!(kept["slug"], "login-page-2");
    let updated = user
        .check("PUT", &rename, json!({"name":"  registration  "}), 200)
        .await
        .1;
    assert_eq!(updated["name"], "Registration");
    assert_eq!(updated["slug"], "registration");
    first["name"] = json!("Mobile App");
    let renamed = user.check("PUT", &path, first, 200).await.1;
    assert_eq!(renamed["slug"], "mobile-app");
    assert_eq!(renamed["modules"][1], updated);
    assert_eq!(user.snapshot().await["projects"][0], renamed);
}

#[sqlx::test]
#[ignore = "requires a disposable PostgreSQL instance"]
async fn capitalizes_only_the_first_letter_before_allocating_the_slug(db: PgPool) {
    let app = api(db);
    let user = account(&app, "owner").await;
    let project = project(&user, "Mobile", "DM").await;
    let created = module(&user, &project, "  2. écran for iOS  ").await;
    assert_eq!(created["name"], "2. Écran for iOS");
    assert_eq!(created["slug"], "2-ecran-for-ios");
    let path = format!("projects/{}/modules/{}", id(&project), id(&created));
    let renamed = user
        .check("PUT", &path, json!({"name":"ßeta API"}), 200)
        .await
        .1;
    assert_eq!(renamed["name"], "SSeta API");
    assert_eq!(renamed["slug"], "sseta-api");
    let expanded = format!("ß{}", "a".repeat(79));
    user.check("PUT", &path, json!({"name":expanded}), 422)
        .await;
}

#[sqlx::test]
#[ignore = "requires a disposable PostgreSQL instance"]
async fn modules_follow_project_access_and_protect_existing_tasks(db: PgPool) {
    let app = api(db.clone());
    let owner = account(&app, "owner").await;
    let other = account(&app, "other").await;
    let mut member = Client::new(&app);
    let mut invite = registration("member");
    invite["inviteToken"] = owner.check("POST", "invites", json!({}), 200).await.1["token"].clone();
    member.sign_in("register", invite).await;
    let first = project(&owner, "Digisaka Mobile", "DM").await;
    let second = project(&owner, "Web", "WEB").await;
    let path = format!("projects/{}/modules", id(&first));
    let general = format!("{path}/{}", id(&first["modules"][0]));
    let valid = json!({"name":"Sign in"});
    Client::new(&app)
        .check("POST", &path, valid.clone(), 401)
        .await;
    other.check("POST", &path, valid.clone(), 404).await;
    owner.check("DELETE", &general, Value::Null, 409).await;
    for name in ["  ".to_string(), "a".repeat(81)] {
        owner.check("POST", &path, json!({"name":name}), 422).await;
        owner
            .check("PUT", &general, json!({"name":name}), 422)
            .await;
    }
    let login = module(&member, &first, "Login").await;
    let url = format!("{path}/{}", id(&login));
    let wrong = format!("projects/{}/modules/{}", id(&second), id(&login));
    owner.check("PUT", &wrong, valid.clone(), 404).await;
    owner.check("DELETE", &wrong, Value::Null, 404).await;
    other.check("DELETE", &url, Value::Null, 404).await;
    member.check("DELETE", &url, Value::Null, 403).await;
    member.check("PUT", &url, valid.clone(), 200).await;
    owner
        .check(
            "PUT",
            &format!("projects/{}/access", id(&first)),
            json!({"visibleToAll":false,"memberIds":[]}),
            204,
        )
        .await;
    assert_eq!(member.snapshot().await["projects"], json!([second]));
    member.check("PUT", &url, valid.clone(), 404).await;
    member.check("POST", &path, valid.clone(), 404).await;
    owner.check("DELETE", &general, Value::Null, 204).await;

    // Imports with no explicit module use the first remaining one.
    let assigned: Uuid = sqlx::query_scalar(
        "INSERT INTO tasks (workspace_id, project_id, number, rank, title, description,
                            status, priority, tag, checklist)
         SELECT workspace_id, id, 1, 1, 'Imported', '', 'todo', 'low', '', '[]'
         FROM projects WHERE id = $1 RETURNING module_id",
    )
    .bind(id(&first).parse::<Uuid>().unwrap())
    .fetch_one(&db)
    .await
    .unwrap();
    assert_eq!(assigned.to_string(), id(&login));
    sqlx::query(
        "INSERT INTO project_modules (workspace_id, project_id, name)
         SELECT workspace_id, id, 'Module ' || n FROM projects CROSS JOIN generate_series(1,99) n
         WHERE id = $1",
    )
    .bind(id(&first).parse::<Uuid>().unwrap())
    .execute(&db)
    .await
    .unwrap();
    owner.check("POST", &path, valid, 409).await;
    owner.check("DELETE", &url, Value::Null, 409).await;
    assert_eq!(owner.snapshot().await["tasks"][0]["moduleId"], login["id"]);
}
