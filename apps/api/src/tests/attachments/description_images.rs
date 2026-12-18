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
    json!({"attachmentId":id,"offset":offset})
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
