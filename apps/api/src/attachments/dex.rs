//! A file's purpose is fixed at upload. Private evidence can never be
//! published by attaching its ID to a UI revision or adding it to a link.
use std::collections::HashSet;

use axum::{
    Json, Router,
    extract::{DefaultBodyLimit, Path, Query, Request, State},
    http::{HeaderMap, HeaderValue, Method, header},
    middleware,
    response::Response,
    routing::{get, post},
};
use serde::Deserialize;
use sqlx::{FromRow, PgConnection, PgPool};
use uuid::Uuid;

pub(crate) use super::Attachment as File;
use super::{Destination, MAX_FILE, receive, serve, transfer};
use crate::{
    App,
    auth::{self, Actor},
    error::{ApiError, Result},
    projects::visible_ids,
};

pub(super) fn routes() -> Router<App> {
    Router::new()
        .route(
            "/api/modules/{id}/files",
            post(upload).layer(DefaultBodyLimit::max(MAX_FILE)),
        )
        .route("/api/module-files/{id}", get(private_file))
        .route("/api/shared/ui/{token}/files/{id}", get(public_file))
        .layer(middleware::map_response(no_index))
}

async fn no_index(mut response: Response) -> Response {
    let headers = response.headers_mut();
    headers.insert(
        "x-robots-tag",
        HeaderValue::from_static("noindex, nofollow, noarchive"),
    );
    headers.insert(
        header::REFERRER_POLICY,
        HeaderValue::from_static("no-referrer"),
    );
    response
}

pub(super) async fn check_module(conn: &mut PgConnection, actor: &Actor, id: Uuid) -> Result<()> {
    let visible = visible_ids(conn, actor).await?;
    sqlx::query(
        "SELECT 1 FROM project_modules WHERE workspace_id = $1 AND id = $2
           AND project_id = ANY($3) AND methodology = 'dex'",
    )
    .bind(actor.workspace_id)
    .bind(id)
    .bind(visible)
    .fetch_one(conn)
    .await?;
    Ok(())
}

#[derive(Default, Deserialize)]
#[serde(rename_all = "lowercase")]
enum Purpose {
    #[default]
    Evidence,
    Design,
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct Options {
    name: String,
    #[serde(default)]
    purpose: Purpose,
}

async fn upload(
    State(app): State<App>,
    actor: Result<Actor>,
    Path(module_id): Path<Uuid>,
    Query(input): Query<Options>,
    request: Request,
) -> Result<Json<File>> {
    let destination = Destination::Module(module_id);
    let (actor, upload, _permit) = receive(&app, actor, destination, &input.name, request).await?;
    let mut tx = transfer(&app.db, &actor, std::slice::from_ref(&upload), destination).await?;
    let file = upload.file;
    sqlx::query(
        "INSERT INTO dex_files (id, workspace_id, project_id, module_id, uploaded_by, name, size, mime_type, purpose)
         SELECT $1, workspace_id, project_id, id, $4, $5, $6, $7, $8
         FROM project_modules WHERE workspace_id = $2 AND id = $3 AND methodology = 'dex'
         RETURNING id",
    )
    .bind(file.id)
    .bind(actor.workspace_id)
    .bind(module_id)
    .bind(actor.id)
    .bind(&file.name)
    .bind(file.size)
    .bind(&file.mime_type)
    .bind(match input.purpose {
        Purpose::Design => "design",
        Purpose::Evidence => "evidence",
    })
    .fetch_one(&mut *tx)
    .await?;
    tx.commit().await?;
    Ok(Json(file))
}

// Called under the workflow's workspace lock with ALL file IDs in the
// resulting document, including prior revisions. A rejected command rolls
// back both the draft claims and the automatic cleanup of unlinked files.
pub(crate) async fn sync(
    conn: &mut PgConnection,
    workspace_id: Uuid,
    module_id: Uuid,
    actor_id: Uuid,
    evidence: &[Uuid],
    designs: &[Uuid],
) -> Result<Vec<File>> {
    let requested = evidence.iter().collect::<HashSet<_>>().len()
        + designs.iter().collect::<HashSet<_>>().len();
    sqlx::query(
        "UPDATE dex_files SET linked = true
         WHERE workspace_id = $1 AND module_id = $2 AND uploaded_by = $3 AND NOT linked
           AND created_at > now() - interval '24 hours'
           AND ((purpose = 'evidence' AND id = ANY($4)) OR (purpose = 'design' AND id = ANY($5)))",
    )
    .bind(workspace_id)
    .bind(module_id)
    .bind(actor_id)
    .bind(evidence)
    .bind(designs)
    .execute(&mut *conn)
    .await?;
    let files = sqlx::query_as::<_, File>(
        "SELECT * FROM dex_files WHERE workspace_id = $1 AND module_id = $2 AND linked
           AND ((purpose = 'evidence' AND id = ANY($3)) OR (purpose = 'design' AND id = ANY($4)))",
    )
    .bind(workspace_id)
    .bind(module_id)
    .bind(evidence)
    .bind(designs)
    .fetch_all(&mut *conn)
    .await?;
    if files.len() != requested {
        return Err(ApiError::invalid(
            "A file is unavailable or expired. Upload it again.",
        ));
    }
    sqlx::query(
        "DELETE FROM dex_files WHERE workspace_id = $1 AND module_id = $2 AND linked
           AND NOT (id = ANY($3) OR id = ANY($4))",
    )
    .bind(workspace_id)
    .bind(module_id)
    .bind(evidence)
    .bind(designs)
    .execute(conn)
    .await?;
    Ok(files)
}

pub(super) async fn expire_drafts(db: &PgPool) -> Result<()> {
    sqlx::query(
        "DELETE FROM dex_files WHERE id IN (
            SELECT id FROM dex_files WHERE NOT linked AND created_at <= now() - interval '24 hours'
            ORDER BY created_at LIMIT 32 FOR UPDATE SKIP LOCKED
         )",
    )
    .execute(db)
    .await?;
    Ok(())
}

#[derive(Default, Deserialize)]
enum Download {
    #[default]
    #[serde(rename = "0", alias = "false")]
    Preview,
    #[serde(rename = "1", alias = "true")]
    Save,
}

#[derive(Deserialize)]
struct FileOptions {
    #[serde(default)]
    download: Download,
}

async fn private_file(
    State(app): State<App>,
    actor: Actor,
    Path(id): Path<Uuid>,
    Query(input): Query<FileOptions>,
    method: Method,
    headers: HeaderMap,
) -> Result<Response> {
    actor.require_customer()?;
    let mut tx = app.db.begin().await?;
    sqlx::query("SET TRANSACTION ISOLATION LEVEL REPEATABLE READ, READ ONLY")
        .execute(&mut *tx)
        .await?;
    let visible = visible_ids(&mut tx, &actor).await?;
    let file: File = sqlx::query_as(
        "SELECT * FROM dex_files WHERE workspace_id = $1 AND id = $2 AND project_id = ANY($3)
           AND (linked OR (uploaded_by = $4 AND created_at > now() - interval '24 hours'))",
    )
    .bind(actor.workspace_id)
    .bind(id)
    .bind(visible)
    .bind(actor.id)
    .fetch_one(&mut *tx)
    .await?;
    tx.commit().await?;
    serve(
        actor.workspace_id,
        file,
        matches!(input.download, Download::Save),
        method,
        headers,
    )
    .await
}

#[derive(FromRow)]
struct PublicFile {
    workspace_id: Uuid,
    #[sqlx(flatten)]
    file: File,
}

async fn public_file(
    State(app): State<App>,
    Path((token, id)): Path<(String, Uuid)>,
    Query(input): Query<FileOptions>,
    method: Method,
    headers: HeaderMap,
) -> Result<Response> {
    if token.len() != 64 || !token.bytes().all(|b| b.is_ascii_hexdigit()) {
        return Err(ApiError::NOT_FOUND);
    }
    let item: PublicFile = sqlx::query_as(
        "SELECT f.* FROM active_dex_shares s JOIN dex_files f
           ON s.workspace_id = f.workspace_id AND s.module_id = f.module_id
         WHERE s.token_hash = $1 AND (s.creator_verified OR NOT $2)
           AND f.id = $3 AND f.id = ANY(s.file_ids) AND f.linked AND f.purpose = 'design'",
    )
    .bind(auth::digest(&token))
    .bind(app.mail.enabled)
    .bind(id)
    .fetch_one(&app.db)
    .await?;
    serve(
        item.workspace_id,
        item.file,
        matches!(input.download, Download::Save),
        method,
        headers,
    )
    .await
}
