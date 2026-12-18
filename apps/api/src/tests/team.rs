use super::*;
use crate::{auth, recovery::Mail};

async fn directory(user: &Client) -> Value {
    user.check("GET", "team", Value::Null, 200).await.1
}

async fn register(app: &Router, name: &str) -> Client {
    let mut user = Client::new(app);
    user.sign_in("register", registration(name)).await;
    user
}

async fn invitation(owner: &Client, name: &str, options: Value) -> Value {
    let mut signup = registration(name);
    signup["inviteToken"] = owner.check("POST", "invites", options, 200).await.1["token"].clone();
    signup
}

async fn join(app: &Router, owner: &Client, name: &str) -> Client {
    let mut user = Client::new(app);
    user.sign_in("register", invitation(owner, name, json!({})).await)
        .await;
    user
}

#[sqlx::test]
#[ignore = "requires a disposable PostgreSQL instance"]
async fn private_invites_require_owner_review_only_when_requested(db: PgPool) {
    let mut app = config(db);
    let (sink, mut messages) = tokio::sync::mpsc::unbounded_channel();
    let mut mail = Mail::new(true);
    mail.sink = Some(sink);
    app.mail = Arc::new(mail);
    let app = router(app);
    let owner = register(&app, "holder").await;
    let (_, _, token) = saas::next_message(&mut messages).await;
    owner
        .check("POST", "verify-email", json!({"token":token}), 204)
        .await;
    let mut guest = Client::new(&app);
    let mut signup = invitation(
        &owner,
        "someone",
        json!({"email":" Alex@example.ORG ","avatarColor":"#3245ff","requireApproval":true}),
    )
    .await;
    let list = directory(&owner).await;
    let invite = &list["invites"][0];
    assert_eq!(invite["email"], "alex@example.org");
    assert_eq!(invite["requireApproval"], true);
    assert!(invite["expiresAt"].is_string());
    assert!(invite.get("token").is_none() && invite.get("tokenHash").is_none());
    guest.check("POST", "register", signup.clone(), 422).await;
    signup["email"] = json!("Alex@example.org");
    signup["role"] = json!("owner");
    signup["requireApproval"] = json!(false);
    let (cookie, result) = guest.check("POST", "register", signup.clone(), 202).await;
    assert!(cookie.is_empty());
    assert_eq!(result, json!({"pending":true}));
    guest.check("POST", "register", signup.clone(), 422).await;
    guest.check("POST", "login", signup.clone(), 401).await;
    guest.check("GET", "team", Value::Null, 401).await;
    assert_eq!(
        owner.snapshot().await["members"].as_array().unwrap().len(),
        1
    );
    let list = directory(&owner).await;
    assert_eq!(list["invites"], json!([]));
    let pending = &list["pending"][0];
    assert_eq!(pending["avatarColor"], "#3245ff");
    assert!(pending.get("passwordHash").is_none());
    assert!(messages.try_recv().is_err());
    let path = format!("team/requests/{}/approve", pending["id"].as_str().unwrap());
    owner.check("POST", &path, json!({}), 204).await;
    owner.check("POST", &path, json!({}), 404).await;
    let (email, kind, _) = saas::next_message(&mut messages).await;
    assert_eq!(email, "alex@example.org");
    assert_eq!(kind, "verify");
    assert_eq!(directory(&owner).await["pending"], json!([]));
    guest.sign_in("login", signup).await;
    let member = &guest.snapshot().await["user"];
    assert_eq!(member["role"], "member");
    assert_eq!(member["avatarColor"], "#3245ff");
}

#[sqlx::test]
#[ignore = "requires a disposable PostgreSQL instance"]
async fn pending_and_revoked_invites_stay_scoped(db: PgPool) {
    let app = api(db);
    let owner = register(&app, "owner").await;
    let outsider = register(&app, "other").await;
    let colleague = join(&app, &owner, "colleague").await;
    let guest = Client::new(&app);
    owner
        .check("POST", "invites", json!({"email":"invalid"}), 422)
        .await;
    owner
        .check("POST", "invites", json!({"avatarColor":"green"}), 422)
        .await;
    owner
        .check("POST", "invites", json!({"requireApproval":"yes"}), 422)
        .await;
    let pending = invitation(&owner, "pending", json!({"requireApproval":true})).await;
    guest.check("POST", "register", pending.clone(), 202).await;
    let unclaimed = invitation(&owner, "candidate", json!({})).await;
    let data = directory(&owner).await;
    let revoke = format!("invites/{}", data["invites"][0]["id"].as_str().unwrap());
    let req = format!(
        "team/requests/{}",
        data["pending"][0]["id"].as_str().unwrap()
    );
    for (denied, code) in [(&outsider, 404), (&colleague, 403)] {
        let other_list = directory(denied).await;
        assert_eq!(other_list["pending"], json!([]));
        assert_eq!(other_list["invites"], json!([]));
        denied.check("DELETE", &revoke, Value::Null, code).await;
        for action in ["approve", "reject"] {
            denied
                .check("POST", &format!("{req}/{action}"), json!({}), code)
                .await;
        }
    }
    owner.check("DELETE", &revoke, Value::Null, 204).await;
    guest.check("POST", "register", unclaimed, 422).await;
    // A pending request cannot reserve an address globally. If it was
    // registered elsewhere, approving it cannot replace the other login.
    guest
        .check("POST", "register", registration("pending"), 204)
        .await;
    owner
        .check("POST", &format!("{req}/approve"), json!({}), 409)
        .await;
    owner
        .check("POST", &format!("{req}/reject"), json!({}), 204)
        .await;
    owner
        .check("POST", &format!("{req}/approve"), json!({}), 404)
        .await;
    assert_eq!(directory(&owner).await["pending"], json!([]));
    assert_eq!(directory(&owner).await["invites"], json!([]));
}

#[sqlx::test]
#[ignore = "requires a disposable PostgreSQL instance"]
async fn member_changes_protect_roles_sessions_and_attendance(db: PgPool) {
    let app = api(db);
    let owner = register(&app, "owner").await;
    let outsider = register(&app, "outsider").await;
    let member = join(&app, &owner, "member").await;
    let id = member.snapshot().await["user"]["id"]
        .as_str()
        .unwrap()
        .to_owned();
    let path = format!("team/{id}");
    let owner_path = format!(
        "team/{}",
        owner.snapshot().await["user"]["id"].as_str().unwrap()
    );
    let change = json!({"name":"  Alex  ","avatarColor":"#DEFE22"});
    for (actor, target, code) in [
        (&owner, &owner_path, 404),
        (&outsider, &path, 404),
        (&member, &path, 403),
    ] {
        actor.check("PUT", target, change.clone(), code).await;
        actor.check("DELETE", target, Value::Null, code).await;
    }
    owner
        .check("PUT", &path, json!({"name":"Alex","role":"owner"}), 422)
        .await;
    owner
        .check(
            "PUT",
            &path,
            json!({"name":"Alex","avatarColor":"bad"}),
            422,
        )
        .await;
    owner.check("PUT", &path, change, 204).await;
    let updated = member.snapshot().await;
    assert_eq!(updated["user"]["name"], "Alex");
    assert_eq!(updated["members"][1]["avatarColor"], "#DEFE22");
    member
        .check(
            "POST",
            "attendance",
            json!({
                "date":"2026-11-03","startTime":"09:00","endTime":"17:00","note":"Support"
            }),
            200,
        )
        .await;
    owner.check("DELETE", &path, Value::Null, 409).await;
    let clean = join(&app, &owner, "clean").await;
    let clean_path = format!(
        "team/{}",
        clean.snapshot().await["user"]["id"].as_str().unwrap()
    );
    owner.check("DELETE", &clean_path, Value::Null, 204).await;
    clean.check("GET", "team", Value::Null, 401).await;
    assert_eq!(
        directory(&owner).await["users"].as_array().unwrap().len(),
        2
    );
}

#[sqlx::test]
#[ignore = "requires a disposable PostgreSQL instance"]
async fn workloads_follow_project_visibility_and_custom_completion(db: PgPool) {
    let mut config = config(db);
    let secret = auth::token();
    config.setup_hash = Some(auth::digest(&secret).try_into().unwrap());
    let app = router(config);
    let mut admin = Client::new(&app);
    let mut input = registration("admin");
    input["token"] = json!(secret);
    admin.sign_in("admin/setup", input).await;
    let owner = register(&app, "owner").await;
    let _other = register(&app, "separate").await;
    let member = join(&app, &owner, "member").await;
    let member_id = member.snapshot().await["user"]["id"].clone();
    owner
        .check(
            "PUT",
            "default-statuses/review",
            json!({
                "name":"Accepted", "color":"#777777", "isClosed":true
            }),
            204,
        )
        .await;
    for (key, status) in [("HIDE", "todo"), ("SHARE", "review")] {
        let project = owner
            .check(
                "POST",
                "projects",
                json!({
                    "name":"Confidential project","key":key,"color":"#777777","description":""
                }),
                200,
            )
            .await
            .1;
        owner.check("POST","tasks",json!({
            "projectId":project["id"],"title":"Confidential task","description":"","status":status,
            "tag":"","priority":"medium","checklist":[],"assigneeId":member_id
        }),200).await;
        if status == "todo" {
            let path = format!("projects/{}/access", project["id"].as_str().unwrap());
            owner
                .check(
                    "PUT",
                    &path,
                    json!({"visibleToAll":false,"memberIds":[]}),
                    204,
                )
                .await;
        }
    }
    let owner_data = directory(&owner).await;
    assert_eq!(owner_data["users"].as_array().unwrap().len(), 2);
    assert_eq!(owner_data["users"][0]["projectCount"], 2);
    assert_eq!(owner_data["users"][1]["taskCount"], 2);
    assert_eq!(owner_data["users"][1]["openCount"], 1);
    let member_data = directory(&member).await;
    assert_eq!(member_data["users"][0]["projectCount"], 1);
    assert_eq!(member_data["users"][1]["projectCount"], 1);
    assert_eq!(member_data["users"][1]["taskCount"], 1);
    assert_eq!(member_data["users"][1]["openCount"], 0);
    let platform = directory(&admin).await;
    assert_eq!(platform["users"].as_array().unwrap().len(), 3);
    assert!(!platform.to_string().contains("Confidential"));
    let path = format!("team/{}", member_id.as_str().unwrap());
    admin.check("DELETE", &path, Value::Null, 403).await;
    owner.check("DELETE", &path, Value::Null, 409).await;
}
