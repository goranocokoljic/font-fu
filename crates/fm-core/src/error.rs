//! The one error type of the core.
//!
//! Every fallible core function returns [`FmResult`]. An [`FmError`] carries a
//! stable [`ErrorCode`], one plain sentence for the user and, on the side, the
//! developer detail (the underlying error, a path). It converts losslessly into
//! [`fm_api::ApiError`], so errors cross the API as structured data and never
//! as a bare string.
//!
//! From E59.2 an error is built from its own code, an [`ErrorKey`], and its
//! values: [`FmError::coded`] and the helpers [`FmError::not_found`],
//! [`FmError::invalid`], [`FmError::unsupported`] and [`FmError::io`] take a
//! key, and the English sentence is made from the key and the values in one
//! place ([`ErrorKey::render`]). [`FmError::internal`] takes none: a bug has
//! one general message for the user and its detail for the log.
//!
//! Every error of a kind other than [`ErrorCode::Internal`] has a key
//! (E59.3): `every_error_a_user_can_meet_has_a_key` in `fm-api` reads the
//! source of every crate and fails on one made without.

use std::fmt;
use std::io;
use std::path::Path;

use fm_api::error_key::params_of;
use fm_api::{ApiError, ErrorCode, ErrorKey, ErrorParams};

/// The values of a key that takes none: `FmError::io(key, NO_VALUES, ..)`.
pub const NO_VALUES: [(&str, &str); 0] = [];

/// The result of every fallible core function.
pub type FmResult<T> = Result<T, FmError>;

/// A failure in the core.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct FmError {
    code: ErrorCode,
    message: String,
    detail: Option<String>,
    key: Option<ErrorKey>,
    params: ErrorParams,
}

impl FmError {
    /// An error with a code and a message and no key: a bug
    /// ([`ErrorCode::Internal`]) or an error a test makes up. Every other
    /// error is made from its key ([`FmError::coded`]).
    pub fn new(code: ErrorCode, message: impl Into<String>) -> Self {
        Self {
            code,
            message: message.into(),
            detail: None,
            key: None,
            params: ErrorParams::new(),
        }
    }

    /// The error `key` with its values: the key's kind, and its English
    /// sentence with the values filled in.
    pub fn coded<V: fmt::Display>(
        key: ErrorKey,
        params: impl IntoIterator<Item = (&'static str, V)>,
    ) -> Self {
        let params = params_of(key, params);
        Self {
            code: key.code(),
            message: key.render(&params),
            detail: None,
            key: Some(key),
            params,
        }
    }

    /// The error `key`, which takes no values.
    pub fn of(key: ErrorKey) -> Self {
        Self::coded(key, std::iter::empty::<(&str, &str)>())
    }

    /// Adds the developer detail.
    #[must_use]
    pub fn with_detail(mut self, detail: impl Into<String>) -> Self {
        self.detail = Some(detail.into());
        self
    }

    /// Something the user named does not exist: `key` is an
    /// [`ErrorCode::NotFound`] key.
    pub fn not_found<V: fmt::Display>(
        key: ErrorKey,
        params: impl IntoIterator<Item = (&'static str, V)>,
    ) -> Self {
        debug_assert_eq!(key.code(), ErrorCode::NotFound, "{key}");
        Self::coded(key, params)
    }

    /// The request is not valid: `key` is an [`ErrorCode::InvalidRequest`]
    /// key whose sentence says what to change.
    pub fn invalid<V: fmt::Display>(
        key: ErrorKey,
        params: impl IntoIterator<Item = (&'static str, V)>,
    ) -> Self {
        debug_assert_eq!(key.code(), ErrorCode::InvalidRequest, "{key}");
        Self::coded(key, params)
    }

    /// The font or the platform does not support the action: `key` is an
    /// [`ErrorCode::Unsupported`] key.
    pub fn unsupported<V: fmt::Display>(
        key: ErrorKey,
        params: impl IntoIterator<Item = (&'static str, V)>,
    ) -> Self {
        debug_assert_eq!(key.code(), ErrorCode::Unsupported, "{key}");
        Self::coded(key, params)
    }

    /// A bug. `detail` says where; the user sees a generic sentence, and
    /// there is no key: a bug has one general message.
    pub fn internal(detail: impl Into<String>) -> Self {
        Self::new(ErrorCode::Internal, "Something went wrong inside Font Fu.").with_detail(detail)
    }

    /// A file or OS call on `path` failed. `key` (an [`ErrorCode::Io`] key)
    /// and its values make the sentence for the user; the path and the OS
    /// error go into the detail. A missing file maps to
    /// [`ErrorCode::NotFound`] and a refused one to
    /// [`ErrorCode::PermissionDenied`], so a program can tell them apart;
    /// the key stays the same.
    pub fn io<V: fmt::Display>(
        key: ErrorKey,
        params: impl IntoIterator<Item = (&'static str, V)>,
        path: &Path,
        err: &io::Error,
    ) -> Self {
        debug_assert_eq!(key.code(), ErrorCode::Io, "{key}");
        let mut e = Self::coded(key, params).with_detail(format!("{}: {err}", path.display()));
        e.code = io_code(err);
        e
    }

    /// The error `key` with its values, of the kind `code` instead of the
    /// key's own: one sentence for a failure a program still tells apart
    /// (a missing folder and an unreadable one say the same thing).
    pub fn coded_as<V: fmt::Display>(
        code: ErrorCode,
        key: ErrorKey,
        params: impl IntoIterator<Item = (&'static str, V)>,
    ) -> Self {
        debug_assert_ne!(code, ErrorCode::Internal, "{key}: a bug has no key");
        let mut e = Self::coded(key, params);
        e.code = code;
        e
    }

    /// The stable code for programs.
    pub fn code(&self) -> ErrorCode {
        self.code
    }

    /// The sentence for the user.
    pub fn message(&self) -> &str {
        &self.message
    }

    /// The developer detail, if any.
    pub fn detail(&self) -> Option<&str> {
        self.detail.as_deref()
    }

    /// The error's own code, if it has one.
    pub fn key(&self) -> Option<ErrorKey> {
        self.key
    }

    /// The error's values by name.
    pub fn params(&self) -> &ErrorParams {
        &self.params
    }
}

/// The kind of a failed file or OS call.
pub(crate) fn io_code(err: &io::Error) -> ErrorCode {
    match err.kind() {
        io::ErrorKind::NotFound => ErrorCode::NotFound,
        io::ErrorKind::PermissionDenied | io::ErrorKind::ReadOnlyFilesystem => {
            ErrorCode::PermissionDenied
        }
        io::ErrorKind::Interrupted => ErrorCode::Cancelled,
        _ => ErrorCode::Io,
    }
}

impl fmt::Display for FmError {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.write_str(&self.message)?;
        if let Some(detail) = &self.detail {
            write!(f, " ({detail})")?;
        }
        Ok(())
    }
}

impl std::error::Error for FmError {}

impl From<FmError> for ApiError {
    fn from(e: FmError) -> Self {
        let mut api = Self::new(e.code, e.message);
        api.detail = e.detail;
        api.key = e.key.map(|k| k.as_str().to_owned());
        api.params = e.params;
        api
    }
}

/// A key this version does not know is dropped; the code, the message and
/// the values are kept.
impl From<ApiError> for FmError {
    fn from(e: ApiError) -> Self {
        Self {
            key: e.error_key(),
            code: e.code,
            message: e.message,
            detail: e.detail,
            params: e.params,
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn crosses_the_api_as_structured_data() {
        let e = FmError::not_found(ErrorKey::FaceNotFound, [("id", 7)]).with_detail("no row 7");
        let api: ApiError = e.into();
        let json = serde_json::to_value(&api).unwrap();
        assert_eq!(
            json,
            serde_json::json!({
                "code": "notFound",
                "message": "Face 7 was not found.",
                "detail": "no row 7",
                "key": "face.notFound",
                "params": { "id": "7" },
            })
        );
    }

    #[test]
    fn a_coded_error_crosses_the_api_with_its_key_and_values() {
        let e = FmError::not_found(ErrorKey::FolderNotFound, [("path", "D:\\Fonts")]);
        assert_eq!(e.code(), ErrorCode::NotFound);
        assert_eq!(e.message(), "The folder D:\\Fonts was not found.");
        assert_eq!(e.key(), Some(ErrorKey::FolderNotFound));
        let json = serde_json::to_value(ApiError::from(e.clone())).unwrap();
        assert_eq!(json["key"], "folder.notFound");
        assert_eq!(json["params"], serde_json::json!({ "path": "D:\\Fonts" }));
        let back = FmError::from(ApiError::from(e.clone()));
        assert_eq!(back, e);
    }

    #[test]
    fn round_trips_through_api_error_without_loss() {
        let e = FmError::new(ErrorCode::Unsupported, "Made up for a test.").with_detail("x.pfb");
        let back = FmError::from(ApiError::from(e.clone()));
        assert_eq!(back, e);
        assert_eq!(back.code(), ErrorCode::Unsupported);
        assert_eq!(back.message(), "Made up for a test.");
        assert_eq!(back.detail(), Some("x.pfb"));
        assert_eq!(back.key(), None);
    }

    #[test]
    fn coded_as_keeps_the_key_and_takes_the_other_kind() {
        let e = FmError::coded_as(
            ErrorCode::NotFound,
            ErrorKey::FolderNotFound,
            [("path", "D:\\Fonts")],
        );
        assert_eq!(e.code(), ErrorCode::NotFound);
        let e = FmError::coded_as(
            ErrorCode::PermissionDenied,
            ErrorKey::FolderNotFound,
            [("path", "D:\\Fonts")],
        );
        assert_eq!(e.code(), ErrorCode::PermissionDenied);
        assert_eq!(e.key(), Some(ErrorKey::FolderNotFound));
        assert_eq!(e.message(), "The folder D:\\Fonts was not found.");
    }

    #[test]
    fn message_is_for_people_detail_is_for_developers() {
        let e = FmError::internal("index.rs:42: row without a family");
        assert_eq!(e.message(), "Something went wrong inside Font Fu.");
        assert!(!e.message().contains("index.rs"));
        assert_eq!(e.detail(), Some("index.rs:42: row without a family"));
        assert_eq!(e.key(), None, "a bug has no key of its own");
        assert_eq!(
            e.to_string(),
            "Something went wrong inside Font Fu. (index.rs:42: row without a family)"
        );
    }

    #[test]
    fn io_errors_keep_their_kind_and_key_and_put_the_path_in_the_detail() {
        let path = Path::new("fonts").join("ünï.ttf");
        let cases = [
            (io::ErrorKind::NotFound, ErrorCode::NotFound),
            (io::ErrorKind::PermissionDenied, ErrorCode::PermissionDenied),
            (io::ErrorKind::Interrupted, ErrorCode::Cancelled),
            (io::ErrorKind::InvalidData, ErrorCode::Io),
        ];
        for (kind, code) in cases {
            let os = io::Error::new(kind, "os says no");
            let e = FmError::io(
                ErrorKey::InstallNotSaved,
                std::iter::empty::<(&str, &str)>(),
                &path,
                &os,
            );
            assert_eq!(e.code(), code, "{kind:?}");
            assert_eq!(e.key(), Some(ErrorKey::InstallNotSaved));
            assert_eq!(e.message(), "The downloaded fonts could not be saved.");
            let detail = e.detail().unwrap();
            assert!(detail.contains("ünï.ttf"), "{detail}");
            assert!(detail.contains("os says no"), "{detail}");
        }
    }

    #[test]
    fn detail_is_absent_until_added() {
        let api = ApiError::from(FmError::of(ErrorKey::FolderPairSameFolder));
        assert_eq!(api.detail, None);
        assert_eq!(api.code, ErrorCode::InvalidRequest);
    }
}
