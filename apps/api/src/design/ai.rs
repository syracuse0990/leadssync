//! Only the explicit brief, its optional frame reference and a user-supplied
//! app definition go to the provider. Generating a draft never mutates a file.
mod frame;
mod image;
mod layout;
mod make;
mod motion;
mod provider;
#[cfg(test)]
mod tests;

use std::{
    collections::VecDeque,
    sync::Mutex,
    time::{Duration, Instant},
};

use axum::{
    Json, Router,
    extract::{Path, State},
    http::StatusCode,
    routing::{get, post},
};
use base64::{Engine, engine::general_purpose::STANDARD};
use serde::Deserialize;
use serde_json::{Value, json};
use tokio::sync::Semaphore;
use uuid::Uuid;

use crate::{ApiError, App, Result, auth::Actor, error::check_text};

pub(super) fn routes() -> Router<App> {
    Router::new()
        .route("/api/design/ai", get(available))
        .route("/api/design/files/{id}/frame", post(frame::generate))
        .route("/api/design/files/{id}/generate", post(generate))
        .route(
            "/api/design/files/{id}/images/generate",
            post(image::generate),
        )
        .route("/api/design/files/{id}/motion", post(keyframes))
        .route("/api/design/files/{id}/make", post(make::generate))
}

pub(crate) struct Ai {
    openai: Option<String>,
    deepseek: Option<String>,
    attempts: Mutex<Budget>,
    active: Semaphore,
}

impl Default for Ai {
    fn default() -> Self {
        Self {
            openai: None,
            deepseek: None,
            attempts: Mutex::default(),
            active: Semaphore::new(4),
        }
    }
}

impl Ai {
    pub(crate) fn configured() -> Self {
        Self {
            openai: provider::credential("openai.key", "OPENAI_API_KEY"),
            deepseek: provider::credential("deepseek.key", "DEEPSEEK_API_KEY"),
            ..Self::default()
        }
    }
}

const BUSY: ApiError = ApiError(
    StatusCode::TOO_MANY_REQUESTS,
    "Design generation is busy. Try again in a minute.",
);

/// Shared across both providers. Record attempts before sending them because
/// cancellation and invalid completions can still result in a charge.
#[derive(Default)]
struct Budget(VecDeque<(Instant, Uuid)>);

impl Budget {
    fn reserve(&mut self, workspace: Uuid, now: Instant) -> Result<()> {
        let day = Duration::from_secs(86_400);
        while self
            .0
            .front()
            .is_some_and(|(ts, _)| now.duration_since(*ts) >= day)
        {
            self.0.pop_front();
        }
        if self.0.len() >= 300 || self.0.iter().filter(|(_, id)| *id == workspace).count() >= 60 {
            return Err(ApiError(
                StatusCode::TOO_MANY_REQUESTS,
                "The daily limit for AI designs has been reached. Try again later.",
            ));
        }
        let mut local = 0;
        for (index, (ts, id)) in self.0.iter().rev().enumerate() {
            if now.duration_since(*ts) >= Duration::from_secs(60) {
                break;
            }
            local += usize::from(*id == workspace);
            if index >= 19 || local >= 6 {
                return Err(BUSY);
            }
        }
        self.0.push_back((now, workspace));
        Ok(())
    }
}

// Existing clients name the chat provider explicitly. Only DeepSeek is valid,
// including for requests that contain reference screenshots.
#[derive(Clone, Copy, Deserialize)]
#[serde(rename_all = "lowercase")]
enum ChatProvider {
    DeepSeek,
}

// Constructed by the route, never deserialized from user input.
#[derive(Clone, Copy)]
enum Provider {
    Chat(ChatProvider),
    Sunburst,
}

#[derive(Deserialize)]
#[serde(rename_all = "lowercase")]
enum Mode {
    Wireframe,
    Design,
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct Brief {
    provider: ChatProvider,
    mode: Mode,
    width: u16,
    prompt: String,
    image: Option<String>,
}

impl Brief {
    fn validate(&self) -> Result<()> {
        check_text(
            self.prompt.trim(),
            1,
            2000,
            "Describe the screen in up to 2,000 characters.",
        )?;
        if !(240..=1920).contains(&self.width) {
            return Err(ApiError::invalid("Choose a width from 240 to 1,920 px."));
        }
        check_reference(self.image.as_deref())
    }
}

fn check_reference(image: Option<&str>) -> Result<()> {
    if let Some(image) = image {
        let valid = image
            .strip_prefix("data:image/jpeg;base64,")
            .filter(|_| image.len() <= 180_000)
            .and_then(|data| STANDARD.decode(data).ok())
            .is_some_and(|data| data.starts_with(b"\xff\xd8\xff") && data.ends_with(b"\xff\xd9"));
        if !valid {
            return Err(ApiError::invalid("Choose a smaller JPEG screenshot."));
        }
    }
    Ok(())
}

async fn available(State(app): State<App>, actor: Actor) -> Result<Json<Value>> {
    actor.require_customer()?;
    Ok(Json(json!({
        "openai": app.ai.openai.is_some(),
        "deepseek": app.ai.deepseek.is_some(),
    })))
}

async fn generate(
    State(app): State<App>,
    actor: Actor,
    Path(file): Path<Uuid>,
    Json(brief): Json<Brief>,
) -> Result<Json<layout::Draft>> {
    let body = complete(&app, &actor, file, Provider::Chat(brief.provider), || {
        brief.validate()?;
        Ok(provider::payload(&brief))
    })
    .await?;
    Ok(Json(layout::draft(&body, brief.width)?))
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct MotionBrief {
    provider: ChatProvider,
    prompt: String,
}

async fn keyframes(
    State(app): State<App>,
    actor: Actor,
    Path(file): Path<Uuid>,
    Json(brief): Json<MotionBrief>,
) -> Result<Json<motion::Track>> {
    let body = complete(&app, &actor, file, Provider::Chat(brief.provider), || {
        check_text(
            brief.prompt.trim(),
            1,
            2000,
            "Describe the motion in up to 2,000 characters.",
        )?;
        Ok(provider::chat(
            motion::INSTRUCTIONS,
            json!(brief.prompt.trim()),
            1600,
        ))
    })
    .await?;
    Ok(Json(motion::track(&body)?))
}

async fn complete(
    app: &App,
    actor: &Actor,
    file: Uuid,
    provider: Provider,
    build: impl FnOnce() -> Result<Value>,
) -> Result<Vec<u8>> {
    actor.require_verified()?;
    super::can_edit(app, actor, file).await?;
    let payload = build()?;
    let ai = &app.ai;
    let (key, missing) = match provider {
        Provider::Sunburst => (
            ai.openai.as_deref(),
            "OpenAI image generation is not configured.",
        ),
        Provider::Chat(ChatProvider::DeepSeek) => {
            (ai.deepseek.as_deref(), "DeepSeek is not configured.")
        }
    };
    let key = key.ok_or(ApiError(StatusCode::SERVICE_UNAVAILABLE, missing))?;
    let draft = {
        let _permit = ai.active.try_acquire().map_err(|_| BUSY)?;
        ai.attempts
            .lock()
            .map_err(|_| ApiError::INTERNAL)?
            .reserve(actor.workspace_id, Instant::now())?;
        // No database connections or blocking locks held across the provider call.
        provider::generate(key, provider, payload).await?
    };
    super::can_edit(app, actor, file).await?;
    Ok(draft)
}
