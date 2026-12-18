use axum::{Json, extract::Path, http::StatusCode};
use chrono::{Datelike, Days, NaiveDate};
use serde::{Deserialize, Serialize};
use sqlx::{FromRow, PgConnection};
use uuid::Uuid;

use super::{Calendar, parse_date};
use crate::error::{ApiError, Result, check_text};

#[derive(Serialize, FromRow)]
pub(super) struct Holiday {
    id: Option<Uuid>,
    date: NaiveDate,
    name: String,
    r#type: String,
}

pub(super) async fn list(
    db: &mut PgConnection,
    workspace: Uuid,
    from: NaiveDate,
    to: NaiveDate,
) -> Result<Vec<Holiday>> {
    let mut holidays = national(from, to);
    let custom = sqlx::query_as::<_, Holiday>(
        "SELECT id,date,name,type FROM attendance_holidays WHERE workspace_id=$1 AND date BETWEEN $2 AND $3",
    )
    .bind(workspace)
    .bind(from)
    .bind(to)
    .fetch_all(db)
    .await?;
    holidays.extend(custom);
    holidays.sort_by_key(|h| h.date);
    Ok(holidays)
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
pub(super) struct Input {
    date: String,
    name: String,
    r#type: String,
}

pub(super) async fn save(scope: Calendar, Json(input): Json<Input>) -> Result<StatusCode> {
    scope.require_manager()?;
    let date = parse_date(&input.date)?;
    check_text(
        input.name.trim(),
        1,
        120,
        "Enter a holiday name of up to 120 characters.",
    )?;
    if !matches!(input.r#type.as_str(), "local" | "special") {
        return Err(ApiError::invalid("Choose a local or special holiday."));
    }
    let mut tx = scope.write().await?;
    sqlx::query(
        "INSERT INTO attendance_holidays (workspace_id,date,name,type,created_by)
         VALUES ($1,$2,$3,$4,$5)
         ON CONFLICT (workspace_id,date) DO UPDATE SET name=$3,type=$4,created_by=$5",
    )
    .bind(scope.workspace)
    .bind(date)
    .bind(input.name.trim())
    .bind(input.r#type)
    .bind(scope.actor)
    .execute(&mut *tx)
    .await?;
    tx.commit().await?;
    Ok(StatusCode::NO_CONTENT)
}

pub(super) async fn remove(scope: Calendar, Path(id): Path<Uuid>) -> Result<StatusCode> {
    scope.require_manager()?;
    let mut tx = scope.write().await?;
    sqlx::query("DELETE FROM attendance_holidays WHERE workspace_id=$1 AND id=$2 RETURNING id")
        .bind(scope.workspace)
        .bind(id)
        .fetch_one(&mut *tx)
        .await?;
    tx.commit().await?;
    Ok(StatusCode::NO_CONTENT)
}

// Philippine calendar from Leadstasker. Proclamation-specific dates can be
// added by the workspace administrator as special holidays.
const FIXED: &[(u32, u32, &str)] = &[
    (1, 1, "New Year's Day"),
    (2, 25, "EDSA People Power Revolution Anniversary"),
    (4, 9, "Araw ng Kagitingan"),
    (5, 1, "Labor Day"),
    (6, 12, "Independence Day"),
    (8, 21, "Ninoy Aquino Day"),
    (11, 1, "All Saints' Day"),
    (11, 2, "All Souls' Day"),
    (11, 30, "Bonifacio Day"),
    (12, 8, "Feast of the Immaculate Conception"),
    (12, 25, "Christmas Day"),
    (12, 30, "Rizal Day"),
    (12, 31, "New Year's Eve"),
];

fn national(from: NaiveDate, to: NaiveDate) -> Vec<Holiday> {
    let mut holidays = Vec::new();
    for year in from.year()..=to.year() {
        let date = |month, day| NaiveDate::from_ymd_opt(year, month, day).unwrap();
        let mut dates = FIXED
            .iter()
            .map(|&(month, day, name)| (date(month, day), name))
            .collect::<std::collections::BTreeMap<_, _>>();
        let august_end = date(8, 31);
        let monday = august_end - Days::new(august_end.weekday().num_days_from_monday().into());
        dates.insert(monday, "National Heroes Day");
        let easter = easter_sunday(year);
        dates.insert(easter - Days::new(3), "Maundy Thursday");
        dates.insert(easter - Days::new(2), "Good Friday");
        for (&date, &name) in dates.range(from..=to) {
            holidays.push(Holiday {
                id: None,
                date,
                name: name.into(),
                r#type: "national".into(),
            });
        }
    }
    holidays
}

// Gregorian computus (Meeus/Jones/Butcher), independent of time zones.
fn easter_sunday(year: i32) -> NaiveDate {
    let a = year % 19;
    let b = year / 100;
    let c = year % 100;
    let d = b / 4;
    let e = b % 4;
    let f = (b + 8) / 25;
    let g = (b - f + 1) / 3;
    let h = (19 * a + b - d - g + 15) % 30;
    let i = c / 4;
    let k = c % 4;
    let l = (32 + 2 * e + 2 * i - h - k) % 7;
    let m = (a + 11 * h + 22 * l) / 451;
    let n = (h + l - 7 * m + 114) as u32;
    NaiveDate::from_ymd_opt(year, n / 31, n % 31 + 1).unwrap()
}

#[test]
fn fixed_and_movable_holidays_across_years() {
    let days = national(
        parse_date("2026-04-01").unwrap(),
        parse_date("2027-01-01").unwrap(),
    );
    for (date, name) in [
        ("2026-04-02", "Maundy Thursday"),
        ("2026-04-03", "Good Friday"),
        ("2026-08-31", "National Heroes Day"),
        ("2026-11-30", "Bonifacio Day"),
        ("2027-01-01", "New Year's Day"),
    ] {
        assert!(
            days.iter()
                .any(|h| h.date.to_string() == date && h.name == name)
        );
    }
}
