//! Private design documents. The API checks authorization on every fetch and
//! stores snapshots with compare-and-swap so concurrent editors can rebase.
mod ai;
mod mirror;
mod presence;
pub(crate) use ai::Ai;
use axum::{
    Json, Router,
    extract::{DefaultBodyLimit, Path, Query, State},
    routing::{get, patch, post},
};
use base64::{Engine, engine::general_purpose::STANDARD};
use chrono::{DateTime, Utc};
use serde::{Deserialize, Serialize};
use sqlx::{FromRow, PgConnection, Postgres, Transaction};
use uuid::Uuid;

use crate::{ApiError, App, Result, auth::Actor, error::check_text, limits, projects};

const MAX_CONTENT: usize = 4 * 1024 * 1024; // encoded length
const MAX_PREVIEW: usize = 48 * 1024;

pub fn routes() -> Router<App> {
    Router::new()
        .route("/api/design", get(library))
        .route("/api/design/projects", post(create_project))
        .route("/api/design/projects/{id}", patch(edit_project))
        .route("/api/design/files/{id}", patch(edit_file))
        .merge(ai::routes())
        .merge(presence::routes())
        .merge(mirror::routes())
        .layer(DefaultBodyLimit::max(256 * 1024))
        .merge(
            Router::new()
                .route("/api/design/files", post(create_file))
                .route("/api/design/files/{id}", get(get_file).put(save_file))
                .layer(DefaultBodyLimit::max(5 * 1024 * 1024)),
        )
}

#[derive(Serialize, FromRow)]
#[serde(rename_all = "camelCase")]
struct Project {
    id: Uuid,
    name: String,
    project_id: Option<Uuid>,
    linked_project_removed: bool,
    archived: bool,
    updated_at: DateTime<Utc>,
}

#[derive(Serialize, FromRow)]
#[serde(rename_all = "camelCase")]
struct FileInfo {
    id: Uuid,
    design_project_id: Uuid,
    name: String,
    archived: bool,
    version: i32,
    updated_at: DateTime<Utc>,
    updated_by: String,
    thumbnail: String,
}

#[derive(Serialize)]
struct Library {
    projects: Vec<Project>,
    files: Vec<FileInfo>,
}

#[derive(Serialize)]
struct StudioFile {
    #[serde(flatten)]
    info: FileInfo,
    content: String,
}

#[derive(Serialize)]
#[serde(untagged)]
enum FileResponse {
    Current(StudioFile),
    Unchanged { unchanged: bool },
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields, rename_all = "camelCase")]
struct CreateProject {
    name: String,
    project_id: Option<Uuid>,
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct EditProject {
    name: String,
    archived: bool,
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields, rename_all = "camelCase")]
struct CreateFile {
    name: String,
    design_project_id: Uuid,
    content: String,
    thumbnail: String,
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct EditFile {
    name: String,
    archived: bool,
    version: i32,
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct SaveFile {
    content: String,
    thumbnail: String,
    version: i32,
}

#[derive(Deserialize)]
struct Poll {
    since: Option<i32>,
}

fn title(name: &str) -> Result<&str> {
    let name = name.trim();
    check_text(name, 1, 100, "Enter a name of up to 100 characters.")?;
    Ok(name)
}

fn decode(content: &str, thumbnail: &str) -> Result<Vec<u8>> {
    if content.is_empty() || content.len() > MAX_CONTENT {
        return Err(ApiError::invalid(
            "Design content must be nonempty and fit in 4 MiB when encoded.",
        ));
    }
    if !thumbnail.is_empty() {
        let jpeg = thumbnail
            .strip_prefix("data:image/jpeg;base64,")
            .filter(|_| thumbnail.len() <= MAX_PREVIEW)
            .and_then(|data| STANDARD.decode(data).ok())
            .is_some_and(|data| data.starts_with(b"\xff\xd8\xff") && data.ends_with(b"\xff\xd9"));
        if !jpeg {
            return Err(ApiError::invalid("Use a JPEG preview of up to 48 KiB."));
        }
    }
    STANDARD
        .decode(content)
        .map_err(|_| ApiError::invalid("Invalid design content."))
}

pub(crate) async fn read(app: &App, actor: &Actor) -> Result<Transaction<'static, Postgres>> {
    actor.require_customer()?;
    let mut tx = app.db.begin().await?;
    sqlx::query("SET TRANSACTION ISOLATION LEVEL REPEATABLE READ, READ ONLY")
        .execute(&mut *tx)
        .await?;
    Ok(tx)
}

async fn write(app: &App, actor: &Actor) -> Result<Transaction<'static, Postgres>> {
    actor.require_customer()?;
    let mut tx = app.db.begin().await?;
    limits::lock_workspace(&mut tx, actor.workspace_id).await?;
    Ok(tx)
}

// Recheck membership here as well as in the actor extractor. Long image
// transfers reauthorize after the PUT, including for unlinked projects.
async fn visible(conn: &mut PgConnection, actor: &Actor, id: Option<Uuid>) -> Result<Vec<Project>> {
    let projects = projects::visible_ids(conn, actor).await?;
    Ok(sqlx::query_as(
        "SELECT p.id, p.name, p.project_id, p.archived, p.updated_at,
                p.was_linked AND p.project_id IS NULL AS linked_project_removed
         FROM design_projects p JOIN users u ON p.workspace_id = u.workspace_id
         JOIN workspaces w ON w.id = p.workspace_id
         WHERE p.workspace_id = $1 AND u.id = $2 AND NOT u.suspended AND NOT w.suspended
           AND ($3::uuid IS NULL OR p.id = $3)
           AND (p.project_id = ANY($4) OR (p.project_id IS NULL AND (NOT p.was_linked OR u.role = 'owner')))
         ORDER BY p.updated_at DESC, p.id",
    )
    .bind(actor.workspace_id)
    .bind(actor.id)
    .bind(id)
    .bind(projects)
    .fetch_all(conn)
    .await?)
}

async fn project(conn: &mut PgConnection, actor: &Actor, id: Uuid) -> Result<Project> {
    visible(conn, actor, Some(id))
        .await?
        .pop()
        .ok_or(ApiError::NOT_FOUND)
}

pub(crate) async fn check_project(
    conn: &mut PgConnection,
    actor: &Actor,
    id: Uuid,
    require_active: bool,
) -> Result<()> {
    if project(conn, actor, id).await?.archived && require_active {
        return Err(ApiError::conflict("Restore the design project first."));
    }
    Ok(())
}

async fn library(State(app): State<App>, actor: Actor) -> Result<Json<Library>> {
    let mut tx = read(&app, &actor).await?;
    let projects = visible(&mut tx, &actor, None).await?;
    let ids: Vec<_> = projects.iter().map(|p| p.id).collect();
    let files = sqlx::query_as(
        "SELECT * FROM design_file_info WHERE workspace_id = $1 AND design_project_id = ANY($2)
         ORDER BY updated_at DESC, id",
    )
    .bind(actor.workspace_id)
    .bind(ids)
    .fetch_all(&mut *tx)
    .await?;
    tx.commit().await?;
    Ok(Json(Library { projects, files }))
}

async fn create_project(
    State(app): State<App>,
    actor: Actor,
    Json(input): Json<CreateProject>,
) -> Result<Json<Project>> {
    let name = title(&input.name)?;
    let mut tx = write(&app, &actor).await?;
    if let Some(id) = input.project_id
        && !projects::visible_ids(&mut tx, &actor).await?.contains(&id)
    {
        return Err(ApiError::NOT_FOUND);
    }
    let id = sqlx::query_scalar(
        "INSERT INTO design_projects (workspace_id, name, project_id, was_linked)
         SELECT $1, $2, $3, $3::uuid IS NOT NULL
         WHERE (SELECT count(*) FROM design_projects WHERE workspace_id = $1) < 50
         RETURNING id",
    )
    .bind(actor.workspace_id)
    .bind(name)
    .bind(input.project_id)
    .fetch_optional(&mut *tx)
    .await?
    .ok_or(ApiError::conflict(
        "A workspace can have up to 50 design projects.",
    ))?;
    let created = project(&mut tx, &actor, id).await?;
    tx.commit().await?;
    Ok(Json(created))
}

async fn edit_project(
    State(app): State<App>,
    actor: Actor,
    Path(id): Path<Uuid>,
    Json(input): Json<EditProject>,
) -> Result<Json<Project>> {
    let name = title(&input.name)?;
    let mut tx = write(&app, &actor).await?;
    let mut current = project(&mut tx, &actor, id).await?;
    if current.archived && (input.archived || name != current.name) {
        return Err(ApiError::conflict("Restore the design project first."));
    }
    current.updated_at = sqlx::query_scalar(
        "UPDATE design_projects SET name=$3, archived=$4, updated_at=statement_timestamp()
         WHERE workspace_id=$1 AND id=$2 RETURNING updated_at",
    )
    .bind(actor.workspace_id)
    .bind(id)
    .bind(name)
    .bind(input.archived)
    .fetch_one(&mut *tx)
    .await?;
    current.name = name.into();
    current.archived = input.archived;
    tx.commit().await?;
    Ok(Json(current))
}

#[derive(FromRow)]
struct Header {
    design_project_id: Uuid,
    version: i32,
    archived: bool,
    name: String,
}

// Polling avoids loading either the preview or the large snapshot when the
// version matches. Always authorize first, including for unchanged files.
async fn header(
    conn: &mut PgConnection,
    actor: &Actor,
    id: Uuid,
    expected: Option<i32>,
) -> Result<Header> {
    let file: Header = sqlx::query_as(
        "SELECT design_project_id, version, archived, name FROM design_files
         WHERE workspace_id=$1 AND id=$2",
    )
    .bind(actor.workspace_id)
    .bind(id)
    .fetch_one(&mut *conn)
    .await?;
    check_project(
        conn,
        actor,
        file.design_project_id,
        expected.is_some() || !file.archived,
    )
    .await?;
    if expected.is_some_and(|version| file.version != version) {
        return Err(ApiError::conflict(
            "This design changed. Refresh before saving again.",
        ));
    }
    Ok(file)
}

async fn info(conn: &mut PgConnection, actor: &Actor, id: Uuid) -> Result<FileInfo> {
    Ok(
        sqlx::query_as("SELECT * FROM design_file_info WHERE workspace_id = $1 AND id = $2")
            .bind(actor.workspace_id)
            .bind(id)
            .fetch_one(conn)
            .await?,
    )
}

async fn can_edit(app: &App, actor: &Actor, id: Uuid) -> Result<()> {
    let mut tx = read(app, actor).await?;
    if header(&mut tx, actor, id, None).await?.archived {
        return Err(ApiError::conflict("Restore the design file first."));
    }
    tx.commit().await?;
    Ok(())
}

// Counts include archives, which are recoverable. The workspace lock prevents
// concurrent writers from exceeding the quota between this check and commit.
async fn finish(
    mut tx: Transaction<'static, Postgres>,
    actor: &Actor,
    id: Uuid,
) -> Result<FileInfo> {
    let (count, bytes): (i64, i64) = sqlx::query_as(
        "SELECT count(*), coalesce(sum(octet_length(content) + octet_length(thumbnail)), 0)
         FROM design_files WHERE workspace_id=$1",
    )
    .bind(actor.workspace_id)
    .fetch_one(&mut *tx)
    .await?;
    if count > 200 || bytes > 64 * 1024 * 1024 {
        return Err(ApiError::conflict(
            "This workspace allows up to 200 design files and 64 MiB of designs including archives.",
        ));
    }
    let saved = info(&mut tx, actor, id).await?;
    sqlx::query("UPDATE design_projects SET updated_at=$3 WHERE workspace_id=$1 AND id=$2")
        .bind(actor.workspace_id)
        .bind(saved.design_project_id)
        .bind(saved.updated_at)
        .execute(&mut *tx)
        .await?;
    tx.commit().await?;
    Ok(saved)
}

async fn create_file(
    State(app): State<App>,
    actor: Actor,
    Json(input): Json<CreateFile>,
) -> Result<Json<StudioFile>> {
    actor.require_customer()?;
    let name = title(&input.name)?;
    let bytes = decode(&input.content, &input.thumbnail)?;
    let mut tx = write(&app, &actor).await?;
    check_project(&mut tx, &actor, input.design_project_id, true).await?;
    let id = sqlx::query_scalar(
        "INSERT INTO design_files
         (workspace_id, design_project_id, name, content, thumbnail, updated_by, updated_at)
         VALUES ($1, $2, $3, $4, $5, $6, statement_timestamp()) RETURNING id",
    )
    .bind(actor.workspace_id)
    .bind(input.design_project_id)
    .bind(name)
    .bind(bytes)
    .bind(input.thumbnail)
    .bind(actor.id)
    .fetch_one(&mut *tx)
    .await?;
    let info = finish(tx, &actor, id).await?;
    Ok(Json(StudioFile {
        info,
        content: input.content,
    }))
}

async fn get_file(
    State(app): State<App>,
    actor: Actor,
    Path(id): Path<Uuid>,
    Query(poll): Query<Poll>,
) -> Result<Json<FileResponse>> {
    let mut tx = read(&app, &actor).await?;
    let current = header(&mut tx, &actor, id, None).await?;
    if poll.since == Some(current.version) {
        tx.commit().await?;
        return Ok(Json(FileResponse::Unchanged { unchanged: true }));
    }
    let info = info(&mut tx, &actor, id).await?;
    let bytes: Vec<u8> =
        sqlx::query_scalar("SELECT content FROM design_files WHERE workspace_id=$1 AND id=$2")
            .bind(actor.workspace_id)
            .bind(id)
            .fetch_one(&mut *tx)
            .await?;
    tx.commit().await?;
    Ok(Json(FileResponse::Current(StudioFile {
        info,
        content: STANDARD.encode(bytes),
    })))
}

async fn edit_file(
    State(app): State<App>,
    actor: Actor,
    Path(id): Path<Uuid>,
    Json(input): Json<EditFile>,
) -> Result<Json<FileInfo>> {
    let name = title(&input.name)?;
    let mut tx = write(&app, &actor).await?;
    let current = header(&mut tx, &actor, id, Some(input.version)).await?;
    if current.archived && (input.archived || name != current.name) {
        return Err(ApiError::conflict("Restore the design file first."));
    }
    sqlx::query(
        "UPDATE design_files SET name=$3, archived=$4, updated_by=$5,
            version=version+1, updated_at=statement_timestamp()
         WHERE workspace_id=$1 AND id=$2",
    )
    .bind(actor.workspace_id)
    .bind(id)
    .bind(name)
    .bind(input.archived)
    .bind(actor.id)
    .execute(&mut *tx)
    .await?;
    Ok(Json(finish(tx, &actor, id).await?))
}

async fn save_file(
    State(app): State<App>,
    actor: Actor,
    Path(id): Path<Uuid>,
    Json(input): Json<SaveFile>,
) -> Result<Json<FileInfo>> {
    actor.require_customer()?;
    let bytes = decode(&input.content, &input.thumbnail)?;
    let mut tx = write(&app, &actor).await?;
    let current = header(&mut tx, &actor, id, Some(input.version)).await?;
    if current.archived {
        return Err(ApiError::conflict("Restore the design file first."));
    }
    sqlx::query(
        "UPDATE design_files SET content=$3, thumbnail=$4, updated_by=$5,
            version=version+1, updated_at=statement_timestamp()
         WHERE workspace_id=$1 AND id=$2",
    )
    .bind(actor.workspace_id)
    .bind(id)
    .bind(bytes)
    .bind(input.thumbnail)
    .bind(actor.id)
    .execute(&mut *tx)
    .await?;
    Ok(Json(finish(tx, &actor, id).await?))
}
