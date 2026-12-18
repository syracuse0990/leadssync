mod accounts;
mod attachments;
mod attendance;
mod auth;
mod branding;
mod columns;
mod delivery;
mod design;
mod dex;
mod error;
mod limits;
mod maintenance;
mod modules;
mod ordering;
mod projects;
mod recovery;
mod shares;
mod tasks;
mod team;
mod workspace;

#[cfg(test)]
mod tests;

use std::{env, net::SocketAddr, sync::Arc, time::Duration};

use axum::{
    Json, Router,
    extract::{DefaultBodyLimit, Request, State},
    http::{HeaderValue, Method, StatusCode, header},
    middleware::{self, Next},
    response::{IntoResponse, Response},
    routing::{get, patch, post, put},
};
use serde_json::json;
use sqlx::{PgPool, postgres::PgPoolOptions};
use tokio::net::TcpListener;

use error::{ApiError, Result};

// Missing fields on older clients can have different semantics from explicit nulls.
fn provided<'de, D: serde::Deserializer<'de>, T: serde::Deserialize<'de>>(
    deserializer: D,
) -> std::result::Result<Option<T>, D::Error> {
    T::deserialize(deserializer).map(Some)
}

#[derive(Clone)]
struct App {
    db: PgPool,
    origin: Option<HeaderValue>,
    secure: bool,
    guard: Arc<auth::AuthGuard>,
    setup_hash: Option<[u8; 32]>,
    mail: Arc<recovery::Mail>,
    ai: Arc<design::Ai>,
}

#[tokio::main]
async fn main() -> std::result::Result<(), Box<dyn std::error::Error>> {
    tracing_subscriber::fmt().with_ansi(false).init();
    let addr: SocketAddr = env::var("BIND_ADDR")
        .unwrap_or_else(|_| "127.0.0.1:4178".into())
        .parse()?;
    let db = PgPoolOptions::new()
        .max_connections(6)
        .acquire_timeout(Duration::from_secs(5))
        .connect(&env::var("DATABASE_URL")?)
        .await?;
    sqlx::migrate!().run(&db).await?;
    attachments::start_cleanup(db.clone());
    let app = App {
        db: db.clone(),
        origin: env::var("APP_ORIGIN").ok().map(|s| s.parse()).transpose()?,
        secure: env::var("COOKIE_SECURE")
            .unwrap_or_else(|_| "true".into())
            .parse()?,
        guard: Arc::new(auth::AuthGuard::default()),
        setup_hash: auth::setup_hash()?,
        mail: Arc::new(recovery::Mail::new(delivery::configured())),
        ai: Arc::new(design::Ai::configured()),
    };
    let listener = TcpListener::bind(addr).await?;
    tracing::info!(%addr, "LeadsSync API ready");
    axum::serve(
        listener,
        router(app).into_make_service_with_connect_info::<SocketAddr>(),
    )
    .with_graceful_shutdown(shutdown())
    .await?;
    db.close().await;
    Ok(())
}

async fn shutdown() {
    #[cfg(unix)]
    {
        use tokio::signal::unix::{SignalKind, signal};
        let mut term = signal(SignalKind::terminate()).expect("register SIGTERM handler");
        tokio::select! {
            _ = term.recv() => (),
            _ = tokio::signal::ctrl_c() => (),
        }
    }
    #[cfg(not(unix))]
    let _ = tokio::signal::ctrl_c().await;
}

fn router(app: App) -> Router {
    Router::new()
        .route("/api/health", get(health))
        .route("/api/register", post(auth::register))
        .route("/api/login", post(auth::login))
        .route("/api/logout", post(auth::logout))
        .route("/api/forgot-password", post(recovery::forgot))
        .route("/api/reset-password", post(recovery::reset))
        .route("/api/verify-email", post(recovery::verify))
        .route("/api/resend-verification", post(recovery::resend))
        .route("/api/admin/setup", post(auth::setup))
        .route("/api/admin/accounts", get(accounts::list))
        .route("/api/admin/accounts/{id}", patch(accounts::status))
        .route("/api/admin/accounts/{id}/users", get(accounts::inspect))
        .route("/api/members", get(accounts::members))
        .route("/api/members/{id}", patch(accounts::member_status))
        .route(
            "/api/workspace/logo",
            get(branding::read).put(branding::upload),
        )
        .route(
            "/api/workspace",
            get(workspace::snapshot).patch(workspace::rename),
        )
        .route("/api/projects", post(projects::create))
        .route(
            "/api/projects/{id}",
            put(projects::update).delete(projects::delete),
        )
        .route("/api/tasks", post(tasks::create))
        .route("/api/tasks/{id}", put(tasks::update).delete(tasks::delete))
        .route("/api/tasks/{id}/comments", post(tasks::comment))
        .merge(attendance::routes())
        .merge(maintenance::routes())
        .merge(modules::routes())
        .merge(dex::routes())
        .merge(ordering::routes())
        .merge(shares::routes())
        .merge(team::routes())
        .merge(columns::routes())
        .layer(DefaultBodyLimit::max(256 * 1024))
        .merge(design::routes())
        .merge(attachments::routes())
        .layer(middleware::from_fn_with_state(app.clone(), request_policy))
        .with_state(app)
}

async fn health(State(app): State<App>) -> Result<impl IntoResponse> {
    sqlx::query("SELECT 1").execute(&app.db).await?;
    Ok(Json(json!({"ok": true})))
}

async fn request_policy(State(app): State<App>, req: Request, next: Next) -> Response {
    // No CORS. A browser cannot send this custom header cross-origin without a successful preflight.
    let valid_origin = match (&app.origin, req.headers().get(header::ORIGIN)) {
        (Some(expected), Some(actual)) => expected == actual,
        _ => true,
    };
    let mut res = if !matches!(*req.method(), Method::GET | Method::HEAD)
        && (!valid_origin || !req.headers().get("x-leadssync").is_some_and(|v| v == "1"))
    {
        ApiError(StatusCode::FORBIDDEN, "Invalid request origin or header.").into_response()
    } else {
        next.run(req).await
    };
    // Normalize Axum's path and JSON extractor errors without exposing internal details.
    if res.status().is_client_error()
        && !res
            .headers()
            .get(header::CONTENT_TYPE)
            .is_some_and(|v| v == "application/json")
    {
        let message = match res.status() {
            StatusCode::PAYLOAD_TOO_LARGE => "Request body is too large.",
            StatusCode::METHOD_NOT_ALLOWED => "Invalid request method.",
            _ => "Invalid request. Check the data and try again.",
        };
        res = ApiError(res.status(), message).into_response();
    }
    res.headers_mut()
        .insert(header::CACHE_CONTROL, HeaderValue::from_static("no-store"));
    res
}
