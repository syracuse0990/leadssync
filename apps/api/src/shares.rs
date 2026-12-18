//! Expiring, read-only access to one task. Never serialize a workspace snapshot
//! or a signed-in task in a public response.
use std::collections::{HashMap, HashSet};

use axum::{
    Json, Router,
    extract::{Path, Query, State},
    http::{HeaderMap, HeaderValue, Method, StatusCode, header},
    middleware,
    response::Response,
    routing::get,
};
use chrono::{DateTime, NaiveDate, Utc};
use serde::{Deserialize, Serialize};
use sqlx::{FromRow, PgConnection, Postgres, Transaction};
use uuid::Uuid;

use crate::{
    App,
    attachments::{self, Attachment},
    auth::{self, Actor},
    error::{ApiError, Result},
    limits, projects,
};

pub fn routes() -> Router<App> {
    Router::new()
        .route(
            "/api/tasks/{id}/share",
            get(info).post(create).delete(revoke),
        )
        .route("/api/shared/{token}", get(public).head(probe))
        .route("/api/shared/{token}/attachments/{id}", get(file))
        .layer(middleware::map_response(private_headers))
}

async fn private_headers(mut response: Response) -> Response {
    let headers = response.headers_mut();
    headers.insert(
        header::REFERRER_POLICY,
        HeaderValue::from_static("no-referrer"),
    );
    headers.insert(
        header::X_CONTENT_TYPE_OPTIONS,
        HeaderValue::from_static("nosniff"),
    );
    headers.insert(
        "x-robots-tag",
        HeaderValue::from_static("noindex, nofollow, noarchive"),
    );
    headers.insert(
        "cross-origin-resource-policy",
        HeaderValue::from_static("same-origin"),
    );
    response
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct Options {
    duration_hours: i32,
    include_attachments: bool,
    include_comments: bool,
}

#[derive(Serialize, FromRow)]
#[serde(rename_all = "camelCase")]
struct Details {
    expires_at: DateTime<Utc>,
    include_attachments: bool,
    include_comments: bool,
    views: i64,
}

#[derive(Serialize)]
struct Created {
    token: String,
    #[serde(flatten)]
    details: Details,
}

async fn snapshot(app: &App) -> Result<Transaction<'_, Postgres>> {
    let mut tx = app.db.begin().await?;
    sqlx::query("SET TRANSACTION ISOLATION LEVEL REPEATABLE READ, READ ONLY")
        .execute(&mut *tx)
        .await?;
    Ok(tx)
}

async fn authorize<'a>(
    app: &'a App,
    actor: &Actor,
    task_id: Uuid,
    write: bool,
) -> Result<(Transaction<'a, Postgres>, Uuid)> {
    actor.require_customer()?;
    actor.require_verified()?;
    let mut tx = if write {
        let mut tx = app.db.begin().await?;
        limits::lock_workspace(&mut tx, actor.workspace_id).await?;
        tx
    } else {
        snapshot(app).await?
    };
    let visible = projects::visible_ids(&mut tx, actor).await?;
    let project = sqlx::query_scalar(
        "SELECT project_id FROM tasks
         WHERE workspace_id = $1 AND id = $2 AND project_id = ANY($3)",
    )
    .bind(actor.workspace_id)
    .bind(task_id)
    .bind(visible)
    .fetch_one(&mut *tx)
    .await?;
    Ok((tx, project))
}

async fn info(
    State(app): State<App>,
    actor: Actor,
    Path(id): Path<Uuid>,
) -> Result<Json<Option<Details>>> {
    let (mut tx, _) = authorize(&app, &actor, id, false).await?;
    let details = sqlx::query_as(
        "SELECT expires_at, include_attachments, include_comments, views FROM active_task_shares
         WHERE workspace_id = $1 AND task_id = $2 AND (creator_verified OR NOT $3)",
    )
    .bind(actor.workspace_id)
    .bind(id)
    .bind(app.mail.enabled)
    .fetch_optional(&mut *tx)
    .await?;
    tx.commit().await?;
    Ok(Json(details))
}

async fn create(
    State(app): State<App>,
    actor: Actor,
    Path(id): Path<Uuid>,
    Json(input): Json<Options>,
) -> Result<Json<Created>> {
    let (mut tx, project) = authorize(&app, &actor, id, true).await?;
    if !(1..=8760).contains(&input.duration_hours) {
        return Err(ApiError::invalid(
            "Choose an expiration between 1 hour and 365 days.",
        ));
    }
    let token = auth::token();
    let details = sqlx::query_as(
        "INSERT INTO task_shares (task_id, workspace_id, project_id, created_by,
                                  token_hash, expires_at, include_attachments, include_comments)
         VALUES ($1, $2, $3, $4, $5, now() + make_interval(hours => $6), $7, $8)
         ON CONFLICT (task_id) DO UPDATE SET
           created_by = EXCLUDED.created_by, token_hash = EXCLUDED.token_hash,
           expires_at = EXCLUDED.expires_at, include_attachments = EXCLUDED.include_attachments,
           include_comments = EXCLUDED.include_comments, views = 0
         RETURNING expires_at, include_attachments, include_comments, views",
    )
    .bind(id)
    .bind(actor.workspace_id)
    .bind(project)
    .bind(actor.id)
    .bind(auth::digest(&token))
    .bind(input.duration_hours)
    .bind(input.include_attachments)
    .bind(input.include_comments)
    .fetch_one(&mut *tx)
    .await?;
    tx.commit().await?;
    Ok(Json(Created { token, details }))
}

async fn revoke(State(app): State<App>, actor: Actor, Path(id): Path<Uuid>) -> Result<StatusCode> {
    let (mut tx, _) = authorize(&app, &actor, id, true).await?;
    sqlx::query("DELETE FROM task_shares WHERE workspace_id = $1 AND task_id = $2")
        .bind(actor.workspace_id)
        .bind(id)
        .execute(&mut *tx)
        .await?;
    tx.commit().await?;
    Ok(StatusCode::NO_CONTENT)
}

fn token_hash(token: &str) -> Result<Vec<u8>> {
    if token.len() != 64 || !token.bytes().all(|b| b.is_ascii_hexdigit()) {
        return Err(ApiError::NOT_FOUND);
    }
    Ok(auth::digest(token))
}

// A viewer returning to an open tab can check for revocation without recording
// an extra page view or loading the full discussion.
async fn probe(State(app): State<App>, Path(token): Path<String>) -> Result<StatusCode> {
    sqlx::query(
        "SELECT 1 FROM active_task_shares WHERE token_hash = $1 AND (creator_verified OR NOT $2)",
    )
    .bind(token_hash(&token)?)
    .bind(app.mail.enabled)
    .fetch_one(&app.db)
    .await?;
    Ok(StatusCode::OK)
}

#[derive(Serialize, FromRow)]
#[serde(rename_all = "camelCase")]
struct Status {
    name: String,
    color: String,
    is_closed: bool,
}

#[derive(Deserialize, Serialize)]
struct Item {
    text: String,
    done: bool,
}

#[derive(Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
struct Image {
    attachment_id: Uuid,
    offset: usize,
    #[serde(default)]
    concern: String,
    #[serde(default)]
    expected_output: String,
}

#[derive(Serialize, FromRow)]
#[serde(rename_all = "camelCase")]
struct Comment {
    #[serde(skip)]
    id: Uuid,
    author: String,
    text: String,
    created_at: DateTime<Utc>,
    #[sqlx(skip)]
    attachments: Vec<Attachment>,
}

#[derive(Serialize, FromRow)]
#[serde(rename_all = "camelCase")]
struct PublicTask {
    title: String,
    task_key: String,
    project_name: String,
    #[sqlx(flatten)]
    status: Status,
    priority: String,
    tag: String,
    start_date: Option<NaiveDate>,
    due_date: Option<NaiveDate>,
    assignee: Option<String>,
    created_by: Option<String>,
    description: String,
    #[sqlx(json)]
    description_images: Vec<Image>,
    #[sqlx(json)]
    checklist: Vec<Item>,
    #[sqlx(skip)]
    attachments: Vec<Attachment>,
    #[sqlx(skip)]
    comments: Vec<Comment>,
    shared_by: String,
    #[serde(flatten)]
    #[sqlx(flatten)]
    details: Details,
}

#[derive(FromRow)]
struct ScopedTask {
    workspace_id: Uuid,
    task_id: Uuid,
    #[sqlx(flatten)]
    task: PublicTask,
}

#[derive(FromRow)]
struct LinkedFile {
    comment_id: Option<Uuid>,
    #[sqlx(flatten)]
    attachment: Attachment,
}

// The editor stores paragraph boundaries as UTF-16 offsets. Consecutive images
// at one offset should leave just one line break on a text-only share.
fn text_only(text: &str, images: &[Image]) -> String {
    let offsets: HashSet<_> = images.iter().map(|image| image.offset).collect();
    let mut output = String::with_capacity(text.len() + offsets.len());
    let mut offset = 0;
    for ch in text.chars() {
        if offsets.contains(&offset) {
            output.push('\n');
        }
        output.push(ch);
        offset += ch.len_utf16();
    }
    if offsets.contains(&offset) {
        output.push('\n');
    }
    output
}

impl ScopedTask {
    async fn load_extras(&mut self, conn: &mut PgConnection) -> Result<()> {
        let task = &mut self.task;
        let mut comment_files: HashMap<Uuid, Vec<Attachment>> = HashMap::new();
        if task.details.include_attachments {
            let files = sqlx::query_as::<_, LinkedFile>(
                "SELECT * FROM task_attachments WHERE workspace_id = $1 AND task_id = $2
                 AND (comment_id IS NULL OR $3)
                 ORDER BY comment_id, position, created_at, id",
            )
            .bind(self.workspace_id)
            .bind(self.task_id)
            .bind(task.details.include_comments)
            .fetch_all(&mut *conn)
            .await?;
            for file in files {
                match file.comment_id {
                    Some(id) => comment_files.entry(id).or_default().push(file.attachment),
                    None => task.attachments.push(file.attachment),
                }
            }
            task.description_images.retain(|image| {
                task.attachments.iter().any(|file| {
                    file.id == image.attachment_id && file.mime_type.starts_with("image/")
                })
            });
        } else if !task.description_images.is_empty() {
            task.description = text_only(&task.description, &task.description_images);
            task.description_images.clear();
        }
        if task.details.include_comments {
            task.comments = sqlx::query_as(
                "SELECT c.id, u.name AS author, c.text, c.created_at FROM comments c
                 JOIN users u ON u.workspace_id = c.workspace_id AND u.id = c.author_id
                 WHERE c.workspace_id = $1 AND c.task_id = $2 ORDER BY c.created_at, c.id",
            )
            .bind(self.workspace_id)
            .bind(self.task_id)
            .fetch_all(conn)
            .await?;
            task.comments.retain_mut(|comment| {
                comment.attachments = comment_files.remove(&comment.id).unwrap_or_default();
                !comment.text.trim().is_empty() || !comment.attachments.is_empty()
            });
        }
        Ok(())
    }
}

async fn public(State(app): State<App>, Path(token): Path<String>) -> Result<Json<PublicTask>> {
    let hash = token_hash(&token)?;
    let mut tx = snapshot(&app).await?;
    let mut data: ScopedTask = sqlx::query_as(
        "SELECT s.workspace_id, s.task_id, s.shared_by, s.expires_at, s.views,
                s.include_attachments, s.include_comments,
                t.title, p.key || '-' || t.number::text AS task_key, p.name AS project_name,
                st.name, st.color, st.is_closed, t.priority, t.tag, t.start_date, t.due_date,
                assignee.name AS assignee, creator.name AS created_by, t.description, t.checklist,
                t.description_images
         FROM active_task_shares s
         JOIN tasks t ON t.workspace_id = s.workspace_id AND t.project_id = s.project_id AND t.id = s.task_id
         JOIN projects p ON p.workspace_id = t.workspace_id AND p.id = t.project_id
         JOIN project_statuses st ON st.workspace_id = t.workspace_id
              AND st.project_id = t.project_id AND st.id = t.status
         LEFT JOIN users assignee ON assignee.workspace_id = t.workspace_id AND assignee.id = t.assignee_id
         LEFT JOIN users creator ON creator.workspace_id = t.workspace_id AND creator.id = t.created_by
         WHERE s.token_hash = $1 AND (s.creator_verified OR NOT $2)",
    )
    .bind(&hash)
    .bind(app.mail.enabled)
    .fetch_one(&mut *tx)
    .await?;
    data.load_extras(&mut tx).await?;
    tx.commit().await?;

    // Count outside the repeatable-read snapshot to avoid serialization failures
    // between simultaneous views. Check the same token and live access again.
    data.task.details.views = sqlx::query_scalar(
        "UPDATE task_shares link SET views = link.views + 1
         FROM active_task_shares s WHERE link.token_hash = $1 AND s.token_hash = link.token_hash
           AND (s.creator_verified OR NOT $2) RETURNING link.views",
    )
    .bind(hash)
    .bind(app.mail.enabled)
    .fetch_one(&app.db)
    .await?;
    Ok(Json(data.task))
}

#[derive(Deserialize)]
struct FileOptions {
    #[serde(default)]
    download: bool,
}

#[derive(FromRow)]
struct ScopedFile {
    workspace_id: Uuid,
    #[sqlx(flatten)]
    attachment: Attachment,
}

async fn file(
    State(app): State<App>,
    Path((token, id)): Path<(String, Uuid)>,
    Query(query): Query<FileOptions>,
    method: Method,
    headers: HeaderMap,
) -> Result<Response> {
    let file: ScopedFile = sqlx::query_as(
        "SELECT a.* FROM active_task_shares s JOIN task_attachments a
           ON a.workspace_id = s.workspace_id AND a.task_id = s.task_id
         WHERE s.token_hash = $1 AND (s.creator_verified OR NOT $2)
           AND a.id = $3 AND s.include_attachments AND (a.comment_id IS NULL OR s.include_comments)",
    )
    .bind(token_hash(&token)?)
    .bind(app.mail.enabled)
    .bind(id)
    .fetch_one(&app.db)
    .await?;
    attachments::serve(
        file.workspace_id,
        file.attachment,
        query.download,
        method,
        headers,
    )
    .await
}
