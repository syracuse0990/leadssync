use axum::{
    Json,
    http::StatusCode,
    response::{IntoResponse, Response},
};
use serde_json::json;

pub type Result<T> = std::result::Result<T, ApiError>;

#[derive(Debug)]
pub struct ApiError(pub StatusCode, pub &'static str);

impl ApiError {
    pub const UNAUTHORIZED: Self = Self(StatusCode::UNAUTHORIZED, "Please sign in.");
    pub const NOT_FOUND: Self = Self(StatusCode::NOT_FOUND, "Record not found.");
    pub const INTERNAL: Self = Self(
        StatusCode::INTERNAL_SERVER_ERROR,
        "Unable to process the request.",
    );

    pub fn invalid(reason: &'static str) -> Self {
        Self(StatusCode::UNPROCESSABLE_ENTITY, reason)
    }

    pub fn conflict(reason: &'static str) -> Self {
        Self(StatusCode::CONFLICT, reason)
    }
}

impl From<sqlx::Error> for ApiError {
    fn from(err: sqlx::Error) -> Self {
        if matches!(err, sqlx::Error::RowNotFound) {
            return Self::NOT_FOUND;
        }
        if let Some(db) = err.as_database_error() {
            if db.is_unique_violation() {
                return match db.constraint() {
                    Some("users_email_key") => Self::conflict("That email is already registered."),
                    Some("default_status_names") => Self::conflict("That status name is in use."),
                    Some("projects_workspace_id_key_key") => {
                        Self::conflict("That project key is in use.")
                    }
                    _ => Self::conflict("This record already exists."),
                };
            }
            if db.is_foreign_key_violation() {
                return Self::invalid("The selected record is unavailable.");
            }
            if db.is_check_violation() {
                return Self::invalid("One or more fields contain invalid values.");
            }
            tracing::error!(code = ?db.code(), constraint = ?db.constraint(), "PostgreSQL error");
        } else {
            tracing::error!(kind = ?std::mem::discriminant(&err), "Database operation failed");
        }
        Self::INTERNAL
    }
}

impl IntoResponse for ApiError {
    fn into_response(self) -> Response {
        (self.0, Json(json!({"error": self.1}))).into_response()
    }
}

pub fn check_text(value: &str, min: usize, max: usize, reason: &'static str) -> Result<()> {
    if value.contains('\0') || !(min..=max).contains(&value.chars().count()) {
        return Err(ApiError::invalid(reason));
    }
    Ok(())
}

pub fn check_name(name: &str) -> Result<()> {
    check_text(name.trim(), 1, 80, "Enter a name of up to 80 characters.")
}

pub fn check_color(color: &str) -> Result<()> {
    if color.len() == 7
        && color.starts_with('#')
        && color[1..].bytes().all(|b| b.is_ascii_hexdigit())
    {
        Ok(())
    } else {
        Err(ApiError::invalid("Use a color in #rrggbb format."))
    }
}
