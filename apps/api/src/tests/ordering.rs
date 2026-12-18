use super::*;

async fn team(app: &Router) -> (Client, Client, Client) {
    let mut owner = Client::new(app);
    let mut member = Client::new(app);
    let mut other = Client::new(app);
    owner.sign_in("register", registration("owner")).await;
    let mut join = registration("member");
    join["inviteToken"] = owner.check("POST", "invites", json!({}), 200).await.1["token"].clone();
    member.sign_in("register", join).await;
    other.sign_in("register", registration("outsider")).await;
    (owner, member, other)
}

fn id(row: &Value) -> Uuid {
    row["id"].as_str().unwrap().parse().unwrap()
}

fn projects(data: &Value) -> Vec<Uuid> {
    data["projects"]
        .as_array()
        .unwrap()
        .iter()
        .map(id)
        .collect()
}

async fn project(user: &Client, key: &str) -> Uuid {
    let input = json!({"name":key, "key":key, "color":"#123456", "description":""});
    id(&user.check("POST", "projects", input, 200).await.1)
}

async fn star(user: &Client, project: Uuid, starred: bool, status: u16) {
    let path = format!("projects/{project}/star");
    user.check("PUT", &path, json!({"starred":starred}), status)
        .await;
}

async fn order(user: &Client, starred: bool, ids: &[Uuid], status: u16) {
    let input = json!({"ids":ids, "starred":starred});
    user.check("PUT", "projects/order", input, status).await;
}

async fn access(user: &Client, project: Uuid, visible: bool) {
    let input = json!({"visibleToAll":visible,"memberIds":[]});
    user.check("PUT", &format!("projects/{project}/access"), input, 204)
        .await;
}

#[sqlx::test]
#[ignore = "requires a disposable PostgreSQL instance"]
async fn project_orders_preserve_hidden_slots_and_stars_are_private(db: PgPool) {
    let app = api(db.clone());
    let (owner, mut member, other) = team(&app).await;
    let a = project(&owner, "AA").await;
    let b = project(&owner, "BB").await;
    let c = project(&owner, "CC").await;
    let d = project(&owner, "DD").await;
    let e = project(&owner, "EE").await;
    let f = project(&owner, "FF").await;
    let foreign = project(&other, "AA").await;
    let guest = Client::new(&app);
    star(&guest, a, true, 401).await;
    order(&guest, false, &[a], 401).await;
    star(&other, a, true, 404).await;
    order(&other, false, &[a], 409).await;
    for pin in [b, c, e, b] {
        star(&member, pin, true, 204).await;
    }
    assert_eq!(member.snapshot().await["starredProjects"], json!([e, c, b]));
    assert_eq!(owner.snapshot().await["starredProjects"], json!([]));
    for pin in [d, c] {
        star(&owner, pin, true, 204).await;
    }

    access(&owner, c, false).await;
    star(&member, c, false, 404).await;
    star(&member, c, true, 404).await;
    let visible = member.snapshot().await;
    assert_eq!(projects(&visible), [a, b, d, e, f]);
    assert_eq!(visible["starredProjects"], json!([e, b]));
    order(&member, true, &[e, c, b], 409).await;
    order(&member, true, &[b, b], 422).await;
    order(&member, true, &[a, b], 409).await;
    order(&member, false, &[], 422).await;
    order(&member, false, &[f, a], 409).await;
    order(&member, false, &[a, a, d], 422).await;
    for invalid in [foreign, c, b] {
        order(&member, false, &[f, invalid, a], 409).await;
    }
    assert_eq!(member.snapshot().await, visible);

    order(&member, false, &[f, d, a], 204).await;
    order(&member, true, &[b, e], 204).await;
    access(&owner, c, true).await;
    let g = project(&owner, "GG").await;
    // The member's pins (B,E) and the hidden project (C) kept their shared slots.
    let shared = [f, b, c, d, e, a, g];
    assert_eq!(projects(&owner.snapshot().await), shared);
    assert_eq!(owner.snapshot().await["starredProjects"], json!([c, d]));
    member.check("POST", "logout", Value::Null, 204).await;
    member.sign_in("login", registration("member")).await;
    let saved = member.snapshot().await;
    assert_eq!(projects(&saved), shared);
    assert_eq!(saved["starredProjects"], json!([b, c, e]));
    star(&member, g, true, 204).await;
    assert_eq!(
        member.snapshot().await["starredProjects"],
        json!([g, b, c, e])
    );
    for _ in 0..2 {
        star(&member, b, false, 204).await;
    }
    assert_eq!(member.snapshot().await["starredProjects"], json!([g, c, e]));
    assert_eq!(projects(&member.snapshot().await), shared);
    assert_eq!(projects(&other.snapshot().await), [foreign]);
    let settings = owner.check("GET", "maintenance", Value::Null, 200).await.1;
    assert_eq!(projects(&settings), [c, d, f, b, e, a, g]);
    owner
        .check("DELETE", &format!("projects/{c}"), Value::Null, 204)
        .await;
    assert_eq!(member.snapshot().await["starredProjects"], json!([g, e]));
    let count: i64 = sqlx::query_scalar("SELECT count(*) FROM project_stars WHERE project_id = $1")
        .bind(c)
        .fetch_one(&db)
        .await
        .unwrap();
    assert_eq!(count, 0);
}

#[sqlx::test]
#[ignore = "requires a disposable PostgreSQL instance"]
async fn module_order_is_project_scoped_and_does_not_move_tasks(db: PgPool) {
    let app = api(db);
    let (owner, member, other) = team(&app).await;
    let first = project(&owner, "ONE").await;
    let second = project(&owner, "TWO").await;
    let snapshot = owner.snapshot().await;
    let general = &snapshot["projects"][0]["modules"][0];
    let unrelated = id(&snapshot["projects"][1]["modules"][0]);
    let path = format!("projects/{first}/modules");
    let sort = format!("{path}/order");
    let login = owner
        .check("POST", &path, json!({"name":"Login Page"}), 200)
        .await
        .1;
    let body = json!({"ids":[id(&login),id(general)]});
    other.check("PUT", &sort, body.clone(), 404).await;
    access(&owner, first, false).await;
    member.check("PUT", &sort, body.clone(), 404).await;
    access(&owner, first, true).await;
    member
        .check("PUT", &sort, json!({"ids":[id(general),id(general)]}), 422)
        .await;
    member
        .check("PUT", &sort, json!({"ids":[unrelated,id(general)]}), 409)
        .await;
    member
        .check("PUT", &sort, json!({"ids":[id(general)]}), 409)
        .await;
    member.check("PUT", &sort, body.clone(), 204).await;
    let added = owner
        .check("POST", &path, json!({"name":"Profile"}), 200)
        .await
        .1;
    member.check("PUT", &sort, body, 409).await;

    let legacy = json!({"projectId":first,"title":"Check","description":"","tag":"",
                         "priority":"medium","status":"todo","checklist":[]});
    let task = owner.check("POST", "tasks", legacy, 200).await.1;
    assert_eq!(task["moduleId"], general["id"]);
    for user in [&owner, &member] {
        let result = user.snapshot().await;
        assert_eq!(projects(&result), [first, second]);
        assert_eq!(
            result["projects"][0]["modules"],
            json!([login, general, added])
        );
        assert_eq!(result["projects"][1], snapshot["projects"][1]);
        assert_eq!(result["tasks"][0], task);
    }
}
