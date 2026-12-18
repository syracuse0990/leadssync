use super::*;

const NOV: &str = "attendance?month=2026-11";

async fn team(app: &Router) -> (Client, Client) {
    let mut owner = Client::new(app);
    owner.sign_in("register", registration("Owner")).await;
    let mut signup = registration("Guest");
    signup["inviteToken"] = owner.check("POST", "invites", json!({}), 200).await.1["token"].clone();
    let mut guest = Client::new(app);
    guest.sign_in("register", signup).await;
    (owner, guest)
}

fn shift(date: &str) -> Value {
    json!({"date":date,"startTime":"09:00","endTime":"17:00","note":" Client support "})
}

async fn get(client: &Client) -> Value {
    client.check("GET", NOV, Value::Null, 200).await.1
}

#[sqlx::test]
#[ignore = "requires a disposable PostgreSQL instance"]
async fn attendance_calendar_ranges_preferences_and_validation(db: PgPool) {
    let app = api(db);
    Client::new(&app).check("GET", NOV, Value::Null, 401).await;
    let (owner, guest) = team(&app).await;
    let guest_id = guest.snapshot().await["user"]["id"].clone();
    let data = get(&guest).await;
    assert_eq!(data["myColor"], "#008540");
    assert_eq!(data["entries"], json!([]));
    assert_eq!(data["lock"], Value::Null);
    assert!(data["holidays"].as_array().unwrap().contains(
        &json!({"id":null,"type":"national","date":"2026-11-30","name":"Bonifacio Day"})
    ));
    for value in ["#123", "#1234567", "blue", "#ff00GG"] {
        guest
            .check(
                "PATCH",
                "preferences/attendance-color",
                json!({"color":value}),
                422,
            )
            .await;
    }
    guest
        .check(
            "PATCH",
            "preferences/attendance-color",
            json!({"color":"#2563eb"}),
            204,
        )
        .await;
    assert_eq!(get(&guest).await["myColor"], "#2563EB");
    for month in ["", "2026-1", "2026-13", "1999-12", "2101-01"] {
        guest
            .check(
                "GET",
                &format!("attendance?month={month}"),
                Value::Null,
                422,
            )
            .await;
    }
    for (key, value) in [
        ("date", "2026-11-31"),
        ("date", "2026-1-2"),
        ("startTime", "9:00"),
        ("endTime", "24:00"),
        ("endTime", "09:00"),
        ("endTime", "08:59"),
        ("type", "travel"),
        ("note", " "),
        ("note", &"é".repeat(256)),
        ("endDate", "2026-11-01"),
        ("endDate", "2027-01-04"),
    ] {
        let mut input = shift("2026-11-02");
        input[key] = json!(value);
        guest.check("POST", "attendance", input, 422).await;
    }
    guest
        .check("POST", "attendance", shift("2026-11-04"), 200)
        .await;
    let mut week = shift("2026-11-02");
    week["endDate"] = json!("2026-11-08");
    week["skipWeekends"] = json!(true);
    let counts = guest.check("POST", "attendance", week.clone(), 200).await.1;
    assert_eq!(counts, json!({"created":4,"skipped":3}));
    guest.check("POST", "attendance", week, 422).await;
    let mut later = shift("2026-11-04");
    later["startTime"] = json!("16:59");
    later["endTime"] = json!("19:00");
    guest.check("POST", "attendance", later.clone(), 422).await;
    later["startTime"] = json!("17:00");
    later["type"] = json!("half_day");
    guest.check("POST", "attendance", later, 200).await;
    let data = get(&owner).await;
    assert_eq!(
        data["members"][0],
        json!({"id":guest_id,"name":"Guest","color":"#2563EB","suspended":false})
    );
    assert_eq!(data["entries"].as_array().unwrap().len(), 6);
    let first = &data["entries"][0];
    assert_eq!(first["userId"], guest_id);
    assert_eq!(first["type"], "office");
    assert_eq!(first["note"], "Client support");
    assert_eq!(first["startTime"], "09:00");
    assert_eq!(first["endTime"], "17:00");
    assert_eq!(first["runStart"], "2026-11-02");
    assert_eq!(first["runEnd"], "2026-11-06");
    assert_eq!(data["entries"][3]["runEnd"], "2026-11-04");
}

#[sqlx::test]
#[ignore = "requires a disposable PostgreSQL instance"]
async fn move_and_resize_streak_with_preserved_ids_and_atomic_conflicts(db: PgPool) {
    let (owner, guest) = team(&api(db)).await;
    let mut input = shift("2026-11-09");
    input["endDate"] = json!("2026-11-11");
    guest.check("POST", "attendance", input, 200).await;
    let rows = get(&guest).await["entries"].clone();
    let first = rows[0]["id"].as_str().unwrap();
    let middle = rows[1]["id"].as_str().unwrap();
    let one = format!("attendance/{middle}");
    let drag = format!("{one}/move");
    let run = format!("attendance/run/{first}");
    let mut input = shift("2026-11-10");
    input["note"] = json!("Standup");
    guest.check("PUT", &one, input, 204).await;

    // Drag from the middle by a day. Two destinations are already in the run.
    owner
        .check("PATCH", &drag, json!({"date":"2026-11-11"}), 204)
        .await;
    let moved = get(&guest).await;
    for (i, date) in ["2026-11-10", "2026-11-11", "2026-11-12"]
        .iter()
        .enumerate()
    {
        let e = &moved["entries"][i];
        assert_eq!(e["id"], rows[i]["id"]);
        assert_eq!(e["date"], *date);
        assert_eq!(e["runStart"], "2026-11-10");
        assert_eq!(e["runEnd"], "2026-11-12");
    }
    assert_eq!(moved["entries"][1]["note"], "Standup");
    assert_eq!(moved["entries"][2]["note"], "Client support");
    let mut clash = shift("2026-11-14");
    clash["type"] = json!("leave");
    guest.check("POST", "attendance", clash, 200).await;
    let unchanged = get(&guest).await;
    guest
        .check("PATCH", &drag, json!({"date":"2026-11-13"}), 422)
        .await;
    let mut resize = shift("2026-11-12");
    resize["endDate"] = json!("2026-11-14");
    guest.check("PUT", &run, resize.clone(), 422).await;
    assert_eq!(get(&guest).await, unchanged);

    resize["date"] = json!("2026-11-16");
    resize["endDate"] = json!("2026-11-19");
    resize["type"] = json!("remote");
    guest.check("PUT", &run, resize.clone(), 204).await;
    let grown = get(&guest).await;
    assert_eq!(grown["entries"].as_array().unwrap().len(), 5);
    assert_eq!(grown["entries"][1]["id"], first);
    assert_eq!(grown["entries"][4]["runStart"], "2026-11-16");
    assert_eq!(grown["entries"][4]["type"], "remote");
    let edit = json!({"startTime":"10:00","endTime":"19:00","note":"Whole run"});
    owner.check("PUT", &run, edit, 204).await;
    assert_eq!(get(&guest).await["entries"][4]["startTime"], "10:00");
    resize["endDate"] = json!("2026-11-17");
    guest.check("PUT", &run, resize, 204).await;
    let shrunk = get(&guest).await;
    assert_eq!(shrunk["entries"].as_array().unwrap().len(), 3);
    assert_eq!(shrunk["entries"][1]["id"], first);
    guest.check("DELETE", &run, Value::Null, 204).await;
    let data = get(&guest).await;
    assert_eq!(data["entries"].as_array().unwrap().len(), 1);
    assert_eq!(data["entries"][0]["type"], "leave");
    let leftover = format!("attendance/{}", data["entries"][0]["id"].as_str().unwrap());
    guest.check("DELETE", &leftover, Value::Null, 204).await;
    assert_eq!(get(&guest).await["entries"], json!([]));
}

#[sqlx::test]
#[ignore = "requires a disposable PostgreSQL instance"]
async fn padded_month_and_locks_cover_the_complete_source_and_target(db: PgPool) {
    let (owner, guest) = team(&api(db)).await;
    let mut range = shift("2026-10-24");
    range["endDate"] = json!("2026-12-08");
    guest.check("POST", "attendance", range, 200).await;
    let data = get(&guest).await;
    let rows = data["entries"].as_array().unwrap();
    assert_eq!(rows.len(), 42);
    assert_eq!(rows.first().unwrap()["date"], "2026-10-26");
    assert_eq!(rows.last().unwrap()["date"], "2026-12-06");
    assert!(
        rows.iter()
            .all(|e| e["runStart"] == "2026-10-24" && e["runEnd"] == "2026-12-08")
    );
    let id = rows[10]["id"].as_str().unwrap();
    let one = format!("attendance/{id}");
    let run = format!("attendance/run/{id}");
    let drag = format!("{one}/move");
    let nov = json!({"month":"2026-11"});
    let dec = json!({"month":"2026-12"});
    guest
        .check("POST", "attendance/lock", nov.clone(), 403)
        .await;
    owner
        .check("POST", "attendance/lock", json!({"month":"invalid"}), 422)
        .await;
    owner
        .check("POST", "attendance/lock", dec.clone(), 204)
        .await;
    guest.check("DELETE", &run, Value::Null, 423).await;
    owner
        .check("PATCH", &drag, json!({"date":"2027-02-04"}), 423)
        .await;
    guest.check("PUT", &run, shift("2027-01-05"), 423).await;
    guest.check("PUT", &one, shift("2026-12-30"), 423).await;
    assert_eq!(get(&guest).await, data);
    let mut range = shift("2026-11-29");
    range["endDate"] = json!("2026-12-03");
    let counts = owner.check("POST", "attendance", range, 200).await.1;
    assert_eq!(counts, json!({"created":2,"skipped":3}));
    let after = get(&guest).await;
    let owner_id = owner.snapshot().await["user"]["id"].clone();
    let entry = after["entries"]
        .as_array()
        .unwrap()
        .iter()
        .find(|e| e["userId"] == owner_id)
        .unwrap();
    let owner_entry = entry["id"].as_str().unwrap();
    owner
        .check(
            "PATCH",
            &format!("attendance/{owner_entry}/move"),
            json!({"date":"2026-11-30"}),
            423,
        )
        .await;
    let mut resize = shift("2026-11-29");
    resize["endDate"] = json!("2026-12-01");
    owner
        .check("PUT", &format!("attendance/run/{owner_entry}"), resize, 423)
        .await;
    owner.check("POST", "attendance/unlock", dec, 204).await;
    owner
        .check("POST", "attendance/lock", nov.clone(), 204)
        .await;
    let locked = get(&guest).await;
    assert_eq!(locked["lock"]["lockedBy"], "Owner");
    assert!(locked["lock"]["lockedAt"].is_string());
    owner
        .check("POST", "attendance", shift("2026-11-25"), 423)
        .await;
    owner.check("PUT", &one, shift("2026-12-12"), 423).await;
    guest.check("DELETE", &one, Value::Null, 423).await;
    guest
        .check("POST", "attendance/unlock", nov.clone(), 403)
        .await;
    owner.check("POST", "attendance/unlock", nov, 204).await;
    guest.check("DELETE", &run, Value::Null, 204).await;
    assert_eq!(get(&guest).await["entries"].as_array().unwrap().len(), 2);
}

#[sqlx::test]
#[ignore = "requires a disposable PostgreSQL instance"]
async fn simultaneous_plots_do_not_double_book(db: PgPool) {
    let app = api(db);
    let mut owner = Client::new(&app);
    owner.sign_in("register", registration("Owner")).await;
    let mut first = shift("2026-11-02");
    first["endDate"] = json!("2026-11-03");
    let mut second = shift("2026-11-03");
    second["endDate"] = json!("2026-11-04");
    second["startTime"] = json!("10:00");
    let ((_, a), (_, b)) = tokio::join!(
        owner.check("POST", "attendance", first, 200),
        owner.check("POST", "attendance", second, 200)
    );
    assert_eq!(
        a["created"].as_u64().unwrap() + b["created"].as_u64().unwrap(),
        3
    );
    assert_eq!(
        a["skipped"].as_u64().unwrap() + b["skipped"].as_u64().unwrap(),
        1
    );
    assert_eq!(get(&owner).await["entries"].as_array().unwrap().len(), 3);
}

#[sqlx::test]
#[ignore = "requires a disposable PostgreSQL instance"]
async fn manager_holidays_and_suspended_member_visibility(db: PgPool) {
    let app = api(db);
    let (owner, guest) = team(&app).await;
    let mut outside = Client::new(&app);
    outside.sign_in("register", registration("Outside")).await;
    let path = "attendance/holidays";
    let mut holiday = json!({"date":"2026-11-14","type":"local","name":"City anniversary"});
    guest.check("POST", path, holiday.clone(), 403).await;
    owner.check("POST", path, holiday.clone(), 204).await;
    let data = get(&guest).await;
    let h = data["holidays"]
        .as_array()
        .unwrap()
        .iter()
        .find(|h| h["id"].is_string())
        .unwrap();
    let holiday_id = h["id"].as_str().unwrap();
    let custom = format!("{path}/{holiday_id}");
    assert_eq!(h["type"], "local");
    assert_eq!(h["name"], "City anniversary");
    holiday["type"] = json!("national");
    owner.check("POST", path, holiday.clone(), 422).await;
    holiday["type"] = json!("special");
    holiday["name"] = json!("Special day");
    owner.check("POST", path, holiday.clone(), 204).await;
    holiday["id"] = json!(holiday_id);
    assert!(
        get(&guest).await["holidays"]
            .as_array()
            .unwrap()
            .contains(&holiday)
    );
    guest.check("DELETE", &custom, Value::Null, 403).await;
    outside.check("DELETE", &custom, Value::Null, 404).await;
    owner.check("DELETE", &custom, Value::Null, 204).await;
    assert_eq!(
        get(&owner).await["holidays"],
        get(&outside).await["holidays"]
    );

    let guest_id = guest.snapshot().await["user"]["id"].clone();
    let mut input = shift("2026-11-18");
    input["userId"] = guest_id.clone();
    owner.check("POST", "attendance", input.clone(), 200).await;
    let data = get(&owner).await;
    let id = data["entries"][0]["id"].as_str().unwrap();
    let entry = format!("attendance/{id}");
    let member_path = format!("members/{}", guest_id.as_str().unwrap());
    owner
        .check("PATCH", &member_path, json!({"suspended":true}), 204)
        .await;
    guest.check("GET", NOV, Value::Null, 401).await;
    let data = get(&owner).await;
    assert_eq!(data["members"][0]["name"], "Guest");
    assert_eq!(data["members"][0]["suspended"], true);
    assert_eq!(data["entries"][0]["userId"], guest_id);
    input["date"] = json!("2026-11-19");
    owner.check("POST", "attendance", input.clone(), 422).await;
    owner.check("PUT", &entry, input, 422).await;
    owner
        .check(
            "PATCH",
            &format!("{entry}/move"),
            json!({"date":"2026-11-19"}),
            422,
        )
        .await;
    owner.check("DELETE", &entry, Value::Null, 204).await;
    assert_eq!(get(&owner).await["members"].as_array().unwrap().len(), 1);
}

#[sqlx::test]
#[ignore = "requires a disposable PostgreSQL instance"]
async fn explicit_admin_workspace_and_cross_tenant_boundaries(db: PgPool) {
    let mut state = config(db);
    let setup = crate::auth::token();
    state.setup_hash = Some(crate::auth::digest(&setup).try_into().unwrap());
    let app = router(state);
    let (owner, guest) = team(&app).await;
    let mut outside = Client::new(&app);
    outside.sign_in("register", registration("Outside")).await;
    let mut admin = Client::new(&app);
    let mut admin_input = registration("System");
    admin_input["token"] = json!(setup);
    admin.sign_in("admin/setup", admin_input).await;
    let owner_data = owner.snapshot().await;
    let tenant = owner_data["workspace"]["id"].as_str().unwrap();
    let outside_data = outside.snapshot().await;
    let foreign = outside_data["workspace"]["id"].as_str().unwrap();
    let system = admin.snapshot().await;
    let platform = system["workspace"]["id"].as_str().unwrap();
    let view = format!("{NOV}&workspaceId={tenant}");
    let create = format!("attendance?workspaceId={tenant}");
    let lock = json!({"month":"2026-11"});
    let mut input = shift("2026-11-06");
    input["userId"] = owner_data["user"]["id"].clone();
    admin.check("GET", NOV, Value::Null, 422).await;
    admin.check("POST", "attendance", input.clone(), 422).await;
    admin
        .check("POST", "attendance/lock", lock.clone(), 422)
        .await;
    admin
        .check(
            "GET",
            &format!("{NOV}&workspaceId={platform}"),
            Value::Null,
            404,
        )
        .await;
    outside.check("GET", &view, Value::Null, 403).await;
    outside.check("POST", &create, input.clone(), 403).await;
    owner
        .check(
            "POST",
            "attendance/lock",
            json!({"month":"2026-11", "workspaceId":foreign}),
            422,
        )
        .await;
    owner
        .check(
            "POST",
            &format!("attendance/lock?workspaceId={foreign}"),
            lock.clone(),
            403,
        )
        .await;
    guest.check("POST", "attendance", input.clone(), 403).await;
    outside
        .check("POST", "attendance", input.clone(), 422)
        .await;
    admin.check("POST", &create, shift("2026-11-07"), 422).await;
    let mut invalid = input.clone();
    for user in [&system, &outside_data] {
        invalid["userId"] = user["user"]["id"].clone();
        admin.check("POST", &create, invalid.clone(), 422).await;
    }
    admin.check("POST", &create, input.clone(), 200).await;
    let data = get(&guest).await;
    assert_eq!(data["members"].as_array().unwrap().len(), 2);
    assert_eq!(data, admin.check("GET", &view, Value::Null, 200).await.1);
    assert_eq!(get(&outside).await["entries"], json!([]));
    let id = data["entries"][0]["id"].as_str().unwrap();
    let entry = format!("attendance/{id}");
    for (path, method, body) in [
        (entry.clone(), "PUT", input.clone()),
        (entry.clone(), "DELETE", Value::Null),
        (format!("attendance/run/{id}"), "PUT", input.clone()),
        (format!("attendance/run/{id}"), "DELETE", Value::Null),
        (
            format!("{entry}/move"),
            "PATCH",
            json!({"date":"2026-11-10"}),
        ),
    ] {
        guest.check(method, &path, body.clone(), 403).await;
        outside.check(method, &path, body.clone(), 404).await;
        admin.check(method, &path, body.clone(), 422).await;
        admin
            .check(method, &format!("{path}?workspaceId={foreign}"), body, 404)
            .await;
    }
    assert_eq!(get(&owner).await, data);
    admin
        .check(
            "POST",
            &format!("attendance/lock?workspaceId={tenant}"),
            lock,
            204,
        )
        .await;
    assert_eq!(get(&guest).await["lock"]["lockedBy"], "System");
    assert_eq!(get(&outside).await["lock"], Value::Null);
    admin
        .check(
            "PATCH",
            &format!("admin/accounts/{tenant}"),
            json!({"suspended":true}),
            204,
        )
        .await;
    admin.check("GET", &view, Value::Null, 404).await;
    admin.check("POST", &create, input, 404).await;
}
