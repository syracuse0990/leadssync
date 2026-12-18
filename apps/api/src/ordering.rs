//! Projects and modules have a shared order. Each user's starred projects
//! have an additional private order that never overwrites the shared one.

use std::collections::HashSet;

use axum::{
    Json, Router,
    extract::{Path, State},
    http::StatusCode,
    routing::put,
};
use serde::Deserialize;
use sqlx::PgConnection;
use uuid::Uuid;

use crate::{
    App,
    auth::Actor,
    error::{ApiError, Result},
    limits, projects,
};

pub fn routes() -> Router<App> {
    Router::new()
        .route("/api/projects/{id}/star", put(set_star))
        .route("/api/projects/order", put(order_projects))
        .route("/api/projects/{id}/modules/order", put(order_modules))
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct Star {
    starred: bool,
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct ProjectOrder {
    ids: Vec<Uuid>,
    starred: bool,
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct ModuleOrder {
    ids: Vec<Uuid>,
}

pub async fn stars(
    conn: &mut PgConnection,
    actor: &Actor,
    visible: &[Uuid],
) -> Result<Vec<(Uuid, i64)>> {
    Ok(sqlx::query_as(
        "SELECT project_id, position FROM project_stars
         WHERE workspace_id = $1 AND user_id = $2 AND project_id = ANY($3)
         ORDER BY position DESC",
    )
    .bind(actor.workspace_id)
    .bind(actor.id)
    .bind(visible)
    .fetch_all(conn)
    .await?)
}

async fn set_star(
    State(app): State<App>,
    actor: Actor,
    Path(project): Path<Uuid>,
    Json(input): Json<Star>,
) -> Result<StatusCode> {
    let mut tx = projects::write(&app, &actor, project).await?;
    let sql = if input.starred {
        "INSERT INTO project_stars (workspace_id, user_id, project_id)
         VALUES ($1, $2, $3) ON CONFLICT (workspace_id, user_id, project_id) DO NOTHING"
    } else {
        "DELETE FROM project_stars WHERE workspace_id = $1 AND user_id = $2 AND project_id = $3"
    };
    sqlx::query(sql)
        .bind(actor.workspace_id)
        .bind(actor.id)
        .bind(project)
        .execute(&mut *tx)
        .await?;
    tx.commit().await?;
    Ok(StatusCode::NO_CONTENT)
}

// Redistribute only the positions already occupied by this exact group.
// Renumbering from 1 would move hidden projects or the user's other group.
fn positions(ids: &[Uuid], current: Vec<(Uuid, i64)>) -> Result<Vec<i64>> {
    let requested: HashSet<_> = ids.iter().collect();
    if ids.is_empty() || requested.len() != ids.len() {
        return Err(ApiError::invalid("Include each item exactly once."));
    }
    if current.len() != ids.len() || !current.iter().all(|(id, _)| requested.contains(id)) {
        return Err(ApiError::conflict(
            "This list has changed. Refresh and try again.",
        ));
    }
    Ok(current.into_iter().map(|(_, slot)| slot).collect())
}

async fn order_projects(
    State(app): State<App>,
    actor: Actor,
    Json(order): Json<ProjectOrder>,
) -> Result<StatusCode> {
    actor.require_customer()?;
    let mut tx = app.db.begin().await?;
    limits::lock_workspace(&mut tx, actor.workspace_id).await?;
    let visible = projects::visible_ids(&mut tx, &actor).await?;
    if order.starred {
        let pinned = stars(&mut tx, &actor, &visible).await?;
        let slots = positions(&order.ids, pinned)?;
        sqlx::query(
            "UPDATE project_stars s SET position = requested.slot
             FROM unnest($3::uuid[], $4::bigint[]) requested(id, slot)
             WHERE s.workspace_id = $1 AND s.user_id = $2 AND s.project_id = requested.id",
        )
        .bind(actor.workspace_id)
        .bind(actor.id)
        .bind(order.ids)
        .bind(slots)
        .execute(&mut *tx)
        .await?;
    } else {
        let current = sqlx::query_as(
            "SELECT p.id, p.sidebar_position FROM projects p
             WHERE p.workspace_id = $1 AND p.id = ANY($2) AND NOT EXISTS (
                 SELECT 1 FROM project_stars s WHERE s.workspace_id = p.workspace_id
                   AND s.user_id = $3 AND s.project_id = p.id
             ) ORDER BY p.sidebar_position",
        )
        .bind(actor.workspace_id)
        .bind(visible)
        .bind(actor.id)
        .fetch_all(&mut *tx)
        .await?;
        let slots = positions(&order.ids, current)?;
        sqlx::query(
            "UPDATE projects p SET sidebar_position = requested.slot
             FROM unnest($2::uuid[], $3::bigint[]) requested(id, slot)
             WHERE p.workspace_id = $1 AND p.id = requested.id",
        )
        .bind(actor.workspace_id)
        .bind(order.ids)
        .bind(slots)
        .execute(&mut *tx)
        .await?;
    }
    tx.commit().await?;
    Ok(StatusCode::NO_CONTENT)
}

async fn order_modules(
    State(app): State<App>,
    actor: Actor,
    Path(project): Path<Uuid>,
    Json(order): Json<ModuleOrder>,
) -> Result<StatusCode> {
    let mut tx = projects::write(&app, &actor, project).await?;
    let current = sqlx::query_as(
        "SELECT id, sidebar_position FROM project_modules
         WHERE workspace_id = $1 AND project_id = $2 ORDER BY sidebar_position",
    )
    .bind(actor.workspace_id)
    .bind(project)
    .fetch_all(&mut *tx)
    .await?;
    let slots = positions(&order.ids, current)?;
    sqlx::query(
        "UPDATE project_modules m SET sidebar_position = requested.slot
         FROM unnest($3::uuid[], $4::bigint[]) requested(id, slot)
         WHERE m.workspace_id = $1 AND m.project_id = $2 AND m.id = requested.id",
    )
    .bind(actor.workspace_id)
    .bind(project)
    .bind(order.ids)
    .bind(slots)
    .execute(&mut *tx)
    .await?;
    tx.commit().await?;
    Ok(StatusCode::NO_CONTENT)
}
