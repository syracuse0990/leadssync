use super::*;
use crate::recovery::Mail;

type Image<'a> = (&'a str, &'a str, &'a [u8]);
const PNG: Image<'static> = ("first.png", "image/png", b"\x89PNG\r\n\x1a\nsample");
const GIF: Image<'static> = ("second.gif", "image/gif", b"GIF89asample");

async fn post(
    client: &Client,
    task: &str,
    text: Option<&str>,
    images: &[Image<'_>],
    status: u16,
) -> Value {
    let mut form = Vec::new();
    if let Some(text) = text {
        form.extend_from_slice(
            format!("--example\r\nContent-Disposition: form-data; name=\"text\"\r\n\r\n{text}\r\n")
                .as_bytes(),
        );
    }
    for (name, kind, data) in images {
        form.extend_from_slice(format!("--example\r\nContent-Disposition: form-data; name=\"images\"; filename=\"{name}\"\r\nContent-Type: {kind}\r\n\r\n").as_bytes());
        form.extend_from_slice(data);
        form.extend_from_slice(b"\r\n");
    }
    form.extend_from_slice(b"--example--\r\n");
    let req = Request::post(format!("/api/tasks/{task}/comment-images"))
        .header("X-LeadsSync", "1")
        .header(header::ORIGIN, ORIGIN)
        .header(header::COOKIE, &client.cookie)
        .header(
            header::CONTENT_TYPE,
            "multipart/form-data; boundary=example",
        )
        .body(Body::from(form))
        .unwrap();
    let response = client.router.clone().oneshot(req).await.unwrap();
    let actual = response.status().as_u16();
    let body = to_bytes(response.into_body(), 64 * 1024).await.unwrap();
    let result: Value = serde_json::from_slice(&body).unwrap();
    assert_eq!(actual, status, "{result}");
    result
}

#[sqlx::test]
#[ignore = "requires a disposable PostgreSQL instance"]
async fn ordered_comment_images_stay_separate_and_follow_task_access(db: PgPool) {
    let app = api(db.clone());
    let (owner, project, task) = fixture(&app).await;
    let mut member = Client::new(&app);
    let mut invite = registration("member");
    invite["inviteToken"] = owner.check("POST", "invites", json!({}), 200).await.1["token"].clone();
    member.sign_in("register", invite).await;
    let (outsider, _, _) = fixture_named(&app, "foreign").await;
    let comments = format!("tasks/{task}/comments");
    owner
        .check("POST", &comments, json!({"text":" "}), 422)
        .await;
    let plain = owner
        .check("POST", &comments, json!({"text":"Plain"}), 200)
        .await
        .1;
    assert_eq!(plain["attachments"], json!([]));
    let posted = post(&member, &task, Some("  Before\nAfter  "), &[GIF, PNG], 200).await;
    assert_eq!(posted["text"], "Before\nAfter");
    assert_eq!(posted["taskId"], task);
    assert_eq!(posted["authorId"], member.snapshot().await["user"]["id"]);
    assert_eq!(posted["attachments"][0]["name"], GIF.0);
    assert_eq!(posted["attachments"][1]["name"], PNG.0);
    let file = &posted["attachments"][1];
    assert_eq!(file["mimeType"], "image/png");
    assert_eq!(file["size"], PNG.2.len());
    let id = file["id"].as_str().unwrap();
    let snapshot = owner.snapshot().await;
    let list = snapshot["comments"].as_array().unwrap();
    assert!(list.contains(&posted) && list.contains(&plain));
    assert_eq!(snapshot["tasks"][0]["attachments"], json!([]));
    assert_eq!(download(&owner, id, None, 200).await.1, PNG.2);
    owner
        .check("DELETE", &format!("attachments/{id}"), Value::Null, 404)
        .await;
    let mut edited = snapshot["tasks"][0].clone();
    edited["descriptionImages"] = json!([{"attachmentId":id,"offset":0}]);
    owner
        .check("PUT", &format!("tasks/{task}"), edited, 422)
        .await;

    // Normal files use a separate per-task allowance in both directions.
    for _ in 0..12 {
        upload(&owner, &task, "note.txt", "text/plain", "sample", 200).await;
    }
    let only_images = post(&owner, &task, None, &[PNG; 6], 200).await;
    assert_eq!(only_images["text"], "");
    assert_eq!(only_images["attachments"].as_array().unwrap().len(), 6);
    assert_eq!(
        owner.snapshot().await["tasks"][0]["attachments"]
            .as_array()
            .unwrap()
            .len(),
        12
    );
    owner
        .check(
            "PUT",
            &format!("projects/{project}/access"),
            json!({"visibleToAll":false,"memberIds":[]}),
            204,
        )
        .await;
    for other in [&member, &outsider] {
        assert_eq!(other.snapshot().await["comments"], json!([]));
        post(other, &task, None, &[PNG], 404).await;
        download(other, id, None, 404).await;
    }
    owner
        .check("DELETE", &format!("tasks/{task}"), Value::Null, 204)
        .await;
    download(&owner, id, None, 404).await;
    for _ in 0..20 {
        assert!(cleanup_one(&db).await.unwrap());
    }
    assert!(!cleanup_one(&db).await.unwrap());
}

#[sqlx::test]
#[ignore = "requires a disposable PostgreSQL instance"]
async fn image_comments_require_verification_and_validate_the_entire_form(db: PgPool) {
    let mut settings = config(db.clone());
    let (sink, mut messages) = tokio::sync::mpsc::unbounded_channel();
    let mut mail = Mail::new(true);
    mail.sink = Some(sink);
    settings.mail = Arc::new(mail);
    let app = router(settings);
    let (owner, _, task) = fixture(&app).await;
    post(&Client::new(&app), &task, None, &[PNG], 401).await;
    post(&owner, &task, None, &[PNG], 403).await;
    let (_, _, token) = super::super::saas::next_message(&mut messages).await;
    owner
        .check("POST", "verify-email", json!({"token":token}), 204)
        .await;
    post(&owner, &task, Some("No files"), &[], 422).await;
    post(&owner, &task, None, &[PNG; 7], 422).await;
    post(&owner, &task, Some(&"x".repeat(4001)), &[PNG], 422).await;
    post(&owner, &task, Some("bad\0text"), &[PNG], 422).await;
    for invalid in [
        ("../test.png", "image/png", PNG.2),
        ("fake.png", "image/png", b"not an image"),
        ("script.svg", "image/svg+xml", b"<svg/>"),
        ("sample.mp3", "audio/mpeg", b"ID3audio"),
        ("mismatch.jpg", "image/jpeg", PNG.2),
        ("empty.png", "image/png", b""),
    ] {
        post(&owner, &task, None, &[PNG, invalid], 422).await;
    }
    let mut huge = vec![0; 25 * 1024 * 1024];
    huge[..PNG.2.len()].copy_from_slice(PNG.2);
    post(&owner, &task, None, &[(PNG.0, PNG.1, &huge), GIF], 413).await;
    assert_eq!(owner.snapshot().await["comments"], json!([]));
    let reservations: i64 = sqlx::query_scalar("SELECT count(*) FROM attachment_cleanup")
        .fetch_one(&db)
        .await
        .unwrap();
    assert_eq!(reservations, 0);
    let images: [Image<'_>; 5] = [
        PNG,
        GIF,
        ("a.jpg", "image/jpeg", b"\xff\xd8\xffsample"),
        ("b.webp", "image/webp", b"RIFFxxxxWEBP"),
        ("c.avif", "image/avif", b"xxxxftypavif"),
    ];
    let comment = post(&owner, &task, Some(&"x".repeat(4000)), &images, 200).await;
    assert_eq!(comment["attachments"].as_array().unwrap().len(), 5);
}

#[sqlx::test]
#[ignore = "requires a disposable PostgreSQL instance"]
async fn quota_errors_leave_no_partial_comment_and_all_uploaded_images_queued(db: PgPool) {
    let app = api(db.clone());
    let (owner, _, task) = fixture(&app).await;
    sqlx::query(
        "INSERT INTO attachment_cleanup (id,workspace_id,size)
         SELECT gen_random_uuid(),workspace_id,16777216 FROM tasks CROSS JOIN generate_series(1,32)",
    ).execute(&db).await.unwrap();
    post(&owner, &task, None, &[PNG, GIF], 409).await;
    assert_eq!(owner.snapshot().await["comments"], json!([]));
    for _ in 0..32 {
        assert!(cleanup_one(&db).await.unwrap());
    }
    sqlx::query(
        "INSERT INTO comments (workspace_id,task_id,author_id,text)
         SELECT workspace_id,id,created_by,'test' FROM tasks CROSS JOIN generate_series(1,5000)",
    )
    .execute(&db)
    .await
    .unwrap();
    post(&owner, &task, None, &[PNG, GIF], 409).await;
    let counts: (i64, i64, i64) = sqlx::query_as(
        "SELECT (SELECT count(*) FROM comments), (SELECT count(*) FROM task_attachments),
                (SELECT count(*) FROM attachment_cleanup)",
    )
    .fetch_one(&db)
    .await
    .unwrap();
    assert_eq!(counts, (5000, 0, 2));
    sqlx::query("UPDATE attachment_cleanup SET available_at=now()")
        .execute(&db)
        .await
        .unwrap();
    assert!(cleanup_one(&db).await.unwrap());
    assert!(cleanup_one(&db).await.unwrap());
    assert!(!cleanup_one(&db).await.unwrap());
}
