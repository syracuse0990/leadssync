//! Project column definitions and the validation used by task writes.
//! Both operations hold the same workspace lock, including access checks.

use std::collections::{BTreeMap, HashSet};

use axum::{
    Json, Router,
    extract::{Path, State},
    http::StatusCode,
    routing::{post, put},
};
use chrono::{Datelike, NaiveDate};
use serde::{Deserialize, Serialize};
use sqlx::{FromRow, PgConnection, Postgres, Transaction};
use url::Url;
use uuid::Uuid;

use crate::{
    App,
    auth::{Actor, normalize_email},
    error::{ApiError, Result, check_name, check_text},
    limits, projects,
};

pub type Values = BTreeMap<Uuid, String>;

pub fn routes() -> Router<App> {
    Router::new()
        .route("/api/projects/{id}/columns", post(create))
        .route(
            "/api/projects/{id}/columns/{column_id}",
            put(edit).delete(remove),
        )
}

#[derive(Deserialize, Serialize, sqlx::Type)]
#[serde(rename_all = "lowercase")]
#[sqlx(type_name = "text", rename_all = "lowercase")]
enum Kind {
    Text,
    Number,
    Date,
    Dropdown,
    Checkbox,
    Link,
    Email,
}

#[derive(Deserialize, Serialize, FromRow)]
struct Definition {
    name: String,
    #[serde(rename = "type")]
    #[sqlx(rename = "type")]
    kind: Kind,
    #[serde(default)]
    options: Vec<String>,
    #[serde(default)]
    required: bool,
}

#[derive(Deserialize, Serialize, FromRow)]
pub struct Column {
    id: Uuid,
    #[serde(flatten)]
    #[sqlx(flatten)]
    definition: Definition,
}

impl Definition {
    fn validate(&mut self) -> Result<()> {
        self.name = self.name.trim().to_owned();
        check_name(&self.name)?;
        if !matches!(self.kind, Kind::Dropdown) {
            if !self.options.is_empty() {
                return Err(ApiError::invalid("Only dropdown columns accept options."));
            }
            return Ok(());
        }
        if !(1..=50).contains(&self.options.len()) {
            return Err(ApiError::invalid("Enter 1–50 dropdown options."));
        }
        let mut seen = HashSet::new();
        for option in &mut self.options {
            *option = option.trim().to_owned();
            check_text(
                option,
                1,
                80,
                "Use 1–80 characters for each dropdown option.",
            )?;
            if !seen.insert(option.to_lowercase()) {
                return Err(ApiError::invalid("Dropdown options must be unique."));
            }
        }
        Ok(())
    }

    fn check_value(&self, value: &str) -> Result<()> {
        check_text(
            value,
            1,
            2048,
            "Use at most 2,048 characters for a column value.",
        )?;
        match self.kind {
            Kind::Text => Ok(()),
            Kind::Number if value.parse::<f64>().is_ok_and(f64::is_finite) => Ok(()),
            Kind::Number => Err(ApiError::invalid("Enter a valid number.")),
            Kind::Date
                if value.len() == 10
                    && value.parse::<NaiveDate>().is_ok_and(|date| {
                        (1..=9999).contains(&date.year()) && date.to_string() == value
                    }) =>
            {
                Ok(())
            }
            Kind::Date => Err(ApiError::invalid(
                "Enter a valid date in YYYY-MM-DD format.",
            )),
            Kind::Dropdown if self.options.iter().any(|item| item == value) => Ok(()),
            Kind::Dropdown => Err(ApiError::invalid("Choose an option from this dropdown.")),
            Kind::Checkbox if matches!(value, "true" | "false") => Ok(()),
            Kind::Checkbox => Err(ApiError::invalid("Use true or false for a checkbox.")),
            Kind::Email => normalize_email(value).map(|_| ()),
            Kind::Link
                if !value.chars().any(char::is_whitespace)
                    && value.contains("://")
                    && Url::parse(value).is_ok_and(|url| {
                        matches!(url.scheme(), "http" | "https") && url.has_host()
                    }) =>
            {
                Ok(())
            }
            Kind::Link => Err(ApiError::invalid("Enter a valid http:// or https:// link.")),
        }
    }
}

pub async fn validate_values(
    conn: &mut PgConnection,
    workspace: Uuid,
    project: Uuid,
    values: &mut Values,
    previous: Option<&Values>,
) -> Result<()> {
    let columns: Vec<Column> =
        sqlx::query_as("SELECT * FROM project_columns WHERE workspace_id=$1 AND project_id=$2")
            .bind(workspace)
            .bind(project)
            .fetch_all(conn)
            .await?;
    if values.keys().any(|id| !columns.iter().any(|c| c.id == *id)) {
        return Err(ApiError::invalid("Choose columns from this project."));
    }
    values.retain(|_, value| {
        *value = value.trim().to_owned();
        !value.is_empty()
    });
    for Column { id, definition } in columns {
        if let Some(value) = values.get(&id) {
            definition.check_value(value)?;
        } else if definition.required && previous.is_none_or(|old| old.contains_key(&id)) {
            // Tasks predating a required column can still be edited until they set it.
            return Err(ApiError::invalid("Fill in all required columns."));
        }
    }
    Ok(())
}

async fn write(app: &App, actor: &Actor, project: Uuid) -> Result<Transaction<'static, Postgres>> {
    actor.require_customer()?;
    let mut tx = app.db.begin().await?;
    limits::lock_workspace(&mut tx, actor.workspace_id).await?;
    if !projects::visible_ids(&mut tx, actor)
        .await?
        .contains(&project)
    {
        return Err(ApiError::NOT_FOUND);
    }
    Ok(tx)
}

fn write_error(err: sqlx::Error) -> ApiError {
    if err.as_database_error().and_then(|e| e.constraint()) == Some("project_column_names") {
        return ApiError::conflict("This project already has a column with that name.");
    }
    err.into()
}

async fn create(
    State(app): State<App>,
    actor: Actor,
    Path(project): Path<Uuid>,
    Json(mut input): Json<Definition>,
) -> Result<Json<Column>> {
    let mut tx = write(&app, &actor, project).await?;
    input.validate()?;
    let count: i64 = sqlx::query_scalar(
        "SELECT count(*) FROM project_columns WHERE workspace_id=$1 AND project_id=$2",
    )
    .bind(actor.workspace_id)
    .bind(project)
    .fetch_one(&mut *tx)
    .await?;
    if count >= 30 {
        return Err(ApiError::conflict(
            "A project can have up to 30 custom columns.",
        ));
    }
    let column = sqlx::query_as(
        "INSERT INTO project_columns (workspace_id, project_id, name, type, options, required)
         VALUES ($1, $2, $3, $4, $5, $6) RETURNING *",
    )
    .bind(actor.workspace_id)
    .bind(project)
    .bind(input.name)
    .bind(input.kind)
    .bind(input.options)
    .bind(input.required)
    .fetch_one(&mut *tx)
    .await
    .map_err(write_error)?;
    tx.commit().await?;
    Ok(Json(column))
}

async fn edit(
    State(app): State<App>,
    actor: Actor,
    Path((project, id)): Path<(Uuid, Uuid)>,
    Json(mut input): Json<Definition>,
) -> Result<Json<Column>> {
    let mut tx = write(&app, &actor, project).await?;
    input.validate()?;
    let column: Column = sqlx::query_as(
        "UPDATE project_columns SET name=$4, type=$5, options=$6, required=$7
         WHERE workspace_id=$1 AND project_id=$2 AND id=$3 RETURNING *",
    )
    .bind(actor.workspace_id)
    .bind(project)
    .bind(id)
    .bind(input.name)
    .bind(input.kind)
    .bind(input.options)
    .bind(input.required)
    .fetch_one(&mut *tx)
    .await
    .map_err(write_error)?;
    let existing: Vec<String> = sqlx::query_scalar(
        "SELECT DISTINCT custom_values ->> $3::text FROM tasks
         WHERE workspace_id=$1 AND project_id=$2 AND custom_values ? $3",
    )
    .bind(actor.workspace_id)
    .bind(project)
    .bind(id.to_string())
    .fetch_all(&mut *tx)
    .await?;
    if existing
        .iter()
        .any(|v| column.definition.check_value(v).is_err())
    {
        return Err(ApiError::conflict(
            "Some saved values would become invalid. Update those tasks first.",
        ));
    }
    tx.commit().await?;
    Ok(Json(column))
}

async fn remove(
    State(app): State<App>,
    actor: Actor,
    Path((project, id)): Path<(Uuid, Uuid)>,
) -> Result<StatusCode> {
    let mut tx = write(&app, &actor, project).await?;
    sqlx::query(
        "DELETE FROM project_columns WHERE workspace_id=$1 AND project_id=$2 AND id=$3 RETURNING id",
    )
    .bind(actor.workspace_id)
    .bind(project)
    .bind(id)
    .fetch_one(&mut *tx)
    .await?;
    sqlx::query(
        "UPDATE tasks SET custom_values=custom_values - $3::text, version=version+1, updated_at=now()
         WHERE workspace_id=$1 AND project_id=$2 AND custom_values ? $3",
    )
    .bind(actor.workspace_id)
    .bind(project)
    .bind(id.to_string())
    .execute(&mut *tx)
    .await?;
    tx.commit().await?;
    Ok(StatusCode::NO_CONTENT)
}
