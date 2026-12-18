//! Tables use structured records. The editor draws all chrome and rows at the
//! requested size, including avatar initials, actions and pagination.
use super::{INVALID_TABLE, label_ok, short};
use crate::{Result, error::check_color};
use serde::{Deserialize, Serialize};

pub(super) const FORMAT: &str = r##"Return a single JSON object in this format:
{"name":"Directory","background":"#F5F6FB","table":{"title":"Directory","subtitle":"Manage accounts and contact details.","action":"Add member","accent":"#6156E8","columns":["Name","Role","Age","Action"],"rows":[["Mia Chen","Designer","31","View"],["Theo Reyes","Developer","28","View"]],"pagination":false}}
The editor draws the complete screen including the search field, filters, round initials beside the name, action buttons and pagination. Do not output layers, avatar columns, avatar data, icons or page controls. Supply plain text only. Use six-digit hex colors.
If columns are provided, copy every heading exactly, including spelling, in the given order. Never merge first and last names when separate columns were requested. Otherwise choose 2–6 short, distinct headings. Each row needs one string per heading, in order. Use a short verb such as View for each Action cell. Use example.com for emails. Use 5–7 rows on desktop. When pagination is requested, set pagination to true and supply 8–10 example rows. Never supply more than 10 rows. Keep title within 60 characters, subtitle within 120, action within 24, headings within 24 and cells within 48."##;

pub(super) struct Plan {
    pub explicit: bool,
    pub pagination: bool,
    pub columns: Option<Vec<String>>,
}

impl Plan {
    pub fn new(prompt: &str) -> Self {
        let lower = prompt.to_ascii_lowercase();
        let words: Vec<_> = lower
            .split(|c: char| !c.is_alphanumeric())
            .filter(|s| !s.is_empty())
            .collect();
        let mentions = |s: &str| words.contains(&s);
        let excluded = [
            "no table",
            "without a table",
            "without table",
            "table of contents",
            "table reservation",
            "book a table",
        ]
        .iter()
        .any(|expr| lower.contains(expr));
        let columns =
            if !excluded && (mentions("table") || mentions("columns") || mentions("column")) {
                named_columns(prompt, &lower)
            } else {
                None
            };
        let pagination = (mentions("pagination") || mentions("paginated") || mentions("paginate"))
            && !lower.contains("no pagination")
            && !lower.contains("without pagination");
        let explicit = !excluded
            && (columns.is_some()
                || (mentions("table")
                    && (pagination
                        || [
                            "column",
                            "columns",
                            "rows",
                            "records",
                            "list",
                            "directory",
                            "customer",
                            "customers",
                            "data",
                        ]
                        .iter()
                        .any(|w| mentions(w)))));
        Self {
            explicit,
            pagination,
            columns,
        }
    }
}

// An explicit comma-separated list is authoritative. Leave free-form language
// to the model. Never interpolate headings into the system instructions.
fn named_columns(prompt: &str, lower: &str) -> Option<Vec<String>> {
    let start = ["column names:", "columns:", "headers:"]
        .iter()
        .find_map(|key| lower.find(key).map(|pos| pos + key.len()))?;
    let list = prompt[start..].trim().split(['.', ';', '\n', '!']).next()?;
    if !list.contains(',') {
        return None;
    }
    let mut names: Vec<_> = list.split(',').map(str::trim).collect();
    let last = names.pop()?;
    let end = last.to_ascii_lowercase();
    if end.starts_with("and ") {
        names.push(last[4..].trim());
    } else if let Some(pos) = end.rfind(" and ") {
        names.extend([last[..pos].trim(), last[pos + 5..].trim()]);
    } else {
        names.push(last);
    }
    let names = names.into_iter().map(str::to_owned).collect::<Vec<_>>();
    valid_columns(&names).then_some(names)
}

#[derive(Deserialize, Serialize)]
pub(super) struct Table {
    #[serde(default)]
    pub(super) title: String,
    #[serde(default)]
    subtitle: String,
    #[serde(default)]
    action: String,
    columns: Vec<String>,
    #[serde(deserialize_with = "read_rows")]
    rows: Vec<Vec<String>>,
    #[serde(default = "default_accent")]
    accent: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pagination: Option<bool>,
}

fn default_accent() -> String {
    "#6456DF".into()
}

// Numeric ages, amounts and flags are common even when the requested schema
// says string. Allow only JSON scalars and validate the final display text.
fn read_rows<'de, D: serde::Deserializer<'de>>(
    d: D,
) -> std::result::Result<Vec<Vec<String>>, D::Error> {
    use serde_json::Value;
    let rows = Vec::<Vec<Value>>::deserialize(d)?;
    rows.into_iter()
        .map(|row| {
            row.into_iter()
                .map(|cell| match cell {
                    Value::String(text) => Ok(text),
                    Value::Number(_) | Value::Bool(_) => Ok(cell.to_string()),
                    Value::Null => Ok(String::new()),
                    _ => Err(serde::de::Error::custom("expected a table cell")),
                })
                .collect()
        })
        .collect()
}

fn valid_columns(columns: &[String]) -> bool {
    (2..=12).contains(&columns.len())
        && columns.iter().enumerate().all(|(i, c)| {
            !c.trim().is_empty()
                && short(c, 24)
                && !columns[..i]
                    .iter()
                    .any(|p| p.trim().eq_ignore_ascii_case(c.trim()))
        })
}

impl Table {
    pub fn prepare(&mut self, plan: &Plan) -> Result<()> {
        if !label_ok(&self.title)
            || !short(&self.subtitle, 120)
            || !short(&self.action, 24)
            || check_color(&self.accent).is_err()
            || !(1..=10).contains(&self.rows.len())
        {
            return Err(INVALID_TABLE);
        }
        // Some replies count the decorative avatar as an extra data column.
        // Discard it together with its cells. The renderer creates safe initials.
        if self.columns.len() >= 3
            && self.columns[0].trim().eq_ignore_ascii_case("avatar")
            && self.columns[1].to_ascii_lowercase().contains("name")
        {
            self.columns.remove(0);
            for row in &mut self.rows {
                if row.len() == self.columns.len() + 1 {
                    row.remove(0);
                }
            }
        }
        if !valid_columns(&self.columns)
            || self.rows.iter().any(|row| {
                row.len() != self.columns.len()
                    || row.iter().all(|s| s.trim().is_empty())
                    || row.iter().any(|cell| !short(cell, 48))
            })
        {
            return Err(INVALID_TABLE);
        }
        if let Some(names) = &plan.columns {
            // An action can be described as a control rather than a data cell.
            if self.columns.len() + 1 == names.len()
                && names.last().is_some_and(|n| {
                    matches!(n.to_ascii_lowercase().as_str(), "action" | "actions")
                })
                && !self
                    .columns
                    .iter()
                    .any(|n| matches!(n.to_ascii_lowercase().as_str(), "action" | "actions"))
            {
                self.columns.push("Action".into());
                for row in &mut self.rows {
                    row.push("View".into());
                }
            }
            // Keep explicitly supplied spelling when the model auto-corrects
            // a heading. Reorder values by heading when it changed the order.
            if names.len() != self.columns.len() {
                return Err(INVALID_TABLE);
            }
            let order: Vec<_> = names
                .iter()
                .map(|name| {
                    self.columns
                        .iter()
                        .position(|h| h.trim().eq_ignore_ascii_case(name))
                })
                .collect();
            // One spelling correction is unambiguous. Never silently relabel
            // unrelated fields if several headings cannot be matched.
            if order.iter().filter(|idx| idx.is_none()).count() > 1 {
                return Err(INVALID_TABLE);
            }
            let unmatched = (0..names.len()).find(|i| !order.contains(&Some(*i)));
            let indices = order
                .into_iter()
                .map(|i| i.or(unmatched))
                .collect::<Option<Vec<_>>>()
                .ok_or(INVALID_TABLE)?;
            for row in &mut self.rows {
                *row = indices.iter().map(|&i| row[i].clone()).collect();
            }
            self.columns.clone_from(names);
        }
        if plan.pagination {
            self.pagination = Some(true);
        }
        Ok(())
    }
}
