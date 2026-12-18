use std::{
    collections::HashMap,
    net::{IpAddr, SocketAddr},
    sync::{Arc, Mutex},
    time::{Duration, Instant},
};

use argon2::{Argon2, PasswordHash, PasswordHasher, PasswordVerifier, password_hash::SaltString};
use axum::{
    Json,
    extract::{ConnectInfo, FromRequestParts, State},
    http::{HeaderMap, StatusCode, header, request::Parts},
    response::IntoResponse,
};
use rand::{RngCore, rngs::OsRng};
use serde::{Deserialize, Serialize};
use serde_json::json;
use sha2::{Digest, Sha256};
use sqlx::{FromRow, PgConnection};
use subtle::ConstantTimeEq;
use tokio::sync::Semaphore;
use uuid::Uuid;

use crate::{
    App,
    error::{ApiError, Result, check_name, check_text},
    recovery,
};

const SESSION_SECONDS: i32 = 14 * 86_400;
const RATE_LIMIT: ApiError = ApiError(
    StatusCode::TOO_MANY_REQUESTS,
    "Please wait a minute before trying again.",
);
const BAD_LOGIN: ApiError = ApiError(StatusCode::UNAUTHORIZED, "Invalid email or password.");

#[derive(FromRow, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Actor {
    pub id: Uuid,
    #[serde(skip)]
    pub workspace_id: Uuid,
    pub name: String,
    pub email: String,
    role: String,
    pub verified: bool,
    verification_required: bool,
}

impl Actor {
    pub fn require_admin(&self) -> Result<()> {
        if self.role != "super_admin" {
            return Err(ApiError(
                StatusCode::FORBIDDEN,
                "Super Admin access required.",
            ));
        }
        Ok(())
    }

    pub fn require_customer(&self) -> Result<()> {
        if !matches!(self.role.as_str(), "owner" | "member") {
            return Err(ApiError(StatusCode::FORBIDDEN, "Customer access required."));
        }
        Ok(())
    }

    pub fn require_verified(&self) -> Result<()> {
        if self.verification_required && !self.verified {
            return Err(ApiError(
                StatusCode::FORBIDDEN,
                "Verify your email to continue.",
            ));
        }
        Ok(())
    }

    pub fn require_owner(&self) -> Result<()> {
        if self.role != "owner" {
            return Err(ApiError(
                StatusCode::FORBIDDEN,
                "Only the workspace owner can do this.",
            ));
        }
        Ok(())
    }
}

impl FromRequestParts<App> for Actor {
    type Rejection = ApiError;

    async fn from_request_parts(parts: &mut Parts, app: &App) -> Result<Self> {
        let token = session_cookie(&parts.headers, app.secure).ok_or(ApiError::UNAUTHORIZED)?;
        sqlx::query_as(
            "SELECT u.id, u.workspace_id, u.name, u.email, u.role, u.verified,
                    $2::boolean AS verification_required
             FROM users u JOIN sessions s ON s.user_id = u.id
             JOIN workspaces w ON w.id = u.workspace_id
             WHERE s.token_hash = $1 AND s.expires_at > now()
             AND NOT u.suspended AND NOT w.suspended",
        )
        .bind(digest(token))
        .bind(app.mail.enabled)
        .fetch_optional(&app.db)
        .await?
        .ok_or(ApiError::UNAUTHORIZED)
    }
}

// Bound the cost of public login and signup endpoints independently of the database pool.
pub struct AuthGuard {
    attempts: Mutex<HashMap<IpAddr, (Instant, u32)>>,
    hashes: Arc<Semaphore>,
}

impl Default for AuthGuard {
    fn default() -> Self {
        Self {
            attempts: Mutex::new(HashMap::new()),
            hashes: Arc::new(Semaphore::new(2)),
        }
    }
}

impl AuthGuard {
    pub fn check_rate(&self, peer: SocketAddr, headers: &HeaderMap) -> Result<()> {
        // Only a local proxy can supply the final appended X-Forwarded-For address.
        let mut client = peer.ip();
        if client.is_loopback()
            && let Some(ip) = headers
                .get_all("x-forwarded-for")
                .iter()
                .next_back()
                .and_then(|s| s.to_str().ok())
                .and_then(|s| s.rsplit(',').next())
                .and_then(|s| s.trim().parse().ok())
        {
            client = ip;
        }
        let mut attempts = self.attempts.lock().map_err(|_| ApiError::INTERNAL)?;
        attempts.retain(|_, (start, _)| start.elapsed() < Duration::from_secs(60));
        if attempts.len() >= 4096 {
            return Err(RATE_LIMIT);
        }
        let (_, count) = attempts.entry(client).or_insert((Instant::now(), 0));
        if *count >= 20 {
            return Err(RATE_LIMIT);
        }
        *count += 1;
        Ok(())
    }

    async fn blocking<T: Send + 'static>(
        &self,
        work: impl FnOnce() -> Result<T> + Send + 'static,
    ) -> Result<T> {
        let permit = self
            .hashes
            .clone()
            .try_acquire_owned()
            .map_err(|_| RATE_LIMIT)?;
        tokio::task::spawn_blocking(move || {
            let _permit = permit;
            work()
        })
        .await
        .map_err(|_| ApiError::INTERNAL)?
    }

    pub async fn password(&self, value: String) -> Result<String> {
        check_text(&value, 10, 128, "Use a password of 10 to 128 characters.")?;
        self.blocking(move || hash_password(&value)).await
    }
}

fn hash_password(password: &str) -> Result<String> {
    Argon2::default()
        .hash_password(password.as_bytes(), &SaltString::generate(&mut OsRng))
        .map(|hash| hash.to_string())
        .map_err(|_| ApiError::INTERNAL)
}

pub fn token() -> String {
    let mut bytes = [0; 32];
    OsRng.fill_bytes(&mut bytes);
    hex::encode(bytes)
}

pub fn digest(s: &str) -> Vec<u8> {
    Sha256::digest(s.as_bytes()).to_vec()
}

pub fn setup_hash() -> std::result::Result<Option<[u8; 32]>, &'static str> {
    let Ok(encoded) = std::env::var("ADMIN_SETUP_HASH") else {
        return Ok(None);
    };
    let mut hash = [0; 32];
    hex::decode_to_slice(encoded, &mut hash)
        .map_err(|_| "ADMIN_SETUP_HASH must be a hex-encoded SHA-256 digest")?;
    Ok(Some(hash))
}

fn cookie_name(secure: bool) -> &'static str {
    if secure {
        "__Host-leadssync"
    } else {
        "leadssync_dev"
    }
}

fn session_cookie(headers: &HeaderMap, secure: bool) -> Option<&str> {
    headers
        .get_all(header::COOKIE)
        .iter()
        .filter_map(|v| v.to_str().ok())
        .flat_map(|s| s.split(';'))
        .filter_map(|s| s.trim().split_once('='))
        .find_map(|(name, value)| {
            (name == cookie_name(secure) && value.len() == 64).then_some(value)
        })
}

fn with_cookie(value: &str, secure: bool) -> impl IntoResponse + use<> {
    let name = cookie_name(secure);
    let age = if value.is_empty() { 0 } else { SESSION_SECONDS };
    let suffix = if secure { "; Secure" } else { "" };
    let cookie = format!("{name}={value}; HttpOnly; SameSite=Lax; Path=/; Max-Age={age}{suffix}");
    (StatusCode::NO_CONTENT, [(header::SET_COOKIE, cookie)])
}

async fn issue_session(db: &mut PgConnection, user_id: Uuid) -> Result<String> {
    let value = token();
    crate::limits::session(db, user_id).await?;
    sqlx::query("DELETE FROM sessions WHERE expires_at <= now()")
        .execute(&mut *db)
        .await?;
    sqlx::query(
        "INSERT INTO sessions (token_hash, user_id, expires_at) VALUES ($1, $2, now() + make_interval(secs => $3))",
    )
    .bind(digest(&value))
    .bind(user_id)
    .bind(f64::from(SESSION_SECONDS))
    .execute(db)
    .await?;
    Ok(value)
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Registration {
    name: String,
    email: String,
    password: String,
    #[serde(default)]
    workspace_name: String,
    invite_token: Option<String>,
    kind: Option<String>,
}

pub fn normalize_email(value: &str) -> Result<String> {
    let email = value.trim().to_lowercase();
    let invalid = "Enter a valid email address.";
    check_text(&email, 3, 254, invalid)?;
    let (local, host) = email.split_once('@').ok_or(ApiError::invalid(invalid))?;
    if local.is_empty()
        || local.len() > 64
        || local.starts_with('.')
        || local.ends_with('.')
        || local.contains("..")
        || !local
            .bytes()
            .all(|c| c.is_ascii_alphanumeric() || b".!#$%&'*+-/=?^_`{|}~".contains(&c))
        || !host.contains('.')
        || host.split('.').any(|part| {
            part.is_empty()
                || part.len() > 63
                || part.starts_with('-')
                || part.ends_with('-')
                || !part.bytes().all(|c| c.is_ascii_alphanumeric() || c == b'-')
        })
    {
        return Err(ApiError::invalid(invalid));
    }
    Ok(email)
}

pub async fn register(
    State(app): State<App>,
    ConnectInfo(peer): ConnectInfo<SocketAddr>,
    headers: HeaderMap,
    Json(input): Json<Registration>,
) -> Result<impl IntoResponse> {
    app.guard.check_rate(peer, &headers)?;
    let email = normalize_email(&input.email)?;
    check_name(&input.name)?;
    let kind = input.kind.as_deref().unwrap_or("group");
    if input.invite_token.is_none() {
        check_name(&input.workspace_name)?;
        if !matches!(kind, "company" | "group" | "individual") {
            return Err(ApiError::invalid(
                "Choose a company, group or individual account.",
            ));
        }
    }
    let hash = app.guard.password(input.password).await?;
    let mut tx = app.db.begin().await?;
    let (workspace_id, role): (Uuid, &str) = match input.invite_token {
        Some(invite) => {
            let invalid = || ApiError::invalid("This invitation is invalid or has expired.");
            // Lock the tenant first, in the same order as suspension and link revocation.
            let key = digest(&invite);
            let workspace = sqlx::query_scalar(
                "SELECT w.id FROM workspaces w JOIN invites i ON i.workspace_id = w.id
                 WHERE i.token_hash = $1 AND i.expires_at > now() AND NOT w.suspended
                 FOR SHARE OF w",
            )
            .bind(&key)
            .fetch_optional(&mut *tx)
            .await?
            .ok_or_else(invalid)?;
            let redeemed = sqlx::query("DELETE FROM invites WHERE token_hash = $1")
                .bind(key)
                .execute(&mut *tx)
                .await?;
            if redeemed.rows_affected() != 1 {
                return Err(invalid());
            }
            crate::limits::registration(&mut tx, Some(workspace)).await?;
            (workspace, "member")
        }
        None => {
            crate::limits::registration(&mut tx, None).await?;
            let workspace = sqlx::query_scalar(
                "INSERT INTO workspaces (name, kind) VALUES ($1, $2) RETURNING id",
            )
            .bind(input.workspace_name.trim())
            .bind(kind)
            .fetch_one(&mut *tx)
            .await?;
            (workspace, "owner")
        }
    };
    let id = sqlx::query_scalar(
        "INSERT INTO users (workspace_id, role, email, name, password_hash)
         VALUES ($1, $2, $3, $4, $5) RETURNING id",
    )
    .bind(workspace_id)
    .bind(role)
    .bind(&email)
    .bind(input.name.trim())
    .bind(hash)
    .fetch_one(&mut *tx)
    .await?;
    let session = issue_session(&mut tx, id).await?;
    tx.commit().await?;
    recovery::verify_after_registration(&app, email);
    Ok(with_cookie(&session, app.secure))
}

#[derive(Deserialize)]
pub struct Credentials {
    email: String,
    password: String,
}

#[derive(Deserialize)]
pub struct Setup {
    token: String,
    name: String,
    email: String,
    password: String,
}

pub async fn setup(
    State(app): State<App>,
    ConnectInfo(peer): ConnectInfo<SocketAddr>,
    headers: HeaderMap,
    Json(input): Json<Setup>,
) -> Result<impl IntoResponse> {
    app.guard.check_rate(peer, &headers)?;
    let denied = || {
        ApiError(
            StatusCode::FORBIDDEN,
            "This setup link is invalid or has already been used.",
        )
    };
    let expected = app.setup_hash.ok_or_else(denied)?;
    if input.token.len() != 64 || !bool::from(digest(&input.token).ct_eq(&expected)) {
        return Err(denied());
    }
    let email = normalize_email(&input.email)?;
    check_name(&input.name)?;
    let hash = app.guard.password(input.password).await?;
    let mut tx = app.db.begin().await?;
    // Serialize concurrent setup attempts. The partial unique index is the
    // final invariant even when multiple API processes share the database.
    sqlx::query("LOCK TABLE users IN SHARE ROW EXCLUSIVE MODE")
        .execute(&mut *tx)
        .await?;
    if sqlx::query_scalar::<_, bool>(
        "SELECT EXISTS (SELECT 1 FROM users WHERE role = 'super_admin')",
    )
    .fetch_one(&mut *tx)
    .await?
    {
        return Err(denied());
    }
    let id = sqlx::query_scalar(
        "WITH platform AS (
            INSERT INTO workspaces (name,kind) VALUES ('LeadsSync Administration','individual') RETURNING id
         )
         INSERT INTO users (workspace_id,role,email,name,password_hash)
         SELECT id,'super_admin',$1,$2,$3 FROM platform RETURNING id",
    )
    .bind(&email)
    .bind(input.name.trim())
    .bind(hash)
    .fetch_one(&mut *tx)
    .await?;
    let session = issue_session(&mut tx, id).await?;
    tx.commit().await?;
    recovery::verify_after_registration(&app, email);
    Ok(with_cookie(&session, app.secure))
}

pub async fn login(
    State(app): State<App>,
    ConnectInfo(peer): ConnectInfo<SocketAddr>,
    headers: HeaderMap,
    Json(input): Json<Credentials>,
) -> Result<impl IntoResponse> {
    app.guard.check_rate(peer, &headers)?;
    // Preserve access for addresses accepted by earlier releases.
    let email = input.email.trim().to_lowercase();
    check_text(&email, 3, 254, "Enter a valid email address.")?;
    check_text(&input.password, 1, 128, "Enter your password.")?;
    let credentials: Option<(Uuid, Uuid, String)> =
        sqlx::query_as("SELECT id, workspace_id, password_hash FROM users WHERE email = $1")
            .bind(email)
            .fetch_optional(&app.db)
            .await?;
    let (id, workspace, old_hash) = app
        .guard
        .blocking(move || {
            let Some((user_id, workspace, hash)) = credentials else {
                // Spend one hash even for an unknown account.
                hash_password(&input.password)?;
                return Err(BAD_LOGIN);
            };
            let parsed = PasswordHash::new(&hash).map_err(|_| ApiError::INTERNAL)?;
            Argon2::default()
                .verify_password(input.password.as_bytes(), &parsed)
                .map_err(|_| BAD_LOGIN)?;
            Ok((user_id, workspace, hash))
        })
        .await?;
    let mut tx = app.db.begin().await?;
    // Recheck the login under lock after the expensive hash. A concurrent reset or
    // suspension must not leave behind a session validated with the old password.
    let active_workspace: bool =
        sqlx::query_scalar("SELECT NOT suspended FROM workspaces WHERE id=$1 FOR SHARE")
            .bind(workspace)
            .fetch_one(&mut *tx)
            .await?;
    let active_user: bool = sqlx::query_scalar(
        "SELECT NOT suspended FROM users WHERE id=$1 AND password_hash=$2 FOR UPDATE",
    )
    .bind(id)
    .bind(old_hash)
    .fetch_optional(&mut *tx)
    .await?
    .ok_or(BAD_LOGIN)?;
    if !active_workspace || !active_user {
        return Err(ApiError(
            StatusCode::FORBIDDEN,
            "This account has been suspended.",
        ));
    }
    let session = issue_session(&mut tx, id).await?;
    tx.commit().await?;
    Ok(with_cookie(&session, app.secure))
}

pub async fn logout(State(app): State<App>, headers: HeaderMap) -> Result<impl IntoResponse> {
    if let Some(value) = session_cookie(&headers, app.secure) {
        sqlx::query("DELETE FROM sessions WHERE token_hash = $1")
            .bind(digest(value))
            .execute(&app.db)
            .await?;
    }
    Ok(with_cookie("", app.secure))
}

pub async fn invite(State(app): State<App>, actor: Actor) -> Result<impl IntoResponse> {
    actor.require_owner()?;
    actor.require_verified()?;
    let value = token();
    let mut tx = app.db.begin().await?;
    crate::limits::invite(&mut tx, actor.workspace_id).await?;
    sqlx::query("DELETE FROM invites WHERE expires_at <= now()")
        .execute(&mut *tx)
        .await?;
    sqlx::query("INSERT INTO invites (token_hash, workspace_id) VALUES ($1, $2)")
        .bind(digest(&value))
        .bind(actor.workspace_id)
        .execute(&mut *tx)
        .await?;
    tx.commit().await?;
    Ok(Json(json!({"token": value})))
}
