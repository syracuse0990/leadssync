use axum::{
    Json,
    extract::{Path, State},
    http::StatusCode,
};
use serde::{Deserialize, Serialize};
use sqlx::{FromRow, PgConnection, Postgres, Transaction};
use uuid::Uuid;

use crate::{
    App,
    auth::Actor,
    columns::Column,
    error::{ApiError, Result, check_color, check_name, check_text},
    maintenance::Status,
    modules::Module,
    provided,
};

const VIEWS: [&str; 4] = ["Board", "List", "Timeline", "Calendar"];

#[derive(Serialize, FromRow)]
pub struct Project {
    id: Uuid,
    name: String,
    slug: String,
    key: String,
    color: String,
    description: String,
    views: Vec<String>,
    #[sqlx(json)]
    statuses: Vec<Status>,
    #[sqlx(json)]
    columns: Vec<Column>,
    #[sqlx(json)]
    modules: Vec<Module>,
}

#[derive(Deserialize)]
pub struct ProjectInput {
    name: String,
    key: String,
    color: String,
    description: String,
    #[serde(default, deserialize_with = "provided")]
    views: Option<Vec<String>>,
}

impl ProjectInput {
    fn validate(&self) -> Result<()> {
        check_name(&self.name)?;
        if let Some(views) = &self.views {
            if views.is_empty() {
                return Err(ApiError::invalid("Choose at least one project view."));
            }
            for (i, view) in views.iter().enumerate() {
                if !VIEWS.contains(&view.as_str()) || views[..i].contains(view) {
                    return Err(ApiError::invalid(
                        "Choose each supported view at most once.",
                    ));
                }
            }
        }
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
        check_color(&self.color)
    }
}

// Compute one scope (at most 50 IDs) for the entire snapshot. Writers use
// the same predicate after locking the workspace against permission changes.
pub async fn visible_ids(conn: &mut PgConnection, actor: &Actor) -> Result<Vec<Uuid>> {
    Ok(sqlx::query_scalar(
        "SELECT p.id FROM projects p JOIN users u ON u.workspace_id = p.workspace_id
         WHERE p.workspace_id = $1 AND u.id = $2 AND NOT u.suspended AND
           (u.role = 'owner' OR (u.role = 'member' AND (p.visible_to_all OR EXISTS (
              SELECT 1 FROM project_members m WHERE m.workspace_id = p.workspace_id
              AND m.project_id = p.id AND m.user_id = u.id
           ))))",
    )
    .bind(actor.workspace_id)
    .bind(actor.id)
    .fetch_all(conn)
    .await?)
}

/// Check access under the workspace lock for project, module and column writes.
pub async fn write(
    app: &App,
    actor: &Actor,
    project: Uuid,
) -> Result<Transaction<'static, Postgres>> {
    actor.require_customer()?;
    let mut tx = app.db.begin().await?;
    crate::limits::lock_workspace(&mut tx, actor.workspace_id).await?;
    if !visible_ids(&mut tx, actor).await?.contains(&project) {
        return Err(ApiError::NOT_FOUND);
    }
    Ok(tx)
}

pub async fn list(
    conn: &mut PgConnection,
    workspace_id: Uuid,
    ids: &[Uuid],
) -> Result<Vec<Project>> {
    Ok(sqlx::query_as(
        "SELECT p.id, p.name, p.slug, p.key, p.color, p.description, p.views,
            (SELECT json_agg(json_build_object('id', m.id, 'name', m.name, 'slug', m.slug,
                             'methodology',m.methodology,'description',m.description,
                             'analystId',m.analyst_id,'developerId',m.developer_id,'qaId',m.qa_id)
                             ORDER BY m.sidebar_position)
             FROM project_modules m
             WHERE m.workspace_id = p.workspace_id AND m.project_id = p.id) AS modules,
            (SELECT json_agg(s ORDER BY s.position) FROM project_statuses s
             WHERE s.workspace_id = p.workspace_id AND s.project_id = p.id) AS statuses,
            COALESCE((SELECT json_agg(c ORDER BY c.created_at, c.id) FROM project_columns c
             WHERE c.workspace_id = p.workspace_id AND c.project_id = p.id), '[]'::json) AS columns
         FROM projects p WHERE p.workspace_id = $1 AND p.id = ANY($2) ORDER BY p.sidebar_position",
    )
    .bind(workspace_id)
    .bind(ids)
    .fetch_all(conn)
    .await?)
}

async fn read(conn: &mut PgConnection, workspace_id: Uuid, id: Uuid) -> Result<Project> {
    list(conn, workspace_id, &[id])
        .await?
        .pop()
        .ok_or(ApiError::NOT_FOUND)
}

pub async fn create(
    State(app): State<App>,
    actor: Actor,
    Json(input): Json<ProjectInput>,
) -> Result<Json<Project>> {
    actor.require_customer()?;
    input.validate()?;
    let views = input
        .views
        .unwrap_or_else(|| VIEWS.map(str::to_owned).into());
    let mut tx = app.db.begin().await?;
    crate::limits::project(&mut tx, actor.workspace_id).await?;
    let id = sqlx::query_scalar(
        "INSERT INTO projects (workspace_id, name, key, color, description, views)
         VALUES ($1, $2, $3, $4, $5, $6) RETURNING id",
    )
    .bind(actor.workspace_id)
    .bind(input.name.trim())
    .bind(input.key)
    .bind(input.color)
    .bind(input.description)
    .bind(views)
    .fetch_one(&mut *tx)
    .await?;
    let project = read(&mut tx, actor.workspace_id, id).await?;
    tx.commit().await?;
    Ok(Json(project))
}

pub async fn update(
    State(app): State<App>,
    actor: Actor,
    Path(id): Path<Uuid>,
    Json(input): Json<ProjectInput>,
) -> Result<Json<Project>> {
    let mut tx = write(&app, &actor, id).await?;
    input.validate()?;
    sqlx::query(
        "UPDATE projects SET name = $3, key = $4, color = $5, description = $6,
            views = COALESCE($7, views)
         WHERE workspace_id = $1 AND id = $2",
    )
    .bind(actor.workspace_id)
    .bind(id)
    .bind(input.name.trim())
    .bind(input.key)
    .bind(input.color)
    .bind(input.description)
    .bind(input.views)
    .execute(&mut *tx)
    .await?;
    let project = read(&mut tx, actor.workspace_id, id).await?;
    tx.commit().await?;
    Ok(Json(project))
}

pub async fn delete(
    State(app): State<App>,
    actor: Actor,
    Path(id): Path<Uuid>,
) -> Result<StatusCode> {
    actor.require_owner()?;
    let mut tx = app.db.begin().await?;
    crate::limits::lock_workspace(&mut tx, actor.workspace_id).await?;
    sqlx::query("DELETE FROM projects WHERE workspace_id = $1 AND id = $2 RETURNING id")
        .bind(actor.workspace_id)
        .bind(id)
        .fetch_one(&mut *tx)
        .await?;
    tx.commit().await?;
    Ok(StatusCode::NO_CONTENT)
}
