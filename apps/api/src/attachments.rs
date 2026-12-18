//! Private task and module files. PostgreSQL controls visibility and durable cleanup,
//! including uploads interrupted before the new metadata becomes visible.
mod comments;
mod design;
pub(crate) mod dex;
mod media;
mod storage;

use std::{collections::HashMap, time::Duration};

use axum::{
    Json, Router,
    body::{Body, Bytes},
    extract::{DefaultBodyLimit, FromRequest, Path, Query, Request, State},
    http::{HeaderMap, Method, StatusCode, header},
    response::{IntoResponse, Response},
    routing::{get, post},
};
use http_body_util::BodyExt;
use serde::{Deserialize, Serialize};
use sqlx::{FromRow, PgConnection, PgPool, Postgres, Transaction};
use tokio::{
    sync::{Semaphore, SemaphorePermit},
    time::{Instant, sleep, timeout, timeout_at},
};
use uuid::Uuid;

use crate::{
    App,
    auth::Actor,
    error::{ApiError, Result},
    limits,
    projects::visible_ids,
    tasks,
};
pub(crate) use comments::populate as populate_comments;
use storage::{Object, Operation};

const MAX_FILE: usize = 25 * 1024 * 1024;
const WORKSPACE_BYTES: i64 = 512 * 1024 * 1024;
const UNAVAILABLE: ApiError = ApiError(
    StatusCode::SERVICE_UNAVAILABLE,
    "File storage is temporarily unavailable. Please try again.",
);
static SLOTS: Semaphore = Semaphore::const_new(2);

pub fn routes() -> Router<App> {
    Router::new()
        .route(
            "/api/tasks/{id}/attachments",
            post(upload).layer(DefaultBodyLimit::max(MAX_FILE)),
        )
        .route(
            "/api/tasks/{id}/comment-images",
            post(comments::post).layer(DefaultBodyLimit::max(comments::MAX_BODY)),
        )
        .route("/api/attachments/{id}", get(read).delete(delete))
        .merge(design::routes())
        .merge(dex::routes())
}

#[derive(Clone, Serialize, Deserialize, FromRow)]
#[serde(rename_all = "camelCase")]
pub struct Attachment {
    pub(crate) id: Uuid,
    pub(crate) name: String,
    pub(crate) size: i32,
    pub(crate) mime_type: String,
}

#[derive(FromRow)]
struct TaskFile {
    task_id: Uuid,
    #[sqlx(flatten)]
    file: Attachment,
}

pub async fn populate(
    conn: &mut PgConnection,
    workspace_id: Uuid,
    tasks: &mut [tasks::Task],
) -> Result<()> {
    if tasks.is_empty() {
        return Ok(());
    }
    let mut by_id: HashMap<_, _> = tasks.iter_mut().map(|task| (task.id, task)).collect();
    let ids: Vec<_> = by_id.keys().copied().collect();
    let files = sqlx::query_as::<_, TaskFile>(
        "SELECT * FROM task_attachments WHERE workspace_id = $1 AND task_id = ANY($2) AND comment_id IS NULL
         ORDER BY created_at, id",
    )
    .bind(workspace_id)
    .bind(ids)
    .fetch_all(conn)
    .await?;
    for row in files {
        if let Some(task) = by_id.get_mut(&row.task_id) {
            task.attachments.push(row.file);
        }
    }
    Ok(())
}

async fn slot() -> Result<SemaphorePermit<'static>> {
    timeout(Duration::from_secs(5), SLOTS.acquire())
        .await
        .map_err(|_| {
            ApiError(
                StatusCode::TOO_MANY_REQUESTS,
                "File transfers are busy. Please try again.",
            )
        })?
        .map_err(|_| UNAVAILABLE)
}

async fn check_task(conn: &mut PgConnection, actor: &Actor, task_id: Uuid) -> Result<()> {
    let visible = visible_ids(conn, actor).await?;
    sqlx::query(
        "SELECT id FROM tasks WHERE workspace_id = $1 AND id = $2 AND project_id = ANY($3)",
    )
    .bind(actor.workspace_id)
    .bind(task_id)
    .bind(visible)
    .fetch_one(conn)
    .await?;
    Ok(())
}

struct Upload {
    file: Attachment,
    bytes: Bytes,
}

#[derive(Clone, Copy)]
enum Destination {
    Task(Uuid),
    Comment(Uuid),
    Module(Uuid),
    Design(Uuid),
}

impl Destination {
    async fn authorize(self, conn: &mut PgConnection, actor: &Actor) -> Result<()> {
        match self {
            Self::Task(id) | Self::Comment(id) => check_task(conn, actor, id).await,
            Self::Module(id) => dex::check_module(conn, actor, id).await,
            Self::Design(id) => crate::design::check_project(conn, actor, id, true).await,
        }
    }
}

// Reserve bytes under the workspace lock, including uncollected objects in the
// quota. No transaction or database connection stays open during the PUT.
async fn reserve(
    db: &PgPool,
    actor: &Actor,
    uploads: &[Upload],
    target: Destination,
) -> Result<()> {
    let mut tx = db.begin().await?;
    limits::lock_workspace(&mut tx, actor.workspace_id).await?;
    target.authorize(&mut tx, actor).await?;
    let task_id = match target {
        Destination::Task(id) => Some(id),
        _ => None,
    };
    let (count, total, bytes): (i64, i64, i64) = sqlx::query_as(
        "SELECT count(*) FILTER (WHERE task_id = $2 AND comment_id IS NULL),
                count(*), coalesce(sum(size), 0) FROM (
             SELECT task_id, comment_id, size FROM task_attachments WHERE workspace_id = $1
             UNION ALL SELECT NULL, NULL, size FROM dex_files WHERE workspace_id = $1
             UNION ALL SELECT NULL, NULL, size FROM design_images WHERE workspace_id = $1
             UNION ALL SELECT NULL, NULL, size FROM attachment_cleanup WHERE workspace_id = $1
         ) AS objects",
    )
    .bind(actor.workspace_id)
    .bind(task_id)
    .fetch_one(&mut *tx)
    .await?;
    if count >= 12 {
        return Err(ApiError::conflict("A task can have up to 12 attachments."));
    }
    let requested: i64 = uploads.iter().map(|u| i64::from(u.file.size)).sum();
    if bytes + requested > WORKSPACE_BYTES || total + uploads.len() as i64 > 12_000 {
        return Err(ApiError::conflict(
            "Workspace attachment storage is full. Remove files and try again in a few minutes.",
        ));
    }
    for upload in uploads {
        sqlx::query(
            "INSERT INTO attachment_cleanup (id, workspace_id, size, available_at)
             VALUES ($1, $2, $3, now() + interval '5 minutes')",
        )
        .bind(upload.file.id)
        .bind(actor.workspace_id)
        .bind(upload.file.size)
        .execute(&mut *tx)
        .await?;
    }
    tx.commit().await?;
    Ok(())
}

// Jobs remain durable until the caller commits all metadata. A failed upload,
// revoked project, rejected comment or disconnect leaves the entire batch queued.
async fn transfer(
    db: &PgPool,
    actor: &Actor,
    uploads: &[Upload],
    target: Destination,
) -> Result<Transaction<'static, Postgres>> {
    reserve(db, actor, uploads, target).await?;
    let workspace_id = actor.workspace_id;
    let mut ids = Vec::with_capacity(uploads.len());
    // Bound the complete batch, even when individual PUTs are slow. Leave
    // time for the final transaction before the proxy's response timeout.
    let deadline = Instant::now() + Duration::from_secs(22);
    for upload in uploads {
        let id = upload.file.id;
        let object = Object { workspace_id, id };
        timeout_at(deadline, object.run(Operation::Put(upload.bytes.clone())))
            .await
            .map_err(|_| UNAVAILABLE)??;
        ids.push(id);
    }
    let mut tx = db.begin().await?;
    limits::lock_workspace(&mut tx, workspace_id).await?;
    target.authorize(&mut tx, actor).await?;
    let result = sqlx::query(
        "DELETE FROM attachment_cleanup WHERE id = ANY($1) AND workspace_id = $2 AND attempts = 0",
    )
    .bind(&ids)
    .bind(workspace_id)
    .execute(&mut *tx)
    .await?;
    if result.rows_affected() != ids.len() as u64 {
        return Err(UNAVAILABLE);
    }
    Ok(tx)
}

#[derive(Deserialize)]
struct UploadName {
    name: String,
}

async fn prepare_upload(
    app: &App,
    actor: Result<Actor>,
    target: Destination,
) -> Result<(Actor, SemaphorePermit<'static>)> {
    let actor = actor?;
    actor.require_customer()?;
    actor.require_verified()?;
    {
        let mut conn = app.db.acquire().await?;
        target.authorize(&mut conn, &actor).await?;
    }
    // Acquire before any request body is buffered, including chunked requests.
    Ok((actor, slot().await?))
}

// Apache may still be forwarding the upload when we reject a stale session or
// revoked project. Closing that connection early replaces our error with 502.
// Discard frames without buffering them, with the same size and time bounds.
async fn discard_body(mut body: Body, mut remaining: usize) {
    while let Some(Ok(frame)) = body.frame().await {
        if let Some(data) = frame.data_ref() {
            if data.len() > remaining {
                break;
            }
            remaining -= data.len();
        }
    }
}

async fn receive(
    app: &App,
    actor: Result<Actor>,
    target: Destination,
    name: &str,
    request: Request,
) -> Result<(Actor, Upload, SemaphorePermit<'static>)> {
    let ready = prepare_upload(app, actor, target)
        .await
        .and_then(|(actor, permit)| Ok((actor, media::file_name(name)?.to_owned(), permit)));
    let (actor, name, permit) = match ready {
        Ok(ready) => ready,
        Err(error) => {
            let _ = timeout(
                Duration::from_secs(25),
                discard_body(request.into_body(), MAX_FILE),
            )
            .await;
            return Err(error);
        }
    };
    let headers = request.headers().clone();
    let bytes = timeout(Duration::from_secs(25), Bytes::from_request(request, app))
        .await
        .map_err(|_| ApiError(StatusCode::REQUEST_TIMEOUT, "File upload timed out."))?
        .map_err(|err| {
            ApiError(
                err.status(),
                match target {
                    Destination::Design(_) => "Upload an image of up to 10 MiB.",
                    _ => "Upload a file of up to 25 MiB.",
                },
            )
        })?;
    if bytes.is_empty() {
        return Err(ApiError::invalid("Choose a non-empty file."));
    }
    let file = Attachment {
        id: Uuid::new_v4(),
        name,
        size: bytes.len() as i32,
        mime_type: media::mime_type(&headers, &bytes).to_owned(),
    };
    Ok((actor, Upload { file, bytes }, permit))
}

async fn upload(
    State(app): State<App>,
    actor: Result<Actor>,
    Path(task_id): Path<Uuid>,
    Query(input): Query<UploadName>,
    request: Request,
) -> Result<Json<Attachment>> {
    let target = Destination::Task(task_id);
    let (actor, upload, _permit) = receive(&app, actor, target, &input.name, request).await?;
    let workspace_id = actor.workspace_id;
    let mut tx = transfer(&app.db, &actor, std::slice::from_ref(&upload), target).await?;
    let file = upload.file;
    let inserted = sqlx::query(
        "INSERT INTO task_attachments (id, workspace_id, task_id, name, size, mime_type)
         SELECT $1, $2, $3, $4, $5, $6
         WHERE (SELECT count(*) FROM task_attachments
                WHERE workspace_id = $2 AND task_id = $3 AND comment_id IS NULL) < 12",
    )
    .bind(file.id)
    .bind(workspace_id)
    .bind(task_id)
    .bind(&file.name)
    .bind(file.size)
    .bind(&file.mime_type)
    .execute(&mut *tx)
    .await?;
    if inserted.rows_affected() == 0 {
        return Err(ApiError::conflict("A task can have up to 12 attachments."));
    }
    tasks::record(&mut tx, &actor, task_id, &format!("attached {}", file.name)).await?;
    tx.commit().await?;
    Ok(Json(file))
}

#[derive(Deserialize)]
struct Download {
    #[serde(default)]
    download: bool,
}

// A slow reader must keep its slot until the response buffer is released.
struct Buffer {
    bytes: Vec<u8>,
    _permit: SemaphorePermit<'static>,
}

impl AsRef<[u8]> for Buffer {
    fn as_ref(&self) -> &[u8] {
        &self.bytes
    }
}

async fn read(
    State(app): State<App>,
    actor: Actor,
    Path(id): Path<Uuid>,
    Query(input): Query<Download>,
    method: Method,
    headers: HeaderMap,
) -> Result<Response> {
    actor.require_customer()?;
    let workspace_id = actor.workspace_id;
    // Check permission and task location against one snapshot, including when
    // another member moves a task or restricts the project during this request.
    let mut tx = app.db.begin().await?;
    sqlx::query("SET TRANSACTION ISOLATION LEVEL REPEATABLE READ, READ ONLY")
        .execute(&mut *tx)
        .await?;
    let visible = visible_ids(&mut tx, &actor).await?;
    let file: Attachment = sqlx::query_as(
        "SELECT a.* FROM task_attachments a JOIN tasks t
         ON t.workspace_id = a.workspace_id AND t.id = a.task_id
         WHERE a.workspace_id = $1 AND a.id = $2 AND t.project_id = ANY($3)",
    )
    .bind(workspace_id)
    .bind(id)
    .bind(visible)
    .fetch_one(&mut *tx)
    .await?;
    tx.commit().await?;
    serve(workspace_id, file, input.download, method, headers).await
}

pub(crate) async fn serve(
    workspace_id: Uuid,
    file: Attachment,
    download: bool,
    method: Method,
    headers: HeaderMap,
) -> Result<Response> {
    let id = file.id;
    let size = file.size as usize;
    let inline = !download && file.mime_type != media::BINARY;
    let mut response = Response::builder()
        .header(
            header::CONTENT_TYPE,
            if inline {
                &file.mime_type
            } else {
                media::BINARY
            },
        )
        .header(
            header::CONTENT_DISPOSITION,
            media::disposition(&file.name, inline),
        )
        .header(header::X_CONTENT_TYPE_OPTIONS, "nosniff")
        .header(
            header::CONTENT_SECURITY_POLICY,
            "default-src 'none'; sandbox",
        )
        .header("Cross-Origin-Resource-Policy", "same-origin")
        .header(header::ACCEPT_RANGES, "bytes");
    let range = if let Some(value) = headers.get(header::RANGE) {
        let Some(range) = value.to_str().ok().and_then(|s| media::byte_range(s, size)) else {
            return Ok((
                [(header::CONTENT_RANGE, format!("bytes */{size}"))],
                ApiError(StatusCode::RANGE_NOT_SATISFIABLE, "Invalid file range."),
            )
                .into_response());
        };
        response = response.status(StatusCode::PARTIAL_CONTENT).header(
            header::CONTENT_RANGE,
            format!("bytes {}-{}/{size}", range.start, range.end - 1),
        );
        range
    } else {
        0..size
    };
    response = response.header(header::CONTENT_LENGTH, range.len());
    let body = if method == Method::HEAD {
        Body::empty()
    } else {
        let permit = slot().await?;
        let bytes = Object { workspace_id, id }
            .run(Operation::Get(range))
            .await?;
        Body::from(Bytes::from_owner(Buffer {
            bytes,
            _permit: permit,
        }))
    };
    response.body(body).map_err(|_| ApiError::INTERNAL)
}

async fn delete(State(app): State<App>, actor: Actor, Path(id): Path<Uuid>) -> Result<StatusCode> {
    actor.require_customer()?;
    let mut tx = app.db.begin().await?;
    limits::lock_workspace(&mut tx, actor.workspace_id).await?;
    let visible = visible_ids(&mut tx, &actor).await?;
    let (task_id, name): (Uuid, String) = sqlx::query_as(
        "DELETE FROM task_attachments a USING tasks t
         WHERE a.workspace_id = $1 AND a.id = $2 AND a.comment_id IS NULL AND t.workspace_id = a.workspace_id
         AND t.id = a.task_id AND t.project_id = ANY($3) RETURNING a.task_id, a.name",
    )
    .bind(actor.workspace_id)
    .bind(id)
    .bind(visible)
    .fetch_one(&mut *tx)
    .await?;
    tasks::record(
        &mut tx,
        &actor,
        task_id,
        &format!("removed attachment {name}"),
    )
    .await?;
    tx.commit().await?;
    Ok(StatusCode::NO_CONTENT)
}

// Claim a job in one statement. If DELETE fails or the process stops, another
// worker can safely retry the same object after the lease expires.
pub(crate) async fn cleanup_one(db: &PgPool) -> Result<bool> {
    dex::expire_drafts(db).await?;
    let job: Option<(Uuid, Uuid)> = sqlx::query_as(
        "UPDATE attachment_cleanup
         SET attempts = attempts + 1, available_at = now() + interval '5 minutes'
         WHERE id = (SELECT id FROM attachment_cleanup WHERE available_at <= now()
                     ORDER BY available_at LIMIT 1 FOR UPDATE SKIP LOCKED)
         RETURNING workspace_id, id",
    )
    .fetch_optional(db)
    .await?;
    let Some((workspace_id, id)) = job else {
        return Ok(false);
    };
    Object { workspace_id, id }.run(Operation::Delete).await?;
    sqlx::query("DELETE FROM attachment_cleanup WHERE id = $1 AND workspace_id = $2")
        .bind(id)
        .bind(workspace_id)
        .execute(db)
        .await?;
    Ok(true)
}

pub fn start_cleanup(db: PgPool) {
    tokio::spawn(async move {
        while !db.is_closed() {
            match cleanup_one(&db).await {
                Ok(true) => continue,
                Ok(false) => {}
                Err(_) => tracing::warn!("Attachment cleanup failed, will retry"),
            }
            sleep(Duration::from_secs(20)).await;
        }
    });
}
