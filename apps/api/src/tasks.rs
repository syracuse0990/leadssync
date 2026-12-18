use std::collections::HashSet;

use axum::{
    Json,
    extract::{Path, State},
    http::StatusCode,
};
use chrono::{DateTime, Datelike, NaiveDate, Utc};
use serde::{Deserialize, Serialize};
use sqlx::{FromRow, PgConnection, types::Json as DbJson};
use uuid::Uuid;

use crate::{
    App,
    auth::Actor,
    error::{ApiError, Result, check_text},
    projects::visible_ids,
};

#[derive(Serialize, Deserialize, PartialEq)]
struct ChecklistItem {
    id: String,
    text: String,
    done: bool,
}

#[derive(Serialize, Deserialize, FromRow)]
#[serde(rename_all = "camelCase")]
pub struct TaskInput {
    project_id: Uuid,
    rank: Option<f64>,
    cover: Option<String>,
    title: String,
    description: String,
    status: String,
    priority: String,
    tag: String,
    assignee_id: Option<Uuid>,
    start_date: Option<NaiveDate>,
    due_date: Option<NaiveDate>,
    #[sqlx(json)]
    checklist: Vec<ChecklistItem>,
}

#[derive(Deserialize)]
pub struct Edit {
    #[serde(flatten)]
    input: TaskInput,
    version: i32,
}

#[derive(Serialize, FromRow)]
#[serde(rename_all = "camelCase")]
pub struct Task {
    id: Uuid,
    number: i32,
    version: i32,
    created_at: DateTime<Utc>,
    updated_at: DateTime<Utc>,
    #[sqlx(flatten)]
    #[serde(flatten)]
    fields: TaskInput,
}

#[derive(Serialize, FromRow)]
#[serde(rename_all = "camelCase")]
pub struct Entry {
    id: Uuid,
    task_id: Uuid,
    author_id: Uuid,
    text: String,
    created_at: DateTime<Utc>,
}

impl TaskInput {
    fn validate(&self) -> Result<()> {
        if self.rank.is_some_and(|rank| !rank.is_finite()) {
            return Err(ApiError::invalid("Invalid task position."));
        }
        if !matches!(
            self.cover.as_deref(),
            None | Some("landscape" | "palette" | "pricing")
        ) {
            return Err(ApiError::invalid(
                "Choose a built-in task cover or remove the cover.",
            ));
        }
        check_text(
            self.title.trim(),
            1,
            200,
            "Enter a title of up to 200 characters.",
        )?;
        check_text(
            &self.description,
            0,
            10000,
            "Use up to 10,000 characters for the description.",
        )?;
        check_text(&self.tag, 0, 40, "Use up to 40 characters for the tag.")?;
        check_text(&self.status, 1, 36, "Invalid task status.")?;
        if !matches!(self.priority.as_str(), "low" | "medium" | "high" | "urgent") {
            return Err(ApiError::invalid("Invalid task priority."));
        }
        if self
            .start_date
            .zip(self.due_date)
            .is_some_and(|(start, due)| start > due)
        {
            return Err(ApiError::invalid(
                "The due date must be on or after the start date.",
            ));
        }
        for date in [self.start_date, self.due_date].into_iter().flatten() {
            if !(1..=9999).contains(&date.year()) {
                return Err(ApiError::invalid("Enter a valid calendar date."));
            }
        }
        if self.checklist.len() > 100 {
            return Err(ApiError::invalid("Use at most 100 checklist items."));
        }
        let mut ids = HashSet::new();
        for item in &self.checklist {
            check_text(&item.id, 1, 64, "Invalid checklist item ID.")?;
            if !ids.insert(&item.id) {
                return Err(ApiError::invalid("Duplicate checklist item ID."));
            }
            check_text(
                &item.text,
                1,
                300,
                "Use 1–300 characters for each checklist item.",
            )?;
            if item.text.trim().is_empty() {
                return Err(ApiError::invalid("Checklist items cannot be blank."));
            }
        }
        Ok(())
    }

    async fn status_name(
        &self,
        conn: &mut PgConnection,
        workspace_id: Uuid,
        visible: &[Uuid],
    ) -> Result<String> {
        if !visible.contains(&self.project_id) {
            return Err(ApiError::NOT_FOUND);
        }
        sqlx::query_scalar(
            "SELECT name FROM project_statuses WHERE workspace_id = $1 AND project_id = $2 AND id = $3",
        )
        .bind(workspace_id)
        .bind(self.project_id)
        .bind(&self.status)
        .fetch_optional(conn)
        .await?
        .ok_or(ApiError::invalid("Choose a status from this project."))
    }

    fn change_summary(&self, prev: &Self, status_name: &str) -> String {
        let mut changes = Vec::new();
        if self.project_id != prev.project_id {
            changes.push("moved to a different project".to_owned());
        }
        if self.status != prev.status {
            changes.push(format!("moved to {status_name}"));
        }
        if self.priority != prev.priority {
            changes.push(format!("set priority to {}", self.priority));
        }
        let fields: Vec<_> = [
            (self.title != prev.title, "title"),
            (self.cover != prev.cover, "cover"),
            (self.assignee_id != prev.assignee_id, "assignee"),
            (self.start_date != prev.start_date, "start date"),
            (self.due_date != prev.due_date, "due date"),
            (self.description != prev.description, "description"),
            (self.tag != prev.tag, "tag"),
            (self.checklist != prev.checklist, "checklist"),
        ]
        .into_iter()
        .filter_map(|(changed, name)| changed.then_some(name))
        .collect();
        if !fields.is_empty() {
            changes.push(format!("updated {}", fields.join(", ")));
        }
        if changes.is_empty() && self.rank.is_some() && self.rank != prev.rank {
            changes.push("reordered the task".to_owned());
        }
        changes.join(" · ")
    }
}

pub async fn list(
    conn: &mut PgConnection,
    workspace_id: Uuid,
    visible: &[Uuid],
) -> Result<Vec<Task>> {
    Ok(
        sqlx::query_as("SELECT * FROM tasks WHERE workspace_id = $1 AND project_id = ANY($2) ORDER BY rank, number, id")
            .bind(workspace_id)
            .bind(visible)
            .fetch_all(conn)
            .await?,
    )
}

pub async fn comments(
    conn: &mut PgConnection,
    workspace_id: Uuid,
    visible: &[Uuid],
) -> Result<Vec<Entry>> {
    Ok(sqlx::query_as(
        "SELECT c.* FROM comments c JOIN tasks t ON t.workspace_id = c.workspace_id AND t.id = c.task_id
         WHERE c.workspace_id = $1 AND t.project_id = ANY($2) ORDER BY c.created_at DESC, c.id",
    )
    .bind(workspace_id)
    .bind(visible)
    .fetch_all(conn)
    .await?)
}

pub async fn activities(
    conn: &mut PgConnection,
    workspace_id: Uuid,
    visible: &[Uuid],
) -> Result<Vec<Entry>> {
    Ok(sqlx::query_as(
        "SELECT a.* FROM activities a JOIN tasks t ON t.workspace_id = a.workspace_id AND t.id = a.task_id
         WHERE a.workspace_id = $1 AND t.project_id = ANY($2) ORDER BY a.created_at DESC, a.id",
    )
    .bind(workspace_id)
    .bind(visible)
    .fetch_all(conn)
    .await?)
}

async fn record(conn: &mut PgConnection, actor: &Actor, id: Uuid, text: &str) -> Result<()> {
    crate::limits::content(conn, actor.workspace_id).await?;
    sqlx::query(
        "INSERT INTO activities (workspace_id, task_id, author_id, text) VALUES ($1, $2, $3, $4)",
    )
    .bind(actor.workspace_id)
    .bind(id)
    .bind(actor.id)
    .bind(text)
    .execute(&mut *conn)
    .await?;
    crate::limits::trim_activity(conn, actor.workspace_id).await?;
    Ok(())
}

// The project's row lock serializes number allocation, independent of deletions.
async fn next_number(conn: &mut PgConnection, workspace_id: Uuid, project_id: Uuid) -> Result<i32> {
    Ok(sqlx::query_scalar(
        "UPDATE projects SET next_number = next_number + 1
         WHERE workspace_id = $1 AND id = $2 RETURNING next_number - 1",
    )
    .bind(workspace_id)
    .bind(project_id)
    .fetch_one(conn)
    .await?)
}

pub async fn create(
    State(app): State<App>,
    actor: Actor,
    Json(input): Json<TaskInput>,
) -> Result<Json<Task>> {
    actor.require_customer()?;
    input.validate()?;
    let mut tx = app.db.begin().await?;
    crate::limits::lock_workspace(&mut tx, actor.workspace_id).await?;
    let visible = visible_ids(&mut tx, &actor).await?;
    input
        .status_name(&mut tx, actor.workspace_id, &visible)
        .await?;
    let number = next_number(&mut tx, actor.workspace_id, input.project_id).await?;
    let task: Task = sqlx::query_as(
        "INSERT INTO tasks (workspace_id, project_id, number, title, description, status, priority,
                            tag, assignee_id, start_date, due_date, checklist, rank, cover)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12,
            COALESCE($13, GREATEST($3::integer, (SELECT max(rank) + 1 FROM tasks
                WHERE workspace_id = $1 AND project_id = $2))), $14) RETURNING *",
    )
    .bind(actor.workspace_id)
    .bind(input.project_id)
    .bind(number)
    .bind(input.title.trim())
    .bind(input.description)
    .bind(input.status)
    .bind(input.priority)
    .bind(input.tag.trim())
    .bind(input.assignee_id)
    .bind(input.start_date)
    .bind(input.due_date)
    .bind(DbJson(input.checklist))
    .bind(input.rank)
    .bind(input.cover)
    .fetch_one(&mut *tx)
    .await?;
    record(&mut tx, &actor, task.id, "created the task").await?;
    tx.commit().await?;
    Ok(Json(task))
}

pub async fn update(
    State(app): State<App>,
    actor: Actor,
    Path(id): Path<Uuid>,
    Json(Edit { input, version }): Json<Edit>,
) -> Result<Json<Task>> {
    actor.require_customer()?;
    input.validate()?;
    let mut tx = app.db.begin().await?;
    crate::limits::lock_workspace(&mut tx, actor.workspace_id).await?;
    let visible = visible_ids(&mut tx, &actor).await?;
    let current: Task =
        sqlx::query_as("SELECT * FROM tasks WHERE workspace_id = $1 AND id = $2 AND project_id = ANY($3) FOR UPDATE")
            .bind(actor.workspace_id)
            .bind(id)
            .bind(&visible)
            .fetch_one(&mut *tx)
            .await?;
    if version != current.version {
        return Err(ApiError::conflict(
            "This task changed. Refresh and try again.",
        ));
    }
    let status = input
        .status_name(&mut tx, actor.workspace_id, &visible)
        .await?;
    let summary = input.change_summary(&current.fields, &status);
    if summary.is_empty() {
        tx.commit().await?;
        return Ok(Json(current));
    }
    let number = if current.fields.project_id != input.project_id {
        next_number(&mut tx, actor.workspace_id, input.project_id).await?
    } else {
        current.number
    };
    let task = sqlx::query_as(
        "UPDATE tasks SET project_id = $3, number = $4, title = $5, description = $6, status = $7,
          priority = $8, tag = $9, assignee_id = $10, start_date = $11, due_date = $12, checklist = $13,
          rank = COALESCE($14, rank), cover = $15, version = version + 1, updated_at = now()
         WHERE workspace_id = $1 AND id = $2 RETURNING *",
    )
    .bind(actor.workspace_id)
    .bind(id)
    .bind(input.project_id)
    .bind(number)
    .bind(input.title.trim())
    .bind(input.description)
    .bind(input.status)
    .bind(input.priority)
    .bind(input.tag.trim())
    .bind(input.assignee_id)
    .bind(input.start_date)
    .bind(input.due_date)
    .bind(DbJson(input.checklist))
    .bind(input.rank)
    .bind(input.cover)
    .fetch_one(&mut *tx)
    .await?;
    record(&mut tx, &actor, id, &summary).await?;
    tx.commit().await?;
    Ok(Json(task))
}

pub async fn delete(
    State(app): State<App>,
    actor: Actor,
    Path(id): Path<Uuid>,
) -> Result<StatusCode> {
    actor.require_customer()?;
    let mut tx = app.db.begin().await?;
    crate::limits::lock_workspace(&mut tx, actor.workspace_id).await?;
    let visible = visible_ids(&mut tx, &actor).await?;
    sqlx::query("DELETE FROM tasks WHERE workspace_id = $1 AND id = $2 AND project_id = ANY($3) RETURNING id")
        .bind(actor.workspace_id)
        .bind(id)
        .bind(&visible)
        .fetch_one(&mut *tx)
        .await?;
    tx.commit().await?;
    Ok(StatusCode::NO_CONTENT)
}

#[derive(Deserialize)]
pub struct NewComment {
    text: String,
}

pub async fn comment(
    State(app): State<App>,
    actor: Actor,
    Path(id): Path<Uuid>,
    Json(input): Json<NewComment>,
) -> Result<Json<Entry>> {
    actor.require_customer()?;
    check_text(
        input.text.trim(),
        1,
        4000,
        "Enter a comment of up to 4,000 characters.",
    )?;
    let mut tx = app.db.begin().await?;
    crate::limits::lock_workspace(&mut tx, actor.workspace_id).await?;
    let visible = visible_ids(&mut tx, &actor).await?;
    let comment = sqlx::query_as(
        "INSERT INTO comments (workspace_id, task_id, author_id, text)
         SELECT workspace_id, id, $3, $4 FROM tasks
         WHERE workspace_id = $1 AND id = $2 AND project_id = ANY($5) RETURNING *",
    )
    .bind(actor.workspace_id)
    .bind(id)
    .bind(actor.id)
    .bind(input.text.trim())
    .bind(&visible)
    .fetch_one(&mut *tx)
    .await?;
    record(&mut tx, &actor, id, "added a comment").await?;
    tx.commit().await?;
    Ok(Json(comment))
}
