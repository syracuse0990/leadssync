//! The directory exposes counts, never task or project content. Customer reads
//! use the same visible project set as the user's workspace snapshot.

mod invitations;

use axum::{
    Json, Router,
    extract::{Path, State},
    http::StatusCode,
    routing::{delete, get, post, put},
};
use chrono::{DateTime, Utc};
use serde::{Deserialize, Serialize};
use sqlx::{FromRow, Postgres, Transaction};
use uuid::Uuid;

use crate::{
    App,
    auth::Actor,
    error::{ApiError, Result, check_color, check_name},
    limits, projects,
};
pub use invitations::redeem;

pub fn routes() -> Router<App> {
    Router::new()
        .route("/api/team", get(directory))
        .route("/api/team/{id}", put(edit).delete(remove))
        .route("/api/invites", post(invitations::create))
        .route("/api/invites/{id}", delete(invitations::revoke))
        .route(
            "/api/team/requests/{id}/approve",
            post(invitations::approve),
        )
        .route("/api/team/requests/{id}/reject", post(invitations::reject))
}

#[derive(Serialize, FromRow)]
#[serde(rename_all = "camelCase")]
struct Person {
    id: Uuid,
    name: String,
    email: String,
    role: String,
    created_at: DateTime<Utc>,
    verified: bool,
    suspended: bool,
    avatar_color: Option<String>,
    workspace_id: Uuid,
    workspace_name: String,
    project_count: i64,
    task_count: i64,
    open_count: i64,
}

#[derive(Serialize, FromRow)]
#[serde(rename_all = "camelCase")]
struct Pending {
    id: Uuid,
    name: String,
    email: String,
    created_at: DateTime<Utc>,
    avatar_color: Option<String>,
    workspace_id: Uuid,
    workspace_name: String,
}

#[derive(Serialize, FromRow)]
#[serde(rename_all = "camelCase")]
struct Invite {
    id: Uuid,
    email: Option<String>,
    created_at: DateTime<Utc>,
    expires_at: DateTime<Utc>,
    require_approval: bool,
}

#[derive(Serialize)]
struct Directory {
    users: Vec<Person>,
    pending: Vec<Pending>,
    invites: Vec<Invite>,
}

async fn directory(State(app): State<App>, actor: Actor) -> Result<Json<Directory>> {
    let mut tx = app.db.begin().await?;
    sqlx::query("SET TRANSACTION ISOLATION LEVEL REPEATABLE READ, READ ONLY")
        .execute(&mut *tx)
        .await?;
    let (tenant, visible) = if actor.require_admin().is_ok() {
        (None, None)
    } else {
        actor.require_customer()?;
        (
            Some(actor.workspace_id),
            Some(projects::visible_ids(&mut tx, &actor).await?),
        )
    };
    let users = sqlx::query_as(
        "WITH visible AS (
           SELECT id, workspace_id, visible_to_all FROM projects
           WHERE ($1::uuid IS NULL OR workspace_id=$1) AND ($2::uuid[] IS NULL OR id=ANY($2))
         ), assigned AS (
           SELECT t.workspace_id, t.assignee_id, count(*) AS total,
                  count(*) FILTER (WHERE NOT s.is_closed) AS active
           FROM tasks t
           JOIN visible v ON v.workspace_id=t.workspace_id AND v.id=t.project_id
           JOIN project_statuses s ON s.workspace_id=t.workspace_id AND s.project_id=t.project_id AND s.id=t.status
           WHERE t.assignee_id IS NOT NULL
           GROUP BY t.workspace_id, t.assignee_id
         )
         SELECT u.id, u.name, u.email, u.role, u.created_at, u.verified,
                (u.suspended OR w.suspended) AS suspended, u.avatar_color,
                w.id AS workspace_id, w.name AS workspace_name,
                (SELECT count(*) FROM visible v
                 WHERE v.workspace_id=u.workspace_id AND (u.role='owner' OR v.visible_to_all OR EXISTS (
                    SELECT 1 FROM project_members m WHERE m.workspace_id=v.workspace_id
                    AND m.project_id=v.id AND m.user_id=u.id
                 ))) AS project_count,
                coalesce(a.total,0) AS task_count, coalesce(a.active,0) AS open_count
         FROM users u JOIN workspaces w ON w.id=u.workspace_id
         LEFT JOIN assigned a ON a.workspace_id=u.workspace_id AND a.assignee_id=u.id
         WHERE u.role IN ('owner','member') AND ($1 IS NULL OR u.workspace_id=$1)
         ORDER BY w.name, w.id, (u.role='owner') DESC, lower(u.name), u.id",
    )
    .bind(tenant)
    .bind(visible)
    .fetch_all(&mut *tx)
    .await?;
    let mut pending = Vec::new();
    let mut invites = Vec::new();
    if actor.require_owner().is_ok() {
        pending = sqlx::query_as(
            "SELECT r.id, r.name, r.email, r.created_at, r.avatar_color,
                    r.workspace_id, w.name AS workspace_name
             FROM membership_requests r JOIN workspaces w ON w.id=r.workspace_id
             WHERE r.workspace_id=$1 ORDER BY r.created_at, r.id",
        )
        .bind(actor.workspace_id)
        .fetch_all(&mut *tx)
        .await?;
        invites = sqlx::query_as(
            "SELECT id, email, created_at, expires_at, require_approval
             FROM invites WHERE workspace_id=$1 AND expires_at>now()
             ORDER BY created_at DESC, id",
        )
        .bind(actor.workspace_id)
        .fetch_all(&mut *tx)
        .await?;
    }
    tx.commit().await?;
    Ok(Json(Directory {
        users,
        pending,
        invites,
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
struct Profile {
    name: String,
    avatar_color: Option<String>,
}

async fn edit(
    State(app): State<App>,
    actor: Actor,
    Path(id): Path<Uuid>,
    Json(profile): Json<Profile>,
) -> Result<StatusCode> {
    let mut tx = write(&app, &actor).await?;
    check_name(&profile.name)?;
    if let Some(color) = &profile.avatar_color {
        check_color(color)?;
    }
    sqlx::query(
        "UPDATE users SET name=$3, avatar_color=$4
         WHERE workspace_id=$1 AND id=$2 AND role='member' RETURNING id",
    )
    .bind(actor.workspace_id)
    .bind(id)
    .bind(profile.name.trim())
    .bind(profile.avatar_color)
    .fetch_one(&mut *tx)
    .await?;
    tx.commit().await?;
    Ok(StatusCode::NO_CONTENT)
}

async fn remove(State(app): State<App>, actor: Actor, Path(id): Path<Uuid>) -> Result<StatusCode> {
    let mut tx = write(&app, &actor).await?;
    sqlx::query(
        "SELECT id FROM users WHERE workspace_id=$1 AND id=$2 AND role='member' FOR UPDATE",
    )
    .bind(actor.workspace_id)
    .bind(id)
    .fetch_one(&mut *tx)
    .await?;
    // Explicitly protect scheduling history too. The original attendance FKs
    // would otherwise cascade or erase attribution when a user is deleted.
    let linked: bool = sqlx::query_scalar(
        "SELECT EXISTS(SELECT FROM tasks WHERE workspace_id=$1 AND (assignee_id=$2 OR created_by=$2))
             OR EXISTS(SELECT FROM comments WHERE workspace_id=$1 AND author_id=$2)
             OR EXISTS(SELECT FROM activities WHERE workspace_id=$1 AND author_id=$2)
             OR EXISTS(SELECT FROM attendance_entries WHERE workspace_id=$1 AND (user_id=$2 OR created_by=$2))
             OR EXISTS(SELECT FROM attendance_locks WHERE workspace_id=$1 AND locked_by=$2)
             OR EXISTS(SELECT FROM attendance_holidays WHERE workspace_id=$1 AND created_by=$2)",
    )
    .bind(actor.workspace_id)
    .bind(id)
    .fetch_one(&mut *tx)
    .await?;
    if linked {
        return Err(ApiError::conflict(
            "This member has tasks or history. Suspend their access to keep those records intact.",
        ));
    }
    sqlx::query("DELETE FROM users WHERE workspace_id=$1 AND id=$2 AND role='member'")
        .bind(actor.workspace_id)
        .bind(id)
        .execute(&mut *tx)
        .await?;
    tx.commit().await?;
    Ok(StatusCode::NO_CONTENT)
}
