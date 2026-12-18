use axum::{
    Json,
    body::Bytes,
    extract::{Path, State},
    http::StatusCode,
};
use serde::Deserialize;
use serde_json::{Value, json};
use sqlx::{FromRow, PgConnection};
use uuid::Uuid;

use crate::{
    App,
    auth::{Actor, digest, normalize_email, token},
    error::{ApiError, Result, check_color},
    limits, recovery,
};

#[derive(Default, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct Options {
    email: Option<String>,
    avatar_color: Option<String>,
    #[serde(default)]
    require_approval: bool,
}

pub(super) async fn create(
    State(app): State<App>,
    actor: Actor,
    body: Bytes,
) -> Result<Json<Value>> {
    actor.require_owner()?;
    actor.require_verified()?;
    // Older clients POST an empty body. Never turn malformed options into a direct invite.
    let options = if body.is_empty() {
        Options::default()
    } else {
        serde_json::from_slice::<Options>(&body)
            .map_err(|_| ApiError::invalid("Invalid invitation options."))?
    };
    let email = options.email.as_deref().map(normalize_email).transpose()?;
    if let Some(color) = &options.avatar_color {
        check_color(color)?;
    }
    let value = token();
    let mut tx = app.db.begin().await?;
    limits::invite(&mut tx, actor.workspace_id).await?;
    sqlx::query("DELETE FROM invites WHERE expires_at<=now()")
        .execute(&mut *tx)
        .await?;
    sqlx::query(
        "INSERT INTO invites (token_hash, workspace_id, email, require_approval, avatar_color)
         VALUES ($1, $2, $3, $4, $5)",
    )
    .bind(digest(&value))
    .bind(actor.workspace_id)
    .bind(email)
    .bind(options.require_approval)
    .bind(options.avatar_color)
    .execute(&mut *tx)
    .await?;
    tx.commit().await?;
    Ok(Json(json!({"token": value})))
}

pub(super) async fn revoke(
    State(app): State<App>,
    actor: Actor,
    Path(id): Path<Uuid>,
) -> Result<StatusCode> {
    let mut tx = super::write(&app, &actor).await?;
    sqlx::query("DELETE FROM invites WHERE workspace_id=$1 AND id=$2 RETURNING id")
        .bind(actor.workspace_id)
        .bind(id)
        .fetch_one(&mut *tx)
        .await?;
    tx.commit().await?;
    Ok(StatusCode::NO_CONTENT)
}

#[derive(FromRow)]
pub struct Redeemed {
    pub workspace_id: Uuid,
    pub avatar_color: Option<String>,
    pub require_approval: bool,
}

pub async fn redeem(conn: &mut PgConnection, invite: &str, email: &str) -> Result<Redeemed> {
    let invalid = || {
        ApiError::invalid(
            "This invitation is invalid, expired or intended for a different email address.",
        )
    };
    let key = digest(invite);
    // Lock the workspace before the invitation, consistent with revocation
    // and workspace suspension. An email mismatch must leave the link usable.
    let workspace: Uuid = sqlx::query_scalar(
        "SELECT w.id FROM workspaces w JOIN invites i ON i.workspace_id=w.id
         WHERE i.token_hash=$1 AND NOT w.suspended FOR UPDATE OF w",
    )
    .bind(&key)
    .fetch_optional(&mut *conn)
    .await?
    .ok_or_else(invalid)?;
    sqlx::query_as(
        "DELETE FROM invites WHERE token_hash=$1 AND workspace_id=$2
         AND expires_at>clock_timestamp() AND (email IS NULL OR email=$3)
         RETURNING workspace_id, avatar_color, require_approval",
    )
    .bind(key)
    .bind(workspace)
    .bind(email)
    .fetch_optional(conn)
    .await?
    .ok_or_else(invalid)
}

impl Redeemed {
    pub async fn request_membership(
        &self,
        conn: &mut PgConnection,
        name: &str,
        email: &str,
        hash: &str,
    ) -> Result<()> {
        // Pending requests never reserve a global email address. Approval
        // rechecks the unique users.email constraint under the signup lock.
        let inserted = sqlx::query(
            "INSERT INTO membership_requests (workspace_id, name, email, password_hash, avatar_color)
             SELECT $1,$2,$3,$4,$5 WHERE NOT EXISTS(SELECT FROM users WHERE email=$3)
             ON CONFLICT (workspace_id, email) DO NOTHING",
        )
        .bind(self.workspace_id)
        .bind(name)
        .bind(email)
        .bind(hash)
        .bind(&self.avatar_color)
        .execute(conn)
        .await?;
        if inserted.rows_affected() != 1 {
            return Err(ApiError::conflict(
                "That email is registered or awaiting approval.",
            ));
        }
        Ok(())
    }
}

pub(super) async fn approve(
    State(app): State<App>,
    actor: Actor,
    Path(id): Path<Uuid>,
) -> Result<StatusCode> {
    let mut tx = super::write(&app, &actor).await?;
    actor.require_verified()?;
    limits::registration(&mut tx, Some(actor.workspace_id)).await?;
    let email: String = sqlx::query_scalar(
        "WITH applicant AS (
           DELETE FROM membership_requests WHERE workspace_id=$1 AND id=$2
           RETURNING workspace_id, name, email, password_hash, avatar_color
         )
         INSERT INTO users (workspace_id, role, name, email, password_hash, avatar_color)
         SELECT workspace_id, 'member', name, email, password_hash, avatar_color FROM applicant
         RETURNING email",
    )
    .bind(actor.workspace_id)
    .bind(id)
    .fetch_one(&mut *tx)
    .await?;
    tx.commit().await?;
    recovery::verify_after_registration(&app, email);
    Ok(StatusCode::NO_CONTENT)
}

pub(super) async fn reject(
    State(app): State<App>,
    actor: Actor,
    Path(id): Path<Uuid>,
) -> Result<StatusCode> {
    let mut tx = super::write(&app, &actor).await?;
    sqlx::query("DELETE FROM membership_requests WHERE workspace_id=$1 AND id=$2 RETURNING id")
        .bind(actor.workspace_id)
        .bind(id)
        .fetch_one(&mut *tx)
        .await?;
    tx.commit().await?;
    Ok(StatusCode::NO_CONTENT)
}
