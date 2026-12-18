//! A comment and its ordered images become visible in a single transaction.
use std::{
    collections::HashMap,
    sync::{
        Arc,
        atomic::{AtomicUsize, Ordering},
    },
    time::Duration,
};

use axum::{
    Json,
    body::Body,
    extract::{FromRequest, Multipart, Path, Request, State, multipart::MultipartError},
    http::{StatusCode, header},
};
use http_body_util::BodyExt;
use sqlx::{FromRow, PgConnection};
use tokio::time::timeout;
use uuid::Uuid;

use super::{
    Attachment, Destination, MAX_FILE, Upload, discard_body, media, prepare_upload, transfer,
};
use crate::{
    App,
    auth::Actor,
    error::{ApiError, Result, check_text},
    tasks::{self, Entry},
};

const MAX_OVERHEAD: usize = 64 * 1024;
pub(super) const MAX_BODY: usize = MAX_FILE + MAX_OVERHEAD;
const TOO_LARGE: ApiError = ApiError(
    StatusCode::PAYLOAD_TOO_LARGE,
    "Use up to 25 MiB of images per comment.",
);

#[derive(FromRow)]
struct CommentFile {
    comment_id: Uuid,
    #[sqlx(flatten)]
    file: Attachment,
}

pub(crate) async fn populate(
    conn: &mut PgConnection,
    workspace_id: Uuid,
    comments: &mut [Entry],
) -> Result<()> {
    if comments.is_empty() {
        return Ok(());
    }
    let mut by_id: HashMap<_, _> = comments
        .iter_mut()
        .map(|c| (c.id, c.attachments.insert(Vec::new())))
        .collect();
    let ids: Vec<_> = by_id.keys().copied().collect();
    let files = sqlx::query_as::<_, CommentFile>(
        "SELECT * FROM task_attachments WHERE workspace_id=$1 AND comment_id=ANY($2)
         ORDER BY comment_id, position",
    )
    .bind(workspace_id)
    .bind(ids)
    .fetch_all(conn)
    .await?;
    for row in files {
        if let Some(files) = by_id.get_mut(&row.comment_id) {
            files.push(row.file);
        }
    }
    Ok(())
}

fn parse_error(error: MultipartError) -> ApiError {
    if error.status() == StatusCode::PAYLOAD_TOO_LARGE {
        TOO_LARGE
    } else {
        ApiError::invalid("Invalid comment upload.")
    }
}

async fn parse(app: &App, task_id: Uuid, request: Request) -> Result<(String, Vec<Upload>)> {
    // Count multipart overhead even on chunked uploads, without retaining a
    // second copy of the image data. The extractor also limits the whole body.
    let declared = request
        .headers()
        .get(header::CONTENT_LENGTH)
        .and_then(|v| v.to_str().ok()?.parse::<usize>().ok())
        .unwrap_or_default();
    if declared > MAX_BODY {
        return Err(TOO_LARGE);
    }
    let received = Arc::new(AtomicUsize::new(0));
    let counter = Arc::clone(&received);
    let request = request.map(|body| {
        Body::new(body.map_frame(move |frame| {
            if let Some(bytes) = frame.data_ref() {
                counter.fetch_add(bytes.len(), Ordering::Relaxed);
            }
            frame
        }))
    });
    let mut form = Multipart::from_request(request, app)
        .await
        .map_err(|_| ApiError::invalid("Use multipart/form-data for comment images."))?;
    let mut text = None;
    let mut uploads = Vec::new();
    let mut total = 0;
    while let Some(field) = form.next_field().await.map_err(parse_error)? {
        match field.name() {
            Some("text") if text.is_none() && field.file_name().is_none() => {
                let bytes = field.bytes().await.map_err(parse_error)?;
                let content = std::str::from_utf8(&bytes)
                    .map_err(|_| ApiError::invalid("Use UTF-8 for comment text."))?
                    .trim();
                check_text(
                    content,
                    0,
                    4000,
                    "Enter a comment of up to 4,000 characters.",
                )?;
                text = Some(content.to_owned());
            }
            Some("images") => {
                if uploads.len() >= 6 {
                    return Err(ApiError::invalid("Attach up to six images per comment."));
                }
                let name = media::file_name(field.file_name().unwrap_or_default())?.to_owned();
                let headers = field.headers().clone();
                let bytes = field.bytes().await.map_err(parse_error)?;
                total += bytes.len();
                if total > MAX_FILE {
                    return Err(TOO_LARGE);
                }
                let mime_type = media::mime_type(&headers, &bytes);
                if !mime_type.starts_with("image/") {
                    return Err(ApiError::invalid(
                        "Choose a PNG, JPEG, GIF, WebP or AVIF image.",
                    ));
                }
                let file = Attachment {
                    id: Uuid::new_v4(),
                    task_id,
                    name,
                    size: bytes.len() as i32,
                    mime_type: mime_type.to_owned(),
                };
                uploads.push(Upload { file, bytes });
            }
            _ => {
                return Err(ApiError::invalid(
                    "Send one text field and repeated images fields.",
                ));
            }
        }
    }
    if declared.max(received.load(Ordering::Relaxed)) > total + MAX_OVERHEAD {
        return Err(TOO_LARGE);
    }
    if uploads.is_empty() {
        return Err(ApiError::invalid("Attach at least one comment image."));
    }
    Ok((text.unwrap_or_default(), uploads))
}

pub(super) async fn post(
    State(app): State<App>,
    actor: Result<Actor>,
    Path(task_id): Path<Uuid>,
    request: Request,
) -> Result<Json<Entry>> {
    let (actor, _permit) = match prepare_upload(&app, actor, task_id).await {
        Ok(ready) => ready,
        Err(error) => {
            let _ = timeout(
                Duration::from_secs(25),
                discard_body(request.into_body(), MAX_BODY),
            )
            .await;
            return Err(error);
        }
    };
    let (text, uploads) = timeout(Duration::from_secs(25), parse(&app, task_id, request))
        .await
        .map_err(|_| ApiError(StatusCode::REQUEST_TIMEOUT, "Comment upload timed out."))??;
    let mut tx = transfer(&app.db, &actor, task_id, &uploads, Destination::Comment).await?;
    let mut comment = tasks::insert_comment(&mut tx, &actor, task_id, &text).await?;
    let mut files = Vec::with_capacity(uploads.len());
    for (position, upload) in uploads.into_iter().enumerate() {
        let file = upload.file;
        sqlx::query(
            "INSERT INTO task_attachments (id, workspace_id, task_id, name, size, mime_type, comment_id, position)
             VALUES ($1,$2,$3,$4,$5,$6,$7,$8)",
        )
        .bind(file.id)
        .bind(actor.workspace_id)
        .bind(task_id)
        .bind(&file.name)
        .bind(file.size)
        .bind(&file.mime_type)
        .bind(comment.id)
        .bind(position as i16)
        .execute(&mut *tx)
        .await?;
        files.push(file);
    }
    comment.attachments = Some(files);
    tx.commit().await?;
    Ok(Json(comment))
}
