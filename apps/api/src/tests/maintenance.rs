use super::*;

async fn owner(app: &Router, name: &str) -> Client {
    let mut user = Client::new(app);
    user.sign_in("register", registration(name)).await;
    user
}

async fn join(app: &Router, owner: &Client, name: &str) -> Client {
    let mut user = Client::new(app);
    let mut signup = registration(name);
    signup["inviteToken"] = owner.check("POST", "invites", json!({}), 200).await.1["token"].clone();
    user.sign_in("register", signup).await;
    user
}

async fn settings(user: &Client) -> Value {
    user.check("GET", "maintenance", Value::Null, 200).await.1
}

async fn project(user: &Client, key: &str) -> Value {
    user.check(
        "POST",
        "projects",
        json!({
            "name":key, "key":key, "color":"#001122", "description":""
        }),
        200,
    )
    .await
    .1
}

fn task(project: &Value) -> Value {
    json!({"projectId":project["id"], "title":"Draft", "description":"", "tag":"",
      "priority":"medium", "status":"todo", "checklist":[]})
}

#[sqlx::test]
#[ignore = "requires a disposable PostgreSQL instance"]
async fn immutable_project_workflows_and_activity_labels(db: PgPool) {
    let app = api(db);
    let account = owner(&app, "account").await;
    let other = owner(&app, "other").await;
    let old = project(&account, "OLD").await;
    let initial = settings(&account).await;
    assert_eq!(initial["statuses"], old["statuses"]);
    assert_eq!(initial["statuses"][3]["isClosed"], true);
    for (name, color, code) in [
        ("  ", "#3366aa", 422),
        ("Testing", "orange", 422),
        (" DONE ", "#3366aa", 409),
        (" Testing ", "#3366aa", 204),
    ] {
        account
            .check(
                "POST",
                "default-statuses",
                json!({
                    "name":name, "color":color, "isClosed":false
                }),
                code,
            )
            .await;
    }
    let added = settings(&account).await;
    assert_eq!(added["statuses"][4]["name"], "Testing");
    let id = added["statuses"][4]["id"].as_str().unwrap();
    let path = format!("default-statuses/{id}");
    let edit = json!({"name":"Shipped", "color":"#7722bB", "isClosed":true});
    other.check("PUT", &path, edit.clone(), 404).await;
    other.check("DELETE", &path, Value::Null, 404).await;
    assert_eq!(settings(&other).await["statuses"], old["statuses"]);
    account.check("PUT", &path, edit, 204).await;
    let order = "default-statuses/reorder";
    for ids in [
        json!(["todo"]),
        json!(["todo", "progress", "review", "done", "done"]),
        json!(["todo", "progress", "review", "done", "other"]),
    ] {
        account.check("POST", order, json!({"ids":ids}), 422).await;
    }
    let ids = ["progress", "todo", "review", id, "done"];
    account.check("POST", order, json!({"ids":ids}), 204).await;
    let new = project(&account, "NEW").await;
    assert_eq!(new["statuses"], settings(&account).await["statuses"]);
    assert_eq!(new["statuses"][0]["id"], "progress");
    assert_eq!(
        new["statuses"][3],
        json!({
            "id":id, "name":"Shipped", "color":"#7722bB", "isClosed":true
        })
    );
    for status in ids {
        account
            .check(
                "DELETE",
                &format!("default-statuses/{status}"),
                Value::Null,
                204,
            )
            .await;
    }
    assert_eq!(settings(&account).await["statuses"], json!([]));
    let fallback = project(&account, "NEWER").await;
    assert_eq!(fallback["statuses"][3]["name"], "For QA");
    assert_eq!(fallback["statuses"][4]["isClosed"], true);
    let mut invalid = task(&old);
    invalid["status"] = json!(id);
    account.check("POST", "tasks", invalid, 422).await;
    let mut first = account.check("POST", "tasks", task(&new), 200).await.1;
    let task_path = format!("tasks/{}", first["id"].as_str().unwrap());
    first["status"] = json!(id);
    let mut moved = account.check("PUT", &task_path, first, 200).await.1;
    moved["projectId"] = old["id"].clone();
    account.check("PUT", &task_path, moved, 422).await;
    let snapshot = account.snapshot().await;
    assert_eq!(snapshot["projects"][0], old);
    assert_eq!(snapshot["projects"][1], new);
    assert_eq!(snapshot["activities"][0]["text"], "moved to Shipped");
    assert_eq!(snapshot["tasks"][0]["status"], id);
}

#[sqlx::test]
#[ignore = "requires a disposable PostgreSQL instance"]
async fn private_projects_are_scoped_on_reads_writes_and_moves(db: PgPool) {
    let app = api(db);
    let account = owner(&app, "account").await;
    let member = join(&app, &account, "member").await;
    let colleague = join(&app, &account, "colleague").await;
    let other = owner(&app, "other").await;
    let member_id = member.snapshot().await["user"]["id"].clone();
    let other_id = other.snapshot().await["user"]["id"].clone();
    let private = project(&account, "SEC").await;
    let shared = project(&account, "PUB").await;
    let project_path = format!("projects/{}", private["id"].as_str().unwrap());
    let access = format!("{project_path}/access");
    let hidden = json!({"visibleToAll":false,"memberIds":[]});
    let available = json!({"visibleToAll":true,"memberIds":[]});
    let selected = json!({"visibleToAll":false,"memberIds":[member_id]});
    let status = json!({"name":"New","color":"#8844ff","isClosed":false});
    member.check("GET", "maintenance", Value::Null, 403).await;
    member
        .check("POST", "default-statuses", status.clone(), 403)
        .await;
    member
        .check("PUT", "default-statuses/todo", status, 403)
        .await;
    member
        .check("DELETE", "default-statuses/todo", Value::Null, 403)
        .await;
    member
        .check("POST", "default-statuses/reorder", json!({"ids":[]}), 403)
        .await;
    member.check("PUT", &access, hidden.clone(), 403).await;
    other.check("PUT", &access, hidden.clone(), 404).await;

    let secret = member.check("POST", "tasks", task(&private), 200).await.1;
    let mut public = member.check("POST", "tasks", task(&shared), 200).await.1;
    let task_path = format!("tasks/{}", secret["id"].as_str().unwrap());
    let comments = format!("{task_path}/comments");
    member
        .check("POST", &comments, json!({"text":"Confidential"}), 200)
        .await;
    account.check("PUT", &access, hidden, 204).await;
    assert_eq!(
        account.snapshot().await["tasks"].as_array().unwrap().len(),
        2
    );
    let snapshot = member.snapshot().await;
    assert_eq!(snapshot["projects"], json!([shared]));
    assert_eq!(snapshot["tasks"], json!([public]));
    assert_eq!(snapshot["comments"], json!([]));
    assert_eq!(snapshot["activities"].as_array().unwrap().len(), 1);
    assert_eq!(snapshot["activities"][0]["taskId"], public["id"]);
    member
        .check("PUT", &project_path, private.clone(), 404)
        .await;
    member.check("POST", "tasks", task(&private), 404).await;
    member
        .check("POST", &comments, json!({"text":"Unauthorized"}), 404)
        .await;
    member.check("DELETE", &task_path, Value::Null, 404).await;
    let mut attempt = secret.clone();
    attempt["projectId"] = shared["id"].clone();
    member.check("PUT", &task_path, attempt, 404).await;
    public["projectId"] = private["id"].clone();
    let path = format!("tasks/{}", public["id"].as_str().unwrap());
    member.check("PUT", &path, public, 404).await;

    account.check("PUT", &access, selected.clone(), 204).await;
    for ids in [json!([member_id, other_id]), json!([member_id, member_id])] {
        account
            .check(
                "PUT",
                &access,
                json!({"visibleToAll":false,"memberIds":ids}),
                422,
            )
            .await;
    }
    let settings_view = settings(&account).await;
    assert_eq!(settings_view["members"].as_array().unwrap().len(), 2);
    assert_eq!(
        settings_view["projects"][0]["memberIds"],
        json!([member_id])
    );
    assert_eq!(
        member.snapshot().await["comments"][0]["text"],
        "Confidential"
    );
    assert_eq!(colleague.snapshot().await["projects"], json!([shared]));
    account
        .check(
            "PATCH",
            &format!("members/{}", member_id.as_str().unwrap()),
            json!({"suspended":true}),
            204,
        )
        .await;
    account.check("PUT", &access, selected, 422).await;
    let active = settings(&account).await;
    assert_eq!(active["members"].as_array().unwrap().len(), 1);
    assert_eq!(active["projects"][0]["memberIds"], json!([]));
    account.check("PUT", &access, available, 204).await;
    assert_eq!(
        colleague.snapshot().await["comments"][0]["text"],
        "Confidential"
    );
    account
        .check("DELETE", &project_path, Value::Null, 204)
        .await;
    assert_eq!(account.snapshot().await["projects"], json!([shared]));
}
