use super::*;

async fn account(app: &Router, name: &str) -> Client {
    let mut owner = Client::new(app);
    owner.sign_in("register", registration(name)).await;
    owner
}

async fn project(user: &Client, key: &str) -> String {
    let data = json!({"name":key, "key":key, "color":"#116644", "description":""});
    let result = user.check("POST", "projects", data, 200).await.1;
    assert_eq!(result["columns"], json!([]));
    id(&result).to_owned()
}

fn id(row: &Value) -> &str {
    row["id"].as_str().unwrap()
}

fn task(project: &str) -> Value {
    json!({"projectId":project, "title":"Test", "description":"", "tag":"",
        "priority":"medium", "status":"todo", "checklist":[]})
}

async fn patch(user: &Client, row: &Value, field: &str, value: Value, status: u16) -> Value {
    let mut next = row.clone();
    next[field] = value;
    user.check("PUT", &format!("tasks/{}", id(row)), next, status)
        .await
        .1
}

#[sqlx::test]
#[ignore = "requires a disposable PostgreSQL instance"]
async fn columns_follow_project_access_and_clean_up_values(db: PgPool) {
    let app = api(db);
    let owner = account(&app, "owner").await;
    let outsider = account(&app, "other").await;
    let mut member = Client::new(&app);
    let mut invitation = registration("member");
    invitation["inviteToken"] =
        owner.check("POST", "invites", json!({}), 200).await.1["token"].clone();
    member.sign_in("register", invitation).await;
    let first = project(&owner, "FIRST").await;
    let second = project(&owner, "SECOND").await;
    let path = format!("projects/{first}/columns");
    let body = json!({"name":"  Client  ", "type":"dropdown", "options":["One", " Two "]});
    outsider.check("POST", &path, body.clone(), 404).await;
    let column = member.check("POST", &path, body.clone(), 200).await.1;
    let key = id(&column);
    assert_eq!(
        column,
        json!({"id":key, "name":"Client", "type":"dropdown",
        "options":["One","Two"], "required":false})
    );
    let url = format!("{path}/{key}");
    owner
        .check("POST", &path, json!({"name":"CLIENT", "type":"text"}), 409)
        .await;
    owner
        .check(
            "DELETE",
            &format!("projects/{second}/columns/{key}"),
            Value::Null,
            404,
        )
        .await;
    let mut data = task(&second);
    data["customValues"] = json!({key:"One"});
    owner.check("POST", "tasks", data.clone(), 422).await;
    data["projectId"] = json!(first);
    data["createdBy"] = owner.snapshot().await["user"]["id"].clone();
    let saved = member.check("POST", "tasks", data, 200).await.1;
    assert_eq!(saved["createdBy"], member.snapshot().await["user"]["id"]);
    assert_eq!(saved["attachments"], json!([]));
    let changed = json!({"type":"dropdown", "name":"Partner", "options":["Two"]});
    owner.check("PUT", &url, changed, 409).await;
    assert_eq!(
        owner.snapshot().await["projects"][0]["columns"],
        json!([column])
    );
    let rename = json!({"type":"text", "name":"Partner", "required":true});
    let renamed = member.check("PUT", &url, rename, 200).await.1;
    assert_eq!(renamed["id"], key);
    assert_eq!(renamed["type"], "text");
    owner
        .check(
            "PUT",
            &format!("projects/{first}/access"),
            json!({"visibleToAll":false,"memberIds":[]}),
            204,
        )
        .await;
    for user in [&member, &outsider] {
        user.check("PUT", &url, body.clone(), 404).await;
        user.check("DELETE", &url, Value::Null, 404).await;
        assert!(
            user.snapshot().await["tasks"]
                .as_array()
                .unwrap()
                .is_empty()
        );
    }
    owner.check("DELETE", &url, Value::Null, 204).await;
    let snapshot = owner.snapshot().await;
    assert_eq!(snapshot["projects"][0]["columns"], json!([]));
    assert_eq!(snapshot["tasks"][0]["customValues"], json!({}));
    assert_eq!(snapshot["tasks"][0]["version"], 2);
    patch(&owner, &saved, "title", json!("Stale"), 409).await;
}

#[sqlx::test]
#[ignore = "requires a disposable PostgreSQL instance"]
async fn typed_values_and_required_fields_preserve_legacy_edits(db: PgPool) {
    let app = api(db);
    let user = account(&app, "owner").await;
    let project = project(&user, "TEST").await;
    let path = format!("projects/{project}/columns");
    let original = user.check("POST", "tasks", task(&project), 200).await.1;
    for invalid in [
        json!({"name":" ", "type":"text"}),
        json!({"name":"Name", "type":"text", "options":["One"]}),
        json!({"name":"Name", "type":"dropdown", "options":[]}),
        json!({"name":"Name", "type":"dropdown", "options":["One","one "]}),
        json!({"name":"Name", "type":"dropdown", "options":vec!["opt";51]}),
    ] {
        user.check("POST", &path, invalid, 422).await;
    }
    let mut values = json!({});
    for (kind, valid, invalid) in [
        ("text", "Draft", " "),
        ("number", "2.75", "NaN"),
        ("date", "2028-02-29", "2026-02-29"),
        ("dropdown", "One", "three"),
        ("link", "https://example.org/p#test", "javascript:alert(0)"),
        ("email", "alex@example.org", "alex@"),
        ("checkbox", "false", "yes"),
    ] {
        let mut definition = json!({"name":kind,"type":kind,"required":true});
        if kind == "dropdown" {
            definition["options"] = json!(["One", "Two"]);
        }
        let column = user.check("POST", &path, definition, 200).await.1;
        let key = id(&column);
        values[key] = json!(invalid);
        let mut data = task(&project);
        data["customValues"] = values.clone();
        user.check("POST", "tasks", data, 422).await;
        values[key] = json!(valid);
    }
    user.check("POST", "tasks", task(&project), 422).await;
    let existing = patch(&user, &original, "title", json!("Allowed"), 200).await;
    let updated = patch(&user, &existing, "customValues", values.clone(), 200).await;
    assert_eq!(updated["customValues"], values);
    patch(&user, &updated, "customValues", json!({}), 422).await;
    let mut new = task(&project);
    new["customValues"] = values.clone();
    let saved = user.check("POST", "tasks", new, 200).await.1;
    let mut legacy = task(&project);
    legacy["version"] = saved["version"].clone();
    legacy["title"] = json!("Older client");
    let edited = user
        .check("PUT", &format!("tasks/{}", id(&saved)), legacy, 200)
        .await
        .1;
    assert_eq!(edited["customValues"], values);
    assert_eq!(edited["number"], 2);
}

#[sqlx::test]
#[ignore = "requires a disposable PostgreSQL instance"]
async fn nested_tasks_cannot_cycle_or_cross_projects_and_survive_parent_removal(db: PgPool) {
    let app = api(db);
    let user = account(&app, "owner").await;
    let project_id = project(&user, "MAIN").await;
    let second = project(&user, "OTHER").await;
    let root = user.check("POST", "tasks", task(&project_id), 200).await.1;
    assert!(root["parentId"].is_null());
    let mut input = task(&project_id);
    input["parentId"] = root["id"].clone();
    let child = user.check("POST", "tasks", input.clone(), 200).await.1;
    input["parentId"] = child["id"].clone();
    let grandchild = user.check("POST", "tasks", input.clone(), 200).await.1;
    input["projectId"] = json!(second);
    user.check("POST", "tasks", input, 422).await;
    for parent in [&root, &child, &grandchild] {
        patch(&user, &root, "parentId", parent["id"].clone(), 422).await;
        patch(&user, parent, "projectId", json!(second), 409).await;
    }
    let mut legacy = child.clone();
    legacy.as_object_mut().unwrap().remove("parentId");
    let renamed = patch(&user, &legacy, "title", json!("Legacy edit"), 200).await;
    assert_eq!(renamed["parentId"], root["id"]);
    user.check("DELETE", &format!("tasks/{}", id(&root)), Value::Null, 204)
        .await;
    let snapshot = user.snapshot().await;
    let children = snapshot["tasks"].as_array().unwrap();
    assert_eq!(children.len(), 2);
    assert_eq!(children[0]["parentId"], Value::Null);
    assert_eq!(children[0]["version"], 3);
    assert_eq!(children[1]["parentId"], child["id"]);
    assert_eq!(children[1]["version"], 1);
    patch(&user, &renamed, "title", json!("Stale"), 409).await;
    let detached = patch(&user, &grandchild, "parentId", Value::Null, 200).await;
    assert!(detached["parentId"].is_null());
    let moved = patch(&user, &detached, "projectId", json!(second), 200).await;
    assert_eq!(moved["projectId"], second);
    patch(&user, &children[0], "parentId", moved["id"].clone(), 422).await;
}
