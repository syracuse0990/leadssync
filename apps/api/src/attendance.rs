//! Attendance is a workspace calendar. All writers take the same workspace
//! row lock before checking membership, month locks, streaks or collisions.

mod holidays;
mod shifts;

use axum::{
    Json, Router,
    extract::{FromRequestParts, Query},
    http::{StatusCode, request::Parts},
    routing::{delete, get, patch, post, put},
};
use chrono::{DateTime, Datelike, Days, Months, NaiveDate, Utc};
use serde::{Deserialize, Serialize};
use sqlx::{FromRow, PgConnection, PgPool, Postgres, Transaction};
use uuid::Uuid;

use crate::{
    App,
    auth::Actor,
    error::{ApiError, Result},
};

pub fn routes() -> Router<App> {
    Router::new()
        .route("/api/attendance", get(calendar).post(shifts::create))
        .route(
            "/api/attendance/{id}",
            put(shifts::edit).delete(shifts::delete),
        )
        .route(
            "/api/attendance/run/{id}",
            put(shifts::edit_run).delete(shifts::delete_run),
        )
        .route("/api/attendance/{id}/move", patch(shifts::move_run))
        .route("/api/attendance/lock", post(lock))
        .route("/api/attendance/unlock", post(unlock))
        .route("/api/attendance/holidays", post(holidays::save))
        .route("/api/attendance/holidays/{id}", delete(holidays::remove))
        .route("/api/preferences/attendance-color", patch(color))
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct Selection {
    workspace_id: Option<Uuid>,
    month: Option<String>,
}

struct Calendar {
    db: PgPool,
    workspace: Uuid,
    actor: Uuid,
    manager: bool,
    month: Option<String>,
}

impl FromRequestParts<App> for Calendar {
    type Rejection = ApiError;

    async fn from_request_parts(parts: &mut Parts, app: &App) -> Result<Self> {
        let actor = Actor::from_request_parts(parts, app).await?;
        let Query(selection) = Query::<Selection>::try_from_uri(&parts.uri)
            .map_err(|_| ApiError::invalid("Choose a valid workspace."))?;
        let admin = actor.require_admin().is_ok();
        let workspace = if admin {
            selection
                .workspace_id
                .ok_or(ApiError::invalid("Select a workspace first."))?
        } else {
            actor.require_customer()?;
            if selection
                .workspace_id
                .is_some_and(|id| id != actor.workspace_id)
            {
                return Err(ApiError(
                    StatusCode::FORBIDDEN,
                    "You can only access your own calendar.",
                ));
            }
            actor.workspace_id
        };
        Ok(Self {
            db: app.db.clone(),
            workspace,
            actor: actor.id,
            manager: admin || actor.require_owner().is_ok(),
            month: selection.month,
        })
    }
}

impl Calendar {
    fn require_manager(&self) -> Result<()> {
        if !self.manager {
            return Err(ApiError(
                StatusCode::FORBIDDEN,
                "Only an administrator can manage this calendar.",
            ));
        }
        Ok(())
    }

    // Validate the selection inside the read snapshot or after acquiring
    // the write lock. The system workspace never has a customer owner.
    async fn check_access(&self, db: &mut PgConnection) -> Result<String> {
        Ok(sqlx::query_scalar(
            "SELECT actor.attendance_color FROM users actor
             JOIN workspaces w ON w.id=$1 AND NOT w.suspended
             JOIN users owner ON owner.workspace_id=w.id AND owner.role='owner'
             WHERE actor.id=$2 AND NOT actor.suspended
               AND (actor.workspace_id=w.id OR actor.role='super_admin')",
        )
        .bind(self.workspace)
        .bind(self.actor)
        .fetch_one(db)
        .await?)
    }

    async fn write(&self) -> Result<Transaction<'static, Postgres>> {
        let mut tx = self.db.begin().await?;
        crate::limits::lock_workspace(&mut tx, self.workspace).await?;
        self.check_access(&mut tx).await?;
        Ok(tx)
    }
}

fn valid_date(date: NaiveDate) -> Result<NaiveDate> {
    if !(2000..=2100).contains(&date.year()) {
        return Err(ApiError::invalid("Choose a date between 2000 and 2100."));
    }
    Ok(date)
}

fn parse_date(value: &str) -> Result<NaiveDate> {
    let date = value
        .parse::<NaiveDate>()
        .ok()
        .filter(|day| day.to_string() == value)
        .ok_or(ApiError::invalid(
            "Enter a valid date in YYYY-MM-DD format.",
        ))?;
    valid_date(date)
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct Month {
    month: String,
}

fn parse_month(value: &str) -> Result<NaiveDate> {
    parse_date(&format!("{value}-01"))
        .map_err(|_| ApiError::invalid("Choose a valid month from 2000-01 to 2100-12."))
}

#[derive(Serialize, FromRow)]
struct Member {
    id: Uuid,
    name: String,
    color: String,
    suspended: bool,
}

#[derive(Serialize, FromRow)]
#[serde(rename_all = "camelCase")]
struct Lock {
    locked_by: String,
    locked_at: DateTime<Utc>,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct Snapshot {
    entries: Vec<shifts::Entry>,
    members: Vec<Member>,
    holidays: Vec<holidays::Holiday>,
    lock: Option<Lock>,
    my_color: String,
}

async fn calendar(scope: Calendar) -> Result<Json<Snapshot>> {
    let month = parse_month(scope.month.as_deref().unwrap_or_default())?;
    let last = month + Months::new(1) - Days::new(1);
    let from = month - Days::new(month.weekday().num_days_from_monday().into());
    let to = last + Days::new((6 - last.weekday().num_days_from_monday()).into());
    let mut tx = scope.db.begin().await?;
    sqlx::query("SET TRANSACTION ISOLATION LEVEL REPEATABLE READ, READ ONLY")
        .execute(&mut *tx)
        .await?;
    let my_color = scope.check_access(&mut tx).await?;
    let entries = sqlx::query_as(
        "SELECT * FROM attendance_runs WHERE workspace_id=$1 AND date BETWEEN $2 AND $3
         ORDER BY date, start_time, user_id",
    )
    .bind(scope.workspace)
    .bind(from)
    .bind(to)
    .fetch_all(&mut *tx)
    .await?;
    let members = sqlx::query_as(
        "SELECT id, name, attendance_color AS color, suspended FROM users u
         WHERE workspace_id=$1 AND role IN ('owner','member')
           AND (NOT suspended OR EXISTS (
             SELECT 1 FROM attendance_entries WHERE workspace_id=$1 AND user_id=u.id
               AND date BETWEEN $2 AND $3
           ))
         ORDER BY name, id",
    )
    .bind(scope.workspace)
    .bind(from)
    .bind(to)
    .fetch_all(&mut *tx)
    .await?;
    let lock = sqlx::query_as(
        "SELECT coalesce(u.name, 'Administrator') AS locked_by, l.locked_at
         FROM attendance_locks l LEFT JOIN users u ON u.id=l.locked_by
         WHERE l.workspace_id=$1 AND l.month=$2",
    )
    .bind(scope.workspace)
    .bind(month)
    .fetch_optional(&mut *tx)
    .await?;
    let holidays = holidays::list(&mut tx, scope.workspace, from, to).await?;
    tx.commit().await?;
    Ok(Json(Snapshot {
        entries,
        members,
        holidays,
        lock,
        my_color,
    }))
}

async fn lock(scope: Calendar, Json(input): Json<Month>) -> Result<StatusCode> {
    scope.require_manager()?;
    let month = parse_month(&input.month)?;
    let mut tx = scope.write().await?;
    sqlx::query(
        "INSERT INTO attendance_locks (workspace_id,month,locked_by) VALUES ($1,$2,$3)
         ON CONFLICT (workspace_id,month) DO UPDATE SET locked_by=$3, locked_at=now()",
    )
    .bind(scope.workspace)
    .bind(month)
    .bind(scope.actor)
    .execute(&mut *tx)
    .await?;
    tx.commit().await?;
    Ok(StatusCode::NO_CONTENT)
}

async fn unlock(scope: Calendar, Json(input): Json<Month>) -> Result<StatusCode> {
    scope.require_manager()?;
    let month = parse_month(&input.month)?;
    let mut tx = scope.write().await?;
    sqlx::query("DELETE FROM attendance_locks WHERE workspace_id=$1 AND month=$2")
        .bind(scope.workspace)
        .bind(month)
        .execute(&mut *tx)
        .await?;
    tx.commit().await?;
    Ok(StatusCode::NO_CONTENT)
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct Color {
    color: String,
}

async fn color(scope: Calendar, Json(input): Json<Color>) -> Result<StatusCode> {
    if !input
        .color
        .strip_prefix('#')
        .is_some_and(|hex| hex.len() == 6 && hex.bytes().all(|b| b.is_ascii_hexdigit()))
    {
        return Err(ApiError::invalid(
            "Enter a schedule color in #RRGGBB format.",
        ));
    }
    let mut tx = scope.write().await?;
    sqlx::query("UPDATE users SET attendance_color=$1 WHERE id=$2")
        .bind(input.color.to_ascii_uppercase())
        .bind(scope.actor)
        .execute(&mut *tx)
        .await?;
    tx.commit().await?;
    Ok(StatusCode::NO_CONTENT)
}
