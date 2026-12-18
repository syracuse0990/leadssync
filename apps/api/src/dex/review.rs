//! A revocable review capability. The signature is the name entered by the
//! link holder. The workspace tracks its intended recipient separately.
use std::{net::SocketAddr, sync::LazyLock};

use axum::{
    Json, Router,
    extract::{ConnectInfo, Path, State},
    http::{HeaderMap, HeaderValue, header},
    middleware,
    response::Response,
    routing::get,
};
use chrono::{DateTime, Utc};
use serde::{Deserialize, Serialize};
use sqlx::{FromRow, PgConnection};
use uuid::Uuid;

use super::{
    save,
    workflow::{Design, Document, FeedbackKind, Stage},
};
use crate::{
    ApiError, App, Result,
    auth::{self, Actor, AuthGuard},
    limits,
};

// Keep public feedback independent of the login rate budget.
static FEEDBACK_LIMIT: LazyLock<AuthGuard> = LazyLock::new(AuthGuard::default);

pub(super) fn routes() -> Router<App> {
    Router::new()
        .route("/api/shared/ui/{token}", get(read).post(feedback))
        .layer(middleware::map_response(protect))
}

async fn protect(mut response: Response) -> Response {
    let h = response.headers_mut();
    h.insert(
        header::REFERRER_POLICY,
        HeaderValue::from_static("no-referrer"),
    );
    h.insert(
        "x-robots-tag",
        HeaderValue::from_static("noindex, nofollow, noarchive"),
    );
    h.insert(
        "cross-origin-resource-policy",
        HeaderValue::from_static("same-origin"),
    );
    response
}

pub(super) async fn revoke(conn: &mut PgConnection, module: Uuid) -> Result<()> {
    sqlx::query("DELETE FROM dex_shares WHERE module_id=$1")
        .bind(module)
        .execute(conn)
        .await?;
    Ok(())
}

pub(super) async fn share(
    conn: &mut PgConnection,
    actor: &Actor,
    module: Uuid,
    design: &Design,
    stakeholder: Uuid,
    hours: i32,
) -> Result<String> {
    if !(1..=8760).contains(&hours) {
        return Err(ApiError::invalid(
            "Choose a duration between 1 hour and 365 days.",
        ));
    }
    if design.changes_requested() {
        return Err(ApiError::conflict(
            "Publish a new revision to address the requested changes.",
        ));
    }
    let token = auth::token();
    let ids: Vec<_> = design.files.iter().map(|f| f.id).collect();
    sqlx::query(
        "INSERT INTO dex_shares (module_id, workspace_id, project_id, design_id, stakeholder_id,
                                 created_by, token_hash, file_ids, expires_at)
         SELECT module_id, workspace_id, project_id, $3, $4, $5, $6, $7, now() + make_interval(hours => $8)
         FROM dex_documents WHERE module_id = $1 AND workspace_id = $2
         ON CONFLICT (module_id) DO UPDATE SET
             design_id = EXCLUDED.design_id, stakeholder_id = EXCLUDED.stakeholder_id,
             created_by = EXCLUDED.created_by, token_hash = EXCLUDED.token_hash,
             file_ids = EXCLUDED.file_ids, expires_at = EXCLUDED.expires_at
         RETURNING module_id",
    )
    .bind(module)
    .bind(actor.workspace_id)
    .bind(design.id)
    .bind(stakeholder)
    .bind(actor.id)
    .bind(auth::digest(&token))
    .bind(ids)
    .bind(hours)
    .fetch_one(conn)
    .await?;
    Ok(token)
}

fn token_hash(token: &str) -> Result<Vec<u8>> {
    if token.len() != 64 || !token.bytes().all(|b| b.is_ascii_hexdigit()) {
        return Err(ApiError::NOT_FOUND);
    }
    Ok(auth::digest(token))
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct Comment {
    design_id: Uuid,
    kind: FeedbackKind,
    author: String,
    text: String,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct PublicReview {
    project_name: String,
    module_name: String,
    reviewer: String,
    design: Design,
    expires_at: DateTime<Utc>,
}

#[derive(FromRow)]
struct Link {
    workspace_id: Uuid,
    project_id: Uuid,
    module_id: Uuid,
    project_name: String,
    module_name: String,
    stakeholder_id: Uuid,
    design_id: Uuid,
    expires_at: DateTime<Utc>,
    version: i32,
    #[sqlx(json)]
    body: Document,
}

impl Link {
    async fn load(conn: &mut PgConnection, hash: &[u8], verified_only: bool) -> Result<Self> {
        let link: Self = sqlx::query_as(
            "SELECT s.workspace_id,s.project_id,s.module_id,s.design_id,s.stakeholder_id,
                    s.expires_at,s.project_name,s.module_name,d.version,d.body
             FROM active_dex_shares s JOIN dex_documents d ON d.module_id=s.module_id
             WHERE s.token_hash=$1 AND (s.creator_verified OR NOT $2)",
        )
        .bind(hash)
        .bind(verified_only)
        .fetch_one(conn)
        .await?;
        if link.body.designs.last().map(|d| d.id) != Some(link.design_id) {
            return Err(ApiError::NOT_FOUND);
        }
        Ok(link)
    }

    fn public(mut self) -> Result<Json<PublicReview>> {
        let design = self
            .body
            .designs
            .pop()
            .ok_or(ApiError::NOT_FOUND)?
            .for_public_review();
        let reviewer = self.body.stakeholder(self.stakeholder_id)?.name.clone();
        Ok(Json(PublicReview {
            project_name: self.project_name,
            module_name: self.module_name,
            reviewer,
            design,
            expires_at: self.expires_at,
        }))
    }
}

async fn read(State(app): State<App>, Path(token): Path<String>) -> Result<Json<PublicReview>> {
    let hash = token_hash(&token)?;
    let mut conn = app.db.acquire().await?;
    Link::load(&mut conn, &hash, app.mail.enabled)
        .await?
        .public()
}

async fn feedback(
    State(app): State<App>,
    Path(token): Path<String>,
    ConnectInfo(peer): ConnectInfo<SocketAddr>,
    headers: HeaderMap,
    Json(input): Json<Comment>,
) -> Result<Json<PublicReview>> {
    let hash = token_hash(&token)?;
    FEEDBACK_LIMIT.check_rate(peer, &headers)?;
    let mut tx = app.db.begin().await?;
    // Only resolve the tenant before taking its lock. Re-read the active
    // capability afterward to catch revocation, edits and concurrent approval.
    let workspace =
        sqlx::query_scalar("SELECT workspace_id FROM active_dex_shares WHERE token_hash=$1")
            .bind(&hash)
            .fetch_one(&mut *tx)
            .await?;
    limits::lock_workspace(&mut tx, workspace).await?;
    let mut link = Link::load(&mut tx, &hash, app.mail.enabled).await?;
    if input.design_id != link.design_id || link.body.stage != Stage::Review {
        return Err(ApiError::conflict(
            "This design is no longer open for review.",
        ));
    }
    let reviewer = link.body.stakeholder(link.stakeholder_id)?.name.clone();
    let design = link.body.designs.last_mut().ok_or(ApiError::NOT_FOUND)?;
    design.comment(input.author, input.text, input.kind, Some(reviewer))?;
    if input.kind == FeedbackKind::Approve {
        link.body.stage = Stage::Development;
    }
    save(
        &mut tx,
        link.workspace_id,
        link.project_id,
        link.module_id,
        link.version,
        &link.body,
    )
    .await?;
    tx.commit().await?;
    link.public()
}
