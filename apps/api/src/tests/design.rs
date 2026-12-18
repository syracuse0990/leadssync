use super::*;
use base64::{Engine, engine::general_purpose::STANDARD};

const PNG: &[u8] = b"\x89PNG\r\n\x1a\nexample";

async fn members(app: &Router) -> (Client, Client) {
    let mut owner = Client::new(app);
    owner.sign_in("register", registration("owner")).await;
    let mut member = Client::new(app);
    let mut join = registration("member");
    join["inviteToken"] = owner.check("POST", "invites", json!({}), 200).await.1["token"].clone();
    member.sign_in("register", join).await;
    (owner, member)
}

async fn project(client: &Client, link: Option<&str>) -> String {
    let body = json!({"name":"  Portal  ","projectId":link});
    let row = client.check("POST", "design/projects", body, 200).await.1;
    assert_eq!(row["name"], "Portal");
    assert_eq!(row["projectId"], json!(link));
    assert_eq!(row["linkedProjectRemoved"], false);
    row["id"].as_str().unwrap().into()
}

fn file(group: &str) -> Value {
    let jpeg = STANDARD.encode(b"\xff\xd8\xff\x01\xff\xd9");
    json!({
        "name":"Profile", "designProjectId":group,
        "content":STANDARD.encode(b"abcd\0abc"),
        "thumbnail":format!("data:image/jpeg;base64,{jpeg}")
    })
}

fn save(version: i32) -> Value {
    json!({"version":version,"content":STANDARD.encode("new state"),"thumbnail":""})
}

fn archive(version: i32, is_archived: bool) -> Value {
    json!({"version":version,"name":"Account","archived":is_archived})
}

async fn library(client: &Client) -> Value {
    client.check("GET", "design", Value::Null, 200).await.1
}

#[sqlx::test]
#[ignore = "requires a disposable PostgreSQL instance"]
async fn library_polling_version_checks_and_archives(db: PgPool) {
    let app = api(db);
    let (owner, member) = members(&app).await;
    let group = project(&owner, None).await;
    let group_path = format!("design/projects/{group}");
    let input = file(&group);
    let created = member
        .check("POST", "design/files", input.clone(), 200)
        .await
        .1;
    let path = format!("design/files/{}", created["id"].as_str().unwrap());
    let listed = library(&owner).await;
    let info = &listed["files"][0];
    assert_eq!(info["version"], 1);
    assert_eq!(info["updatedBy"], "member");
    assert_eq!(info["thumbnail"], input["thumbnail"]);
    assert!(info.get("content").is_none());
    assert_eq!(created["content"], input["content"]);
    assert_eq!(owner.check("GET", &path, Value::Null, 200).await.1, created);
    let poll = format!("{path}?since=1");
    assert_eq!(
        member.check("GET", &poll, Value::Null, 200).await.1,
        json!({"unchanged":true})
    );

    let saved = owner.check("PUT", &path, save(1), 200).await.1;
    assert_eq!(saved["version"], 2);
    assert_eq!(saved["updatedBy"], "owner");
    assert!(saved.get("content").is_none());
    member.check("PUT", &path, save(1), 409).await;
    member.check("PATCH", &path, archive(1, false), 409).await;
    let latest = member.check("GET", &poll, Value::Null, 200).await.1;
    assert_eq!(latest["content"], save(1)["content"]);
    assert_eq!(latest["thumbnail"], "");
    let renamed = member.check("PATCH", &path, archive(2, false), 200).await.1;
    assert_eq!(renamed["name"], "Account");

    owner
        .check(
            "PATCH",
            &group_path,
            json!({"name":"Profile screen","archived":true}),
            200,
        )
        .await;
    member.check("PUT", &path, save(3), 409).await;
    member
        .check("GET", &format!("{path}?since=3"), Value::Null, 409)
        .await;
    member.check("POST", "design/files", input, 409).await;
    member.check("PATCH", &path, archive(3, true), 409).await;
    assert_eq!(library(&member).await["projects"][0]["archived"], true);
    owner
        .check(
            "PATCH",
            &group_path,
            json!({"name":"Profile screen","archived":false}),
            200,
        )
        .await;
    member.check("PATCH", &path, archive(3, true), 200).await;
    let archived = owner
        .check("GET", &format!("{path}?since=3"), Value::Null, 200)
        .await
        .1;
    assert_eq!(archived["archived"], true);
    owner.check("PUT", &path, save(4), 409).await;
    owner.check("PATCH", &path, archive(4, false), 200).await;
    let restored = owner.check("GET", &path, Value::Null, 200).await.1;
    assert_eq!(restored["version"], 5);
    assert_eq!(restored["content"], latest["content"]);
}

async fn upload(client: &Client, group: &str, bytes: impl Into<Body>, expected: u16) -> Value {
    let req = Request::post(format!(
        "/api/design/projects/{group}/images?name=example.png"
    ))
    .header("X-LeadsSync", "1")
    .header(header::ORIGIN, ORIGIN)
    .header(header::COOKIE, &client.cookie)
    .header(header::CONTENT_TYPE, "image/png")
    .body(bytes.into())
    .unwrap();
    let response = client.router.clone().oneshot(req).await.unwrap();
    let status = response.status().as_u16();
    let body = to_bytes(response.into_body(), 4096).await.unwrap();
    let body: Value = serde_json::from_slice(&body).unwrap();
    assert_eq!(status, expected, "{body}");
    body
}

async fn assert_image(client: &Client, group: &str, image: &str) {
    let req = Request::get(format!("/api/design/projects/{group}/images/{image}"))
        .header(header::COOKIE, &client.cookie)
        .body(Body::empty())
        .unwrap();
    let response = client.router.clone().oneshot(req).await.unwrap();
    assert_eq!(response.status(), StatusCode::OK);
    assert_eq!(response.headers()[header::CACHE_CONTROL], "no-store");
    assert_eq!(response.headers()[header::CONTENT_TYPE], "image/png");
    assert_eq!(to_bytes(response.into_body(), 4096).await.unwrap(), PNG);
}

#[sqlx::test]
#[ignore = "requires a disposable PostgreSQL instance"]
async fn linked_designs_and_images_preserve_scope_even_after_project_removal(db: PgPool) {
    let app = api(db.clone());
    let (owner, member) = members(&app).await;
    let guest = Client::new(&app);
    let mut outsider = Client::new(&app);
    outsider.sign_in("register", registration("outside")).await;
    let work = owner
        .check(
            "POST",
            "projects",
            json!({
                "name":"Website", "key":"WB", "description":"", "color":"#297977"
            }),
            200,
        )
        .await
        .1;
    let link = work["id"].as_str().unwrap();
    let workspace_group = project(&member, None).await;
    let group = project(&member, Some(link)).await;
    let input = file(&group);
    let created = owner
        .check("POST", "design/files", input.clone(), 200)
        .await
        .1;
    let path = format!("design/files/{}", created["id"].as_str().unwrap());
    let presence = format!("{path}/presence");
    let mirror = format!("{path}/mirror/{}", Uuid::new_v4());
    let frame = json!({"page":Uuid::new_v4(),"frame":Uuid::new_v4()});
    guest.check("GET", &mirror, Value::Null, 401).await;
    owner.check("PUT", &mirror, frame.clone(), 200).await;
    assert_eq!(
        member.check("GET", &mirror, Value::Null, 200).await.1["screen"],
        frame
    );
    member.check("PUT", &mirror, frame.clone(), 409).await;
    member.check("DELETE", &mirror, Value::Null, 409).await;
    let generate = format!("{path}/generate");
    let frame_draft = format!("{path}/frame");
    let frame_request = json!({
        "provider":"deepseek","prompt":"Customers table","width":1200,"height":800,
        "reference":{
            "name":"Analytics • Desktop","colors":["#5749DD"],
            "navigation":["Overview","Customers"],"active":"Overview","sidebar":222,
            "image":"data:image/jpeg;base64,/9j/Adn/2Q=="
        }
    });
    guest
        .check("POST", &frame_draft, frame_request.clone(), 401)
        .await;
    member
        .check("POST", &frame_draft, frame_request.clone(), 503)
        .await;
    let mut bad_frame = frame_request.clone();
    bad_frame["reference"]["image"] = json!("https://example.test/analytics.jpeg");
    member.check("POST", &frame_draft, bad_frame, 422).await;
    let images = format!("{path}/images/generate");
    let image_request =
        json!({"prompt":"A yellow sun","size":"1024x1024","quality":"low","transparent":false});
    guest
        .check("POST", &images, image_request.clone(), 401)
        .await;
    member
        .check("POST", &images, image_request.clone(), 503)
        .await;
    for (field, value) in [
        ("prompt", " "),
        ("provider", "openai"),
        ("model", "other"),
        ("quality", "max"),
        ("size", "auto"),
    ] {
        let mut invalid = image_request.clone();
        invalid[field] = json!(value);
        member.check("POST", &images, invalid, 422).await;
    }
    let motion = format!("{path}/motion");
    let make = format!("{path}/make");
    let make_request = json!({"provider":"deepseek","prompt":"Build a request tracker"});
    guest.check("POST", &make, make_request.clone(), 401).await;
    member.check("POST", &make, make_request.clone(), 503).await;
    let mut bad_reference = make_request.clone();
    bad_reference["image"] = json!("https://example.test/image.jpeg");
    member.check("POST", &make, bad_reference, 422).await;
    let animation = json!({"provider":"deepseek","prompt":"Bounce twice"});
    guest.check("POST", &motion, animation.clone(), 401).await;
    member.check("POST", &motion, animation.clone(), 503).await;
    let brief = json!({"provider":"deepseek","mode":"wireframe","width":390,"prompt":"Profile"});
    for (route, request) in [
        (&generate, &brief),
        (&frame_draft, &frame_request),
        (&motion, &animation),
        (&make, &make_request),
    ] {
        let mut invalid = request.clone();
        invalid["provider"] = json!("openai");
        member.check("POST", route, invalid, 422).await;
    }
    guest.check("GET", "design/ai", Value::Null, 401).await;
    guest.check("POST", &generate, brief.clone(), 401).await;
    assert_eq!(
        member.check("GET", "design/ai", Value::Null, 200).await.1,
        json!({"deepseek":false, "openai":false})
    );
    // This router has no credentials, even on hosts with production keys.
    member.check("POST", &generate, brief.clone(), 503).await;
    let mut invalid = brief.clone();
    invalid["image"] = json!("https://example.test/image.jpg");
    member.check("POST", &generate, invalid, 422).await;
    let point = json!({"page": Uuid::new_v4(),"x":1,"y":2});
    guest.check("POST", &presence, point.clone(), 401).await;
    assert!(
        member
            .check("POST", &presence, point.clone(), 200)
            .await
            .1
            .is_array()
    );
    member
        .check(
            "POST",
            &presence,
            json!({"page":Uuid::new_v4(),"x":1_000_001,"y":0}),
            422,
        )
        .await;
    upload(&guest, &group, PNG, 401).await;
    guest.check("GET", "design", Value::Null, 401).await;
    upload(&member, &group, "<html>spoofed</html>", 422).await;
    upload(&member, &group, vec![0_u8; 10 * 1024 * 1024 + 1], 413).await;
    let image = upload(&member, &group, PNG, 200).await;
    let image_id = image["id"].as_str().unwrap();
    let image_path = format!("design/projects/{group}/images/{image_id}");
    assert_image(&owner, &group, image_id).await;
    member
        .check(
            "GET",
            &format!("design/projects/{workspace_group}/images/{image_id}"),
            Value::Null,
            404,
        )
        .await;
    member.check("GET", &path, Value::Null, 200).await;
    sqlx::query("UPDATE projects SET visible_to_all=false")
        .execute(&db)
        .await
        .unwrap();
    for client in [&member, &outsider] {
        let listed = library(client).await;
        assert_eq!(listed["files"], json!([]));
        assert!(!listed.to_string().contains(&group));
        client
            .check(
                "POST",
                "design/projects",
                json!({"name":"Private","projectId":link}),
                404,
            )
            .await;
        client
            .check(
                "PATCH",
                &format!("design/projects/{group}"),
                json!({"name":"Portal","archived":true}),
                404,
            )
            .await;
        client
            .check("POST", "design/files", input.clone(), 404)
            .await;
        client.check("PUT", &path, save(1), 404).await;
        client
            .check("GET", &format!("{path}?since=1"), Value::Null, 404)
            .await;
        client.check("GET", &image_path, Value::Null, 404).await;
        client.check("POST", &presence, point.clone(), 404).await;
        client.check("GET", &mirror, Value::Null, 404).await;
        client.check("PUT", &mirror, frame.clone(), 404).await;
        client.check("POST", &generate, brief.clone(), 404).await;
        client
            .check("POST", &frame_draft, frame_request.clone(), 404)
            .await;
        client
            .check("POST", &images, image_request.clone(), 404)
            .await;
        client.check("POST", &motion, animation.clone(), 404).await;
        client.check("POST", &make, make_request.clone(), 404).await;
        upload(client, &group, PNG, 404).await;
    }
    assert_eq!(library(&member).await["projects"][0]["id"], workspace_group);
    assert_eq!(library(&outsider).await["projects"], json!([]));
    owner
        .check("DELETE", &format!("projects/{link}"), Value::Null, 204)
        .await;
    assert_eq!(library(&member).await["files"], json!([]));
    member.check("GET", &image_path, Value::Null, 404).await;
    let listed = library(&owner).await;
    let preserved = listed["projects"]
        .as_array()
        .unwrap()
        .iter()
        .find(|p| p["id"] == group)
        .unwrap();
    assert_eq!(preserved["linkedProjectRemoved"], true);
    assert!(preserved["projectId"].is_null());
    assert_image(&owner, &group, image_id).await;
    owner.check("PUT", &path, save(1), 200).await;
    // Only workspace teardown purges images. Archiving retains assets.
    sqlx::query("DELETE FROM workspaces")
        .execute(&db)
        .await
        .unwrap();
    assert!(crate::attachments::cleanup_one(&db).await.unwrap());
    assert!(!crate::attachments::cleanup_one(&db).await.unwrap());
}

#[sqlx::test]
#[ignore = "requires a disposable PostgreSQL instance"]
async fn validation_and_stale_saves_leave_content_intact(db: PgPool) {
    let app = api(db.clone());
    let (owner, member) = members(&app).await;
    let group = project(&owner, None).await;
    for name in ["  ".into(), "x".repeat(101)] {
        owner
            .check("POST", "design/projects", json!({"name":name}), 422)
            .await;
    }
    for (key, value) in [
        ("thumbnail", "data:image/svg+xml;base64,AAAA".to_owned()),
        (
            "thumbnail",
            "data:image/jpeg;base64,".to_owned() + &"A".repeat(48 * 1024),
        ),
        ("content", "not valid".into()),
        ("content", "A".repeat(4 * 1024 * 1024 + 4)),
    ] {
        let mut invalid = file(&group);
        invalid[key] = json!(value);
        owner.check("POST", "design/files", invalid, 422).await;
    }
    assert!(
        library(&owner).await["files"]
            .as_array()
            .unwrap()
            .is_empty()
    );
    let created = owner
        .check("POST", "design/files", file(&group), 200)
        .await
        .1;
    let path = format!("design/files/{}", created["id"].as_str().unwrap());
    let request = |client: &Client, letter: u8| {
        let mut state = save(1);
        state["content"] = json!(STANDARD.encode(vec![letter; 300 * 1024]));
        let req = Request::put(format!("/api/{path}"))
            .header("X-LeadsSync", "1")
            .header(header::ORIGIN, ORIGIN)
            .header(header::COOKIE, &client.cookie)
            .header(header::CONTENT_TYPE, "application/json")
            .body(Body::from(state.to_string()))
            .unwrap();
        client.router.clone().oneshot(req)
    };
    let (first, second) = tokio::join!(request(&owner, b'x'), request(&member, b'y'));
    let mut statuses = [
        first.unwrap().status().as_u16(),
        second.unwrap().status().as_u16(),
    ];
    statuses.sort();
    assert_eq!(statuses, [200, 409]);
    let stored: (i32, i32) =
        sqlx::query_as("SELECT version, octet_length(content) FROM design_files")
            .fetch_one(&db)
            .await
            .unwrap();
    assert_eq!(stored, (2, 300 * 1024));
}

#[sqlx::test]
#[ignore = "requires a disposable PostgreSQL instance"]
async fn design_quotas_count_archive_storage_and_pending_images(db: PgPool) {
    let app = api(db.clone());
    let mut user = Client::new(&app);
    user.sign_in("register", registration("owner")).await;
    let group = project(&user, None).await;
    sqlx::query(
        "INSERT INTO design_projects (workspace_id, name, archived, was_linked)
         SELECT id, 'Old project', true, false FROM workspaces CROSS JOIN generate_series(1,49)",
    )
    .execute(&db)
    .await
    .unwrap();
    user.check("POST", "design/projects", json!({"name":"Project 51"}), 409)
        .await;
    sqlx::query(
        "INSERT INTO design_files (workspace_id, design_project_id, name, archived, content, thumbnail)
         SELECT workspace_id, id, 'Draft', true, 'x', '' FROM design_projects
         CROSS JOIN generate_series(1,200) WHERE NOT archived",
    )
    .execute(&db)
    .await
    .unwrap();
    user.check("POST", "design/files", file(&group), 409).await;
    let files: i64 = sqlx::query_scalar("SELECT count(*) FROM design_files")
        .fetch_one(&db)
        .await
        .unwrap();
    assert_eq!(files, 200);

    let sample_size = PNG.len() as i32;
    sqlx::query(
        "INSERT INTO attachment_cleanup(id,workspace_id,size,available_at)
         SELECT gen_random_uuid(), id, 16777216 - (n=1)::int * $1, now()+interval '1 hour'
         FROM workspaces CROSS JOIN generate_series(1,32) n",
    )
    .bind(sample_size)
    .execute(&db)
    .await
    .unwrap();
    upload(&user, &group, PNG, 200).await;
    upload(&user, &group, PNG, 409).await;
}
