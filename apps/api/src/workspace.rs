use axum::{Json, extract::State, http::StatusCode};
use serde::{Deserialize, Serialize};
use sqlx::FromRow;
use uuid::Uuid;

use crate::{
    App,
    auth::Actor,
    error::{Result, check_name},
    ordering, projects, tasks,
};

#[derive(Serialize, FromRow)]
#[serde(rename_all = "camelCase")]
struct Workspace {
    id: Uuid,
    name: String,
    kind: String,
    logo_version: i32,
}

#[derive(Serialize, FromRow)]
#[serde(rename_all = "camelCase")]
struct Named {
    id: Uuid,
    name: String,
    avatar_color: Option<String>,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Snapshot {
    user: Actor,
    workspace: Workspace,
    members: Vec<Named>,
    projects: Vec<projects::Project>,
    starred_projects: Vec<Uuid>,
    tasks: Vec<tasks::Task>,
    comments: Vec<tasks::Entry>,
    activities: Vec<tasks::Entry>,
}

pub async fn snapshot(State(app): State<App>, actor: Actor) -> Result<Json<Snapshot>> {
    let id = actor.workspace_id;
    // Keep related collections consistent while other members move or delete tasks.
    let mut tx = app.db.begin().await?;
    sqlx::query("SET TRANSACTION ISOLATION LEVEL REPEATABLE READ, READ ONLY")
        .execute(&mut *tx)
        .await?;
    let workspace =
        sqlx::query_as("SELECT id, name, kind, logo_version FROM workspaces WHERE id = $1")
            .bind(id)
            .fetch_one(&mut *tx)
            .await?;
    let members = sqlx::query_as(
        "SELECT id, name, avatar_color FROM users WHERE workspace_id = $1 ORDER BY created_at, id",
    )
    .bind(id)
    .fetch_all(&mut *tx)
    .await?;
    let visible = projects::visible_ids(&mut tx, &actor).await?;
    let stars = ordering::stars(&mut tx, &actor, &visible).await?;
    let snapshot = Snapshot {
        user: actor,
        workspace,
        members,
        projects: projects::list(&mut tx, id, &visible).await?,
        starred_projects: stars.into_iter().map(|(id, _)| id).collect(),
        tasks: tasks::list(&mut tx, id, &visible).await?,
        comments: tasks::comments(&mut tx, id, &visible).await?,
        activities: tasks::activities(&mut tx, id, &visible).await?,
    };
    tx.commit().await?;
    Ok(Json(snapshot))
}

#[derive(Deserialize)]
pub struct Rename {
    name: String,
}

pub async fn rename(
    State(app): State<App>,
    actor: Actor,
    Json(input): Json<Rename>,
) -> Result<StatusCode> {
    actor.require_owner()?;
    check_name(&input.name)?;
    sqlx::query("UPDATE workspaces SET name = $1 WHERE id = $2")
        .bind(input.name.trim())
        .bind(actor.workspace_id)
        .execute(&app.db)
        .await?;
    Ok(StatusCode::NO_CONTENT)
}
