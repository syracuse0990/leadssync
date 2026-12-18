//! Modules inherit visibility, workflow and custom columns from their project.

use axum::{
    Json, Router,
    extract::{Path, State},
    http::StatusCode,
    routing::{post, put},
};
use serde::{Deserialize, Serialize};
use sqlx::{FromRow, PgConnection};
use uuid::Uuid;

use crate::{
    App,
    auth::Actor,
    error::{ApiError, Result, check_name, check_text},
    projects, provided,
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
#[serde(rename_all = "camelCase")]
pub struct Module {
    id: Uuid,
    name: String,
    slug: String,
    methodology: String,
    description: String,
    analyst_id: Option<Uuid>,
    developer_id: Option<Uuid>,
    qa_id: Option<Uuid>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct Input {
    name: String,
    methodology: Option<String>,
    description: Option<String>,
    #[serde(default, deserialize_with = "provided")]
    analyst_id: Option<Option<Uuid>>,
    #[serde(default, deserialize_with = "provided")]
    developer_id: Option<Option<Uuid>>,
    #[serde(default, deserialize_with = "provided")]
    qa_id: Option<Option<Uuid>>,
}

impl Input {
    async fn validate_settings(
        &self,
        conn: &mut PgConnection,
        actor: &Actor,
        project: Uuid,
    ) -> Result<()> {
        if !matches!(self.methodology.as_deref(), None | Some("default" | "dex")) {
            return Err(ApiError::invalid("Choose Default or Dex methodology."));
        }
        check_text(
            self.description.as_deref().unwrap_or(""),
            0,
            1000,
            "Use up to 1,000 characters for the module description.",
        )?;
        let users = [self.analyst_id, self.developer_id, self.qa_id]
            .into_iter()
            .flatten()
            .flatten()
            .collect::<Vec<_>>();
        if users.is_empty() {
            return Ok(());
        }
        let valid: bool = sqlx::query_scalar(
            "SELECT NOT EXISTS (SELECT unnest($3::uuid[]) EXCEPT
             SELECT u.id FROM users u JOIN projects p ON p.workspace_id=u.workspace_id
             WHERE p.workspace_id=$1 AND p.id=$2 AND NOT u.suspended AND
               (u.role='owner' OR (u.role='member' AND (p.visible_to_all OR EXISTS (
                 SELECT 1 FROM project_members m WHERE m.workspace_id=$1 AND m.project_id=$2 AND m.user_id=u.id)))))"
        ).bind(actor.workspace_id).bind(project).bind(users).fetch_one(conn).await?;
        if !valid {
            return Err(ApiError::invalid(
                "Choose active team members who have access to this project.",
            ));
        }
        Ok(())
    }

    fn normalized_name(&self) -> Result<String> {
        let mut name = self.name.trim().to_owned();
        if let Some((start, letter)) = name.char_indices().find(|(_, c)| c.is_alphabetic()) {
            name.replace_range(
                start..start + letter.len_utf8(),
                &letter.to_uppercase().to_string(),
            );
        }
        // Uppercasing one Unicode letter can expand it into multiple characters.
        check_name(&name)?;
        Ok(name)
    }
}

async fn create(
    State(app): State<App>,
    actor: Actor,
    Path(project): Path<Uuid>,
    Json(input): Json<Input>,
) -> Result<Json<Module>> {
    let mut tx = projects::write(&app, &actor, project).await?;
    let name = input.normalized_name()?;
    input.validate_settings(&mut tx, &actor, project).await?;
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
        "INSERT INTO project_modules (workspace_id, project_id, name, methodology, description, analyst_id, developer_id, qa_id)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8) RETURNING *",
    )
    .bind(actor.workspace_id)
    .bind(project)
    .bind(name)
    .bind(input.methodology.as_deref().unwrap_or("default"))
    .bind(input.description.as_deref().unwrap_or("").trim())
    .bind(input.analyst_id.flatten())
    .bind(input.developer_id.flatten())
    .bind(input.qa_id.flatten())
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
    let name = input.normalized_name()?;
    input.validate_settings(&mut tx, &actor, project).await?;
    let module = sqlx::query_as(
        "UPDATE project_modules SET name = $4, methodology=COALESCE($5,methodology), description=COALESCE($6,description),
             analyst_id=CASE WHEN $7 THEN $8 ELSE analyst_id END,
             developer_id=CASE WHEN $9 THEN $10 ELSE developer_id END,
             qa_id=CASE WHEN $11 THEN $12 ELSE qa_id END
         WHERE workspace_id = $1 AND project_id = $2 AND id = $3
         RETURNING *",
    )
    .bind(actor.workspace_id)
    .bind(project)
    .bind(id)
    .bind(name)
    .bind(input.methodology)
    .bind(input.description.as_deref().map(str::trim))
    .bind(input.analyst_id.is_some())
    .bind(input.analyst_id.flatten())
    .bind(input.developer_id.is_some())
    .bind(input.developer_id.flatten())
    .bind(input.qa_id.is_some())
    .bind(input.qa_id.flatten())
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
    if sqlx::query_scalar::<_,bool>("SELECT EXISTS (SELECT 1 FROM dex_documents WHERE module_id=$1 AND project_id=$2 AND workspace_id=$3
        AND (jsonb_array_length(body->'stakeholders')>0 OR jsonb_array_length(body->'designs')>0 OR jsonb_array_length(body->'requirements')>0))")
        .bind(id).bind(project).bind(actor.workspace_id).fetch_one(&mut *tx).await? {
        return Err(ApiError::conflict("This module has Dex documentation. Keep it to preserve its history."));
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
