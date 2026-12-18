use super::*;

#[sqlx::test]
#[ignore = "requires a disposable PostgreSQL instance"]
async fn views_are_ordered_per_project_and_survive_legacy_edits(db: PgPool) {
    let app = api(db);
    let mut owner = Client::new(&app);
    owner.sign_in("register", registration("owner")).await;
    let mut project = json!({"name":"Launch","key":"LN","color":"#123456","description":""});
    let first = owner
        .check("POST", "projects", project.clone(), 200)
        .await
        .1;
    assert_eq!(
        first["views"],
        json!(["Board", "List", "Timeline", "Calendar"])
    );

    project["key"] = json!("WB");
    project["name"] = json!("Web");
    project["views"] = json!(["Calendar", "List"]);
    let second = owner
        .check("POST", "projects", project.clone(), 200)
        .await
        .1;
    assert_eq!(second["views"], project["views"]);
    let path = format!("projects/{}", second["id"].as_str().unwrap());
    project["views"] = json!(["List", "Calendar"]);
    let changed = owner.check("PUT", &path, project.clone(), 200).await.1;
    assert_eq!(changed["views"], project["views"]);

    project.as_object_mut().unwrap().remove("views");
    project["name"] = json!("Mobile");
    let renamed = owner.check("PUT", &path, project, 200).await.1;
    assert_eq!(renamed["slug"], "mobile");
    assert_eq!(renamed["views"], changed["views"]);
    assert_eq!(owner.snapshot().await["projects"], json!([first, renamed]));
}

#[sqlx::test]
#[ignore = "requires a disposable PostgreSQL instance"]
async fn invalid_views_cannot_create_or_change_projects(db: PgPool) {
    let app = api(db);
    let mut owner = Client::new(&app);
    owner.sign_in("register", registration("owner")).await;
    let mut input = json!({
        "name":"Studio","key":"ST","color":"#123456","description":"","views":["Timeline"]
    });
    let original = owner.check("POST", "projects", input.clone(), 200).await.1;
    assert_eq!(original["views"], input["views"]);
    let path = format!("projects/{}", original["id"].as_str().unwrap());
    input["key"] = json!("NEW");
    for invalid in [
        json!([]),
        json!(["Board", "List", "Board"]),
        json!(["board"]),
        json!(["List", "Reports"]),
        json!("List"),
        json!([null]),
        Value::Null,
    ] {
        input["views"] = invalid;
        owner.check("POST", "projects", input.clone(), 422).await;
        owner.check("PUT", &path, input.clone(), 422).await;
    }
    assert_eq!(owner.snapshot().await["projects"], json!([original]));
}
