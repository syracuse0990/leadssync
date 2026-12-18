//! A Dex design revision is immutable. Feedback, including final approval,
//! belongs to that revision; publishing a new one starts another review.
use chrono::{DateTime, Datelike, NaiveDate, Utc};
use serde::{Deserialize, Serialize};
use url::Url;
use uuid::Uuid;

use crate::{
    attachments::dex::File,
    auth::Actor,
    error::{ApiError, Result, check_text},
};

#[derive(Serialize, Deserialize, Default, PartialEq, Eq, Clone, Copy)]
#[serde(rename_all = "camelCase")]
pub(super) enum Stage {
    #[default]
    Discovery,
    Review,
    Development,
    Qa,
    Staging,
    Production,
    Journey,
    Complete,
}

#[derive(Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
pub(super) enum Kind {
    Stakeholder,
    Department,
    Person,
}

#[derive(Deserialize, Serialize)]
pub(super) struct Stakeholder {
    id: Uuid,
    kind: Kind,
    pub name: String,
    contact: String,
    need: String,
}

// Dates are calendar days, independent of the viewer's time zone. Chrono's
// parser also accepts e.g. "2027-1-2", so check the canonical form explicitly.
#[derive(Deserialize, Serialize, Clone, Copy, PartialEq, PartialOrd)]
#[serde(try_from = "String")]
pub(super) struct PlanDate(NaiveDate);

impl TryFrom<String> for PlanDate {
    type Error = &'static str;

    fn try_from(value: String) -> std::result::Result<Self, Self::Error> {
        value
            .parse::<NaiveDate>()
            .ok()
            .filter(|day| (1..=9999).contains(&day.year()) && day.to_string() == value)
            .map(Self)
            .ok_or("Enter a valid date in YYYY-MM-DD format.")
    }
}

#[derive(Deserialize, Serialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub(super) struct Timeline {
    #[serde(skip_serializing_if = "Option::is_none")]
    start_date: Option<PlanDate>,
    #[serde(skip_serializing_if = "Option::is_none")]
    design_date: Option<PlanDate>,
    #[serde(skip_serializing_if = "Option::is_none")]
    qa_date: Option<PlanDate>,
    #[serde(skip_serializing_if = "Option::is_none")]
    target_date: Option<PlanDate>,
}

#[derive(Deserialize, Serialize, Default)]
#[serde(rename_all = "camelCase")]
pub(super) enum Priority {
    High,
    #[default]
    Normal,
    Low,
}

#[derive(Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
pub(super) struct Requirement {
    pub id: Uuid,
    pub stakeholder_id: Uuid,
    pub title: String,
    pub details: String,
    pub evidence: String,
    pub files: Vec<File>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub needed_by: Option<PlanDate>,
    #[serde(default)]
    pub priority: Priority,
}

#[derive(Serialize, Deserialize, Clone, Copy, PartialEq)]
#[serde(rename_all = "camelCase")]
pub(super) enum FeedbackKind {
    Comment,
    Changes,
    Approve,
}

#[derive(Deserialize, Serialize)]
pub(super) struct Feedback {
    author: String,
    text: String,
    kind: FeedbackKind,
    at: DateTime<Utc>,
    pub internal: bool,
    // Keep the intended reviewer on the audit trail even after link revocation.
    #[serde(skip_serializing_if = "Option::is_none")]
    reviewer: Option<String>,
}

#[derive(Deserialize, Serialize)]
pub(super) struct Design {
    pub id: Uuid,
    pub version: usize,
    pub title: String,
    pub notes: String,
    pub flow: String,
    pub url: String,
    pub files: Vec<File>,
    pub feedback: Vec<Feedback>,
}

impl Design {
    // A replacement link may be sent to a different stakeholder. Only the
    // author name the person entered should follow a comment to that link.
    pub fn for_public_review(mut self) -> Self {
        self.feedback.retain_mut(|entry| {
            entry.reviewer = None;
            !entry.internal
        });
        self
    }

    pub fn changes_requested(&self) -> bool {
        self.feedback
            .iter()
            .any(|f| f.kind == FeedbackKind::Changes)
    }

    pub fn comment(
        &mut self,
        author: String,
        text: String,
        kind: FeedbackKind,
        reviewer: Option<String>,
    ) -> Result<()> {
        if kind != FeedbackKind::Comment && self.changes_requested() {
            return Err(ApiError::conflict(
                "Changes requested. A new revision must be reviewed.",
            ));
        }
        if self.feedback.len() >= 200
            || (kind == FeedbackKind::Comment && self.feedback.len() >= 199)
        {
            return Err(ApiError::conflict(
                "This design revision has reached its comment limit.",
            ));
        }
        check_text(
            author.trim(),
            1,
            120,
            "Enter a name of up to 120 characters.",
        )?;
        check_text(
            text.trim(),
            usize::from(kind != FeedbackKind::Approve),
            2000,
            "Enter a comment of up to 2,000 characters.",
        )?;
        self.feedback.push(Feedback {
            author: author.trim().into(),
            text: text.trim().into(),
            at: Utc::now(),
            kind,
            internal: reviewer.is_none(),
            reviewer,
        });
        Ok(())
    }
}

#[derive(Deserialize, Serialize, Clone, Copy, PartialEq)]
#[serde(rename_all = "camelCase")]
pub(super) enum Step {
    Submit,
    Return,
    Pass,
    Stage,
    Release,
    Finish,
}

#[derive(Deserialize, Serialize)]
struct LogEntry {
    action: Step,
    author: String,
    text: String,
    at: DateTime<Utc>,
    #[serde(rename = "designId")]
    design_id: Uuid,
}

#[derive(Deserialize, Serialize, Default)]
pub(super) struct Document {
    pub stage: Stage,
    #[serde(skip_serializing_if = "Option::is_none")]
    timeline: Option<Timeline>,
    stakeholders: Vec<Stakeholder>,
    pub requirements: Vec<Requirement>,
    pub designs: Vec<Design>,
    history: Vec<LogEntry>,
    journey: String,
}

pub(super) fn title(value: &str) -> Result<String> {
    check_text(
        value.trim(),
        1,
        160,
        "Enter a title of up to 160 characters.",
    )?;
    Ok(value.trim().into())
}

pub(super) fn design_url(value: &str) -> Result<String> {
    const REASON: &str = "Use an http or https design link without credentials.";
    let value = value.trim();
    if !value.is_empty() {
        check_text(value, 1, 2048, "Use a link of up to 2,048 characters.")?;
        let url = Url::parse(value).map_err(|_| ApiError::invalid(REASON))?;
        if !matches!(url.scheme(), "https" | "http")
            || url.host().is_none()
            || !url.username().is_empty()
            || url.password().is_some()
        {
            return Err(ApiError::invalid(REASON));
        }
    }
    Ok(value.into())
}

impl Document {
    pub fn set_timeline(&mut self, timeline: Timeline) -> Result<()> {
        if matches!(self.stage, Stage::Journey | Stage::Complete) {
            return Err(ApiError::conflict(
                "The expected timeline is locked after the production release.",
            ));
        }
        let dates = [
            timeline.start_date,
            timeline.design_date,
            timeline.qa_date,
            timeline.target_date,
        ];
        if !dates.into_iter().flatten().is_sorted() {
            return Err(ApiError::invalid(
                "Dates must follow the order of start, UI approval, QA and production.",
            ));
        }
        self.timeline = dates.iter().any(Option::is_some).then_some(timeline);
        Ok(())
    }

    pub fn stakeholder(&self, id: Uuid) -> Result<&Stakeholder> {
        self.stakeholders
            .iter()
            .find(|s| s.id == id)
            .ok_or_else(|| ApiError::invalid("Choose a stakeholder in this module."))
    }

    pub fn save_stakeholder(
        &mut self,
        id: Option<Uuid>,
        kind: Kind,
        name: String,
        contact: String,
        need: String,
    ) -> Result<()> {
        check_text(
            name.trim(),
            1,
            120,
            "Enter a stakeholder name of up to 120 characters.",
        )?;
        check_text(
            contact.trim(),
            0,
            250,
            "Use up to 250 characters for contact details.",
        )?;
        check_text(
            need.trim(),
            0,
            2000,
            "Use up to 2,000 characters for the stakeholder's needs.",
        )?;
        let entry = Stakeholder {
            id: id.unwrap_or_else(Uuid::new_v4),
            kind,
            name: name.trim().into(),
            contact: contact.trim().into(),
            need: need.trim().into(),
        };
        if let Some(id) = id {
            *self
                .stakeholders
                .iter_mut()
                .find(|s| s.id == id)
                .ok_or(ApiError::NOT_FOUND)? = entry;
        } else {
            if self.stakeholders.len() >= 100 {
                return Err(ApiError::conflict(
                    "A module can have up to 100 stakeholders.",
                ));
            }
            self.stakeholders.push(entry);
        }
        Ok(())
    }

    pub fn remove_stakeholder(&mut self, id: Uuid) -> Result<()> {
        self.stakeholder(id)?;
        if self.requirements.iter().any(|r| r.stakeholder_id == id) {
            return Err(ApiError::conflict(
                "Reassign this stakeholder's requirements first.",
            ));
        }
        self.stakeholders.retain(|s| s.id != id);
        Ok(())
    }

    pub fn deliver(
        &mut self,
        actor: &Actor,
        step: Step,
        text: String,
        developer: Option<Uuid>,
        qa: Option<Uuid>,
    ) -> Result<()> {
        let (next, assigned) = match (self.stage, step) {
            (Stage::Development, Step::Submit) => (Stage::Qa, developer),
            (Stage::Qa, Step::Pass) => (Stage::Staging, qa),
            // Production means the build is on staging and awaits release.
            (Stage::Qa | Stage::Staging | Stage::Production, Step::Return) => {
                (Stage::Development, qa)
            }
            (Stage::Staging, Step::Stage) => (Stage::Production, None),
            (Stage::Production, Step::Release) => (Stage::Journey, None),
            (Stage::Journey, Step::Finish) if !self.journey.trim().is_empty() => {
                (Stage::Complete, None)
            }
            (Stage::Journey, Step::Finish) => {
                return Err(ApiError::conflict("Document the user journey first."));
            }
            _ => {
                return Err(ApiError::conflict(
                    "That action is unavailable at the current stage.",
                ));
            }
        };
        if assigned.is_some_and(|id| id != actor.id) && actor.require_owner().is_err() {
            return Err(ApiError(
                axum::http::StatusCode::FORBIDDEN,
                "Only the assigned team member or Account Holder can perform this step.",
            ));
        }
        if step == Step::Return && text.trim().is_empty() {
            return Err(ApiError::invalid("Describe what needs to be fixed."));
        }
        check_text(
            text.trim(),
            0,
            4000,
            "Use up to 4,000 characters for delivery notes.",
        )?;
        let design = self.designs.last().ok_or(ApiError::INTERNAL)?;
        self.history.push(LogEntry {
            action: step,
            author: actor.name.clone(),
            text: text.trim().into(),
            at: Utc::now(),
            design_id: design.id,
        });
        self.stage = next;
        Ok(())
    }

    pub fn journey(&mut self, text: String) -> Result<()> {
        if !matches!(self.stage, Stage::Journey | Stage::Complete) {
            return Err(ApiError::conflict(
                "Release to production before documenting the user journey.",
            ));
        }
        check_text(
            text.trim(),
            1,
            30_000,
            "Enter a user journey of up to 30,000 characters.",
        )?;
        self.journey = text.trim().into();
        Ok(())
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn plan_dates_are_strict_calendar_days() {
        for day in ["0001-01-01", "2028-02-29", "9999-12-31"] {
            let date: PlanDate = serde_json::from_value(json!(day)).unwrap();
            assert_eq!(serde_json::to_value(date).unwrap(), day);
        }
        for day in [
            "0000-01-01",
            "+10000-01-01",
            "-0001-01-01",
            "2027-2-01",
            "2027-02-29",
            "2027-01-31T00:00:00Z",
            "2028-03-01 ",
            "",
        ] {
            assert!(
                serde_json::from_value::<PlanDate>(json!(day)).is_err(),
                "{day}"
            );
        }
    }

    #[test]
    fn existing_documents_have_no_schedule_and_normal_priority() {
        let old = json!({
            "stage": "discovery", "designs": [], "history": [], "journey": "",
            "stakeholders": [], "requirements": [{
                "id": Uuid::new_v4(), "stakeholderId": Uuid::new_v4(), "title": "Portal",
                "details": "", "evidence": "", "files": []
            }]
        });
        let document: Document = serde_json::from_value(old).unwrap();
        let current = serde_json::to_value(document).unwrap();
        assert!(current.get("timeline").is_none());
        assert!(current["requirements"][0].get("neededBy").is_none());
        assert_eq!(current["requirements"][0]["priority"], "normal");
    }
}
