use super::*;
use crate::{auth, recovery::Mail};
use axum::http::HeaderMap;

async fn fixture(app: &Router) -> (Client, Value) {
    let mut owner = Client::new(app);
    owner.sign_in("register", registration("Ada")).await;
    let project = owner.check("POST", "projects", json!({
        "name":"Website", "key":"WEB", "color":"#101010", "description":"Private project notes"
    }), 200).await.1;
    let user = owner.snapshot().await["user"]["id"].clone();
    let task = owner.check("POST", "tasks", json!({
        "projectId":project["id"], "title":"Homepage", "description":"Public notes",
        "tag":"Design", "priority":"medium", "status":"todo", "assigneeId":user,
        "dueDate":"2026-12-30", "checklist":[{"id":"private-id", "text":"Draft", "done":true}]
    }), 200).await.1;
    (owner, task)
}

fn options(hours: i32, files: bool, comments: bool) -> Value {
    json!({"durationHours":hours, "includeAttachments":files, "includeComments":comments})
}

async fn share(client: &Client, manage: &str, files: bool, comments: bool) -> String {
    let created = client
        .check("POST", manage, options(1, files, comments), 200)
        .await
        .1;
    assert_eq!(created["views"], 0);
    assert_eq!(created["includeAttachments"], files);
    assert_eq!(created["includeComments"], comments);
    chrono::DateTime::parse_from_rfc3339(created["expiresAt"].as_str().unwrap()).unwrap();
    let token = created["token"].as_str().unwrap();
    assert_eq!(token.len(), 64);
    assert!(token.bytes().all(|byte| byte.is_ascii_hexdigit()));
    format!("shared/{token}")
}

async fn anonymous(app: &Router, method: &str, path: &str, status: u16) -> (HeaderMap, Vec<u8>) {
    let req = Request::builder()
        .uri(format!("/api/{path}"))
        .method(method)
        .body(Body::empty())
        .unwrap();
    let res = app.clone().oneshot(req).await.unwrap();
    assert_eq!(res.status().as_u16(), status);
    assert_eq!(res.headers()[header::CACHE_CONTROL], "no-store");
    assert_eq!(res.headers()[header::REFERRER_POLICY], "no-referrer");
    let (parts, body) = res.into_parts();
    (
        parts.headers,
        to_bytes(body, 128 * 1024).await.unwrap().to_vec(),
    )
}

#[tokio::test]
async fn malformed_tokens_are_rejected_before_database_access() {
    let app = api(PgPoolOptions::new()
        .connect_lazy("postgres://localhost")
        .unwrap());
    for token in ["abc".to_string(), "g".repeat(64), "1".repeat(65)] {
        let path = format!("shared/{token}");
        anonymous(&app, "HEAD", &path, 404).await;
        anonymous(&app, "GET", &path, 404).await;
        anonymous(
            &app,
            "GET",
            &format!("{path}/attachments/{}", Uuid::new_v4()),
            404,
        )
        .await;
    }
}

#[sqlx::test]
#[ignore = "requires a disposable PostgreSQL instance"]
async fn links_are_live_read_only_rotatable_and_never_retrievable(db: PgPool) {
    let app = api(db.clone());
    let (owner, mut task) = fixture(&app).await;
    let path = format!("tasks/{}", task["id"].as_str().unwrap());
    let manage = format!("{path}/share");
    let visitor = Client::new(&app);
    visitor
        .check("POST", &manage, options(24, false, false), 401)
        .await;
    assert!(
        owner
            .check("GET", &manage, Value::Null, 200)
            .await
            .1
            .is_null()
    );
    for invalid in [
        options(0, false, false),
        options(8761, false, false),
        json!({"durationHours":24}),
    ] {
        owner.check("POST", &manage, invalid, 422).await;
    }
    let url = share(&owner, &manage, false, false).await;
    let digest: Vec<u8> = sqlx::query_scalar("SELECT token_hash FROM task_shares")
        .fetch_one(&db)
        .await
        .unwrap();
    assert_eq!(digest, auth::digest(url.strip_prefix("shared/").unwrap()));
    assert!(anonymous(&app, "HEAD", &url, 200).await.1.is_empty());
    let metadata = owner.check("GET", &manage, Value::Null, 200).await.1;
    assert_eq!(
        metadata,
        json!({"expiresAt":metadata["expiresAt"], "includeAttachments":false,
        "includeComments":false, "views":0})
    );
    let public = visitor.check("GET", &url, Value::Null, 200).await.1;
    assert_eq!(
        public,
        json!({
            "title":"Homepage", "taskKey":"WEB-1", "projectName":"Website",
            "status":{"name":"To do","color":"#8991a3","isClosed":false},
            "priority":"medium", "tag":"Design", "startDate":null, "dueDate":"2026-12-30",
            "assignee":"Ada", "createdBy":"Ada", "description":"Public notes", "descriptionImages":[],
            "attachments":[], "checklist":[{"text":"Draft","done":true}], "comments":[],
            "includeAttachments":false, "includeComments":false, "expiresAt":metadata["expiresAt"],
            "sharedBy":"Ada","views":1
        })
    );
    visitor.check("DELETE", &url, Value::Null, 405).await;
    task["title"] = json!("New homepage");
    owner.check("PUT", &path, task, 200).await;
    let (first, second) = tokio::join!(
        visitor.check("GET", &url, Value::Null, 200),
        visitor.check("GET", &url, Value::Null, 200)
    );
    assert_eq!(first.1["title"], "New homepage");
    assert_ne!(first.1["views"], second.1["views"]);
    assert_eq!(
        owner.check("GET", &manage, Value::Null, 200).await.1["views"],
        3
    );
    let next = share(&owner, &manage, true, true).await;
    assert_ne!(url, next);
    anonymous(&app, "GET", &url, 404).await;
    sqlx::query("UPDATE task_shares SET expires_at = now() - interval '1 second'")
        .execute(&db)
        .await
        .unwrap();
    anonymous(&app, "HEAD", &next, 404).await;
    anonymous(&app, "GET", &next, 404).await;
    assert!(
        owner
            .check("GET", &manage, Value::Null, 200)
            .await
            .1
            .is_null()
    );
    owner
        .check("POST", &manage, options(8760, false, false), 200)
        .await;
    owner.check("DELETE", &manage, Value::Null, 204).await;
    assert!(
        owner
            .check("GET", &manage, Value::Null, 200)
            .await
            .1
            .is_null()
    );
}

const PNG: &[u8] = b"\x89PNG\r\n\x1a\nsample";

async fn attach(owner: &Client, task_path: &str) -> Value {
    let req = Request::post(format!("/api/{task_path}/attachments?name=design.png"))
        .header("X-LeadsSync", "1")
        .header(header::COOKIE, &owner.cookie)
        .header(header::CONTENT_TYPE, "image/png")
        .body(Body::from(PNG))
        .unwrap();
    let res = owner.router.clone().oneshot(req).await.unwrap();
    assert_eq!(res.status(), StatusCode::OK);
    serde_json::from_slice(&to_bytes(res.into_body(), 4096).await.unwrap()).unwrap()
}

async fn image_comment(owner: &Client, path: &str) -> Value {
    let data = [
        &b"--sample\r\nContent-Disposition: form-data; name=\"images\"; filename=\"review.png\"\r\nContent-Type: image/png\r\n\r\n"[..],
        PNG, b"\r\n--sample--\r\n",
    ].concat();
    let req = Request::post(format!("/api/{path}/comment-images"))
        .header("X-LeadsSync", "1")
        .header(header::COOKIE, &owner.cookie)
        .header(header::CONTENT_TYPE, "multipart/form-data; boundary=sample")
        .body(Body::from(data))
        .unwrap();
    let res = owner.router.clone().oneshot(req).await.unwrap();
    assert_eq!(res.status(), StatusCode::OK);
    serde_json::from_slice(&to_bytes(res.into_body(), 4096).await.unwrap()).unwrap()
}

#[sqlx::test]
#[ignore = "requires a disposable PostgreSQL instance"]
async fn flags_control_both_the_projection_and_each_file_download(db: PgPool) {
    let app = api(db.clone());
    let (owner, mut task) = fixture(&app).await;
    let path = format!("tasks/{}", task["id"].as_str().unwrap());
    let manage = format!("{path}/share");
    let other = owner.check("POST", "tasks", task.clone(), 200).await.1;
    let unrelated = attach(&owner, &format!("tasks/{}", other["id"].as_str().unwrap())).await;
    let image = attach(&owner, &path).await;
    let adjacent = attach(&owner, &path).await;
    task["description"] = json!("Before📝After");
    task["descriptionImages"] = json!([{
        "attachmentId":image["id"], "offset":8, "concern":"Text", "expectedOutput":"Larger font"
    }, {
        "attachmentId":adjacent["id"], "offset":8, "concern":"Color", "expectedOutput":"Blue"
    }]);
    owner.check("PUT", &path, task.clone(), 200).await;
    let text = owner
        .check(
            "POST",
            &format!("{path}/comments"),
            json!({"text":"Feedback"}),
            200,
        )
        .await
        .1;
    let review = image_comment(&owner, &path).await;
    let comment_image = &review["attachments"][0];
    for (files, comments) in [(false, false), (true, false), (false, true), (true, true)] {
        let url = share(&owner, &manage, files, comments).await;
        let (_, bytes) = anonymous(&app, "GET", &url, 200).await;
        let public: Value = serde_json::from_slice(&bytes).unwrap();
        let mut expected = Vec::new();
        if comments {
            expected.push(json!({"author":"Ada","text":"Feedback","createdAt":text["createdAt"],"attachments":[]}));
            if files {
                expected.push(json!({"author":"Ada","text":"","createdAt":review["createdAt"],"attachments":[comment_image]}));
            }
        }
        assert_eq!(public["comments"], json!(expected));
        assert_eq!(
            public["descriptionImages"],
            if files {
                task["descriptionImages"].clone()
            } else {
                json!([])
            }
        );
        assert_eq!(
            public["description"],
            if files {
                "Before📝After"
            } else {
                "Before📝\nAfter"
            }
        );
        assert_eq!(
            public["attachments"],
            if files {
                json!([image, adjacent])
            } else {
                json!([])
            }
        );
        for (item, allowed) in [
            (&image, files),
            (comment_image, files && comments),
            (&unrelated, false),
        ] {
            let file = format!("{url}/attachments/{}", item["id"].as_str().unwrap());
            let (headers, data) = anonymous(
                &app,
                "GET",
                &format!("{file}?download=true"),
                if allowed { 200 } else { 404 },
            )
            .await;
            if allowed {
                assert_eq!(data, PNG);
                assert!(
                    headers[header::CONTENT_DISPOSITION]
                        .to_str()
                        .unwrap()
                        .starts_with("attachment;")
                );
            }
        }
        assert_eq!(
            owner.check("GET", &manage, Value::Null, 200).await.1["views"],
            1
        );
        let file = format!("{url}/attachments/{}", image["id"].as_str().unwrap());
        owner.check("DELETE", &manage, Value::Null, 204).await;
        anonymous(&app, "GET", &file, 404).await;
        anonymous(&app, "GET", &url, 404).await;
    }
    let url = share(&owner, &manage, true, true).await;
    sqlx::query("UPDATE task_shares SET expires_at=now()")
        .execute(&db)
        .await
        .unwrap();
    anonymous(
        &app,
        "GET",
        &format!(
            "{url}/attachments/{}",
            comment_image["id"].as_str().unwrap()
        ),
        404,
    )
    .await;
}

#[sqlx::test]
#[ignore = "requires a disposable PostgreSQL instance"]
async fn all_public_reads_recheck_verification_suspension_and_project_access(db: PgPool) {
    let app = api(db.clone());
    let (owner, mut task) = fixture(&app).await;
    let mut member = Client::new(&app);
    let mut join = registration("Lee");
    join["inviteToken"] = owner.check("POST", "invites", json!({}), 200).await.1["token"].clone();
    member.sign_in("register", join).await;
    let mut outsider = Client::new(&app);
    outsider.sign_in("register", registration("outsider")).await;
    let path = format!("tasks/{}", task["id"].as_str().unwrap());
    let manage = format!("{path}/share");
    let image = attach(&owner, &path).await;
    let url = share(&member, &manage, true, false).await;
    let file = format!("{url}/attachments/{}", image["id"].as_str().unwrap());
    let mut strict = config(db.clone());
    strict.mail = Arc::new(Mail::new(true));
    let strict = router(strict);
    let unverified = Client {
        router: strict.clone(),
        cookie: member.cookie.clone(),
    };
    for method in ["GET", "POST", "DELETE"] {
        outsider
            .check(method, &manage, options(24, true, true), 404)
            .await;
        unverified
            .check(method, &manage, options(24, true, true), 403)
            .await;
    }
    anonymous(&strict, "GET", &url, 404).await;
    anonymous(&strict, "GET", &file, 404).await;
    sqlx::query("UPDATE users SET verified=true")
        .execute(&db)
        .await
        .unwrap();
    assert_eq!(anonymous(&strict, "GET", &file, 200).await.1, PNG);
    for (restrict, restore) in [
        (
            "UPDATE users SET suspended=true WHERE role='member'",
            "UPDATE users SET suspended=false",
        ),
        (
            "UPDATE workspaces SET suspended=true",
            "UPDATE workspaces SET suspended=false",
        ),
        (
            "UPDATE projects SET visible_to_all=false",
            "UPDATE projects SET visible_to_all=true",
        ),
    ] {
        sqlx::query(restrict).execute(&db).await.unwrap();
        anonymous(&strict, "HEAD", &url, 404).await;
        anonymous(&strict, "GET", &url, 404).await;
        anonymous(&strict, "GET", &file, 404).await;
        sqlx::query(restore).execute(&db).await.unwrap();
        anonymous(&strict, "HEAD", &url, 200).await;
    }
    sqlx::query("UPDATE projects SET visible_to_all=false")
        .execute(&db)
        .await
        .unwrap();
    member
        .check("POST", &manage, options(1, true, true), 404)
        .await;
    assert!(
        owner
            .check("GET", &manage, Value::Null, 200)
            .await
            .1
            .is_null()
    );
    sqlx::query(
        "INSERT INTO project_members (workspace_id, project_id, user_id)
         SELECT p.workspace_id, p.id, u.id FROM projects p
         JOIN users u ON u.workspace_id=p.workspace_id WHERE u.role='member'",
    )
    .execute(&db)
    .await
    .unwrap();
    anonymous(&strict, "HEAD", &url, 200).await;
    let project = owner
        .check(
            "POST",
            "projects",
            json!({
                "name":"Other", "key":"NEW", "color":"#303030", "description":""
            }),
            200,
        )
        .await
        .1;
    let original = task["projectId"].clone();
    for destination in [project["id"].clone(), original] {
        task["projectId"] = destination;
        task = owner.check("PUT", &path, task, 200).await.1;
        anonymous(&app, "GET", &url, 404).await;
        anonymous(&app, "GET", &file, 404).await;
    }
}
