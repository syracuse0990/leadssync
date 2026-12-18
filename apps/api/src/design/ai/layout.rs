//! Provider content is untrusted. Only return plain, bounded drawing data.
//! File references, component IDs and navigation targets stay client-owned.
use axum::http::StatusCode;
use serde::{Deserialize, Serialize, de::DeserializeOwned};
use serde_json::Value;

use crate::{ApiError, Result, error::check_color};

const INVALID: ApiError = ApiError(
    StatusCode::BAD_GATEWAY,
    "The provider returned an incomplete design. Try describing one simpler screen.",
);

#[derive(Serialize)]
pub(super) struct Draft {
    name: String,
    height: u16,
    background: String,
    layers: Vec<Layer>,
}

#[derive(Deserialize, Serialize)]
#[serde(rename_all = "lowercase")]
enum Kind {
    Rect,
    Ellipse,
    Text,
}

#[derive(Deserialize, Serialize)]
pub(super) struct Layer {
    kind: Kind,
    #[serde(default)]
    pub(super) name: String,
    x: f64,
    y: f64,
    w: f64,
    h: f64,
    fill: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub(super) text: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    size: Option<f64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    bold: Option<f64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    radius: Option<f64>,
}

pub(super) fn clean(text: &str, limit: usize) -> String {
    text.trim()
        .chars()
        .filter(|ch| !ch.is_control() || *ch == '\n')
        .filter(|ch| !matches!(ch, '\u{202a}'..='\u{202e}' | '\u{2066}'..='\u{2069}'))
        .take(limit)
        .collect()
}

pub(super) fn color(value: &str, fallback: &str) -> String {
    if check_color(value).is_ok() {
        value.to_owned()
    } else {
        fallback.to_owned()
    }
}

fn layer(value: Value, width: f64, height: f64) -> Option<Layer> {
    let mut l: Layer = serde_json::from_value(value).ok()?;
    if l.w <= 0. || l.h <= 0. || l.x >= width || l.y >= height {
        return None;
    }
    l.x = l.x.round().clamp(0., width - 1.);
    l.y = l.y.round().clamp(0., height - 1.);
    l.w = l.w.round().clamp(1., width - l.x);
    l.h = l.h.round().clamp(1., height - l.y);
    let (fallback, fill) = match l.kind {
        Kind::Text => {
            let text = clean(l.text.as_deref()?, 500);
            if text.is_empty() {
                return None;
            }
            l.text = Some(text);
            l.size = Some(l.size.unwrap_or(16.).round().clamp(8., 144.));
            l.bold = Some(l.bold.unwrap_or(450.).round().clamp(100., 900.));
            l.radius = None;
            ("Text", "#172033")
        }
        Kind::Rect | Kind::Ellipse => {
            l.text = None;
            l.size = None;
            l.bold = None;
            l.radius = l.radius.map(|r| r.round().clamp(0., l.h.min(l.w) / 2.));
            ("Shape", "#DBE3EF")
        }
    };
    l.fill = color(&l.fill, fill);
    l.name = clean(&l.name, 80).replace('\n', " ");
    if l.name.is_empty() {
        l.name = fallback.into();
    }
    Some(l)
}

#[derive(Deserialize)]
struct Layout {
    name: String,
    height: f64,
    background: String,
    layers: Vec<Value>,
}

pub(super) fn completion<T: DeserializeOwned>(body: &[u8]) -> Result<T> {
    let chat: Value = serde_json::from_slice(body).map_err(|_| INVALID)?;
    let choice = &chat["choices"][0];
    if choice["finish_reason"] != "stop" {
        return Err(INVALID);
    }
    let text = choice["message"]["content"].as_str().ok_or(INVALID)?;
    serde_json::from_str(text).map_err(|_| INVALID)
}

pub(super) fn layers(raw: Vec<Value>, width: u16, height: u16) -> Result<Vec<Layer>> {
    if raw.len() > 64 {
        return Err(INVALID);
    }
    let layers: Vec<_> = raw
        .into_iter()
        .filter_map(|v| layer(v, f64::from(width), f64::from(height)))
        .collect();
    if layers.is_empty() {
        return Err(INVALID);
    }
    Ok(layers)
}

pub(super) fn draft(body: &[u8], width: u16) -> Result<Draft> {
    let raw: Layout = completion(body)?;
    if raw.height <= 0. {
        return Err(INVALID);
    }
    let name = clean(&raw.name, 80).replace('\n', " ");
    let height = raw.height.round().clamp(240., 4096.) as u16;
    let layers = layers(raw.layers, width, height)?;
    Ok(Draft {
        name: if name.is_empty() {
            "New screen".to_owned()
        } else {
            name
        },
        height,
        background: color(&raw.background, "#FFFFFF"),
        layers,
    })
}
