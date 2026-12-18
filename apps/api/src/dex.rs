//! A workflow document is loaded only on the page of its module. Clients send
//! commands, never replacement documents, to keep approvals and history intact.
mod review;
mod workflow;

use std::collections::{HashMap, HashSet};

use axum::{
    Json, Router,
    extract::{Path, State},
    routing::get,
};
use chrono::{DateTime, Utc};
use serde::{Deserialize, Serialize};
use sqlx::{FromRow, PgConnection};
use uuid::Uuid;

use crate::{
    ApiError, App, Result,
    attachments::dex::{self as files, File},
    auth::Actor,
    error::check_text,
    limits, projects,
};

use workflow::{
    Design, Document, FeedbackKind, Kind, PlanDate, Priority, Requirement, Stage, Step, Timeline,
};

pub fn routes() -> Router<App> {
    Router::new()
        .route("/api/modules/{id}/dex", get(read).post(change))
        .merge(review::routes())
}

#[derive(Deserialize)]
struct Request {
    version: i32,
    #[serde(flatten)]
    command: Command,
}

#[derive(Deserialize)]
#[serde(
    tag = "action",
    rename_all = "camelCase",
    rename_all_fields = "camelCase",
    deny_unknown_fields
)]
enum Command {
    Timeline {
        timeline: Timeline,
    },
    Stakeholder {
        id: Option<Uuid>,
        kind: Kind,
        name: String,
        contact: String,
        need: String,
    },
    RemoveStakeholder {
        id: Uuid,
    },
    Requirement {
        id: Option<Uuid>,
        stakeholder_id: Uuid,
        title: String,
        details: String,
        evidence: String,
        file_ids: Vec<Uuid>,
        needed_by: Option<PlanDate>,
        #[serde(default)]
        priority: Priority,
    },
    RemoveRequirement {
        id: Uuid,
    },
    Design {
        title: String,
        notes: String,
        flow: String,
        url: String,
        file_ids: Vec<Uuid>,
    },
    Comment {
        text: String,
    },
    Share {
        stakeholder_id: Uuid,
        duration_hours: i32,
    },
    Revoke,
    Deliver {
        step: Step,
        text: String,
    },
    Journey {
        text: String,
    },
}

#[derive(Serialize, FromRow)]
#[serde(rename_all = "camelCase")]
struct Review {
    stakeholder_id: Uuid,
    expires_at: DateTime<Utc>,
}

#[derive(Serialize)]
struct Current {
    version: i32,
    #[serde(flatten)]
    body: Document,
    review: Option<Review>,
}

#[derive(Serialize)]
struct Updated {
    state: Current,
    #[serde(skip_serializing_if = "Option::is_none")]
    token: Option<String>,
}

#[derive(FromRow)]
struct Module {
    project_id: Uuid,
    methodology: String,
    developer_id: Option<Uuid>,
    qa_id: Option<Uuid>,
    version: i32,
    body: Option<sqlx::types::Json<Document>>,
}

async fn load(conn: &mut PgConnection, actor: &Actor, module: Uuid) -> Result<Module> {
    let visible = projects::visible_ids(conn, actor).await?;
    Ok(sqlx::query_as(
        "SELECT m.project_id,m.methodology,m.developer_id,m.qa_id,
                COALESCE(d.version,0) AS version,d.body
         FROM project_modules m LEFT JOIN dex_documents d ON m.id=d.module_id
         WHERE m.workspace_id=$1 AND m.id=$2 AND m.project_id=ANY($3)",
    )
    .bind(actor.workspace_id)
    .bind(module)
    .bind(visible)
    .fetch_one(conn)
    .await?)
}

async fn current(
    conn: &mut PgConnection,
    module: Uuid,
    verified_only: bool,
    version: i32,
    body: Document,
) -> Result<Current> {
    let review = sqlx::query_as(
        "SELECT stakeholder_id,expires_at FROM active_dex_shares
        WHERE module_id=$1 AND (creator_verified OR NOT $2)",
    )
    .bind(module)
    .bind(verified_only)
    .fetch_optional(conn)
    .await?;
    Ok(Current {
        version,
        body,
        review,
    })
}

async fn read(State(app): State<App>, actor: Actor, Path(id): Path<Uuid>) -> Result<Json<Current>> {
    actor.require_customer()?;
    let mut tx = app.db.begin().await?;
    sqlx::query("SET TRANSACTION ISOLATION LEVEL REPEATABLE READ, READ ONLY")
        .execute(&mut *tx)
        .await?;
    let module = load(&mut tx, &actor, id).await?;
    let body = module.body.map(|j| j.0).unwrap_or_default();
    let response = current(&mut tx, id, app.mail.enabled, module.version, body).await?;
    tx.commit().await?;
    Ok(Json(response))
}

// Called with the workspace row locked by both private and public writers.
async fn save(
    conn: &mut PgConnection,
    workspace: Uuid,
    project: Uuid,
    module: Uuid,
    version: i32,
    body: &Document,
) -> Result<()> {
    let size = serde_json::to_vec(body)
        .map_err(|_| ApiError::INTERNAL)?
        .len();
    if size > 1_048_576 {
        return Err(ApiError::conflict(
            "This module has reached its 1 MB limit for workflow text.",
        ));
    }
    sqlx::query(
        "INSERT INTO dex_documents(workspace_id,project_id,module_id,version,body)
         VALUES ($1,$2,$3,$4,$5) ON CONFLICT (module_id) DO UPDATE
         SET version=EXCLUDED.version, body=EXCLUDED.body",
    )
    .bind(workspace)
    .bind(project)
    .bind(module)
    .bind(version + 1)
    .bind(sqlx::types::Json(body))
    .execute(conn)
    .await?;
    Ok(())
}

// Synchronize all retained references in this transaction. Only trust file
// metadata resolved by the storage service, including when reusing files.
async fn sync_files(
    conn: &mut PgConnection,
    actor: &Actor,
    module: Uuid,
    body: &Document,
    requirement: Option<Uuid>,
    new_files: &[Uuid],
) -> Result<Vec<File>> {
    if new_files.len() > 12 || new_files.iter().collect::<HashSet<_>>().len() != new_files.len() {
        return Err(ApiError::invalid("Attach up to 12 distinct files."));
    }
    let mut evidence: Vec<_> = body
        .requirements
        .iter()
        .filter(|r| Some(r.id) != requirement)
        .flat_map(|r| r.files.iter().map(|file| file.id))
        .collect();
    let mut designs: Vec<_> = body
        .designs
        .iter()
        .flat_map(|d| d.files.iter().map(|file| file.id))
        .collect();
    if requirement.is_some() {
        evidence.extend_from_slice(new_files);
    } else {
        designs.extend_from_slice(new_files);
    }
    let files = files::sync(
        conn,
        actor.workspace_id,
        module,
        actor.id,
        &evidence,
        &designs,
    )
    .await?;
    let mut files: HashMap<_, _> = files.into_iter().map(|f| (f.id, f)).collect();
    new_files
        .iter()
        .map(|id| files.remove(id).ok_or(ApiError::NOT_FOUND))
        .collect()
}

async fn change(
    State(app): State<App>,
    actor: Actor,
    Path(id): Path<Uuid>,
    Json(input): Json<Request>,
) -> Result<Json<Updated>> {
    actor.require_customer()?;
    let mut tx = app.db.begin().await?;
    limits::lock_workspace(&mut tx, actor.workspace_id).await?;
    let module = load(&mut tx, &actor, id).await?;
    if module.methodology != "dex" {
        return Err(ApiError::conflict("Enable Dex in Module settings first."));
    }
    if module.version != input.version {
        return Err(ApiError::conflict(
            "This module has changed. Refresh before saving again.",
        ));
    }
    let mut body = module.body.map(|j| j.0).unwrap_or_default();
    if matches!(
        input.command,
        Command::Stakeholder { .. }
            | Command::RemoveStakeholder { .. }
            | Command::Requirement { .. }
            | Command::RemoveRequirement { .. }
    ) {
        if !matches!(body.stage, Stage::Discovery | Stage::Review) {
            return Err(ApiError::conflict(
                "Requirements are locked after design approval.",
            ));
        }
        // Changing the scope invalidates the pending review, even if the
        // reviewer is a different stakeholder.
        body.stage = Stage::Discovery;
        review::revoke(&mut tx, id).await?;
    }
    let mut token = None;
    match input.command {
        // A change of plan does not change the scope or invalidate sign-off.
        Command::Timeline { timeline } => body.set_timeline(timeline)?,
        Command::Stakeholder {
            id,
            kind,
            name,
            contact,
            need,
        } => body.save_stakeholder(id, kind, name, contact, need)?,
        Command::RemoveStakeholder { id } => body.remove_stakeholder(id)?,
        Command::Requirement {
            id: rid,
            stakeholder_id,
            title,
            details,
            evidence,
            file_ids,
            needed_by,
            priority,
        } => {
            body.stakeholder(stakeholder_id)?;
            let title = workflow::title(&title)?;
            check_text(
                details.trim(),
                0,
                8000,
                "Use up to 8,000 characters for requirement details.",
            )?;
            check_text(
                evidence.trim(),
                0,
                8000,
                "Use up to 8,000 characters for evidence notes.",
            )?;
            let key = rid.unwrap_or_else(Uuid::new_v4);
            let files = sync_files(&mut tx, &actor, id, &body, Some(key), &file_ids).await?;
            let item = Requirement {
                id: key,
                stakeholder_id,
                title,
                details: details.trim().into(),
                evidence: evidence.trim().into(),
                files,
                needed_by,
                priority,
            };
            if rid.is_some() {
                *body
                    .requirements
                    .iter_mut()
                    .find(|r| r.id == key)
                    .ok_or(ApiError::NOT_FOUND)? = item;
            } else {
                if body.requirements.len() >= 300 {
                    return Err(ApiError::conflict(
                        "A module can have up to 300 requirements.",
                    ));
                }
                body.requirements.push(item);
            }
        }
        Command::RemoveRequirement { id: rid } => {
            let index = body
                .requirements
                .iter()
                .position(|r| r.id == rid)
                .ok_or(ApiError::NOT_FOUND)?;
            body.requirements.remove(index);
            sync_files(&mut tx, &actor, id, &body, Some(rid), &[]).await?;
        }
        Command::Design {
            title,
            flow,
            notes,
            url,
            file_ids,
        } => {
            if !matches!(
                body.stage,
                Stage::Discovery | Stage::Review | Stage::Development | Stage::Qa
            ) {
                return Err(ApiError::conflict("The UI design is locked for release."));
            }
            if body.requirements.is_empty() {
                return Err(ApiError::conflict(
                    "Add a requirement before documenting the design.",
                ));
            }
            if body.designs.len() >= 100 {
                return Err(ApiError::conflict(
                    "A module can have up to 100 design revisions.",
                ));
            }
            let title = workflow::title(&title)?;
            check_text(
                flow.trim(),
                1,
                8000,
                "Enter the process flow in up to 8,000 characters.",
            )?;
            check_text(
                notes.trim(),
                0,
                8000,
                "Use up to 8,000 characters for design notes.",
            )?;
            let url = workflow::design_url(&url)?;
            if notes.trim().is_empty() && url.is_empty() && file_ids.is_empty() {
                return Err(ApiError::invalid("Include design notes, a link or files."));
            }
            let files = sync_files(&mut tx, &actor, id, &body, None, &file_ids).await?;
            body.designs.push(Design {
                id: Uuid::new_v4(),
                version: body.designs.len() + 1,
                title,
                notes: notes.trim().into(),
                flow: flow.trim().into(),
                url,
                files,
                feedback: vec![],
            });
            body.stage = Stage::Review;
            review::revoke(&mut tx, id).await?;
        }
        Command::Comment { text } => {
            body.designs
                .last_mut()
                .ok_or_else(|| ApiError::conflict("Add a UI design first."))?
                .comment(actor.name.clone(), text, FeedbackKind::Comment, None)?;
        }
        Command::Share {
            stakeholder_id,
            duration_hours,
        } => {
            actor.require_verified()?;
            if body.stage != Stage::Review {
                return Err(ApiError::conflict("Publish a design for review first."));
            }
            body.stakeholder(stakeholder_id)?;
            let latest = body.designs.last().ok_or(ApiError::INTERNAL)?;
            token = Some(
                review::share(&mut tx, &actor, id, latest, stakeholder_id, duration_hours).await?,
            );
        }
        Command::Revoke => review::revoke(&mut tx, id).await?,
        Command::Deliver { step, text } => {
            body.deliver(&actor, step, text, module.developer_id, module.qa_id)?
        }
        Command::Journey { text } => body.journey(text)?,
    }
    save(
        &mut tx,
        actor.workspace_id,
        module.project_id,
        id,
        module.version,
        &body,
    )
    .await?;
    let state = current(&mut tx, id, app.mail.enabled, module.version + 1, body).await?;
    tx.commit().await?;
    Ok(Json(Updated { state, token }))
}
