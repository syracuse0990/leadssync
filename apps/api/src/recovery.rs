//! Verification and password reset links. The HTTP path does the same work
//! for known and unknown recovery addresses. Only token digests reach SQL.

use axum::{
    Json,
    extract::{ConnectInfo, State},
    http::{HeaderMap, StatusCode},
};
use serde::Deserialize;
use sqlx::PgConnection;
use std::net::SocketAddr;
use std::sync::Arc;
use tokio::sync::Semaphore;
use uuid::Uuid;

use crate::{
    App,
    auth::{Actor, digest, normalize_email, token},
    delivery,
    error::{ApiError, Result},
};

const RESET: &str = "reset";
const VERIFY: &str = "verify";
const INVALID: ApiError = ApiError(
    StatusCode::UNPROCESSABLE_ENTITY,
    "This link is invalid or expired. Request a new link and try again.",
);
const UNAVAILABLE: ApiError = ApiError(
    StatusCode::SERVICE_UNAVAILABLE,
    "Email delivery is temporarily unavailable. Please try again later.",
);

/// Limit pending work independently from simultaneous provider connections.
pub struct Mail {
    pub enabled: bool,
    queued: Arc<Semaphore>,
    sending: Semaphore,
    #[cfg(test)]
    pub sink: Option<tokio::sync::mpsc::UnboundedSender<(String, String, String)>>,
}

impl Mail {
    pub fn new(enabled: bool) -> Self {
        Self {
            enabled,
            queued: Arc::new(Semaphore::new(32)),
            sending: Semaphore::new(2),
            #[cfg(test)]
            sink: None,
        }
    }

    async fn send(&self, email: &str, purpose: &str, value: &str) -> std::result::Result<(), ()> {
        #[cfg(test)]
        if let Some(sink) = &self.sink {
            return sink
                .send((email.into(), purpose.into(), value.into()))
                .map_err(|_| ());
        }
        if cfg!(test) {
            return Err(());
        }
        delivery::send(email, purpose, value).await
    }
}

fn queue(app: &App, email: String, purpose: &'static str) -> Result<()> {
    if !app.mail.enabled {
        return Err(UNAVAILABLE);
    }
    let permit = app
        .mail
        .queued
        .clone()
        .try_acquire_owned()
        .map_err(|_| UNAVAILABLE)?;
    let app = app.clone();
    tokio::spawn(async move {
        let _permit = permit;
        let Ok(_sending) = app.mail.sending.acquire().await else {
            return;
        };
        if issue(&app, &email, purpose).await.is_err() {
            // No recipient, URL, provider response, or token in logs.
            tracing::warn!(purpose, "Account email delivery failed");
        }
    });
    Ok(())
}

pub fn verify_after_registration(app: &App, email: String) {
    if app.mail.enabled && queue(app, email, VERIFY).is_err() {
        tracing::warn!("Verification delivery queue is full");
    }
}

async fn issue(app: &App, email: &str, purpose: &str) -> Result<()> {
    let value = token();
    let key = digest(&value);
    let mut tx = app.db.begin().await?;
    let id: Option<Uuid> = sqlx::query_scalar(
        "SELECT u.id FROM users u JOIN workspaces w ON w.id=u.workspace_id
         WHERE u.email=$1 AND NOT u.suspended AND NOT w.suspended
         AND ($2 <> 'verify' OR NOT u.verified)
         FOR SHARE OF w,u",
    )
    .bind(email)
    .bind(purpose)
    .fetch_optional(&mut *tx)
    .await?;
    let Some(id) = id else {
        return Ok(());
    };
    // A concurrent retry cannot queue a second link within one minute.
    let issued = sqlx::query(
        "INSERT INTO email_tokens (user_id, purpose, token_hash, expires_at)
         VALUES ($1, $2, $3, now() + CASE WHEN $2='reset' THEN interval '30 minutes' ELSE interval '24 hours' END)
         ON CONFLICT (user_id, purpose) DO UPDATE SET
            token_hash=excluded.token_hash, requested_at=now(), expires_at=excluded.expires_at
         WHERE email_tokens.requested_at <= now() - interval '1 minute'",
    )
    .bind(id).bind(purpose).bind(&key).execute(&mut *tx).await?;
    tx.commit().await?;
    if issued.rows_affected() == 0 {
        return Ok(());
    }
    // Never hold an authentication connection during provider I/O.
    if app.mail.send(email, purpose, &value).await.is_err() {
        sqlx::query("DELETE FROM email_tokens WHERE token_hash=$1")
            .bind(key)
            .execute(&app.db)
            .await?;
        return Err(UNAVAILABLE);
    }
    Ok(())
}

#[derive(Deserialize)]
pub struct Forgot {
    email: String,
}

pub async fn forgot(
    State(app): State<App>,
    ConnectInfo(peer): ConnectInfo<SocketAddr>,
    headers: HeaderMap,
    Json(input): Json<Forgot>,
) -> Result<StatusCode> {
    app.guard.check_rate(peer, &headers)?;
    let email = normalize_email(&input.email)?;
    queue(&app, email, RESET)?;
    Ok(StatusCode::NO_CONTENT)
}

pub async fn resend(
    State(app): State<App>,
    ConnectInfo(peer): ConnectInfo<SocketAddr>,
    headers: HeaderMap,
    actor: Actor,
) -> Result<StatusCode> {
    app.guard.check_rate(peer, &headers)?;
    if !actor.verified {
        queue(&app, normalize_email(&actor.email)?, VERIFY)?;
    }
    Ok(StatusCode::NO_CONTENT)
}

async fn consume(conn: &mut PgConnection, value: &str, purpose: &str) -> Result<Uuid> {
    let key = digest(value);
    // Consistent lock order with login and suspension. The conditional delete
    // is authoritative when two requests arrive with the same one-time token.
    let id: Uuid = sqlx::query_scalar(
        "SELECT u.id FROM users u JOIN workspaces w ON w.id=u.workspace_id
         JOIN email_tokens et ON et.user_id=u.id
         WHERE et.token_hash=$1 AND et.purpose=$2 AND et.expires_at>now()
            AND NOT u.suspended AND NOT w.suspended
         FOR SHARE OF w FOR UPDATE OF u",
    )
    .bind(&key)
    .bind(purpose)
    .fetch_optional(&mut *conn)
    .await?
    .ok_or(INVALID)?;
    let removed = sqlx::query(
        "DELETE FROM email_tokens
         WHERE token_hash=$1 AND user_id=$2 AND purpose=$3 AND expires_at>clock_timestamp()",
    )
    .bind(key)
    .bind(id)
    .bind(purpose)
    .execute(conn)
    .await?;
    if removed.rows_affected() != 1 {
        return Err(INVALID);
    }
    Ok(id)
}

#[derive(Deserialize)]
pub struct Reset {
    token: String,
    password: String,
}

pub async fn reset(
    State(app): State<App>,
    ConnectInfo(peer): ConnectInfo<SocketAddr>,
    headers: HeaderMap,
    Json(input): Json<Reset>,
) -> Result<StatusCode> {
    app.guard.check_rate(peer, &headers)?;
    if input.token.len() != 64 {
        return Err(INVALID);
    }
    let hash = app.guard.password(input.password).await?;
    let mut tx = app.db.begin().await?;
    let id = consume(&mut tx, &input.token, RESET).await?;
    sqlx::query("UPDATE users SET password_hash=$1, verified=true WHERE id=$2")
        .bind(hash)
        .bind(id)
        .execute(&mut *tx)
        .await?;
    sqlx::query("DELETE FROM sessions WHERE user_id=$1")
        .bind(id)
        .execute(&mut *tx)
        .await?;
    sqlx::query("DELETE FROM email_tokens WHERE user_id=$1")
        .bind(id)
        .execute(&mut *tx)
        .await?;
    tx.commit().await?;
    Ok(StatusCode::NO_CONTENT)
}

#[derive(Deserialize)]
pub struct Verification {
    token: String,
}

pub async fn verify(
    State(app): State<App>,
    ConnectInfo(peer): ConnectInfo<SocketAddr>,
    headers: HeaderMap,
    Json(input): Json<Verification>,
) -> Result<StatusCode> {
    app.guard.check_rate(peer, &headers)?;
    if input.token.len() != 64 {
        return Err(INVALID);
    }
    let mut tx = app.db.begin().await?;
    let id = consume(&mut tx, &input.token, VERIFY).await?;
    sqlx::query("UPDATE users SET verified=true WHERE id=$1")
        .bind(id)
        .execute(&mut *tx)
        .await?;
    tx.commit().await?;
    Ok(StatusCode::NO_CONTENT)
}
