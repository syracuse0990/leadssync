use std::collections::HashSet;

use axum::{
    Json,
    extract::{Path, State},
    http::StatusCode,
};
use chrono::{DateTime, Datelike, NaiveDate, Utc};
use serde::{Deserialize, Serialize};
use sqlx::{FromRow, PgConnection, Postgres, Transaction, types::Json as DbJson};
use uuid::Uuid;

use crate::{
    App,
    auth::Actor,
    columns::{self, Values},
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
struct Fields {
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

#[derive(Clone, Deserialize, Serialize, PartialEq)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct DescriptionImage {
    attachment_id: Uuid,
    offset: usize,
    #[serde(default)]
    concern: String,
    #[serde(default)]
    expected_output: String,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct ImageInput {
    attachment_id: Uuid,
    offset: usize,
    #[serde(default, deserialize_with = "provided")]
    concern: Option<String>,
    #[serde(default, deserialize_with = "provided")]
    expected_output: Option<String>,
}

impl ImageInput {
    fn resolve(self, previous: &[DescriptionImage]) -> DescriptionImage {
        // Older clients send only a placement. Follow the attachment across
        // moves and reordering. An explicit empty string clears just that note.
        let old = previous
            .iter()
            .find(|image| image.attachment_id == self.attachment_id);
        DescriptionImage {
            attachment_id: self.attachment_id,
            offset: self.offset,
            concern: self
                .concern
                .or_else(|| old.map(|image| image.concern.clone()))
                .unwrap_or_default(),
            expected_output: self
                .expected_output
                .or_else(|| old.map(|image| image.expected_output.clone()))
                .unwrap_or_default(),
        }
    }
}

// Distinguish missing legacy fields from explicit values, including parentId:null.
fn provided<'de, D: serde::Deserializer<'de>, T: Deserialize<'de>>(
    deserializer: D,
) -> std::result::Result<Option<T>, D::Error> {
    T::deserialize(deserializer).map(Some)
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct TaskInput {
    #[serde(flatten)]
    fields: Fields,
    #[serde(default, deserialize_with = "provided")]
    module_id: Option<Uuid>,
    #[serde(default, deserialize_with = "provided")]
    parent_id: Option<Option<Uuid>>,
    custom_values: Option<Values>,
    #[serde(default, deserialize_with = "provided")]
    description_images: Option<Vec<ImageInput>>,
}

struct ResolvedInput {
    fields: Fields,
    module_id: Uuid,
    parent_id: Option<Uuid>,
    custom_values: Values,
    description_images: Vec<DescriptionImage>,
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
    pub id: Uuid,
    number: i32,
    version: i32,
    created_at: DateTime<Utc>,
    updated_at: DateTime<Utc>,
    created_by: Option<Uuid>,
    module_id: Uuid,
    parent_id: Option<Uuid>,
    #[sqlx(json)]
    custom_values: Values,
    #[sqlx(json)]
    description_images: Vec<DescriptionImage>,
    #[sqlx(skip)]
    pub attachments: Vec<crate::attachments::Attachment>,
    #[sqlx(flatten)]
    #[serde(flatten)]
    fields: Fields,
}

#[derive(Serialize, FromRow)]
#[serde(rename_all = "camelCase")]
pub struct Entry {
    pub(crate) id: Uuid,
    task_id: Uuid,
    author_id: Uuid,
    text: String,
    created_at: DateTime<Utc>,
    #[serde(skip_serializing_if = "Option::is_none")]
    #[sqlx(skip)]
    pub(crate) attachments: Option<Vec<crate::attachments::Attachment>>,
}

impl Fields {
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
}

impl ResolvedInput {
    fn change_summary(&self, current: &Task, status_name: &str) -> String {
        let fields = &self.fields;
        let prev = &current.fields;
        let mut changes = Vec::new();
        if fields.project_id != prev.project_id {
            changes.push("moved to a different project".to_owned());
        } else if self.module_id != current.module_id {
            changes.push("moved to a different module".to_owned());
        }
        if fields.status != prev.status {
            changes.push(format!("moved to {status_name}"));
        }
        if fields.priority != prev.priority {
            changes.push(format!("set priority to {}", fields.priority));
        }
        let changed: Vec<_> = [
            (fields.title != prev.title, "title"),
            (fields.cover != prev.cover, "cover"),
            (fields.assignee_id != prev.assignee_id, "assignee"),
            (fields.start_date != prev.start_date, "start date"),
            (fields.due_date != prev.due_date, "due date"),
            (
                fields.description != prev.description
                    || self.description_images != current.description_images,
                "description",
            ),
            (fields.tag != prev.tag, "tag"),
            (fields.checklist != prev.checklist, "checklist"),
            (self.parent_id != current.parent_id, "parent task"),
            (self.custom_values != current.custom_values, "custom fields"),
        ]
        .into_iter()
        .filter_map(|(changed, name)| changed.then_some(name))
        .collect();
        if !changed.is_empty() {
            changes.push(format!("updated {}", changed.join(", ")));
        }
        if changes.is_empty() && fields.rank.is_some() && fields.rank != prev.rank {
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
    let mut tasks = sqlx::query_as("SELECT * FROM tasks WHERE workspace_id = $1 AND project_id = ANY($2) ORDER BY rank, number, id")
        .bind(workspace_id)
        .bind(visible)
        .fetch_all(&mut *conn)
        .await?;
    crate::attachments::populate(conn, workspace_id, &mut tasks).await?;
    Ok(tasks)
}

pub async fn comments(
    conn: &mut PgConnection,
    workspace_id: Uuid,
    visible: &[Uuid],
) -> Result<Vec<Entry>> {
    let mut comments = sqlx::query_as(
        "SELECT c.* FROM comments c JOIN tasks t ON t.workspace_id = c.workspace_id AND t.id = c.task_id
         WHERE c.workspace_id = $1 AND t.project_id = ANY($2) ORDER BY c.created_at DESC, c.id",
    )
    .bind(workspace_id)
    .bind(visible)
    .fetch_all(&mut *conn)
    .await?;
    crate::attachments::populate_comments(conn, workspace_id, &mut comments).await?;
    Ok(comments)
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

pub(crate) async fn record(
    conn: &mut PgConnection,
    actor: &Actor,
    id: Uuid,
    text: &str,
) -> Result<()> {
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

// Old clients omit moduleId, or echo a saved task when only changing projectId.
// Preserve the current assignment on edits. New tasks and project moves without
// a destination module use the project's first module in sidebar order.
async fn resolve_module(
    conn: &mut PgConnection,
    workspace: Uuid,
    project: Uuid,
    requested: Option<Uuid>,
    current: Option<&Task>,
) -> Result<Uuid> {
    let requested = requested.filter(|&id| current.is_none_or(|task| task.module_id != id));
    if requested.is_none()
        && let Some(task) = current.filter(|task| task.fields.project_id == project)
    {
        return Ok(task.module_id);
    }
    sqlx::query_scalar(
        "SELECT id FROM project_modules
         WHERE workspace_id=$1 AND project_id=$2 AND ($3::uuid IS NULL OR id=$3)
         ORDER BY created_at, id LIMIT 1",
    )
    .bind(workspace)
    .bind(project)
    .bind(requested)
    .fetch_optional(conn)
    .await?
    .ok_or(ApiError::invalid("Choose a module from this project."))
}

// Every hierarchy write holds the workspace lock, so two concurrent moves
// cannot both pass this check and then create a cycle.
async fn check_parent(
    conn: &mut PgConnection,
    workspace: Uuid,
    project: Uuid,
    module: Uuid,
    parent: Uuid,
    task: Option<Uuid>,
) -> Result<()> {
    let (found, cycle): (bool, bool) = sqlx::query_as(
        "WITH RECURSIVE ancestors AS (
             SELECT id, parent_id FROM tasks
             WHERE workspace_id=$1 AND project_id=$2 AND module_id=$3 AND id=$4
             UNION
             SELECT t.id, t.parent_id FROM tasks t JOIN ancestors a ON t.id=a.parent_id
             WHERE t.workspace_id=$1 AND t.project_id=$2 AND t.module_id=$3
         )
         SELECT count(*) > 0, coalesce(bool_or(id=$5), false) FROM ancestors",
    )
    .bind(workspace)
    .bind(project)
    .bind(module)
    .bind(parent)
    .bind(task)
    .fetch_one(conn)
    .await?;
    if !found {
        return Err(ApiError::invalid("Choose a parent task from this module."));
    }
    if cycle {
        return Err(ApiError::invalid(
            "A task cannot be nested under itself or a descendant.",
        ));
    }
    Ok(())
}

// The module-aware parent constraint is deferred until commit. Move every
// descendant together with the edited task, invalidating stale child edits.
async fn move_descendants(
    conn: &mut PgConnection,
    workspace: Uuid,
    current: &Task,
    module: Uuid,
) -> Result<()> {
    sqlx::query(
        "WITH RECURSIVE descendants AS (
             SELECT id FROM tasks
             WHERE workspace_id=$1 AND project_id=$2 AND module_id=$3 AND parent_id=$4
             UNION ALL
             SELECT t.id FROM tasks t JOIN descendants d ON t.parent_id=d.id
             WHERE t.workspace_id=$1 AND t.project_id=$2 AND t.module_id=$3
         )
         UPDATE tasks SET module_id=$5, version=version+1, updated_at=now()
         WHERE workspace_id=$1 AND project_id=$2 AND id IN (SELECT id FROM descendants)",
    )
    .bind(workspace)
    .bind(current.fields.project_id)
    .bind(current.module_id)
    .bind(current.id)
    .bind(module)
    .execute(conn)
    .await?;
    Ok(())
}

// The browser indexes text in UTF-16 code units. Walk scalar values once so
// offsets may coincide but cannot split a surrogate pair or run backwards.
fn check_image_layout(description: &str, images: &[DescriptionImage]) -> Result<()> {
    let invalid = || ApiError::invalid("Invalid description image position.");
    let mut text = description.chars();
    let mut offset = 0;
    for image in images {
        for note in [&image.concern, &image.expected_output] {
            if note.encode_utf16().count() > 2_000 {
                return Err(ApiError::invalid(
                    "Use at most 2,000 characters for each image note.",
                ));
            }
            if note
                .chars()
                .any(|c| c.is_control() && !matches!(c, '\t' | '\n' | '\r'))
            {
                return Err(ApiError::invalid(
                    "Remove unsupported control characters from image notes.",
                ));
            }
        }
        while offset < image.offset {
            offset += text.next().ok_or_else(invalid)?.len_utf16();
        }
        if offset != image.offset {
            return Err(invalid());
        }
    }
    Ok(())
}

async fn check_images(
    conn: &mut PgConnection,
    workspace: Uuid,
    task: Option<Uuid>,
    description: &str,
    images: &[DescriptionImage],
) -> Result<()> {
    if images.is_empty() {
        return Ok(());
    }
    let task = task.ok_or(ApiError::invalid("Save the task before attaching images."))?;
    check_image_layout(description, images)?;
    let ids: Vec<_> = images.iter().map(|image| image.attachment_id).collect();
    // Uploads store a signature-checked MIME type. Counting matching primary
    // keys also rejects repeated IDs without disclosing why a file is missing.
    let matched: i64 = sqlx::query_scalar(
        "SELECT count(*) FROM task_attachments
         WHERE workspace_id=$1 AND task_id=$2 AND id=ANY($3) AND comment_id IS NULL
           AND mime_type IN ('image/png', 'image/jpeg', 'image/gif', 'image/webp', 'image/avif')",
    )
    .bind(workspace)
    .bind(task)
    .bind(&ids)
    .fetch_one(conn)
    .await?;
    if matched != ids.len() as i64 {
        return Err(ApiError::invalid(
            "Choose distinct images attached to this task.",
        ));
    }
    Ok(())
}

impl TaskInput {
    async fn resolve(
        self,
        conn: &mut PgConnection,
        workspace: Uuid,
        current: Option<&Task>,
    ) -> Result<ResolvedInput> {
        let project = self.fields.project_id;
        if let Some(old) = current.filter(|old| old.fields.project_id != project) {
            let has_children: bool = sqlx::query_scalar(
                "SELECT EXISTS(SELECT FROM tasks WHERE workspace_id=$1 AND project_id=$2 AND parent_id=$3)",
            )
            .bind(workspace)
            .bind(old.fields.project_id)
            .bind(old.id)
            .fetch_one(&mut *conn)
            .await?;
            if old.parent_id.is_some() || has_children {
                return Err(ApiError::conflict(
                    "Detach the parent and subtasks before moving this task between projects.",
                ));
            }
            if self.custom_values.is_none() && !old.custom_values.is_empty() {
                return Err(ApiError::conflict(
                    "Review the destination project's columns before moving this task.",
                ));
            }
        }
        let module = resolve_module(conn, workspace, project, self.module_id, current).await?;
        let parent = self
            .parent_id
            .unwrap_or_else(|| current.and_then(|old| old.parent_id));
        if let Some(id) = parent {
            check_parent(conn, workspace, project, module, id, current.map(|t| t.id)).await?;
        }
        let previous = current
            .filter(|old| old.fields.project_id == project)
            .map(|old| &old.custom_values);
        let mut values = self
            .custom_values
            .or_else(|| previous.cloned())
            .unwrap_or_default();
        columns::validate_values(conn, workspace, project, &mut values, previous).await?;
        let previous_images = current.map_or(&[][..], |task| task.description_images.as_slice());
        let images = match self.description_images {
            Some(images) if images.len() > 12 => {
                return Err(ApiError::invalid(
                    "Use up to 12 images in a task description.",
                ));
            }
            Some(images) => images
                .into_iter()
                .map(|image| image.resolve(previous_images))
                .collect(),
            None if current
                .is_some_and(|task| task.fields.description == self.fields.description) =>
            {
                previous_images.to_vec()
            }
            None => Vec::new(),
        };
        check_images(
            conn,
            workspace,
            current.map(|task| task.id),
            &self.fields.description,
            &images,
        )
        .await?;
        Ok(ResolvedInput {
            fields: self.fields,
            module_id: module,
            parent_id: parent,
            custom_values: values,
            description_images: images,
        })
    }
}

async fn finish(
    mut tx: Transaction<'_, Postgres>,
    workspace: Uuid,
    mut task: Task,
) -> Result<Json<Task>> {
    crate::attachments::populate(&mut tx, workspace, std::slice::from_mut(&mut task)).await?;
    tx.commit().await?;
    Ok(Json(task))
}

pub async fn create(
    State(app): State<App>,
    actor: Actor,
    Json(input): Json<TaskInput>,
) -> Result<Json<Task>> {
    actor.require_customer()?;
    input.fields.validate()?;
    let mut tx = app.db.begin().await?;
    crate::limits::lock_workspace(&mut tx, actor.workspace_id).await?;
    let visible = visible_ids(&mut tx, &actor).await?;
    input
        .fields
        .status_name(&mut tx, actor.workspace_id, &visible)
        .await?;
    let resolved = input.resolve(&mut tx, actor.workspace_id, None).await?;
    let input = resolved.fields;
    let number = next_number(&mut tx, actor.workspace_id, input.project_id).await?;
    let task: Task = sqlx::query_as(
        "INSERT INTO tasks (workspace_id, project_id, number, title, description, status, priority,
                            tag, assignee_id, start_date, due_date, checklist, rank, cover,
                            created_by, parent_id, custom_values, module_id)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12,
            COALESCE($13, GREATEST($3::integer, (SELECT max(rank) + 1 FROM tasks
                WHERE workspace_id = $1 AND project_id = $2 AND module_id = $18))),
            $14, $15, $16, $17, $18) RETURNING *",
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
    .bind(actor.id)
    .bind(resolved.parent_id)
    .bind(DbJson(resolved.custom_values))
    .bind(resolved.module_id)
    .fetch_one(&mut *tx)
    .await?;
    record(&mut tx, &actor, task.id, "created the task").await?;
    finish(tx, actor.workspace_id, task).await
}

pub async fn update(
    State(app): State<App>,
    actor: Actor,
    Path(id): Path<Uuid>,
    Json(Edit { input, version }): Json<Edit>,
) -> Result<Json<Task>> {
    actor.require_customer()?;
    input.fields.validate()?;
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
        .fields
        .status_name(&mut tx, actor.workspace_id, &visible)
        .await?;
    let resolved = input
        .resolve(&mut tx, actor.workspace_id, Some(&current))
        .await?;
    let summary = resolved.change_summary(&current, &status);
    if summary.is_empty() {
        return finish(tx, actor.workspace_id, current).await;
    }
    let input = resolved.fields;
    let number = if current.fields.project_id != input.project_id {
        next_number(&mut tx, actor.workspace_id, input.project_id).await?
    } else {
        current.number
    };
    let task = sqlx::query_as(
        "UPDATE tasks SET project_id = $3, number = $4, title = $5, description = $6, status = $7,
          priority = $8, tag = $9, assignee_id = $10, start_date = $11, due_date = $12, checklist = $13,
          rank = COALESCE($14, rank), cover = $15, parent_id = $16, custom_values = $17,
          description_images = $18, module_id = $19, version = version + 1, updated_at = now()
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
    .bind(resolved.parent_id)
    .bind(DbJson(resolved.custom_values))
    .bind(DbJson(resolved.description_images))
    .bind(resolved.module_id)
    .fetch_one(&mut *tx)
    .await?;
    if current.fields.project_id == input.project_id && current.module_id != resolved.module_id {
        move_descendants(&mut tx, actor.workspace_id, &current, resolved.module_id).await?;
    }
    record(&mut tx, &actor, id, &summary).await?;
    finish(tx, actor.workspace_id, task).await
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
    // Promote direct children. Their own descendants and attachments stay in place.
    sqlx::query(
        "UPDATE tasks SET parent_id=NULL, version=version+1, updated_at=now()
         WHERE workspace_id=$1 AND parent_id=$2 AND project_id=ANY($3)",
    )
    .bind(actor.workspace_id)
    .bind(id)
    .bind(&visible)
    .execute(&mut *tx)
    .await?;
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
    let comment = insert_comment(&mut tx, &actor, id, input.text.trim()).await?;
    tx.commit().await?;
    Ok(Json(comment))
}

// Both comment routes hold the workspace lock. File metadata is published in
// this same transaction, so readers never see an incomplete comment.
pub(crate) async fn insert_comment(
    conn: &mut PgConnection,
    actor: &Actor,
    id: Uuid,
    text: &str,
) -> Result<Entry> {
    let visible = visible_ids(conn, actor).await?;
    let mut comment: Entry = sqlx::query_as(
        "INSERT INTO comments (workspace_id, task_id, author_id, text)
         SELECT workspace_id, id, $3, $4 FROM tasks
         WHERE workspace_id = $1 AND id = $2 AND project_id = ANY($5) RETURNING *",
    )
    .bind(actor.workspace_id)
    .bind(id)
    .bind(actor.id)
    .bind(text)
    .bind(&visible)
    .fetch_one(&mut *conn)
    .await?;
    record(conn, actor, id, "added a comment").await?;
    comment.attachments = Some(Vec::new());
    Ok(comment)
}
