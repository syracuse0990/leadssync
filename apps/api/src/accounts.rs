//! Platform administration never returns project or task content. The owner
//! endpoint derives the account from its authenticated actor, not path input.

use axum::{
    Json,
    extract::{Path, State},
    http::StatusCode,
};
use chrono::{DateTime, Utc};
use serde::{Deserialize, Serialize};
use sqlx::{FromRow, PgPool};
use uuid::Uuid;

use crate::{
    App,
    auth::Actor,
    error::{ApiError, Result},
};

#[derive(Serialize, FromRow)]
#[serde(rename_all = "camelCase")]
struct Account {
    id: Uuid,
    name: String,
    kind: String,
    owner_name: String,
    owner_email: String,
    user_count: i64,
    project_count: i64,
    suspended: bool,
    created_at: DateTime<Utc>,
}

#[derive(Serialize, FromRow)]
#[serde(rename_all = "camelCase")]
struct Audit {
    id: Uuid,
    actor_name: String,
    account_name: String,
    action: String,
    created_at: DateTime<Utc>,
}

#[derive(Serialize)]
pub struct Accounts {
    accounts: Vec<Account>,
    audit: Vec<Audit>,
}

pub async fn list(State(app): State<App>, actor: Actor) -> Result<Json<Accounts>> {
    actor.require_admin()?;
    let mut tx = app.db.begin().await?;
    sqlx::query("SET TRANSACTION ISOLATION LEVEL REPEATABLE READ, READ ONLY")
        .execute(&mut *tx)
        .await?;
    let accounts = sqlx::query_as(
        "SELECT w.id, w.name, w.kind, w.created_at, w.suspended, u.name AS owner_name,
            u.email AS owner_email,
            (SELECT count(*) FROM users WHERE workspace_id = w.id) AS user_count,
            (SELECT count(*) FROM projects WHERE workspace_id = w.id) AS project_count
         FROM workspaces w JOIN users u ON u.workspace_id = w.id AND u.role = 'owner'
         ORDER BY w.created_at DESC, w.id",
    )
    .fetch_all(&mut *tx)
    .await?;
    let audit = sqlx::query_as(
        "SELECT id, actor_name, account_name, action, created_at FROM account_audit
         ORDER BY created_at DESC, id DESC LIMIT 100",
    )
    .fetch_all(&mut *tx)
    .await?;
    tx.commit().await?;
    Ok(Json(Accounts { accounts, audit }))
}

#[derive(Serialize, FromRow)]
#[serde(rename_all = "camelCase")]
struct User {
    id: Uuid,
    name: String,
    email: String,
    role: String,
    verified: bool,
    suspended: bool,
    created_at: DateTime<Utc>,
}

#[derive(Serialize)]
pub struct Users {
    users: Vec<User>,
}

async fn users(db: &PgPool, account: Uuid) -> Result<Json<Users>> {
    let users = sqlx::query_as(
        "SELECT id,name,email,role,verified,suspended,created_at FROM users
         WHERE workspace_id=$1 AND role IN ('owner','member')
         ORDER BY (role='owner') DESC, created_at, id",
    )
    .bind(account)
    .fetch_all(db)
    .await?;
    if users.is_empty() {
        return Err(ApiError::NOT_FOUND);
    }
    Ok(Json(Users { users }))
}

pub async fn inspect(
    State(app): State<App>,
    actor: Actor,
    Path(id): Path<Uuid>,
) -> Result<Json<Users>> {
    actor.require_admin()?;
    users(&app.db, id).await
}

pub async fn members(State(app): State<App>, actor: Actor) -> Result<Json<Users>> {
    actor.require_owner()?;
    users(&app.db, actor.workspace_id).await
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Suspension {
    suspended: bool,
}

pub async fn status(
    State(app): State<App>,
    actor: Actor,
    Path(id): Path<Uuid>,
    Json(input): Json<Suspension>,
) -> Result<StatusCode> {
    actor.require_admin()?;
    let mut tx = app.db.begin().await?;
    let (old, account): (bool, String) = sqlx::query_as(
        "SELECT w.suspended, w.name FROM workspaces w
         JOIN users u ON u.workspace_id=w.id AND u.role='owner'
         WHERE w.id=$1 FOR UPDATE OF w",
    )
    .bind(id)
    .fetch_one(&mut *tx)
    .await?;
    if old == input.suspended {
        tx.commit().await?;
        return Ok(StatusCode::NO_CONTENT);
    }
    sqlx::query("UPDATE workspaces SET suspended=$2 WHERE id=$1")
        .bind(id)
        .bind(input.suspended)
        .execute(&mut *tx)
        .await?;
    if input.suspended {
        sqlx::query(
            "DELETE FROM sessions USING users u WHERE u.id=sessions.user_id AND u.workspace_id=$1",
        )
        .bind(id)
        .execute(&mut *tx)
        .await?;
        sqlx::query("DELETE FROM email_tokens USING users u WHERE u.id=email_tokens.user_id AND u.workspace_id=$1")
            .bind(id).execute(&mut *tx).await?;
        sqlx::query("DELETE FROM invites WHERE workspace_id=$1")
            .bind(id)
            .execute(&mut *tx)
            .await?;
    }
    sqlx::query(
        "INSERT INTO account_audit (actor_id,actor_name,account_id,account_name,action)
         VALUES ($1,$2,$3,$4,$5)",
    )
    .bind(actor.id)
    .bind(&actor.name)
    .bind(id)
    .bind(account)
    .bind(if input.suspended {
        "suspended"
    } else {
        "reactivated"
    })
    .execute(&mut *tx)
    .await?;
    tx.commit().await?;
    Ok(StatusCode::NO_CONTENT)
}

pub async fn member_status(
    State(app): State<App>,
    actor: Actor,
    Path(id): Path<Uuid>,
    Json(input): Json<Suspension>,
) -> Result<StatusCode> {
    actor.require_owner()?;
    let mut tx = app.db.begin().await?;
    crate::limits::lock_workspace(&mut tx, actor.workspace_id).await?;
    sqlx::query(
        "UPDATE users SET suspended=$3 WHERE workspace_id=$1 AND id=$2 AND role='member' RETURNING id",
    )
    .bind(actor.workspace_id)
    .bind(id)
    .bind(input.suspended)
    .fetch_one(&mut *tx).await?;
    if input.suspended {
        sqlx::query("DELETE FROM sessions WHERE user_id=$1")
            .bind(id)
            .execute(&mut *tx)
            .await?;
        sqlx::query("DELETE FROM email_tokens WHERE user_id=$1")
            .bind(id)
            .execute(&mut *tx)
            .await?;
    }
    tx.commit().await?;
    Ok(StatusCode::NO_CONTENT)
}
