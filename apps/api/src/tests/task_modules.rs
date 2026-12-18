use super::*;

async fn project(owner: &Client, key: &str) -> Value {
    let body = json!({"name":key, "key":key, "description":"", "color":"#445577"});
    owner.check("POST", "projects", body, 200).await.1
}

fn id(row: &Value) -> &str {
    row["id"].as_str().unwrap()
}

async fn module(owner: &Client, project: &Value) -> Value {
    let path = format!("projects/{}/modules", id(project));
    owner
        .check("POST", &path, json!({"name":"Login Page"}), 200)
        .await
        .1
}

fn task(project: &Value) -> Value {
    json!({"projectId":id(project), "title":"Sign in", "description":"", "tag":"",
        "priority":"medium", "status":"todo", "checklist":[]})
}

async fn save(owner: &Client, task: Value, expected: u16) -> Value {
    let path = format!("tasks/{}", id(&task));
    owner.check("PUT", &path, task, expected).await.1
}

#[sqlx::test]
#[ignore = "requires a disposable PostgreSQL instance"]
async fn module_assignments_are_project_scoped_and_accept_legacy_edits(db: PgPool) {
    let app = api(db);
    let mut owner = Client::new(&app);
    owner.sign_in("register", registration("owner")).await;
    let mut outsider = Client::new(&app);
    outsider.sign_in("register", registration("other")).await;
    let first = project(&owner, "FIRST").await;
    let second = project(&owner, "SECOND").await;
    let foreign = project(&outsider, "FIRST").await;
    let login = module(&owner, &first).await;
    let general = owner.check("POST", "tasks", task(&first), 200).await.1;
    assert_eq!(general["moduleId"], first["modules"][0]["id"]);
    let mut input = task(&first);
    for invalid in [
        Value::Null,
        json!(Uuid::new_v4()),
        second["modules"][0]["id"].clone(),
        foreign["modules"][0]["id"].clone(),
    ] {
        input["moduleId"] = invalid.clone();
        owner.check("POST", "tasks", input.clone(), 422).await;
        let mut edit = general.clone();
        edit["moduleId"] = invalid;
        save(&owner, edit, 422).await;
    }
    input["moduleId"] = login["id"].clone();
    outsider.check("POST", "tasks", input.clone(), 404).await;
    let mut saved = owner.check("POST", "tasks", input, 200).await.1;
    assert_eq!(saved["number"], 2);
    assert_eq!(saved["moduleId"], login["id"]);
    save(&outsider, saved.clone(), 404).await;

    saved.as_object_mut().unwrap().remove("moduleId");
    saved["title"] = json!("Edited on a previous client");
    let mut edited = save(&owner, saved, 200).await;
    assert_eq!(edited["moduleId"], login["id"]);
    edited.as_object_mut().unwrap().remove("moduleId");
    edited["projectId"] = second["id"].clone();
    let mut moved = save(&owner, edited, 200).await;
    assert_eq!(moved["moduleId"], second["modules"][0]["id"]);
    assert_eq!(moved["number"], 1);
    moved["projectId"] = first["id"].clone();
    // A full-task PUT echoes the source module when changing only projectId.
    let returned = save(&owner, moved, 200).await;
    assert_eq!(returned["moduleId"], first["modules"][0]["id"]);
    assert_eq!(returned["number"], 3);
}

#[sqlx::test]
#[ignore = "requires a disposable PostgreSQL instance"]
async fn moving_a_branch_keeps_all_descendants_in_the_same_module(db: PgPool) {
    let app = api(db.clone());
    let mut owner = Client::new(&app);
    owner.sign_in("register", registration("owner")).await;
    let project = project(&owner, "APP").await;
    let login = module(&owner, &project).await;
    let root = owner.check("POST", "tasks", task(&project), 200).await.1;
    let mut input = task(&project);
    input["parentId"] = root["id"].clone();
    let child = owner.check("POST", "tasks", input.clone(), 200).await.1;
    input["parentId"] = child["id"].clone();
    let leaf = owner.check("POST", "tasks", input.clone(), 200).await.1;
    input["moduleId"] = login["id"].clone();
    owner.check("POST", "tasks", input.clone(), 422).await;
    input["parentId"] = Value::Null;
    let other = owner.check("POST", "tasks", input, 200).await.1;

    let mut invalid = other.clone();
    invalid["parentId"] = root["id"].clone();
    save(&owner, invalid, 422).await;
    let mut invalid = child.clone();
    invalid["moduleId"] = login["id"].clone();
    invalid.as_object_mut().unwrap().remove("parentId");
    save(&owner, invalid, 422).await;
    let mismatch = sqlx::query("UPDATE tasks SET parent_id=$1 WHERE id=$2")
        .bind(id(&root).parse::<Uuid>().unwrap())
        .bind(id(&other).parse::<Uuid>().unwrap())
        .execute(&db)
        .await
        .unwrap_err();
    assert!(
        mismatch
            .as_database_error()
            .unwrap()
            .is_foreign_key_violation()
    );

    let mut edit = root.clone();
    edit["moduleId"] = login["id"].clone();
    let moved = save(&owner, edit, 200).await;
    assert_eq!(moved["moduleId"], login["id"]);
    let snapshot = owner.snapshot().await;
    let tasks = snapshot["tasks"].as_array().unwrap();
    assert_eq!(tasks.len(), 4);
    for before in [&root, &child, &leaf] {
        let after = tasks.iter().find(|t| id(t) == id(before)).unwrap();
        assert_eq!(after["moduleId"], login["id"]);
        assert_eq!(after["version"], 2);
        assert_eq!(after["parentId"], before["parentId"]);
        assert_eq!(after["number"], before["number"]);
        save(&owner, before.clone(), 409).await;
    }
    assert!(tasks.contains(&other));

    let mut detach = tasks.iter().find(|t| id(t) == id(&child)).unwrap().clone();
    detach["moduleId"] = root["moduleId"].clone();
    detach["parentId"] = Value::Null;
    let detached = save(&owner, detach, 200).await;
    assert!(detached["parentId"].is_null());
    assert_eq!(detached["version"], 3);
    let snapshot = owner.snapshot().await;
    let tasks = snapshot["tasks"].as_array().unwrap();
    let updated_leaf = tasks.iter().find(|t| id(t) == id(&leaf)).unwrap();
    assert_eq!(updated_leaf["moduleId"], root["moduleId"]);
    assert_eq!(updated_leaf["parentId"], child["id"]);
    assert_eq!(updated_leaf["version"], 3);
    assert!(tasks.contains(&moved));
    owner
        .check(
            "DELETE",
            &format!("projects/{}", id(&project)),
            Value::Null,
            204,
        )
        .await;
    assert_eq!(owner.snapshot().await["tasks"], json!([]));
}
