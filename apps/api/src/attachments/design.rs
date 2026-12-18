use axum::{
    Json, Router,
    extract::{DefaultBodyLimit, Path, Query, Request, State},
    http::{HeaderMap, Method},
    response::Response,
    routing::{get, post},
};
use serde::Serialize;
use uuid::Uuid;

use super::{Attachment, Destination, UploadName, receive, serve, transfer};
use crate::{ApiError, App, Result, auth::Actor, design};

pub(super) fn routes() -> Router<App> {
    Router::new()
        .route(
            "/api/design/projects/{id}/images",
            post(upload).layer(DefaultBodyLimit::max(10 * 1024 * 1024)),
        )
        .route("/api/design/projects/{id}/images/{image}", get(image))
}

#[derive(Serialize)]
struct Uploaded {
    id: Uuid,
}

async fn upload(
    State(app): State<App>,
    actor: Result<Actor>,
    Path(id): Path<Uuid>,
    Query(input): Query<UploadName>,
    request: Request,
) -> Result<Json<Uploaded>> {
    let destination = Destination::Design(id);
    let (actor, upload, _permit) = receive(&app, actor, destination, &input.name, request).await?;
    // receive() only assigns an inline MIME type on a matching signature.
    if !matches!(
        upload.file.mime_type.as_str(),
        "image/png" | "image/jpeg" | "image/gif" | "image/webp"
    ) {
        return Err(ApiError::invalid("Use a PNG, JPEG, GIF or WebP image."));
    }
    let mut tx = transfer(&app.db, &actor, std::slice::from_ref(&upload), destination).await?;
    let file = upload.file;
    sqlx::query(
        "INSERT INTO design_images (id, workspace_id, design_project_id, name, size, mime_type)
         VALUES ($1, $2, $3, $4, $5, $6)",
    )
    .bind(file.id)
    .bind(actor.workspace_id)
    .bind(id)
    .bind(file.name)
    .bind(file.size)
    .bind(file.mime_type)
    .execute(&mut *tx)
    .await?;
    tx.commit().await?;
    Ok(Json(Uploaded { id: file.id }))
}

async fn image(
    State(app): State<App>,
    actor: Actor,
    Path((id, image_id)): Path<(Uuid, Uuid)>,
    method: Method,
    headers: HeaderMap,
) -> Result<Response> {
    let mut tx = design::read(&app, &actor).await?;
    design::check_project(&mut tx, &actor, id, false).await?;
    let file: Attachment = sqlx::query_as(
        "SELECT * FROM design_images
         WHERE workspace_id = $1 AND design_project_id = $2 AND id = $3",
    )
    .bind(actor.workspace_id)
    .bind(id)
    .bind(image_id)
    .fetch_one(&mut *tx)
    .await?;
    tx.commit().await?;
    serve(actor.workspace_id, file, false, method, headers).await
}
