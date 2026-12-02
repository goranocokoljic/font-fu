//! Linux: Adobe makes none of Photoshop, InDesign and Illustrator for Linux,
//! so there is no layout and Settings says so (ADR 0018 "Distribution").

use crate::adobe::AdobeLayout;
use crate::paths::Env;

/// No Adobe apps on Linux.
pub(crate) fn layout(_env: &Env) -> Option<AdobeLayout> {
    None
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn linux_has_no_adobe_apps() {
        let get = |_: &str| None;
        assert_eq!(layout(&Env(&get)), None);
    }
}
