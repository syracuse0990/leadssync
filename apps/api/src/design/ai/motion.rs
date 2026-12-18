use crate::{ApiError, Result};
use axum::http::StatusCode;
use serde::{Deserialize, Serialize};
use serde_json::Value;

pub(super) const INSTRUCTIONS: &str = r#"Create motion for one interface layer. Output only JSON in this format:
{"keys":[{"at":0,"x":0,"y":30,"scale":96,"angle":0,"opacity":0,"ease":"linear"},{"at":1000,"x":0,"y":0,"scale":100,"angle":0,"opacity":100,"ease":"out"}]}
Include 2 to 12 complete keys in strictly increasing order. Time 'at' is an integer fraction of the chosen duration, from 0 (first) to 1000 (last). Offsets x,y are in pixels relative to the layer's rest position, positive y moves down. Scale and opacity are percentages. Rotation angle is in degrees. Each key must have an ease for arrival from the previous key: 'linear', 'smooth', 'in' or 'out'. Use tasteful distances and avoid flashing. No scripts, instructions, names or extra metadata."#;

const INVALID: ApiError = ApiError(
    StatusCode::BAD_GATEWAY,
    "The provider returned invalid keyframes. Try a simpler motion.",
);

#[derive(Deserialize, Serialize)]
#[serde(rename_all = "lowercase")]
enum Ease {
    Linear,
    Smooth,
    In,
    Out,
}

#[derive(Deserialize, Serialize)]
struct Key {
    at: u16,
    x: f64,
    y: f64,
    scale: f64,
    angle: f64,
    opacity: f64,
    ease: Ease,
}

#[derive(Deserialize, Serialize)]
pub(super) struct Track {
    keys: Vec<Key>,
}

pub(super) fn track(body: &[u8]) -> Result<Track> {
    let chat: Value = serde_json::from_slice(body).map_err(|_| INVALID)?;
    let choice = &chat["choices"][0];
    if choice["finish_reason"] != "stop" {
        return Err(INVALID);
    }
    let text = choice["message"]["content"].as_str().ok_or(INVALID)?;
    let mut track: Track = serde_json::from_str(text).map_err(|_| INVALID)?;
    let keys = &mut track.keys;
    if !(2..=12).contains(&keys.len())
        || keys[0].at != 0
        || keys[keys.len() - 1].at != 1000
        || keys.windows(2).any(|w| w[0].at >= w[1].at)
    {
        return Err(INVALID);
    }
    for k in keys {
        k.x = k.x.clamp(-10000., 10000.);
        k.y = k.y.clamp(-10000., 10000.);
        k.scale = k.scale.clamp(1., 600.);
        k.angle = k.angle.clamp(-1080., 1080.);
        k.opacity = k.opacity.clamp(0., 100.);
    }
    Ok(track)
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;
    fn example(times: &[u16], ease: &str) -> Vec<u8> {
        let keys:Vec<_>=times.iter().map(|t|json!({"at":t,"x":-50,"y":130,"angle":10,"scale":1000,"opacity":85,"ease":ease,"extra":"ignored"})).collect();
        let content = json!({"keys":keys}).to_string();
        json!({"choices":[{"finish_reason":"stop","message":{"content":content}}]})
            .to_string()
            .into_bytes()
    }
    #[test]
    fn motion_has_ordered_bounded_keyframes_only() {
        let track_json =
            serde_json::to_value(track(&example(&[0, 430, 1000], "in")).unwrap()).unwrap();
        assert_eq!(track_json["keys"][1]["scale"], 600.0);
        assert!(track_json["keys"][1].get("extra").is_none());
        for times in [
            vec![],
            vec![0],
            vec![0, 500, 400, 1000],
            vec![1, 1000],
            vec![0, 2000],
        ] {
            assert!(track(&example(&times, "out")).is_err());
        }
        assert!(track(&example(&[0, 1000], "unsupported")).is_err());
    }
}
