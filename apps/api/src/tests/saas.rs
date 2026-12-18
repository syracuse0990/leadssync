use super::*;
use crate::{auth, recovery::Mail};
use tokio::sync::mpsc::unbounded_channel;

#[tokio::test]
async fn email_validation_and_disabled_integrations() {
    for bad in [
        "test@localhost",
        "bad name@test.com",
        "ok\r\nbcc:a@b.co",
        "a,b@c.org",
        "abc@b-.co",
        "test@é.org",
        "unicode©@app.org",
        "..alias@sub.example.test",
    ] {
        assert!(auth::normalize_email(bad).is_err());
    }
    assert_eq!(
        auth::normalize_email("First+Tag@sub.example.test ").unwrap(),
        "first+tag@sub.example.test"
    );
    let app = api(PgPoolOptions::new()
        .connect_lazy("postgres://localhost")
        .unwrap());
    let client = Client::new(&app);
    client
        .check("POST", "forgot-password", json!({"email":"a@b.org"}), 503)
        .await;
    client
        .check(
            "POST",
            "admin/setup",
            json!({"token":"0".repeat(64),"name":"Root","email":"a@b.org","password":"passphrase"}),
            403,
        )
        .await;
    client
        .check("GET", "admin/accounts", Value::Null, 401)
        .await;
}

#[sqlx::test(migrations = false)]
#[ignore = "requires a disposable PostgreSQL instance"]
async fn upgrading_keeps_project_access_and_existing_sessions(db: PgPool) {
    for sql in [
        include_str!("../../migrations/0001_core.sql"),
        include_str!("../../migrations/0002_storage_limits.sql"),
        include_str!("../../migrations/0003_task_covers.sql"),
    ] {
        sqlx::raw_sql(sql).execute(&db).await.unwrap();
    }
    let old_token = auth::token();
    let old_password = "original password";
    let old_hash = AuthGuard::default()
        .password(old_password.into())
        .await
        .unwrap();
    sqlx::query(
        "WITH w AS (
           INSERT INTO workspaces (name) VALUES ('Original') RETURNING id
         ), u AS (
           INSERT INTO users (workspace_id, name, email, password_hash, role, created_at)
           SELECT id, 'Owner', 'legacy©@example.org', $1, 'owner', '2024-01-02 10:00:00+00'
           FROM w RETURNING id
         ), p AS (
           INSERT INTO projects (workspace_id, name, key, color, description)
           SELECT id, 'Launch', 'NEW', '#333366', '' FROM w RETURNING workspace_id, id
         ), t AS (
           INSERT INTO tasks (workspace_id, project_id, number, rank, title, description, status, priority, tag, checklist)
           SELECT workspace_id, id, 1, 1, 'Legacy task', 'Original notes', 'review', 'low', '', '[]' FROM p
         )
         INSERT INTO sessions (user_id, token_hash, expires_at)
         SELECT id, $2, now() + interval '1 day' FROM u",
    )
    .bind(old_hash)
    .bind(auth::digest(&old_token))
    .execute(&db)
    .await
    .unwrap();
    for sql in [
        include_str!("../../migrations/0004_saas_accounts.sql"),
        include_str!("../../migrations/0005_attendance.sql"),
        include_str!("../../migrations/0006_maintenance.sql"),
        include_str!("../../migrations/0007_team.sql"),
        include_str!("../../migrations/0008_task_fields.sql"),
        include_str!("../../migrations/0009_attachments.sql"),
        include_str!("../../migrations/0010_description_images.sql"),
        include_str!("../../migrations/0011_comment_images.sql"),
        include_str!("../../migrations/0012_task_shares.sql"),
    ] {
        sqlx::raw_sql(sql).execute(&db).await.unwrap();
    }
    // Existing projects may share a name. Existing subtasks must retain
    // their parent links, versions and project-wide numbers on upgrade.
    sqlx::raw_sql(
        "INSERT INTO projects (workspace_id, name, key, color, description, created_at)
         SELECT workspace_id, 'Launch!', 'DUP', color, '', created_at + interval '1 second'
         FROM projects;
         INSERT INTO tasks (workspace_id, project_id, number, rank, title, description,
                            status, priority, tag, checklist, parent_id, version)
         SELECT workspace_id, project_id, 2, 2, 'Legacy child', '', status, priority, '', '[]', id, 7
         FROM tasks;",
    )
    .execute(&db)
    .await
    .unwrap();
    sqlx::raw_sql(include_str!("../../migrations/0013_project_modules.sql"))
        .execute(&db)
        .await
        .unwrap();
    sqlx::query(
        "INSERT INTO project_modules (workspace_id, project_id, name, created_at)
         SELECT workspace_id, project_id, 'Archive', created_at + interval '1 minute'
         FROM project_modules",
    )
    .execute(&db)
    .await
    .unwrap();
    sqlx::raw_sql(include_str!("../../migrations/0014_sidebar_order.sql"))
        .execute(&db)
        .await
        .unwrap();
    sqlx::raw_sql(include_str!("../../migrations/0015_project_views.sql"))
        .execute(&db)
        .await
        .unwrap();
    for migration in sqlx::migrate!().iter().filter(|m| m.version >= 16) {
        sqlx::raw_sql(migration.sql.clone())
            .execute(&db)
            .await
            .unwrap();
    }
    let app = api(db.clone());
    let mut user = Client::new(&app);
    user.cookie = format!("__Host-leadssync={old_token}");
    let original = user.snapshot().await;
    assert_eq!(original["workspace"]["kind"], "group");
    assert_eq!(original["user"]["role"], "owner");
    assert_eq!(original["user"]["verified"], false);
    assert_eq!(original["starredProjects"], json!([]));
    assert_eq!(original["projects"][0]["name"], "Launch");
    assert_eq!(original["projects"][0]["slug"], "launch");
    assert_eq!(
        original["projects"][0]["views"],
        json!(["Board", "List", "Timeline", "Calendar"])
    );
    assert_eq!(original["projects"][1]["slug"], "launch-2");
    let module = &original["projects"][0]["modules"][0];
    assert_eq!(module["name"], "General");
    assert_eq!(module["methodology"], "default");
    assert_eq!(module["slug"], "general");
    assert_eq!(original["projects"][0]["modules"][1]["slug"], "archive");
    assert_ne!(module["id"], original["projects"][1]["modules"][0]["id"]);
    assert_eq!(original["tasks"][0]["moduleId"], module["id"]);
    assert_eq!(original["tasks"][1]["moduleId"], module["id"]);
    assert_eq!(original["tasks"][1]["parentId"], original["tasks"][0]["id"]);
    assert_eq!(original["tasks"][1]["number"], 2);
    assert_eq!(original["tasks"][1]["version"], 7);
    assert_eq!(original["projects"][0]["statuses"][2]["id"], "review");
    assert_eq!(original["tasks"][0]["status"], "review");
    assert_eq!(original["tasks"][0]["description"], "Original notes");
    assert_eq!(original["tasks"][0]["descriptionImages"], json!([]));
    let same_date = sqlx::query_scalar::<_, bool>(
        "SELECT w.created_at=u.created_at FROM workspaces w JOIN users u ON u.workspace_id=w.id",
    )
    .fetch_one(&db)
    .await
    .unwrap();
    assert!(same_date);
    user.sign_in(
        "login",
        json!({"email":"legacy©@example.org","password":old_password}),
    )
    .await;
    assert_eq!(user.snapshot().await, original);
}

#[sqlx::test]
#[ignore = "requires a disposable PostgreSQL instance"]
async fn administration_and_tenant_boundaries(db: PgPool) {
    let mut app = config(db);
    let setup = auth::token();
    app.setup_hash = Some(auth::digest(&setup).try_into().unwrap());
    let app = router(app);
    let mut admin = Client::new(&app);
    let mut owner = Client::new(&app);
    let mut outsider = Client::new(&app);
    let mut member = Client::new(&app);
    let mut credentials = registration("System");
    credentials["token"] = json!("f".repeat(64));
    admin
        .check("POST", "admin/setup", credentials.clone(), 403)
        .await;
    credentials["token"] = json!(setup);
    admin.sign_in("admin/setup", credentials.clone()).await;
    credentials["email"] = json!("rogue@example.org");
    outsider
        .check("POST", "admin/setup", credentials, 403)
        .await;
    let system = admin.snapshot().await;
    admin.check("GET", "maintenance", Value::Null, 403).await;
    assert_eq!(system["user"]["role"], "super_admin");
    assert_eq!(system["workspace"]["kind"], "individual");
    assert_eq!(system["workspace"]["logoVersion"], 0);
    assert_eq!(
        admin
            .check("GET", "admin/accounts", Value::Null, 200)
            .await
            .1["accounts"],
        json!([])
    );
    admin
        .check(
            "POST",
            "projects",
            json!({"name":"X","key":"OPS","description":"","color":"#000000"}),
            403,
        )
        .await;
    admin.check("GET", "workspace/logo", Value::Null, 403).await;
    let mut customer = registration("Studio");
    customer["role"] = json!("super_admin");
    customer["kind"] = json!("nonsense");
    owner.check("POST", "register", customer.clone(), 422).await;
    customer["kind"] = json!("company");
    owner.sign_in("register", customer.clone()).await;
    let snap = owner.snapshot().await;
    assert_eq!(snap["user"]["role"], "owner");
    assert_eq!(snap["workspace"]["kind"], "company");
    let ws = snap["workspace"]["id"].as_str().unwrap();
    let mut other = registration("Solo");
    other["kind"] = json!("individual");
    outsider.sign_in("register", other).await;

    let mut registration_data = registration("Guest");
    registration_data["inviteToken"] =
        owner.check("POST", "invites", json!({}), 200).await.1["token"].clone();
    registration_data["role"] = json!("owner");
    member.sign_in("register", registration_data.clone()).await;
    let snapshot = member.snapshot().await;
    assert_eq!(snapshot["user"]["role"], "member");
    let member_id = snapshot["user"]["id"].as_str().unwrap();

    let toggle = format!("admin/accounts/{ws}");
    let inspect = format!("{toggle}/users");
    let accounts = admin
        .check("GET", "admin/accounts", Value::Null, 200)
        .await
        .1;
    let rows = accounts["accounts"].as_array().unwrap();
    assert_eq!(rows.len(), 2);
    let account = rows.iter().find(|a| a["id"] == ws).unwrap();
    assert_eq!(account["ownerEmail"], "studio@example.org");
    assert_eq!(account["userCount"], 2);
    assert_eq!(account["projectCount"], 0);
    assert_eq!(account["suspended"], false);
    let users = admin.check("GET", &inspect, Value::Null, 200).await.1;
    assert_eq!(users["users"][0]["role"], "owner");
    assert_eq!(users["users"][1]["id"], member_id);
    assert!(users["users"][1].get("passwordHash").is_none());
    assert_eq!(
        owner.check("GET", "members", Value::Null, 200).await.1,
        users
    );
    member.check("GET", "members", Value::Null, 403).await;
    member.check("PUT", "workspace/logo", json!({}), 403).await;
    owner.check("GET", "workspace/logo", Value::Null, 404).await;
    let pause = json!({"suspended":true});
    let resume = json!({"suspended":false});
    for customer in [&owner, &member, &outsider] {
        customer
            .check("GET", "admin/accounts", Value::Null, 403)
            .await;
        customer.check("GET", &inspect, Value::Null, 403).await;
        customer.check("PATCH", &toggle, pause.clone(), 403).await;
    }
    let person = format!("members/{member_id}");
    let self_id = snap["user"]["id"].as_str().unwrap();
    member.check("PATCH", &person, pause.clone(), 403).await;
    outsider.check("PATCH", &person, pause.clone(), 404).await;
    owner
        .check("PATCH", &format!("members/{self_id}"), pause.clone(), 404)
        .await;
    owner.check("PATCH", &person, pause.clone(), 204).await;
    member.check("GET", "workspace", Value::Null, 401).await;
    member
        .check("POST", "login", registration_data.clone(), 403)
        .await;
    owner.check("PATCH", &person, resume.clone(), 204).await;
    member.check("GET", "workspace", Value::Null, 401).await;
    member.sign_in("login", registration_data).await;
    let mut pending = registration("Another");
    pending["inviteToken"] =
        owner.check("POST", "invites", json!({}), 200).await.1["token"].clone();
    let platform_id = system["workspace"]["id"].as_str().unwrap();
    admin
        .check(
            "PATCH",
            &format!("admin/accounts/{platform_id}"),
            pause.clone(),
            404,
        )
        .await;
    admin.check("PATCH", &toggle, pause.clone(), 204).await;
    admin.check("PATCH", &toggle, pause, 204).await;
    member.check("GET", "workspace", Value::Null, 401).await;
    owner.check("GET", "workspace", Value::Null, 401).await;
    owner.check("POST", "login", customer.clone(), 403).await;
    outsider
        .check("POST", "register", pending.clone(), 422)
        .await;
    outsider.snapshot().await;
    admin.check("PATCH", &toggle, resume, 204).await;
    outsider.check("POST", "register", pending, 422).await;
    owner.check("GET", "workspace", Value::Null, 401).await;
    owner.sign_in("login", customer).await;
    let accounts = admin
        .check("GET", "admin/accounts", Value::Null, 200)
        .await
        .1;
    assert_eq!(accounts["audit"].as_array().unwrap().len(), 2);
    assert_eq!(accounts["audit"][0]["action"], "reactivated");
    assert_eq!(accounts["audit"][1]["action"], "suspended");
    assert_eq!(accounts["audit"][0]["actorName"], "System");
}

#[sqlx::test]
#[ignore = "requires a disposable PostgreSQL instance"]
async fn recovery_uses_single_use_separate_link_digests_and_revokes_sessions(db: PgPool) {
    let mut app = config(db.clone());
    let (sink, mut messages) = unbounded_channel();
    let mut mail = Mail::new(true);
    mail.sink = Some(sink);
    app.mail = Arc::new(mail);
    let app = router(app);
    let mut owner = Client::new(&app);
    let mut other_session = Client::new(&app);
    let login = registration("Member");
    owner.sign_in("register", login.clone()).await;
    let actor = &owner.snapshot().await["user"];
    assert_eq!(actor["verified"], false);
    assert_eq!(actor["verificationRequired"], true);
    owner.check("POST", "invites", json!({}), 403).await;
    owner.check("PUT", "workspace/logo", json!({}), 403).await;
    let (email, kind, verification) = next_message(&mut messages).await;
    assert_eq!(email, "member@example.org");
    assert_eq!(kind, "verify");
    let hash: Vec<u8> = sqlx::query_scalar("SELECT token_hash FROM email_tokens")
        .fetch_one(&db)
        .await
        .unwrap();
    assert_eq!(hash, auth::digest(&verification));
    owner
        .check("POST", "resend-verification", json!({}), 204)
        .await;
    owner
        .check(
            "POST",
            "reset-password",
            json!({"token":verification,"password":"different password"}),
            422,
        )
        .await;
    other_session
        .check("POST", "verify-email", json!({"token":verification}), 204)
        .await;
    other_session
        .check("POST", "verify-email", json!({"token":verification}), 422)
        .await;
    assert_eq!(owner.snapshot().await["user"]["verified"], true);
    owner.check("POST", "invites", json!({}), 200).await;
    other_session.sign_in("login", login.clone()).await;
    owner
        .check(
            "POST",
            "forgot-password",
            json!({"email":"missing@example.org"}),
            204,
        )
        .await;
    let request = json!({"email":"member@example.org"});
    owner
        .check("POST", "forgot-password", request.clone(), 204)
        .await;
    let (_, purpose, old) = next_message(&mut messages).await;
    assert_eq!(purpose, "reset");
    let password = "new long password";
    owner
        .check("POST", "verify-email", json!({"token":old}), 422)
        .await;
    sqlx::query("UPDATE email_tokens SET expires_at=now()-interval '1 minute', requested_at=now()-interval '31 minutes'").execute(&db).await.unwrap();
    owner
        .check(
            "POST",
            "reset-password",
            json!({"token":old,"password":password}),
            422,
        )
        .await;
    owner.check("POST", "forgot-password", request, 204).await;
    let (_, _, new) = next_message(&mut messages).await;
    let reset = json!({"token":new,"password":password});
    owner
        .check("POST", "reset-password", reset.clone(), 204)
        .await;
    other_session
        .check("POST", "reset-password", reset, 422)
        .await;
    owner.check("GET", "workspace", Value::Null, 401).await;
    other_session
        .check("GET", "workspace", Value::Null, 401)
        .await;
    other_session.check("POST", "login", login, 401).await;
    other_session
        .sign_in("login", json!({"email":email,"password":password}))
        .await;
    assert_eq!(other_session.snapshot().await["user"]["verified"], true);
    assert!(messages.try_recv().is_err());
}

pub(super) async fn next_message(
    messages: &mut tokio::sync::mpsc::UnboundedReceiver<(String, String, String)>,
) -> (String, String, String) {
    tokio::time::timeout(std::time::Duration::from_secs(5), messages.recv())
        .await
        .unwrap()
        .unwrap()
}
