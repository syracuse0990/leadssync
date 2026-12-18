use super::*;

async fn png(client: &Client, task: &str) -> Value {
    upload(
        client,
        task,
        "paste.png",
        "image/png",
        &b"\x89PNG\r\n\x1a\nimage"[..],
        200,
    )
    .await["id"]
        .clone()
}

fn at(id: &Value, offset: usize) -> Value {
    json!({"attachmentId":id,"offset":offset,"concern":"","expectedOutput":""})
}

#[sqlx::test]
#[ignore = "requires a disposable PostgreSQL instance"]
async fn layout_requires_this_tasks_images_and_utf16_boundaries(db: PgPool) {
    let app = api(db);
    let (owner, _, task) = fixture(&app).await;
    let first = png(&owner, &task).await;
    let second = png(&owner, &task).await;
    let fake = upload(&owner, &task, "file.png", "image/png", "not a PNG", 200).await;
    let audio = upload(&owner, &task, "audio.mp3", "audio/mpeg", "ID3audio", 200).await;
    let (other, _, foreign_task) = fixture_named(&app, "other").await;
    let foreign = png(&other, &foreign_task).await;
    let mut data = owner.snapshot().await["tasks"][0].clone();
    data["description"] = json!("A🙂B");
    data["descriptionImages"] = json!([at(&first, 1)]);
    owner.check("POST", "tasks", data.clone(), 422).await;
    data["descriptionImages"] = json!([]);
    let sibling = owner.check("POST", "tasks", data.clone(), 200).await.1;
    let unrelated = png(&owner, sibling["id"].as_str().unwrap()).await;
    let path = format!("tasks/{task}");
    for invalid in [
        json!([at(&first, 2)]), // Between the two UTF-16 units of the emoji.
        json!([at(&first, 5)]),
        json!([at(&first, 3), at(&second, 1)]),
        json!([at(&first, 0), at(&first, 4)]),
        json!([at(&unrelated, 0)]),
        json!([at(&foreign, 0)]),
        json!([at(&fake["id"], 0)]),
        json!([at(&audio["id"], 0)]),
        json!([{"attachmentId":first,"offset":-1}]),
        json!([{"attachmentId":first,"offset":0.5}]),
        json!(vec![at(&first, 0); 13]),
    ] {
        data["descriptionImages"] = invalid;
        owner.check("PUT", &path, data.clone(), 422).await;
    }
    data["descriptionImages"] = json!([at(&first, 3), at(&second, 4)]);
    let mut updated = owner.check("PUT", &path, data.clone(), 200).await.1;
    assert_eq!(updated["version"], 2);
    assert_eq!(updated["description"], "A🙂B");
    assert_eq!(updated["descriptionImages"], data["descriptionImages"]);

    // Older clients can change unrelated fields without losing the layout.
    updated.as_object_mut().unwrap().remove("descriptionImages");
    updated["priority"] = json!("high");
    let mut legacy = owner.check("PUT", &path, updated, 200).await.1;
    assert_eq!(legacy["descriptionImages"], data["descriptionImages"]);
    legacy.as_object_mut().unwrap().remove("descriptionImages");
    legacy["description"] = json!("Updated text");
    let plain = owner.check("PUT", &path, legacy, 200).await.1;
    assert_eq!(plain["descriptionImages"], json!([]));
    assert_eq!(plain["attachments"].as_array().unwrap().len(), 4);
}

#[sqlx::test]
#[ignore = "requires a disposable PostgreSQL instance"]
async fn same_offset_order_is_versioned_and_deleting_files_prunes_the_layout(db: PgPool) {
    let app = api(db);
    let (owner, _, task) = fixture(&app).await;
    let path = format!("tasks/{task}");
    let mut positions = Vec::new();
    for _ in 0..12 {
        positions.push(at(&png(&owner, &task).await, 0));
    }
    let mut initial = owner.snapshot().await["tasks"][0].clone();
    initial["descriptionImages"] = json!(positions);
    let mut saved = owner.check("PUT", &path, initial, 200).await.1;
    assert_eq!(saved["version"], 2);
    assert_eq!(saved["descriptionImages"], json!(positions));
    positions.swap(1, 2);
    saved["descriptionImages"] = json!(positions);
    let reordered = owner.check("PUT", &path, saved, 200).await.1;
    assert_eq!(reordered["version"], 3);
    assert_eq!(
        owner.snapshot().await["tasks"][0]["descriptionImages"],
        json!(positions)
    );
    let unchanged = owner.check("PUT", &path, reordered.clone(), 200).await.1;
    assert_eq!(unchanged["version"], 3);

    let removed = positions.remove(3);
    owner
        .check(
            "DELETE",
            &format!("attachments/{}", removed["attachmentId"].as_str().unwrap()),
            Value::Null,
            204,
        )
        .await;
    owner.check("PUT", &path, reordered, 409).await;
    let mut remaining = owner.snapshot().await["tasks"][0].clone();
    assert_eq!(remaining["version"], 4);
    assert_eq!(remaining["descriptionImages"], json!(positions));
    remaining["descriptionImages"] = json!([positions[0]]);
    let last = owner.check("PUT", &path, remaining, 200).await.1;
    assert_eq!(last["version"], 5);
    for (index, version) in [(1, 5), (0, 6)] {
        let id = positions[index]["attachmentId"].as_str().unwrap();
        owner
            .check("DELETE", &format!("attachments/{id}"), Value::Null, 204)
            .await;
        assert_eq!(owner.snapshot().await["tasks"][0]["version"], version);
    }
    assert_eq!(
        owner.snapshot().await["tasks"][0]["descriptionImages"],
        json!([])
    );
}

#[sqlx::test]
#[ignore = "requires a disposable PostgreSQL instance"]
async fn image_notes_follow_the_attachment_across_legacy_edits(db: PgPool) {
    let app = api(db.clone());
    let (owner, _, task) = fixture(&app).await;
    let path = format!("tasks/{task}");
    let a = png(&owner, &task).await;
    let b = png(&owner, &task).await;
    // Rows from before notes were supported contain only the ID and offset.
    let original = json!([{"attachmentId":a,"offset":0},{"attachmentId":b,"offset":0}]);
    sqlx::query("UPDATE tasks SET description_images=$1 WHERE id=$2")
        .bind(original)
        .bind(Uuid::parse_str(&task).unwrap())
        .execute(&db)
        .await
        .unwrap();
    let mut data = owner.snapshot().await["tasks"][0].clone();
    assert_eq!(data["descriptionImages"], json!([at(&a, 0), at(&b, 0)]));
    let concern = "  Sidebar\n\twraps on mobile.  ";
    data["descriptionImages"][0]["concern"] = json!(concern);
    data["descriptionImages"][0]["expectedOutput"] = json!("One line\r\nat 360px");
    data["descriptionImages"][1]["concern"] = json!("Wrong button");
    data["descriptionImages"][1]["expectedOutput"] = json!("Save");
    let mut saved = owner.check("PUT", &path, data.clone(), 200).await.1;
    assert_eq!(saved["version"], 2);
    assert_eq!(saved["descriptionImages"], data["descriptionImages"]);
    owner.check("PUT", &path, data, 409).await;

    // Missing fields keep their old value, even if the image changes position
    // or an older client rewrites the surrounding text.
    saved["description"] = json!("Before and after");
    saved["descriptionImages"] = json!([
        {"attachmentId":b,"offset":0,"concern":""},
        {"attachmentId":a,"offset":6}
    ]);
    let moved = owner.check("PUT", &path, saved, 200).await.1;
    let expected = json!([
        {"attachmentId":b,"offset":0,"concern":"","expectedOutput":"Save"},
        {"attachmentId":a,"offset":6,"concern":concern,"expectedOutput":"One line\r\nat 360px"}
    ]);
    assert_eq!(moved["descriptionImages"], expected);
    assert_eq!(
        owner.snapshot().await["tasks"][0]["descriptionImages"],
        expected
    );
    let mut legacy = moved.clone();
    legacy["descriptionImages"] =
        json!([{"attachmentId":b,"offset":0},{"attachmentId":a,"offset":6}]);
    assert_eq!(
        owner.check("PUT", &path, legacy, 200).await.1["version"],
        moved["version"]
    );
    owner
        .check(
            "DELETE",
            &format!("attachments/{}", b.as_str().unwrap()),
            Value::Null,
            204,
        )
        .await;
    assert_eq!(
        owner.snapshot().await["tasks"][0]["descriptionImages"],
        json!([expected[1]])
    );
}

#[sqlx::test]
#[ignore = "requires a disposable PostgreSQL instance"]
async fn image_notes_use_utf16_limits_and_reject_invalid_input(db: PgPool) {
    let app = api(db);
    let (owner, _, task) = fixture(&app).await;
    let path = format!("tasks/{task}");
    let mut positions = Vec::new();
    for _ in 0..12 {
        positions.push(at(&png(&owner, &task).await, 0));
    }
    let mut data = owner.snapshot().await["tasks"][0].clone();
    let mut invalid = positions[0].clone();
    for field in ["concern", "expectedOutput"] {
        for value in [
            json!("a".repeat(2_001)),
            json!(format!("{}!", "🙂".repeat(1_000))),
            json!("nul\0byte"),
            json!("bad\u{1b}control"),
            json!("\u{85}"),
            json!(null),
            json!(123),
        ] {
            invalid[field] = value;
            data["descriptionImages"] = json!([invalid]);
            owner.check("PUT", &path, data.clone(), 422).await;
        }
        invalid[field] = json!("");
    }
    // Each three-byte BMP character takes one UTF-16 unit. A full complement
    // of these notes plus a 10,000-scalar description fits the JSON body cap.
    for image in &mut positions {
        image["concern"] = json!("界".repeat(2_000));
        image["expectedOutput"] = json!("文".repeat(2_000));
    }
    positions[0]["concern"] = json!("🙂".repeat(1_000));
    data["description"] = json!("🙂".repeat(10_000));
    data["descriptionImages"] = json!(positions);
    let saved = owner.check("PUT", &path, data, 200).await.1;
    assert_eq!(saved["descriptionImages"], json!(positions));
}

#[sqlx::test]
#[ignore = "requires a disposable PostgreSQL instance"]
async fn both_image_notes_count_toward_the_workspace_content_budget(db: PgPool) {
    let app = api(db.clone());
    let (owner, _, task) = fixture(&app).await;
    let path = format!("tasks/{task}");
    let image = png(&owner, &task).await;
    let mut data = owner.snapshot().await["tasks"][0].clone();
    sqlx::query(
        "INSERT INTO comments (workspace_id, task_id, author_id, text)
         SELECT workspace_id, id, created_by, repeat('x',4000)
         FROM tasks CROSS JOIN generate_series(1,2097)",
    )
    .execute(&db)
    .await
    .unwrap();
    let remaining: i64 = sqlx::query_scalar(
        "SELECT 8388608 - (SELECT sum(content_bytes) FROM tasks) - (SELECT sum(content_bytes) FROM comments)",
    ).fetch_one(&db).await.unwrap();
    assert!((4..=2_000).contains(&remaining));
    data["descriptionImages"] = json!([{
        "attachmentId":image, "offset":0, "concern":"界",
        "expectedOutput":"x".repeat(remaining as usize - 3)
    }]);
    let mut full = owner.check("PUT", &path, data, 200).await.1;
    full["descriptionImages"][0]["concern"] = json!("界!");
    let error = owner.check("PUT", &path, full, 409).await.1;
    assert!(error["error"].as_str().unwrap().contains("8 MiB"));
}
