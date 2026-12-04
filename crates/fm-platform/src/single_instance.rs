//! One Font Fu per user (E62.5, ADR 0010): the name the single-instance lock
//! of the desktop shell is made from.
//!
//! Tauri's `tauri-plugin-single-instance` makes its lock from the app's
//! identifier:
//!
//! | OS | Lock | Scope |
//! |----|------|-------|
//! | Windows | a named mutex and a message window | the logon session: one per user |
//! | macOS | the socket `/tmp/<identifier>_si.sock` | the whole computer: shared by every user |
//! | Linux | the name `<identifier>.SingleInstance` on the session bus | the session bus: one per user |
//!
//! On macOS the identifier the lock is made from gets the user's id, so two
//! users on one computer each run their own copy, and one user's launch never
//! reaches another user's app.

use crate::paths::Os;

/// The identifier the single-instance lock of the app `identifier` is made
/// from, for the user running this process.
pub fn lock_identifier(identifier: &str) -> String {
    lock_identifier_for(Os::current(), identifier, user_id())
}

/// [`lock_identifier`] on `os` for the user `uid` (`None`: not known).
/// Windows and Linux keep the identifier, their lock is already per user;
/// macOS adds `.u<uid>`. Without a uid the identifier is kept.
pub fn lock_identifier_for(os: Os, identifier: &str, uid: Option<u32>) -> String {
    match (os, uid) {
        (Os::MacOs, Some(uid)) => format!("{identifier}.u{uid}"),
        _ => identifier.to_owned(),
    }
}

/// The id of the user running this process: the owner of the home folder.
#[cfg(unix)]
fn user_id() -> Option<u32> {
    use std::os::unix::fs::MetadataExt;
    let home = std::env::home_dir()?;
    std::fs::metadata(home).ok().map(|m| m.uid())
}

#[cfg(not(unix))]
fn user_id() -> Option<u32> {
    None
}

#[cfg(test)]
mod tests {
    use super::*;

    const ID: &str = "org.fontmanager.app";

    #[test]
    fn macos_locks_per_user() {
        assert_eq!(
            lock_identifier_for(Os::MacOs, ID, Some(501)),
            "org.fontmanager.app.u501"
        );
        assert_ne!(
            lock_identifier_for(Os::MacOs, ID, Some(501)),
            lock_identifier_for(Os::MacOs, ID, Some(502))
        );
    }

    #[test]
    fn windows_and_linux_keep_the_identifier() {
        assert_eq!(lock_identifier_for(Os::Windows, ID, Some(1)), ID);
        assert_eq!(lock_identifier_for(Os::Linux, ID, Some(1000)), ID);
        assert_eq!(lock_identifier_for(Os::MacOs, ID, None), ID);
    }

    #[test]
    fn this_process_gets_a_lock_name() {
        let id = lock_identifier(ID);
        assert!(id.starts_with(ID));
        if cfg!(target_os = "macos") {
            assert_ne!(id, ID, "macOS: the lock has the user's id");
        } else {
            assert_eq!(id, ID);
        }
    }
}
