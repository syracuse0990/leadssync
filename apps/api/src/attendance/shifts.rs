use axum::{Json, extract::Path, http::StatusCode};
use chrono::{Datelike, Days, NaiveDate, NaiveTime};
use serde::{Deserialize, Serialize, Serializer};
use sqlx::{FromRow, PgConnection};
use uuid::Uuid;

use super::{Calendar, parse_date, valid_date};
use crate::error::{ApiError, Result, check_text};

const LOCKED: ApiError = ApiError(StatusCode::LOCKED, "This change includes a locked month.");
const OVERLAP: ApiError = ApiError(
    StatusCode::UNPROCESSABLE_ENTITY,
    "An overlapping shift already exists on that date.",
);

#[derive(Serialize, FromRow)]
#[serde(rename_all = "camelCase")]
pub(super) struct Entry {
    id: Uuid,
    user_id: Uuid,
    date: NaiveDate,
    #[serde(serialize_with = "hours")]
    start_time: NaiveTime,
    #[serde(serialize_with = "hours")]
    end_time: NaiveTime,
    r#type: String,
    note: String,
    run_start: NaiveDate,
    run_end: NaiveDate,
}

fn hours<S: Serializer>(time: &NaiveTime, serializer: S) -> std::result::Result<S::Ok, S::Error> {
    serializer.collect_str(&time.format("%H:%M"))
}

fn parse_time(value: &str) -> Result<NaiveTime> {
    NaiveTime::parse_from_str(value, "%H:%M")
        .ok()
        .filter(|t| t.format("%H:%M").to_string() == value)
        .ok_or(ApiError::invalid("Enter a time in HH:mm format."))
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub(super) struct Input {
    user_id: Option<Uuid>,
    date: Option<String>,
    end_date: Option<String>,
    skip_weekends: Option<bool>,
    start_time: String,
    end_time: String,
    r#type: Option<String>,
    note: String,
}

struct Shift<'a> {
    user: Uuid,
    start: NaiveTime,
    end: NaiveTime,
    kind: &'a str,
    note: &'a str,
}

impl Input {
    fn shift<'a>(&'a self, user: Uuid, default_type: &'a str) -> Result<Shift<'a>> {
        if self.user_id.is_some_and(|id| id != user) {
            return Err(ApiError::invalid("A shift cannot be reassigned."));
        }
        let start = parse_time(&self.start_time)?;
        let end = parse_time(&self.end_time)?;
        if start >= end {
            return Err(ApiError::invalid("The shift must end after it starts."));
        }
        let kind = self.r#type.as_deref().unwrap_or(default_type);
        if !matches!(kind, "office" | "remote" | "leave" | "half_day") {
            return Err(ApiError::invalid("Choose a valid shift type."));
        }
        let note = self.note.trim();
        check_text(note, 1, 255, "Enter a shift note of up to 255 characters.")?;
        Ok(Shift {
            user,
            start,
            end,
            kind,
            note,
        })
    }

    fn dates(&self, run: Option<Span>) -> Result<Span> {
        let first = match (self.date.as_deref(), run) {
            (Some(date), _) => parse_date(date)?,
            (None, Some(span)) => span.first,
            _ => return Err(ApiError::invalid("Enter a shift date.")),
        };
        let last = match self.end_date.as_deref() {
            None | Some("") => first + Days::new(run.map_or(0, |s| s.len() as u64 - 1)),
            Some(date) => parse_date(date)?,
        };
        valid_date(last)?;
        if !(0..=62).contains(&(last - first).num_days()) {
            return Err(ApiError::invalid(
                "Choose an end date from the first day through 62 days later.",
            ));
        }
        Ok(Span { first, last })
    }
}

#[derive(Clone, Copy)]
struct Span {
    first: NaiveDate,
    last: NaiveDate,
}

impl Span {
    fn len(self) -> usize {
        (self.last - self.first).num_days() as usize + 1
    }

    async fn locks(self, db: &mut PgConnection, workspace: Uuid) -> Result<Vec<NaiveDate>> {
        Ok(sqlx::query_scalar(
            "SELECT month FROM attendance_locks WHERE workspace_id=$1 AND month BETWEEN $2 AND $3",
        )
        .bind(workspace)
        .bind(self.first.with_day(1).unwrap())
        .bind(self.last)
        .fetch_all(db)
        .await?)
    }

    async fn require_unlocked(self, db: &mut PgConnection, workspace: Uuid) -> Result<()> {
        if !self.locks(db, workspace).await?.is_empty() {
            return Err(LOCKED);
        }
        Ok(())
    }
}

impl Shift<'_> {
    async fn overlaps(
        &self,
        db: &mut PgConnection,
        workspace: Uuid,
        target: Span,
        ignore: &[Uuid],
    ) -> Result<Vec<NaiveDate>> {
        Ok(sqlx::query_scalar(
            "SELECT date FROM attendance_entries
             WHERE workspace_id=$1 AND user_id=$2 AND date BETWEEN $3 AND $4
               AND start_time < $5 AND end_time > $6 AND NOT (id=ANY($7))",
        )
        .bind(workspace)
        .bind(self.user)
        .bind(target.first)
        .bind(target.last)
        .bind(self.end)
        .bind(self.start)
        .bind(ignore)
        .fetch_all(db)
        .await?)
    }

    async fn insert(
        &self,
        db: &mut PgConnection,
        scope: &Calendar,
        dates: &[NaiveDate],
    ) -> Result<()> {
        sqlx::query(
            "INSERT INTO attendance_entries
                (workspace_id, user_id, start_time, end_time, type, note, created_by, date)
             SELECT $1,$2,$3,$4,$5,$6,$7,day FROM unnest($8::date[]) AS day",
        )
        .bind(scope.workspace)
        .bind(self.user)
        .bind(self.start)
        .bind(self.end)
        .bind(self.kind)
        .bind(self.note)
        .bind(scope.actor)
        .bind(dates)
        .execute(db)
        .await?;
        Ok(())
    }
}

async fn check_target(
    db: &mut PgConnection,
    scope: &Calendar,
    user: Uuid,
    deleting: bool,
) -> Result<()> {
    if !scope.manager && user != scope.actor {
        return Err(ApiError(
            StatusCode::FORBIDDEN,
            "You can only change your own shifts.",
        ));
    }
    if !deleting {
        sqlx::query(
            "SELECT id FROM users WHERE workspace_id=$1 AND id=$2 AND role IN ('owner','member') AND NOT suspended",
        )
        .bind(scope.workspace)
        .bind(user)
        .fetch_optional(db)
        .await?
        .ok_or(ApiError::invalid("Choose an active member of this workspace."))?;
    }
    Ok(())
}

#[derive(Serialize)]
pub(super) struct Counts {
    created: usize,
    skipped: usize,
}

pub(super) async fn create(scope: Calendar, Json(input): Json<Input>) -> Result<Json<Counts>> {
    let target = input.dates(None)?;
    let shift = input.shift(input.user_id.unwrap_or(scope.actor), "office")?;
    let mut tx = scope.write().await?;
    check_target(&mut tx, &scope, shift.user, false).await?;
    let locks = target.locks(&mut tx, scope.workspace).await?;
    let locked = |date: NaiveDate| locks.contains(&date.with_day(1).unwrap());
    if locked(target.first) {
        return Err(LOCKED);
    }
    let conflicts = shift
        .overlaps(&mut tx, scope.workspace, target, &[])
        .await?;
    if target.len() == 1 && !conflicts.is_empty() {
        return Err(OVERLAP);
    }
    let dates: Vec<_> = target
        .first
        .iter_days()
        .take(target.len())
        .filter(|day| {
            !input.skip_weekends.unwrap_or(false) || day.weekday().num_days_from_monday() < 5
        })
        .filter(|day| !locked(*day) && !conflicts.contains(day))
        .collect();
    if dates.is_empty() {
        return Err(ApiError::invalid(
            "There are no available dates in this range.",
        ));
    }
    shift.insert(&mut tx, &scope, &dates).await?;
    tx.commit().await?;
    Ok(Json(Counts {
        created: dates.len(),
        skipped: target.len() - dates.len(),
    }))
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
pub(super) struct Move {
    date: String,
}

enum Change {
    Edit(Input),
    Move(NaiveDate),
    Delete,
}

pub(super) async fn edit(
    scope: Calendar,
    Path(id): Path<Uuid>,
    Json(input): Json<Input>,
) -> Result<StatusCode> {
    change(scope, id, false, Change::Edit(input)).await
}

pub(super) async fn edit_run(
    scope: Calendar,
    Path(id): Path<Uuid>,
    Json(input): Json<Input>,
) -> Result<StatusCode> {
    change(scope, id, true, Change::Edit(input)).await
}

pub(super) async fn move_run(
    scope: Calendar,
    Path(id): Path<Uuid>,
    Json(input): Json<Move>,
) -> Result<StatusCode> {
    change(scope, id, true, Change::Move(parse_date(&input.date)?)).await
}

pub(super) async fn delete(scope: Calendar, Path(id): Path<Uuid>) -> Result<StatusCode> {
    change(scope, id, false, Change::Delete).await
}

pub(super) async fn delete_run(scope: Calendar, Path(id): Path<Uuid>) -> Result<StatusCode> {
    change(scope, id, true, Change::Delete).await
}

async fn change(scope: Calendar, id: Uuid, whole: bool, change: Change) -> Result<StatusCode> {
    let mut tx = scope.write().await?;
    let entry: Entry =
        sqlx::query_as("SELECT * FROM attendance_runs WHERE workspace_id=$1 AND id=$2")
            .bind(scope.workspace)
            .bind(id)
            .fetch_one(&mut *tx)
            .await?;
    check_target(
        &mut tx,
        &scope,
        entry.user_id,
        matches!(change, Change::Delete),
    )
    .await?;
    let source = if whole {
        Span {
            first: entry.run_start,
            last: entry.run_end,
        }
    } else {
        Span {
            first: entry.date,
            last: entry.date,
        }
    };
    source.require_unlocked(&mut tx, scope.workspace).await?;
    let ids = if source.len() == 1 {
        vec![id]
    } else {
        sqlx::query_scalar(
            "SELECT id FROM attendance_entries WHERE workspace_id=$1 AND user_id=$2
               AND type=$3 AND start_time=$4 AND end_time=$5 AND date BETWEEN $6 AND $7
             ORDER BY date",
        )
        .bind(scope.workspace)
        .bind(entry.user_id)
        .bind(&entry.r#type)
        .bind(entry.start_time)
        .bind(entry.end_time)
        .bind(source.first)
        .bind(source.last)
        .fetch_all(&mut *tx)
        .await?
    };

    let (target, shift) = match &change {
        Change::Delete => {
            remove(&mut tx, scope.workspace, &ids).await?;
            tx.commit().await?;
            return Ok(StatusCode::NO_CONTENT);
        }
        Change::Move(date) => {
            // The user can drag any day in a run, not only its first day.
            let delta = *date - entry.date;
            let target = Span {
                first: valid_date(source.first + delta)?,
                last: valid_date(source.last + delta)?,
            };
            (
                target,
                Shift {
                    user: entry.user_id,
                    start: entry.start_time,
                    end: entry.end_time,
                    kind: &entry.r#type,
                    note: &entry.note,
                },
            )
        }
        Change::Edit(input) => {
            let target = input.dates(whole.then_some(source))?;
            if !whole && target.len() != 1 {
                return Err(ApiError::invalid(
                    "Select one date when editing a single shift.",
                ));
            }
            (target, input.shift(entry.user_id, &entry.r#type)?)
        }
    };
    target.require_unlocked(&mut tx, scope.workspace).await?;
    if !shift
        .overlaps(&mut tx, scope.workspace, target, &ids)
        .await?
        .is_empty()
    {
        return Err(OVERLAP);
    }

    // Keep IDs, original creators and (when dragging) each day's own note.
    // Resize by deleting only the tail or inserting just the additional days.
    let keep = target.len().min(ids.len());
    if keep < ids.len() {
        remove(&mut tx, scope.workspace, &ids[keep..]).await?;
    }
    sqlx::query(
        "UPDATE attendance_entries SET date=date+$3::integer, start_time=$4, end_time=$5,
           type=$6, note=coalesce($7,note) WHERE workspace_id=$1 AND id=ANY($2)",
    )
    .bind(scope.workspace)
    .bind(&ids[..keep])
    .bind((target.first - source.first).num_days() as i32)
    .bind(shift.start)
    .bind(shift.end)
    .bind(shift.kind)
    .bind(matches!(change, Change::Edit(_)).then_some(shift.note))
    .execute(&mut *tx)
    .await?;
    if target.len() > keep {
        let extra: Vec<_> = target
            .first
            .iter_days()
            .take(target.len())
            .skip(keep)
            .collect();
        shift.insert(&mut tx, &scope, &extra).await?;
    }
    tx.commit().await?;
    Ok(StatusCode::NO_CONTENT)
}

async fn remove(db: &mut PgConnection, workspace: Uuid, ids: &[Uuid]) -> Result<()> {
    sqlx::query("DELETE FROM attendance_entries WHERE workspace_id=$1 AND id=ANY($2)")
        .bind(workspace)
        .bind(ids)
        .execute(db)
        .await?;
    Ok(())
}
