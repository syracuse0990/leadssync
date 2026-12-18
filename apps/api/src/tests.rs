use std::{net::SocketAddr, sync::Arc};

use axum::{
    Router,
    body::{Body, to_bytes},
    extract::ConnectInfo,
    http::{Request, StatusCode, header},
};
use serde_json::{Value, json};
use sqlx::{PgPool, postgres::PgPoolOptions};
use tower::ServiceExt;
use uuid::Uuid;

use crate::{App, auth::AuthGuard, router};

const ORIGIN: &str = "https://app.example.org";

fn api(db: PgPool) -> Router {
    router(config(db))
}

fn config(db: PgPool) -> App {
    App {
        db,
        origin: Some(ORIGIN.parse().unwrap()),
        secure: true,
        guard: Arc::new(AuthGuard::default()),
        setup_hash: None,
        mail: Arc::new(crate::recovery::Mail::new(false)),
        ai: Arc::new(crate::design::Ai::default()),
    }
}

#[tokio::test]
async fn rejects_cross_origin_or_missing_header_before_database_access() {
    let app = api(PgPoolOptions::new()
        .connect_lazy("postgres://localhost")
        .unwrap());
    for (header, origin) in [("", ORIGIN), ("1", "https://elsewhere.example.org")] {
        let req = Request::post("/api/invites")
            .header("X-LeadsSync", header)
            .header("Origin", origin)
            .body(Body::empty())
            .unwrap();
        let res = app.clone().oneshot(req).await.unwrap();
        assert_eq!(res.status(), StatusCode::FORBIDDEN);
        assert_eq!(res.headers()[header::CACHE_CONTROL], "no-store");
    }
}

#[tokio::test]
async fn invalid_requests_have_json_errors() {
    let app = api(PgPoolOptions::new()
        .connect_lazy("postgres://localhost")
        .unwrap());
    let visitor = Client::new(&app);
    visitor.check("GET", "workspace", Value::Null, 401).await;
    visitor.check("POST", "register", json!({}), 422).await;
    let mut input = registration("user");
    input["password"] = json!("short");
    visitor.check("POST", "register", input, 422).await;
}

struct Client {
    router: Router,
    cookie: String,
}

impl Client {
    fn new(app: &Router) -> Self {
        Self {
            router: app.clone(),
            cookie: String::new(),
        }
    }

    async fn check(&self, method: &str, path: &str, data: Value, status: u16) -> (String, Value) {
        let addr: SocketAddr = "127.0.0.1:5000".parse().unwrap();
        let req = Request::builder()
            .uri(format!("/api/{path}"))
            .method(method)
            .extension(ConnectInfo(addr))
            .header("X-LeadsSync", "1")
            .header(header::ORIGIN, ORIGIN)
            .header(header::COOKIE, self.cookie.as_str())
            .header(header::CONTENT_TYPE, "application/json")
            .body(Body::from(data.to_string()))
            .unwrap();
        let res = self.router.clone().oneshot(req).await.unwrap();
        let cookie = res
            .headers()
            .get(header::SET_COOKIE)
            .map(|value| value.to_str().unwrap().to_owned())
            .unwrap_or_default();
        let actual = res.status().as_u16();
        let bytes = to_bytes(res.into_body(), 256 * 1024).await.unwrap();
        let body = if bytes.is_empty() {
            Value::Null
        } else {
            serde_json::from_slice(&bytes).unwrap()
        };
        assert_eq!(actual, status, "{method} {path} returned {body}");
        if status >= 400 {
            assert!(body["error"].is_string());
        }
        (cookie, body)
    }

    async fn sign_in(&mut self, path: &str, data: Value) {
        let (cookie, _) = self.check("POST", path, data, 204).await;
        assert!(cookie.starts_with("__Host-leadssync="));
        for flag in ["HttpOnly", "SameSite=Lax", "Secure", "Path=/"] {
            assert!(cookie.contains(flag));
        }
        self.cookie = cookie.split_once(';').unwrap().0.into();
    }

    async fn snapshot(&self) -> Value {
        self.check("GET", "workspace", Value::Null, 200).await.1
    }
}

fn registration(user: &str) -> Value {
    json!({
        "name": user, "email": format!("{user}@example.org"),
        "password": "example passphrase", "workspaceName": "Test"
    })
}

mod attachments;
mod attendance;
mod columns;
mod design;
mod dex;
mod dex_files;
mod maintenance;
mod modules;
mod ordering;
mod project_views;
mod saas;
mod shares;
mod task_modules;
mod team;

// Use a disposable PostgreSQL admin DATABASE_URL and cargo test -- --include-ignored.
// SQLx creates a database for each test and applies the embedded migrations.
#[sqlx::test]
#[ignore = "requires a disposable PostgreSQL instance"]
async fn authenticated_workflow_and_workspace_isolation(db: PgPool) {
    let app = api(db);
    let mut owner = Client::new(&app);
    let mut member = Client::new(&app);
    let mut outsider = Client::new(&app);

    owner.check("GET", "health", Value::Null, 200).await;
    owner.sign_in("register", registration("owner")).await;
    owner
        .check("PATCH", "workspace", json!({"name": "Design"}), 204)
        .await;
    let token = owner.check("POST", "invites", json!({}), 200).await.1["token"].clone();
    let mut join = registration("member");
    join["inviteToken"] = token;
    member.sign_in("register", join.clone()).await;
    join["email"] = json!("another@example.org");
    outsider.check("POST", "register", join, 422).await;
    outsider.sign_in("register", registration("other")).await;

    let data = member.snapshot().await;
    assert_eq!(data["workspace"]["name"], "Design");
    assert_eq!(data["user"]["role"], "member");
    assert_eq!(data["members"].as_array().unwrap().len(), 2);
    assert!(data["members"][0].get("email").is_none());
    member.check("POST", "invites", json!({}), 403).await;
    member
        .check("PATCH", "workspace", json!({"name": "Wrong"}), 403)
        .await;

    let mut project = json!({"name": "App", "key": "APP", "color": "#202020", "description": ""});
    let created = owner
        .check("POST", "projects", project.clone(), 200)
        .await
        .1;
    let path = format!("projects/{}", created["id"].as_str().unwrap());
    owner.check("POST", "projects", project.clone(), 409).await;
    project["name"] = json!("New name");
    member.check("PUT", &path, project.clone(), 200).await;
    member.check("DELETE", &path, Value::Null, 403).await;
    outsider.check("PUT", &path, project, 404).await;
    let mut task = json!({
        "projectId": created["id"], "title": "Draft", "description": "", "tag": "Web", "cover": "landscape",
        "priority": "medium", "status": "todo", "assigneeId": data["user"]["id"],
        "startDate": "2026-12-01", "dueDate": "2026-12-31",
        "checklist": [{"id": "first", "text": "Sketch", "done": false}]
    });
    outsider.check("POST", "tasks", task.clone(), 404).await;
    let mut invalid = task.clone();
    invalid["assigneeId"] = outsider.snapshot().await["user"]["id"].clone();
    member.check("POST", "tasks", invalid, 422).await;
    let mut invalid = task.clone();
    invalid["cover"] = json!("external-url");
    member.check("POST", "tasks", invalid, 422).await;
    let first = owner.check("POST", "tasks", task.clone(), 200).await.1;
    assert_eq!(first["cover"], "landscape");
    assert_eq!(first["number"], 1);
    assert_eq!(first["rank"], 1.0);
    let task_path = format!("tasks/{}", first["id"].as_str().unwrap());
    task["version"] = first["version"].clone();
    task["status"] = json!("progress");
    task["cover"] = json!("palette");
    task["rank"] = json!(3.25);
    let moved = member.check("PUT", &task_path, task.clone(), 200).await.1;
    assert_eq!(moved["version"], 2);
    assert_eq!(moved["rank"], 3.25);
    assert_eq!(moved["startDate"], "2026-12-01");
    owner.check("PUT", &task_path, task.clone(), 409).await;
    outsider.check("PUT", &task_path, task.clone(), 404).await;
    outsider.check("DELETE", &task_path, Value::Null, 404).await;
    let comment_path = format!("{task_path}/comments");
    let comment = json!({"text": "Reviewed"});
    outsider
        .check("POST", &comment_path, comment.clone(), 404)
        .await;
    owner.check("POST", &comment_path, comment, 200).await;
    let data = member.snapshot().await;
    assert_eq!(data["tasks"][0]["checklist"], task["checklist"]);
    assert_eq!(data["tasks"][0]["cover"], "palette");
    assert_eq!(data["comments"][0]["text"], "Reviewed");
    assert_eq!(data["activities"].as_array().unwrap().len(), 3);
    assert_eq!(outsider.snapshot().await["tasks"], json!([]));

    let mut edit = moved;
    for cover in [json!("pricing"), Value::Null] {
        edit["cover"] = cover.clone();
        edit = member.check("PUT", &task_path, edit, 200).await.1;
        assert_eq!(edit["cover"], cover);
        assert_eq!(
            member.snapshot().await["activities"][0]["text"],
            "updated cover"
        );
    }
    assert_eq!(edit["version"], 4);

    task.as_object_mut().unwrap().remove("rank");
    let second = member.check("POST", "tasks", task.clone(), 200).await.1;
    assert_eq!(second["number"], 2);
    assert!(second["rank"].as_f64().unwrap() > 3.25);
    member.check("DELETE", &task_path, Value::Null, 204).await;
    owner.check("DELETE", &path, Value::Null, 204).await;
    let data = member.snapshot().await;
    for key in ["projects", "tasks", "comments", "activities"] {
        assert_eq!(data[key], json!([]));
    }

    owner.check("POST", "logout", json!({}), 204).await;
    owner.check("GET", "workspace", Value::Null, 401).await;
    owner.sign_in("login", registration("owner")).await;
    assert_eq!(owner.snapshot().await["user"]["role"], "owner");
}

#[sqlx::test]
#[ignore = "requires a disposable PostgreSQL instance"]
async fn storage_limits_and_retention(db: PgPool) {
    let app = api(db.clone());
    let mut owner = Client::new(&app);
    owner.sign_in("register", registration("owner")).await;
    let ws = owner.snapshot().await;
    let workspace: Uuid = serde_json::from_value(ws["workspace"]["id"].clone()).unwrap();
    let author: Uuid = serde_json::from_value(ws["user"]["id"].clone()).unwrap();
    let input = json!({"name":"Design","key":"APP","color":"#001122","description":""});
    let project: Uuid = serde_json::from_value(
        owner.check("POST", "projects", input.clone(), 200).await.1["id"].clone(),
    )
    .unwrap();
    sqlx::query(
        "INSERT INTO projects (workspace_id, name, key, color, description)
         SELECT $1, 'Project', 'P' || n, '#123456', '' FROM generate_series(1,49) AS n",
    )
    .bind(workspace)
    .execute(&db)
    .await
    .unwrap();
    let mut other = input;
    other["key"] = json!("NEXT");
    let (_, error) = owner.check("POST", "projects", other, 409).await;
    assert!(error["error"].as_str().unwrap().contains("50-project"));

    let task = json!({"projectId":project, "title":"Draft", "status":"todo", "description":"",
        "tag":"", "priority":"low", "checklist":[]});
    let mut first = owner.check("POST", "tasks", task.clone(), 200).await.1;
    let id: Uuid = serde_json::from_value(first["id"].clone()).unwrap();
    sqlx::query(
        "INSERT INTO tasks (workspace_id, project_id, number, rank, title, status, description, tag, priority, checklist)
         SELECT $1, $2, 1000 + n, n, 'Draft', 'todo', '', '', 'low', '[]'::jsonb
         FROM generate_series(1,999) AS n",
    )
    .bind(workspace).bind(project).execute(&db).await.unwrap();
    let (_, error) = owner.check("POST", "tasks", task, 409).await;
    assert!(error["error"].as_str().unwrap().contains("1,000-task"));
    sqlx::query(
        "INSERT INTO activities (workspace_id, task_id, author_id, text)
         SELECT $1, $2, $3, 'event' FROM generate_series(1,4999)",
    )
    .bind(workspace)
    .bind(id)
    .bind(author)
    .execute(&db)
    .await
    .unwrap();
    first["status"] = json!("done");
    let saved = owner
        .check("PUT", &format!("tasks/{id}"), first, 200)
        .await
        .1;
    assert_eq!(saved["version"], 2);
    let events: i64 = sqlx::query_scalar("SELECT count(*) FROM activities")
        .fetch_one(&db)
        .await
        .unwrap();
    assert_eq!(events, 5000);

    let comment = json!({"text":"Ready"});
    let comments = format!("tasks/{id}/comments");
    sqlx::query("UPDATE tasks SET description = repeat('x', 9000)")
        .execute(&db)
        .await
        .unwrap();
    let (_, error) = owner.check("POST", &comments, comment.clone(), 409).await;
    assert!(error["error"].as_str().unwrap().contains("8 MiB"));
    sqlx::query("UPDATE tasks SET description = ''")
        .execute(&db)
        .await
        .unwrap();
    sqlx::query(
        "INSERT INTO comments (workspace_id, task_id, author_id, text)
         SELECT $1, $2, $3, 'comment' FROM generate_series(1,5000)",
    )
    .bind(workspace)
    .bind(id)
    .bind(author)
    .execute(&db)
    .await
    .unwrap();
    let (_, error) = owner.check("POST", &comments, comment, 409).await;
    assert!(error["error"].as_str().unwrap().contains("5,000-comment"));
    let count: i64 = sqlx::query_scalar("SELECT count(*) FROM comments")
        .fetch_one(&db)
        .await
        .unwrap();
    assert_eq!(count, 5000);

    sqlx::query(
        "INSERT INTO users (workspace_id, role, email, name, password_hash)
         SELECT $1, 'member', 'member' || n || '@example.org', 'Tester', 'fixture'
         FROM generate_series(1,24) n",
    )
    .bind(workspace)
    .execute(&db)
    .await
    .unwrap();
    owner.check("POST", "invites", json!({}), 409).await;
    sqlx::query(
        "WITH more AS (INSERT INTO workspaces (name) SELECT 'Other' FROM generate_series(1,99) RETURNING id)
         INSERT INTO users (workspace_id, role, email, name, password_hash)
         SELECT id, 'owner', id::text || '@example.org', 'Tester', 'fixture' FROM more",
    )
    .execute(&db).await.unwrap();
    let mut conn = db.begin().await.unwrap();
    let error = crate::limits::registration(&mut conn, None)
        .await
        .unwrap_err();
    assert!(error.1.contains("100-workspace"));
    let error = crate::limits::registration(&mut conn, Some(workspace))
        .await
        .unwrap_err();
    assert!(error.1.contains("25 members"));
    conn.rollback().await.unwrap();
}
