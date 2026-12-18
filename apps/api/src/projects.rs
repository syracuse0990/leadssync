use axum::{
    Json,
    extract::{Path, State},
    http::StatusCode,
};
use serde::{Deserialize, Serialize};
use sqlx::{FromRow, PgConnection};
use uuid::Uuid;

use crate::{
    App,
    auth::Actor,
    error::{ApiError, Result, check_name, check_text},
};

#[derive(Serialize, FromRow)]
pub struct Project {
    id: Uuid,
    name: String,
    key: String,
    color: String,
    description: String,
}

#[derive(Deserialize)]
pub struct ProjectInput {
    name: String,
    key: String,
    color: String,
    description: String,
}

impl ProjectInput {
    fn validate(&self) -> Result<()> {
        check_name(&self.name)?;
        check_text(
            &self.description,
            0,
            2000,
            "Use up to 2,000 characters for the project description.",
        )?;
        let mut key = self.key.bytes();
        if !(2..=6).contains(&self.key.len())
            || !key.next().is_some_and(|b| b.is_ascii_uppercase())
            || !key.all(|b| b.is_ascii_uppercase() || b.is_ascii_digit())
        {
            return Err(ApiError::invalid(
                "Use a 2–6 character key starting with a letter, using uppercase letters and digits.",
            ));
        }
        if self.color.len() != 7
            || !self.color.starts_with('#')
            || !self.color[1..].bytes().all(|b| b.is_ascii_hexdigit())
        {
            return Err(ApiError::invalid("Use a color in #rrggbb format."));
        }
        Ok(())
    }
}

pub async fn list(conn: &mut PgConnection, workspace_id: Uuid) -> Result<Vec<Project>> {
    Ok(sqlx::query_as(
        "SELECT id, name, key, color, description FROM projects WHERE workspace_id = $1 ORDER BY created_at, id",
    )
    .bind(workspace_id)
    .fetch_all(conn)
    .await?)
}

pub async fn create(
    State(app): State<App>,
    actor: Actor,
    Json(input): Json<ProjectInput>,
) -> Result<Json<Project>> {
    actor.require_customer()?;
    input.validate()?;
    let mut tx = app.db.begin().await?;
    crate::limits::project(&mut tx, actor.workspace_id).await?;
    let project = sqlx::query_as(
        "INSERT INTO projects (workspace_id, name, key, color, description)
         VALUES ($1, $2, $3, $4, $5) RETURNING id, name, key, color, description",
    )
    .bind(actor.workspace_id)
    .bind(input.name.trim())
    .bind(input.key)
    .bind(input.color)
    .bind(input.description)
    .fetch_one(&mut *tx)
    .await?;
    tx.commit().await?;
    Ok(Json(project))
}

pub async fn update(
    State(app): State<App>,
    actor: Actor,
    Path(id): Path<Uuid>,
    Json(input): Json<ProjectInput>,
) -> Result<Json<Project>> {
    actor.require_customer()?;
    input.validate()?;
    let project = sqlx::query_as(
        "UPDATE projects SET name = $3, key = $4, color = $5, description = $6
         WHERE workspace_id = $1 AND id = $2 RETURNING id, name, key, color, description",
    )
    .bind(actor.workspace_id)
    .bind(id)
    .bind(input.name.trim())
    .bind(input.key)
    .bind(input.color)
    .bind(input.description)
    .fetch_one(&app.db)
    .await?;
    Ok(Json(project))
}

pub async fn delete(
    State(app): State<App>,
    actor: Actor,
    Path(id): Path<Uuid>,
) -> Result<StatusCode> {
    actor.require_owner()?;
    sqlx::query("DELETE FROM projects WHERE workspace_id = $1 AND id = $2 RETURNING id")
        .bind(actor.workspace_id)
        .bind(id)
        .fetch_one(&app.db)
        .await?;
    Ok(StatusCode::NO_CONTENT)
}
