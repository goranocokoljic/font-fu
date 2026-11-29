//! The error that crosses the API. Errors are structured data, never a bare
//! string: a stable code for programs, a message for people, a detail for
//! developers. `fm-core`'s own error type (E1.7) maps into this one.
//!
//! From E59.2 an error a user can meet also has its own code, a [`key`]
//! (`folder.notFound`), and its values by name, [`params`]; the list of keys
//! is [`crate::error_key`]. Both fields are optional: an error not yet given
//! a key, and an older caller, read `code` and `message` as before.
//!
//! [`key`]: ApiError::key
//! [`params`]: ApiError::params

use std::fmt;

use serde::{Deserialize, Serialize};

use crate::error_key::{ErrorKey, ErrorParams, params_of};

/// The result of every service method.
pub type ApiResult<T> = Result<T, ApiError>;

/// What went wrong, in a form a program can branch on.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, specta::Type)]
#[serde(rename_all = "camelCase")]
pub enum ErrorCode {
    /// The id or path does not exist.
    NotFound,
    /// The request is malformed or out of range.
    InvalidRequest,
    /// The request clashes with current state (a name already in use).
    Conflict,
    /// The action is not allowed (a license forbids export, a grant is missing).
    PermissionDenied,
    /// The font or the platform does not support it (Type 1 activation).
    Unsupported,
    /// Another job holds the resource; try again later.
    Busy,
    /// A file or OS call failed.
    Io,
    /// The user or a caller cancelled the work.
    Cancelled,
    /// A bug. The detail says where.
    Internal,
}

/// A failed request.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, specta::Type)]
#[serde(rename_all = "camelCase")]
pub struct ApiError {
    /// Stable code for programs.
    pub code: ErrorCode,
    /// One sentence for the user, in plain words.
    pub message: String,
    /// Developer detail (the underlying error, a path); not shown by default.
    #[serde(default)]
    pub detail: Option<String>,
    /// The error's own code, a stable name (`folder.notFound`; E59.2); none
    /// for a bug or an error not yet given one. `message` is its English
    /// sentence made from `params`.
    #[serde(default)]
    pub key: Option<String>,
    /// The error's values by name (`path`: `D:\Fonts`), for a window that
    /// says the sentence in another language; empty without a key.
    #[serde(default)]
    pub params: ErrorParams,
}

impl ApiError {
    /// An error with a code and a message and no key: a bug
    /// ([`ErrorCode::Internal`]) or an error a test makes up. Every other
    /// error is made from its key ([`ApiError::coded`]);
    /// `every_error_a_user_can_meet_has_a_key` reads the source and fails on
    /// one made without (E59.3).
    pub fn new(code: ErrorCode, message: impl Into<String>) -> Self {
        Self {
            code,
            message: message.into(),
            detail: None,
            key: None,
            params: ErrorParams::new(),
        }
    }

    /// The error `key`, which takes no values.
    pub fn of(key: ErrorKey) -> Self {
        Self::coded(key, std::iter::empty::<(&str, &str)>())
    }

    /// The error `key` with its values: its kind is the key's, its message
    /// the key's English sentence with the values filled in.
    pub fn coded<V: fmt::Display>(
        key: ErrorKey,
        params: impl IntoIterator<Item = (&'static str, V)>,
    ) -> Self {
        let params = params_of(key, params);
        Self {
            code: key.code(),
            message: key.render(&params),
            detail: None,
            key: Some(key.as_str().to_owned()),
            params,
        }
    }

    /// The error `key` with its values, of the kind `code` instead of the
    /// key's own: one sentence for a failure a program still tells apart.
    pub fn coded_as<V: fmt::Display>(
        code: ErrorCode,
        key: ErrorKey,
        params: impl IntoIterator<Item = (&'static str, V)>,
    ) -> Self {
        debug_assert_ne!(code, ErrorCode::Internal, "{key}: a bug has no key");
        Self {
            code,
            ..Self::coded(key, params)
        }
    }

    /// The error's own code, when it has one this version knows.
    pub fn error_key(&self) -> Option<ErrorKey> {
        self.key.as_deref().and_then(ErrorKey::parse)
    }

    /// Adds the developer detail.
    #[must_use]
    pub fn with_detail(mut self, detail: impl Into<String>) -> Self {
        self.detail = Some(detail.into());
        self
    }
}

impl fmt::Display for ApiError {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.write_str(&self.message)?;
        if let Some(detail) = &self.detail {
            write!(f, " ({detail})")?;
        }
        Ok(())
    }
}

impl std::error::Error for ApiError {}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn serializes_as_structured_data() {
        let e = ApiError::new(ErrorCode::Internal, "It broke.").with_detail("no row 7 in face");
        let json = serde_json::to_string(&e).unwrap();
        assert_eq!(
            json,
            r#"{"code":"internal","message":"It broke.","detail":"no row 7 in face","key":null,"params":{}}"#
        );
        assert_eq!(e.to_string(), "It broke. (no row 7 in face)");
    }

    #[test]
    fn a_coded_error_carries_its_key_and_values_beside_the_sentence() {
        let e = ApiError::coded(ErrorKey::FontNotCalled, [("font", "Inter Bold")]);
        assert_eq!(e.code, ErrorCode::NotFound);
        assert_eq!(
            e.message,
            "No font in the library is called \"Inter Bold\"."
        );
        assert_eq!(e.error_key(), Some(ErrorKey::FontNotCalled));
        let json = serde_json::to_value(&e).unwrap();
        assert_eq!(
            json,
            serde_json::json!({
                "code": "notFound",
                "message": "No font in the library is called \"Inter Bold\".",
                "detail": null,
                "key": "font.notCalled",
                "params": { "font": "Inter Bold" },
            })
        );
        let back: ApiError = serde_json::from_value(json).unwrap();
        assert_eq!(back, e);
    }

    #[test]
    fn an_older_caller_reads_a_coded_error_as_before() {
        /// `ApiError` as it was before E59.2.
        #[derive(Debug, PartialEq, Deserialize)]
        struct Before {
            code: ErrorCode,
            message: String,
            #[serde(default)]
            detail: Option<String>,
        }
        let e =
            ApiError::coded(ErrorKey::FolderNotFound, [("path", "D:\\Fonts")]).with_detail("os");
        let before: Before = serde_json::from_str(&serde_json::to_string(&e).unwrap()).unwrap();
        assert_eq!(
            before,
            Before {
                code: ErrorCode::NotFound,
                message: "The folder D:\\Fonts was not found.".into(),
                detail: Some("os".into()),
            }
        );
        assert_eq!(
            ApiError::new(ErrorCode::Busy, "A scan is running.").error_key(),
            None
        );
    }

    #[test]
    fn detail_is_optional_on_the_wire() {
        let e: ApiError =
            serde_json::from_str(r#"{"code":"busy","message":"A scan is running."}"#).unwrap();
        assert_eq!(e, ApiError::new(ErrorCode::Busy, "A scan is running."));
    }
}
