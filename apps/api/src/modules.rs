//! Modules inherit visibility, workflow and custom columns from their project.

use axum::{
    Json, Router,
    extract::{Path, State},
    http::StatusCode,
    routing::{post, put},
};
use serde::{Deserialize, Serialize};
use sqlx::FromRow;
use uuid::Uuid;

use crate::{
    App,
    auth::Actor,
    error::{ApiError, Result, check_name},
    projects,
};

pub fn routes() -> Router<App> {
    Router::new()
        .route("/api/projects/{id}/modules", post(create))
        .route(
            "/api/projects/{id}/modules/{module_id}",
            put(rename).delete(remove),
        )
}

#[derive(Deserialize, Serialize, FromRow)]
pub struct Module {
    id: Uuid,
    name: String,
    slug: String,
}

#[derive(Deserialize)]
struct Input {
    name: String,
}

async fn create(
    State(app): State<App>,
    actor: Actor,
    Path(project): Path<Uuid>,
    Json(input): Json<Input>,
) -> Result<Json<Module>> {
    let mut tx = projects::write(&app, &actor, project).await?;
    check_name(&input.name)?;
    let count: i64 = sqlx::query_scalar(
        "SELECT count(*) FROM project_modules WHERE workspace_id = $1 AND project_id = $2",
    )
    .bind(actor.workspace_id)
    .bind(project)
    .fetch_one(&mut *tx)
    .await?;
    if count >= 100 {
        return Err(ApiError::conflict("A project can have up to 100 modules."));
    }
    let module = sqlx::query_as(
        "INSERT INTO project_modules (workspace_id, project_id, name)
         VALUES ($1, $2, $3) RETURNING id, name, slug",
    )
    .bind(actor.workspace_id)
    .bind(project)
    .bind(input.name.trim())
    .fetch_one(&mut *tx)
    .await?;
    tx.commit().await?;
    Ok(Json(module))
}

async fn rename(
    State(app): State<App>,
    actor: Actor,
    Path((project, id)): Path<(Uuid, Uuid)>,
    Json(input): Json<Input>,
) -> Result<Json<Module>> {
    let mut tx = projects::write(&app, &actor, project).await?;
    check_name(&input.name)?;
    let module = sqlx::query_as(
        "UPDATE project_modules SET name = $4
         WHERE workspace_id = $1 AND project_id = $2 AND id = $3
         RETURNING id, name, slug",
    )
    .bind(actor.workspace_id)
    .bind(project)
    .bind(id)
    .bind(input.name.trim())
    .fetch_one(&mut *tx)
    .await?;
    tx.commit().await?;
    Ok(Json(module))
}

async fn remove(
    State(app): State<App>,
    actor: Actor,
    Path((project, id)): Path<(Uuid, Uuid)>,
) -> Result<StatusCode> {
    actor.require_owner()?;
    let mut tx = projects::write(&app, &actor, project).await?;
    let (last, occupied): (bool, bool) = sqlx::query_as(
        "SELECT NOT EXISTS (SELECT 1 FROM project_modules
                            WHERE workspace_id = $1 AND project_id = $2 AND id <> $3),
                EXISTS (SELECT 1 FROM tasks
                        WHERE workspace_id = $1 AND project_id = $2 AND module_id = $3)
         FROM project_modules WHERE workspace_id = $1 AND project_id = $2 AND id = $3",
    )
    .bind(actor.workspace_id)
    .bind(project)
    .bind(id)
    .fetch_one(&mut *tx)
    .await?;
    if last {
        return Err(ApiError::conflict(
            "Keep at least one module in the project.",
        ));
    }
    if occupied {
        return Err(ApiError::conflict(
            "Move the tasks to another module before deleting this one.",
        ));
    }
    sqlx::query(
        "DELETE FROM project_modules WHERE workspace_id = $1 AND project_id = $2 AND id = $3",
    )
    .bind(actor.workspace_id)
    .bind(project)
    .bind(id)
    .execute(&mut *tx)
    .await?;
    tx.commit().await?;
    Ok(StatusCode::NO_CONTENT)
}
