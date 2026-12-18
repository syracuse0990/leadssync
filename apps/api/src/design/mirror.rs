//! A mirror is a short-lived pointer to an active screen. File contents and
//! images still go through the authorized design endpoints on each device.
use crate::{ApiError, App, Result, auth::Actor};
use axum::{
    Extension, Json, Router,
    extract::{Path, State},
    routing::get,
};
use serde::{Deserialize, Serialize};
use std::{
    collections::HashMap,
    sync::{Arc, Mutex},
    time::{Duration, Instant},
};
use uuid::Uuid;

#[derive(Clone, Copy, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
struct Screen {
    page: Uuid,
    frame: Uuid,
}
struct Feed {
    owner: Uuid,
    screen: Screen,
    seen: Instant,
}

type Key = (Uuid, Uuid, Uuid); // workspace, file, random editor session
type Feeds = Arc<Mutex<HashMap<Key, Feed>>>;
const TTL: Duration = Duration::from_secs(25);

pub(super) fn routes() -> Router<App> {
    Router::new()
        .route(
            "/api/design/files/{id}/mirror/{room}",
            get(read).put(publish).delete(stop),
        )
        .layer(Extension(Feeds::default()))
}

#[derive(Serialize)]
struct Now {
    screen: Option<Screen>,
}

async fn read(
    State(app): State<App>,
    actor: Actor,
    Path((file, room)): Path<(Uuid, Uuid)>,
    Extension(feeds): Extension<Feeds>,
) -> Result<Json<Now>> {
    super::can_edit(&app, &actor, file).await?;
    let feeds = feeds.lock().map_err(|_| ApiError::INTERNAL)?;
    let screen = feeds
        .get(&(actor.workspace_id, file, room))
        .filter(|feed| feed.seen.elapsed() < TTL)
        .map(|feed| feed.screen);
    Ok(Json(Now { screen }))
}

fn change(feeds: &Feeds, key: Key, owner: Uuid, screen: Option<Screen>) -> Result<()> {
    let mut active = feeds.lock().map_err(|_| ApiError::INTERNAL)?;
    active.retain(|_, feed| feed.seen.elapsed() < TTL);
    if active.get(&key).is_some_and(|feed| feed.owner != owner) {
        return Err(ApiError::conflict(
            "Only the presenter can change this session.",
        ));
    }
    if let Some(screen) = screen {
        if !active.contains_key(&key)
            && (active.len() >= 4096 || active.values().filter(|v| v.owner == owner).count() >= 12)
        {
            return Err(ApiError::conflict(
                "Close an active mirror before starting another.",
            ));
        }
        active.insert(
            key,
            Feed {
                owner,
                screen,
                seen: Instant::now(),
            },
        );
    } else {
        active.remove(&key);
    }
    Ok(())
}
async fn publish(
    State(app): State<App>,
    actor: Actor,
    Path((file, room)): Path<(Uuid, Uuid)>,
    Extension(feeds): Extension<Feeds>,
    Json(screen): Json<Screen>,
) -> Result<()> {
    super::can_edit(&app, &actor, file).await?;
    change(
        &feeds,
        (actor.workspace_id, file, room),
        actor.id,
        Some(screen),
    )
}
async fn stop(
    State(app): State<App>,
    actor: Actor,
    Path((file, room)): Path<(Uuid, Uuid)>,
    Extension(feeds): Extension<Feeds>,
) -> Result<()> {
    super::can_edit(&app, &actor, file).await?;
    change(&feeds, (actor.workspace_id, file, room), actor.id, None)
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn publisher_scope_and_expiry() {
        let store = Feeds::default();
        let key = (Uuid::new_v4(), Uuid::new_v4(), Uuid::new_v4());
        let screen = Screen {
            page: Uuid::new_v4(),
            frame: Uuid::new_v4(),
        };
        let owner = Uuid::new_v4();
        change(&store, key, owner, Some(screen)).unwrap();
        assert!(change(&store, key, Uuid::new_v4(), None).is_err());
        assert!(change(&store, key, Uuid::new_v4(), Some(screen)).is_err());
        store.lock().unwrap().get_mut(&key).unwrap().seen -= TTL;
        change(&store, key, Uuid::new_v4(), None).unwrap();
        assert!(store.lock().unwrap().is_empty());
    }
}
