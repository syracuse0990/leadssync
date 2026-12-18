//! Owner-only settings. The workspace lock serializes template edits with new
//! projects and permission changes with writes to projects and their tasks.

use std::collections::HashSet;

use axum::{
    Json, Router,
    extract::{Path, State},
    http::StatusCode,
    routing::{get, post, put},
};
use serde::{Deserialize, Serialize};
use sqlx::{FromRow, Postgres, Transaction};
use uuid::Uuid;

use crate::{
    App,
    auth::Actor,
    error::{ApiError, Result, check_color, check_text},
    limits,
};

pub fn routes() -> Router<App> {
    Router::new()
        .route("/api/maintenance", get(index))
        .route("/api/default-statuses", post(create))
        .route("/api/default-statuses/{id}", put(update).delete(remove))
        .route("/api/default-statuses/reorder", post(reorder))
        .route("/api/projects/{id}/access", put(set_access))
}

#[derive(Serialize, Deserialize, FromRow)]
#[serde(rename_all(serialize = "camelCase"))]
pub struct Status {
    id: String,
    name: String,
    color: String,
    is_closed: bool,
}

#[derive(Serialize, FromRow)]
#[serde(rename_all = "camelCase")]
struct ProjectAccess {
    id: Uuid,
    name: String,
    color: String,
    key: String,
    visible_to_all: bool,
    member_ids: Vec<Uuid>,
}

#[derive(Serialize, FromRow)]
struct Member {
    id: Uuid,
    name: String,
    email: String,
}

#[derive(Serialize)]
struct Maintenance {
    statuses: Vec<Status>,
    projects: Vec<ProjectAccess>,
    members: Vec<Member>,
}

async fn index(State(app): State<App>, actor: Actor) -> Result<Json<Maintenance>> {
    actor.require_owner()?;
    let mut tx = app.db.begin().await?;
    sqlx::query("SET TRANSACTION ISOLATION LEVEL REPEATABLE READ, READ ONLY")
        .execute(&mut *tx)
        .await?;
    let statuses = sqlx::query_as(
        "SELECT id, name, color, is_closed FROM default_statuses
         WHERE workspace_id = $1 ORDER BY position",
    )
    .bind(actor.workspace_id)
    .fetch_all(&mut *tx)
    .await?;
    let members = sqlx::query_as(
        "SELECT id, name, email FROM users
         WHERE workspace_id = $1 AND role = 'member' AND NOT suspended ORDER BY name, id",
    )
    .bind(actor.workspace_id)
    .fetch_all(&mut *tx)
    .await?;
    let projects = sqlx::query_as(
        "SELECT p.id, p.name, p.color, p.key, p.visible_to_all,
            ARRAY(SELECT m.user_id FROM project_members m
                  JOIN users u ON u.workspace_id = m.workspace_id AND u.id = m.user_id
                  WHERE m.workspace_id = p.workspace_id AND m.project_id = p.id
                    AND u.role = 'member' AND NOT u.suspended ORDER BY m.user_id) AS member_ids
         FROM projects p
         LEFT JOIN project_stars s ON s.workspace_id = p.workspace_id
                                    AND s.project_id = p.id AND s.user_id = $2
         WHERE p.workspace_id = $1
         ORDER BY s.position DESC NULLS LAST, p.sidebar_position",
    )
    .bind(actor.workspace_id)
    .bind(actor.id)
    .fetch_all(&mut *tx)
    .await?;
    tx.commit().await?;
    Ok(Json(Maintenance {
        statuses,
        projects,
        members,
    }))
}

async fn write(app: &App, actor: &Actor) -> Result<Transaction<'static, Postgres>> {
    actor.require_owner()?;
    let mut tx = app.db.begin().await?;
    limits::lock_workspace(&mut tx, actor.workspace_id).await?;
    Ok(tx)
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct StatusInput {
    name: String,
    color: String,
    is_closed: bool,
}

impl StatusInput {
    fn validate(&self) -> Result<()> {
        check_text(
            self.name.trim(),
            1,
            255,
            "Enter a status name of up to 255 characters.",
        )?;
        check_color(&self.color)
    }
}

async fn create(
    State(app): State<App>,
    actor: Actor,
    Json(input): Json<StatusInput>,
) -> Result<StatusCode> {
    let mut tx = write(&app, &actor).await?;
    input.validate()?;
    sqlx::query(
        "INSERT INTO default_statuses (workspace_id, name, color, is_closed, position)
         SELECT $1, $2, $3, $4, coalesce(max(position), 0) + 1
         FROM default_statuses WHERE workspace_id = $1",
    )
    .bind(actor.workspace_id)
    .bind(input.name.trim())
    .bind(input.color)
    .bind(input.is_closed)
    .execute(&mut *tx)
    .await?;
    tx.commit().await?;
    Ok(StatusCode::NO_CONTENT)
}

async fn update(
    State(app): State<App>,
    actor: Actor,
    Path(id): Path<String>,
    Json(input): Json<StatusInput>,
) -> Result<StatusCode> {
    let mut tx = write(&app, &actor).await?;
    input.validate()?;
    check_text(&id, 1, 36, "Invalid status ID.")?;
    sqlx::query(
        "UPDATE default_statuses SET name = $3, color = $4, is_closed = $5
         WHERE workspace_id = $1 AND id = $2 RETURNING id",
    )
    .bind(actor.workspace_id)
    .bind(id)
    .bind(input.name.trim())
    .bind(input.color)
    .bind(input.is_closed)
    .fetch_one(&mut *tx)
    .await?;
    tx.commit().await?;
    Ok(StatusCode::NO_CONTENT)
}

async fn remove(
    State(app): State<App>,
    actor: Actor,
    Path(id): Path<String>,
) -> Result<StatusCode> {
    let mut tx = write(&app, &actor).await?;
    check_text(&id, 1, 36, "Invalid status ID.")?;
    sqlx::query("DELETE FROM default_statuses WHERE workspace_id = $1 AND id = $2 RETURNING id")
        .bind(actor.workspace_id)
        .bind(id)
        .fetch_one(&mut *tx)
        .await?;
    tx.commit().await?;
    Ok(StatusCode::NO_CONTENT)
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct Order {
    ids: Vec<String>,
}

async fn reorder(
    State(app): State<App>,
    actor: Actor,
    Json(order): Json<Order>,
) -> Result<StatusCode> {
    let mut tx = write(&app, &actor).await?;
    let current: Vec<String> =
        sqlx::query_scalar("SELECT id FROM default_statuses WHERE workspace_id = $1")
            .bind(actor.workspace_id)
            .fetch_all(&mut *tx)
            .await?;
    let requested: HashSet<_> = order.ids.iter().collect();
    if order.ids.is_empty()
        || order.ids.len() != current.len()
        || !current.iter().all(|id| requested.contains(id))
    {
        return Err(ApiError::invalid(
            "Include each current status exactly once.",
        ));
    }
    sqlx::query(
        "UPDATE default_statuses s SET position = requested.ord::integer
         FROM unnest($2::text[]) WITH ORDINALITY requested(id, ord)
         WHERE s.workspace_id = $1 AND s.id = requested.id",
    )
    .bind(actor.workspace_id)
    .bind(order.ids)
    .execute(&mut *tx)
    .await?;
    tx.commit().await?;
    Ok(StatusCode::NO_CONTENT)
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct Access {
    visible_to_all: bool,
    member_ids: Vec<Uuid>,
}

async fn set_access(
    State(app): State<App>,
    actor: Actor,
    Path(id): Path<Uuid>,
    Json(input): Json<Access>,
) -> Result<StatusCode> {
    let mut tx = write(&app, &actor).await?;
    if input.visible_to_all && !input.member_ids.is_empty() {
        return Err(ApiError::invalid("Choose all members or a specific list."));
    }
    sqlx::query(
        "UPDATE projects SET visible_to_all = $3 WHERE workspace_id = $1 AND id = $2 RETURNING id",
    )
    .bind(actor.workspace_id)
    .bind(id)
    .bind(input.visible_to_all)
    .fetch_one(&mut *tx)
    .await?;
    sqlx::query("DELETE FROM project_members WHERE workspace_id = $1 AND project_id = $2")
        .bind(actor.workspace_id)
        .bind(id)
        .execute(&mut *tx)
        .await?;
    let inserted = sqlx::query(
        "INSERT INTO project_members (workspace_id, project_id, user_id)
         SELECT workspace_id, $2, id FROM users WHERE workspace_id = $1
         AND role = 'member' AND NOT suspended AND id = ANY($3)",
    )
    .bind(actor.workspace_id)
    .bind(id)
    .bind(&input.member_ids)
    .execute(&mut *tx)
    .await?;
    if inserted.rows_affected() != input.member_ids.len() as u64 {
        return Err(ApiError::invalid(
            "Select only active workspace members, once each.",
        ));
    }
    tx.commit().await?;
    Ok(StatusCode::NO_CONTENT)
}
