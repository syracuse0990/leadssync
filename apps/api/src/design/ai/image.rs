//! Generate one PNG for review. Only the existing authenticated asset upload
//! persists images, after the user chooses to insert the preview.
use std::{borrow::Cow, io::Cursor};

use axum::{
    Json,
    extract::{Path, State},
    http::StatusCode,
};
use base64::{Engine, engine::general_purpose::STANDARD};
use serde::{Deserialize, Serialize};
use serde_json::{Value, json};
use uuid::Uuid;

use super::{Provider, complete};
use crate::{ApiError, App, Result, auth::Actor, error::check_text};

// Match the Design upload limit, including for a high-quality landscape PNG.
const MAX_PNG: usize = 10 * 1024 * 1024;
const INVALID: ApiError = ApiError(
    StatusCode::BAD_GATEWAY,
    "The provider did not return a usable PNG. Try a simpler image.",
);

#[derive(Clone, Copy, Deserialize, Serialize)]
enum Size {
    #[serde(rename = "1024x1024")]
    Square,
    #[serde(rename = "1536x1024")]
    Landscape,
    #[serde(rename = "1024x1536")]
    Portrait,
}

impl Size {
    fn dimensions(self) -> (u32, u32) {
        match self {
            Self::Square => (1024, 1024),
            Self::Landscape => (1536, 1024),
            Self::Portrait => (1024, 1536),
        }
    }
}

#[derive(Deserialize, Serialize)]
#[serde(rename_all = "lowercase")]
enum Quality {
    Low,
    Medium,
    High,
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
pub(super) struct Request {
    prompt: String,
    size: Size,
    quality: Quality,
    transparent: bool,
}

#[derive(Serialize)]
pub(super) struct Preview {
    image: String,
}

pub(super) async fn generate(
    State(app): State<App>,
    actor: Actor,
    Path(file): Path<Uuid>,
    Json(request): Json<Request>,
) -> Result<Json<Preview>> {
    let body = complete(&app, &actor, file, Provider::Sunburst, || payload(&request)).await?;
    let preview = tokio::task::spawn_blocking(move || parse(&body, request.size))
        .await
        .map_err(|_| ApiError::INTERNAL)??;
    Ok(Json(preview))
}

fn payload(request: &Request) -> Result<Value> {
    let prompt = request.prompt.trim();
    check_text(
        prompt,
        1,
        2000,
        "Describe the image in up to 2,000 characters.",
    )?;
    Ok(json!({
        "model": "gpt-image-2.6-sunburst",
        "prompt": prompt,
        "size": request.size,
        "quality": request.quality,
        "background": if request.transparent { "transparent" } else { "opaque" },
        "output_format": "png",
        "n": 1,
    }))
}

#[derive(Deserialize)]
struct Response<'a> {
    #[serde(borrow)]
    data: [Image<'a>; 1],
}

#[derive(Deserialize)]
struct Image<'a> {
    #[serde(borrow)]
    b64_json: Cow<'a, str>,
}

fn parse(body: &[u8], size: Size) -> Result<Preview> {
    let Response { data: [image] } = serde_json::from_slice(body).map_err(|_| INVALID)?;
    if image.b64_json.len() > MAX_PNG.div_ceil(3) * 4 {
        return Err(INVALID);
    }
    let bytes = STANDARD
        .decode(image.b64_json.as_bytes())
        .map_err(|_| INVALID)?;
    validate_png(&bytes, size)?;
    Ok(Preview {
        image: format!("data:image/png;base64,{}", image.b64_json),
    })
}

fn validate_png(bytes: &[u8], size: Size) -> Result<()> {
    if bytes.len() > MAX_PNG || !bytes.ends_with(b"\0\0\0\0IEND\xaeB\x60\x82") {
        return Err(INVALID);
    }
    let mut decoder = png::Decoder::new(Cursor::new(bytes));
    decoder.set_limits(png::Limits { bytes: MAX_PNG });
    decoder.set_ignore_text_chunk(true);
    decoder.set_ignore_iccp_chunk(true);
    let mut reader = decoder.read_info().map_err(|_| INVALID)?;
    let info = reader.info();
    if (info.width, info.height) != size.dimensions() || info.animation_control.is_some() {
        return Err(INVALID);
    }
    // Validate every scanline and the end marker without retaining decoded
    // pixels. Return the original PNG to preserve its provenance metadata.
    while reader.next_row().map_err(|_| INVALID)?.is_some() {}
    reader.finish().map_err(|_| INVALID)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn request() -> Value {
        json!({"prompt":"  A paper sun  ","size":"1024x1024","quality":"medium","transparent":true})
    }

    #[test]
    fn request_options_are_bounded_and_cannot_change_the_model() {
        let input: Request = serde_json::from_value(request()).unwrap();
        assert_eq!(
            payload(&input).unwrap(),
            json!({
                "model":"gpt-image-2.6-sunburst","n":1,"size":"1024x1024","quality":"medium",
                "background":"transparent","output_format":"png","prompt":"A paper sun"
            })
        );
        for (size, quality) in [("1536x1024", "low"), ("1024x1536", "high")] {
            let input =
                json!({"prompt":"Sunset","size":size,"quality":quality,"transparent":false});
            let body = payload(&serde_json::from_value(input).unwrap()).unwrap();
            assert_eq!(body["size"], size);
            assert_eq!(body["quality"], quality);
            assert_eq!(body["background"], "opaque");
        }
        for (key, value) in [
            ("model", json!("other")),
            ("provider", json!("deepseek")),
            ("size", json!("4096x4096")),
            ("quality", json!("auto")),
            ("n", json!(2)),
            ("output_format", json!("svg")),
            ("image", json!("https://example.test/photo.jpg")),
            ("transparent", json!("yes")),
        ] {
            let mut invalid = request();
            invalid[key] = value;
            assert!(serde_json::from_value::<Request>(invalid).is_err(), "{key}");
        }
        for prompt in [" ".to_owned(), "x\0".to_owned(), "🙂".repeat(2001)] {
            let mut invalid: Request = serde_json::from_value(request()).unwrap();
            invalid.prompt = prompt;
            assert!(payload(&invalid).is_err());
        }
    }

    #[test]
    fn returns_exactly_one_decodable_png_with_requested_dimensions() {
        let mut png = Vec::new();
        {
            let mut encoder = png::Encoder::new(&mut png, 1024, 1024);
            encoder.set_compression(png::Compression::Fast);
            let mut writer = encoder.write_header().unwrap();
            writer.write_image_data(&vec![127; 1024 * 1024]).unwrap();
            writer.finish().unwrap();
        }
        let encoded = STANDARD.encode(&png);
        let body = json!({"data":[{"b64_json":encoded,"revised_prompt":"private"}]}).to_string();
        let result = parse(body.as_bytes(), Size::Square).unwrap();
        assert_eq!(
            json!(result),
            json!({"image": format!("data:image/png;base64,{encoded}")})
        );
        assert!(parse(body.as_bytes(), Size::Landscape).is_err());
        assert!(validate_png(&png[..png.len() - 1], Size::Square).is_err());
        // Keep a valid header and end marker while corrupting compressed data.
        png[44] ^= 1;
        assert!(validate_png(&png, Size::Square).is_err());
        for data in [
            json!([]),
            json!([{"url":"https://example.test/result.png"}]),
            json!([{"b64_json":"!"}]),
            json!([{"b64_json":STANDARD.encode(b"not a PNG")}]),
            json!([{"b64_json":encoded},{"b64_json":encoded}]),
        ] {
            let invalid = json!({"data":data}).to_string();
            assert!(parse(invalid.as_bytes(), Size::Square).is_err());
        }
    }
}
