//! Keep the complete bucket private. Clients submit a small square PNG. The API
//! re-encodes it and derives the only allowed key from the authenticated tenant.
use crate::{
    App,
    auth::Actor,
    delivery::transfer,
    error::{ApiError, Result},
};
use axum::{
    body::Bytes,
    extract::State,
    http::{StatusCode, header},
    response::IntoResponse,
};
use sha2::{Digest, Sha256};
use std::io::Cursor;
use tokio::sync::Semaphore;

const BAD_IMAGE: ApiError = ApiError(
    StatusCode::UNPROCESSABLE_ENTITY,
    "Select a valid workspace logo.",
);
const UNAVAILABLE: ApiError = ApiError(
    StatusCode::SERVICE_UNAVAILABLE,
    "Logo storage is temporarily unavailable. Please try again.",
);
const PROVIDER: &str = "aws:amz:ap-southeast-1:s3";
static SLOTS: Semaphore = Semaphore::const_new(4);

fn url(actor: &Actor) -> String {
    format!(
        "https://s3.ap-southeast-1.wasabisys.com/leadssync/workspaces/{}/logo.png",
        actor.workspace_id
    )
}

fn normalize(input: &[u8]) -> Result<Vec<u8>> {
    if input.len() > 200 * 1024 {
        return Err(BAD_IMAGE);
    }
    let mut decoder = png::Decoder::new(Cursor::new(input));
    decoder.set_limits(png::Limits {
        bytes: 2 * 1024 * 1024,
    });
    decoder.set_ignore_text_chunk(true);
    decoder.set_ignore_iccp_chunk(true);
    let mut reader = decoder.read_info().map_err(|_| BAD_IMAGE)?;
    let info = reader.info();
    if info.width != 160
        || info.height != 160
        || info.animation_control.is_some()
        || info.bit_depth != png::BitDepth::Eight
        || !matches!(info.color_type, png::ColorType::Rgb | png::ColorType::Rgba)
    {
        return Err(BAD_IMAGE);
    }
    let mut raw = vec![0; 160 * 160 * 4];
    let output = reader.next_frame(&mut raw).map_err(|_| BAD_IMAGE)?;
    let mut bytes = Vec::new();
    let mut encoder = png::Encoder::new(&mut bytes, 160, 160);
    encoder.set_color(output.color_type);
    encoder.set_depth(png::BitDepth::Eight);
    encoder.set_compression(png::Compression::Fast);
    let mut writer = encoder.write_header().map_err(|_| BAD_IMAGE)?;
    writer
        .write_image_data(&raw[..output.buffer_size()])
        .map_err(|_| BAD_IMAGE)?;
    writer.finish().map_err(|_| BAD_IMAGE)?;
    Ok(bytes)
}

pub async fn upload(State(app): State<App>, actor: Actor, body: Bytes) -> Result<StatusCode> {
    actor.require_owner()?;
    actor.require_verified()?;
    let _slot = SLOTS.try_acquire().map_err(|_| UNAVAILABLE)?;
    let png = tokio::task::spawn_blocking(move || normalize(&body))
        .await
        .map_err(|_| BAD_IMAGE)??;
    let checksum = format!(
        "x-amz-content-sha256: {}",
        hex::encode(Sha256::digest(&png))
    );
    let len = format!("Content-Length: {}", png.len());
    transfer(
        "wasabi.netrc",
        &[
            "--aws-sigv4",
            PROVIDER,
            "--header",
            "Content-Type: image/png",
            "--header",
            &checksum,
            "--header",
            &len,
            "--header",
            "Transfer-Encoding:",
            "--upload-file",
            "-",
            &url(&actor),
        ],
        Some(&png),
    )
    .await
    .map_err(|_| UNAVAILABLE)?;
    sqlx::query("UPDATE workspaces SET logo_version=logo_version+1 WHERE id=$1")
        .bind(actor.workspace_id)
        .execute(&app.db)
        .await?;
    Ok(StatusCode::NO_CONTENT)
}

pub async fn read(State(app): State<App>, actor: Actor) -> Result<impl IntoResponse> {
    actor.require_customer()?;
    let version: i32 = sqlx::query_scalar("SELECT logo_version FROM workspaces WHERE id=$1")
        .bind(actor.workspace_id)
        .fetch_one(&app.db)
        .await?;
    if version == 0 {
        return Err(ApiError::NOT_FOUND);
    }
    let _slot = SLOTS.try_acquire().map_err(|_| UNAVAILABLE)?;
    let bytes = transfer(
        "wasabi.netrc",
        &[
            "--aws-sigv4",
            PROVIDER,
            "--max-filesize",
            "204800",
            &url(&actor),
        ],
        None,
    )
    .await
    .map_err(|_| UNAVAILABLE)?;
    if !bytes.starts_with(b"\x89PNG\r\n\x1a\n") {
        return Err(UNAVAILABLE);
    }
    Ok((
        [
            (header::CONTENT_TYPE, "image/png"),
            (header::X_CONTENT_TYPE_OPTIONS, "nosniff"),
        ],
        bytes,
    ))
}

#[cfg(test)]
mod tests {
    use super::normalize;
    #[test]
    fn reencode_logos_and_reject_invalid_formats() {
        assert!(normalize(b"<svg></svg>").is_err());
        let mut vec = Vec::new();
        {
            let mut png = png::Encoder::new(&mut vec, 160, 160);
            png.set_color(png::ColorType::Rgba);
            png.write_header()
                .unwrap()
                .write_image_data(&vec![120; 160 * 160 * 4])
                .unwrap();
        }
        vec.extend_from_slice(b"untrusted");
        let result = normalize(&vec).unwrap();
        assert!(!result.ends_with(b"untrusted"));
        assert!(normalize(&result).is_ok());
    }
}
