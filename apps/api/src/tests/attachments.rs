use super::*;
use crate::attachments::cleanup_one;
use axum::http::HeaderMap;

mod comments;
mod description_images;

async fn fixture(app: &Router) -> (Client, String, String) {
    fixture_named(app, "owner").await
}

async fn fixture_named(app: &Router, name: &str) -> (Client, String, String) {
    let mut owner = Client::new(app);
    owner.sign_in("register", registration(name)).await;
    let project = owner
        .check(
            "POST",
            "projects",
            json!({"name":"Tasks","key":"TS","color":"#101010","description":""}),
            200,
        )
        .await
        .1;
    let task = owner
        .check(
            "POST",
            "tasks",
            json!({
                "projectId":project["id"], "title":"Brief", "description":"", "tag":"",
                "priority":"medium", "status":"todo", "checklist":[],
            }),
            200,
        )
        .await
        .1;
    assert_eq!(task["attachments"], json!([]));
    assert_eq!(task["descriptionImages"], json!([]));
    (
        owner,
        project["id"].as_str().unwrap().to_owned(),
        task["id"].as_str().unwrap().to_owned(),
    )
}

async fn upload(
    client: &Client,
    task: &str,
    name: &str,
    kind: &str,
    data: impl Into<Body>,
    status: u16,
) -> Value {
    let req = Request::post(format!("/api/tasks/{task}/attachments?name={name}"))
        .header("X-LeadsSync", "1")
        .header(header::ORIGIN, ORIGIN)
        .header(header::COOKIE, &client.cookie)
        .header(header::CONTENT_TYPE, kind)
        .body(data.into())
        .unwrap();
    let res = client.router.clone().oneshot(req).await.unwrap();
    let actual = res.status().as_u16();
    let data = to_bytes(res.into_body(), 4096).await.unwrap();
    let result = serde_json::from_slice(&data).unwrap();
    assert_eq!(actual, status, "{result}");
    result
}

async fn download(
    client: &Client,
    id: &str,
    range: Option<&str>,
    status: u16,
) -> (HeaderMap, Vec<u8>) {
    let mut req =
        Request::get(format!("/api/attachments/{id}")).header(header::COOKIE, &client.cookie);
    if let Some(range) = range {
        req = req.header(header::RANGE, range);
    }
    let res = client
        .router
        .clone()
        .oneshot(req.body(Body::empty()).unwrap())
        .await
        .unwrap();
    assert_eq!(res.status().as_u16(), status);
    let (parts, body) = res.into_parts();
    (
        parts.headers,
        to_bytes(body, 1024 * 1024).await.unwrap().to_vec(),
    )
}

#[tokio::test]
async fn a_large_upload_without_a_session_returns_the_sign_in_error() {
    let app = api(PgPoolOptions::new()
        .connect_lazy("postgres://localhost")
        .unwrap());
    let error = upload(
        &Client::new(&app),
        &Uuid::new_v4().to_string(),
        "sample.mp4",
        "video/mp4",
        vec![0; 393216],
        401,
    )
    .await;
    assert_eq!(error["error"], "Please sign in.");
}

#[sqlx::test]
#[ignore = "requires a disposable PostgreSQL instance"]
async fn files_follow_project_visibility_and_cascade_cleanup(db: PgPool) {
    let app = api(db.clone());
    let (owner, project, task) = fixture(&app).await;
    let mut member = Client::new(&app);
    let mut join = registration("member");
    join["inviteToken"] = owner.check("POST", "invites", json!({}), 200).await.1["token"].clone();
    member.sign_in("register", join).await;
    let mut other = Client::new(&app);
    other.sign_in("register", registration("other")).await;
    let bytes = b"\x89PNG\r\n\x1a\nsample";
    let file = upload(
        &member,
        &task,
        "caf%C3%A9%20%231.png",
        "image/png",
        &bytes[..],
        200,
    )
    .await;
    let id = file["id"].as_str().unwrap();
    assert_eq!(
        file,
        json!({"id":id,"name":"café #1.png","mimeType":"image/png","size":bytes.len()})
    );
    let snapshot = owner.snapshot().await;
    assert_eq!(snapshot["tasks"][0]["attachments"], json!([file]));
    let updated = owner
        .check(
            "PUT",
            &format!("tasks/{task}"),
            snapshot["tasks"][0].clone(),
            200,
        )
        .await
        .1;
    assert_eq!(updated["attachments"], json!([file]));
    let (headers, data) = download(&owner, id, None, 200).await;
    assert_eq!(data, bytes);
    assert_eq!(headers[header::CONTENT_TYPE], "image/png");
    assert_eq!(headers[header::CACHE_CONTROL], "no-store");
    assert_eq!(headers[header::X_CONTENT_TYPE_OPTIONS], "nosniff");
    let disposition = headers[header::CONTENT_DISPOSITION].to_str().unwrap();
    assert!(
        disposition.starts_with("inline;") && disposition.contains("UTF-8''caf%C3%A9%20%231.png")
    );
    let (headers, _) = download(&member, &format!("{id}?download=true"), None, 200).await;
    assert!(
        headers[header::CONTENT_DISPOSITION]
            .to_str()
            .unwrap()
            .starts_with("attachment;")
    );
    let (headers, range) = download(&owner, id, Some("bytes=1-3"), 206).await;
    assert_eq!(headers[header::CONTENT_RANGE], "bytes 1-3/14");
    assert_eq!(range, b"PNG");
    assert_eq!(
        download(&owner, id, Some("bytes=-6"), 206).await.1,
        b"sample"
    );
    let (headers, _) = download(&owner, id, Some("bytes=14-"), 416).await;
    assert_eq!(headers[header::CONTENT_RANGE], "bytes */14");

    sqlx::query("UPDATE projects SET visible_to_all = false")
        .execute(&db)
        .await
        .unwrap();
    download(&Client::new(&app), id, None, 401).await;
    for unauthorized in [&member, &other] {
        assert_eq!(unauthorized.snapshot().await["tasks"], json!([]));
        upload(unauthorized, &task, "draft.txt", "text/plain", "data", 404).await;
        download(unauthorized, id, None, 404).await;
        unauthorized
            .check("DELETE", &format!("attachments/{id}"), Value::Null, 404)
            .await;
    }
    assert!(!cleanup_one(&db).await.unwrap());
    owner
        .check("DELETE", &format!("projects/{project}"), Value::Null, 204)
        .await;
    download(&owner, id, None, 404).await;
    assert!(cleanup_one(&db).await.unwrap());
    assert!(!cleanup_one(&db).await.unwrap());
}

#[sqlx::test]
#[ignore = "requires a disposable PostgreSQL instance"]
async fn validation_quota_download_only_and_explicit_deletion(db: PgPool) {
    let app = api(db.clone());
    let (owner, _, task) = fixture(&app).await;
    for name in ["", "..%2Fx", "a%5Cb", "evil%0D%0Aheader", "abc%E2%80%AEtxt"] {
        upload(&owner, &task, name, "text/plain", "x", 422).await;
    }
    upload(&owner, &task, "empty.txt", "text/plain", "", 422).await;
    upload(
        &owner,
        &task,
        "large",
        "application/octet-stream",
        vec![0; 25 * 1024 * 1024 + 1],
        413,
    )
    .await;
    let file = upload(
        &owner,
        &task,
        "fake.png",
        "image/png",
        "<script>alert(1)</script>",
        200,
    )
    .await;
    assert_eq!(file["mimeType"], "application/octet-stream");
    let id = file["id"].as_str().unwrap();
    let (headers, _) = download(&owner, id, None, 200).await;
    assert!(
        headers[header::CONTENT_DISPOSITION]
            .to_str()
            .unwrap()
            .starts_with("attachment;")
    );
    owner
        .check("DELETE", &format!("attachments/{id}"), Value::Null, 204)
        .await;
    download(&owner, id, None, 404).await;
    assert!(cleanup_one(&db).await.unwrap());
    assert_eq!(owner.snapshot().await["tasks"][0]["attachments"], json!([]));
    // Pending cleanup still counts against the workspace quota, even after a restart.
    sqlx::query(
        "INSERT INTO attachment_cleanup(id, workspace_id, size)
         SELECT gen_random_uuid(), workspace_id, 16777216 FROM tasks CROSS JOIN generate_series(1, 32)",
    ).execute(&db).await.unwrap();
    upload(&owner, &task, "quota", "text/plain", "x", 409).await;
    for _ in 0..32 {
        assert!(cleanup_one(&db).await.unwrap());
    }
    upload(
        &owner,
        &task,
        "big",
        "application/octet-stream",
        vec![1; 300 * 1024],
        200,
    )
    .await;
    for _ in 1..12 {
        upload(&owner, &task, "note.txt", "text/plain", "x", 200).await;
    }
    upload(&owner, &task, "one-too-many", "text/plain", "x", 409).await;
    owner
        .check("DELETE", &format!("tasks/{task}"), Value::Null, 204)
        .await;
    for _ in 0..12 {
        assert!(cleanup_one(&db).await.unwrap());
    }
    assert!(!cleanup_one(&db).await.unwrap());
}
