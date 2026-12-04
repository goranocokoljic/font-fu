//! One Font Fu at a time (E62.5, ADR 0010): a second launch hands what it was
//! given to the running copy and exits; the running copy brings its main
//! window to the front.
//!
//! Tauri's `tauri-plugin-single-instance` does the handing over. It is the
//! first plugin of the app, and the app's own state is made in a plugin after
//! it (`setup_with`), so a second launch exits before it opens the index,
//! starts activation or touches the log: it never changes what the running
//! copy owns.
//!
//! Which launches show the window is `fm_core::lifecycle::launch_window`, the
//! rule of a first launch: a start at login stays in the tray, every other
//! launch shows the window. The window calls are `window_raise`'s.

use std::path::PathBuf;

use fm_core::lifecycle::{self, LaunchWindow};
use fm_platform::TraySupport;
use tauri::plugin::TauriPlugin;
use tauri::{AppHandle, Manager, Runtime};

use crate::tray::{MAIN_WINDOW, TrayState};
use crate::window_raise::{self, RaiseTarget};

/// What a second launch of the app was given.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct SecondLaunch {
    /// Its command line, the program first (as `std::env::args_os`).
    pub args: Vec<String>,
    /// Its working folder: a relative path in `args` is relative to it.
    pub cwd: PathBuf,
}

impl SecondLaunch {
    /// The arguments after the program.
    pub fn arguments(&self) -> &[String] {
        self.args.get(1..).unwrap_or_default()
    }
}

/// The single-instance plugin, calling [`on_second_launch`]. Register it
/// before every other plugin.
pub fn plugin<R: Runtime>() -> TauriPlugin<R> {
    tauri_plugin_single_instance::init(|app, args, cwd| {
        on_second_launch(
            app,
            SecondLaunch {
                args,
                cwd: PathBuf::from(cwd),
            },
        );
    })
}

/// Where every second launch reaches the running copy: brings the main
/// window to the front (restored, shown from the tray), unless the launch is
/// a start at login. A setup or a dialog that is open stays as it is: the
/// window only comes to the front.
///
/// Nothing opens a file from here yet; files given on a command line will be
/// opened from this function.
pub fn on_second_launch<R: Runtime>(app: &AppHandle<R>, launch: SecondLaunch) -> LaunchWindow {
    let support = app
        .try_state::<TrayState>()
        .map(|t| t.support())
        .unwrap_or_else(|| TraySupport::Unavailable("no tray item yet".into()));
    let window = app.get_webview_window(MAIN_WINDOW);
    let answer = answer(
        window.as_ref().map(|w| w as &dyn RaiseTarget),
        &launch,
        &support,
    );
    tracing::info!(
        args = ?launch.arguments(),
        cwd = %launch.cwd.display(),
        window = ?answer,
        "a second launch reached this copy"
    );
    answer
}

/// What a second launch does to `window`: raises it when the launch shows the
/// window, leaves it otherwise.
fn answer(
    window: Option<&dyn RaiseTarget>,
    launch: &SecondLaunch,
    support: &TraySupport,
) -> LaunchWindow {
    let answer = lifecycle::launch_window(launch.arguments(), support);
    if answer == LaunchWindow::Show
        && let Some(window) = window
    {
        window_raise::raise_window(window);
    }
    answer
}

#[cfg(test)]
mod tests {
    use super::*;
    use fm_core::lifecycle::WindowView;
    use fm_platform::AUTOSTART_ARG;
    use std::cell::RefCell;

    struct Recorder {
        view: WindowView,
        calls: RefCell<Vec<&'static str>>,
    }

    impl Recorder {
        fn new(visible: bool, minimized: bool, focused: bool) -> Self {
            Self {
                view: WindowView {
                    visible,
                    minimized,
                    focused,
                },
                calls: RefCell::new(Vec::new()),
            }
        }
        fn calls(&self) -> Vec<&'static str> {
            self.calls.borrow().clone()
        }
    }

    impl RaiseTarget for Recorder {
        fn view(&self) -> WindowView {
            self.view
        }
        fn unminimize(&self) {
            self.calls.borrow_mut().push("unminimize");
        }
        fn show(&self) {
            self.calls.borrow_mut().push("show");
        }
        fn set_focus(&self) {
            self.calls.borrow_mut().push("set_focus");
        }
        fn request_attention(&self, on: bool) {
            self.calls
                .borrow_mut()
                .push(if on { "attention" } else { "attention_off" });
        }
    }

    fn launch(args: &[&str]) -> SecondLaunch {
        SecondLaunch {
            args: std::iter::once("font-fu")
                .chain(args.iter().copied())
                .map(str::to_owned)
                .collect(),
            cwd: PathBuf::from("/home/user"),
        }
    }

    fn tray() -> TraySupport {
        TraySupport::Available
    }

    #[test]
    fn a_second_launch_shows_a_window_hidden_to_the_tray() {
        let window = Recorder::new(false, false, false);
        let answer = answer(Some(&window), &launch(&[]), &tray());
        assert_eq!(answer, LaunchWindow::Show);
        assert_eq!(window.calls(), ["show", "set_focus", "attention"]);
    }

    #[test]
    fn a_second_launch_restores_a_minimized_window() {
        let window = Recorder::new(true, true, false);
        answer(Some(&window), &launch(&[]), &tray());
        assert_eq!(window.calls(), ["unminimize", "set_focus", "attention"]);
    }

    #[test]
    fn a_second_launch_brings_a_window_behind_others_to_the_front() {
        let window = Recorder::new(true, false, false);
        answer(Some(&window), &launch(&[]), &tray());
        assert_eq!(window.calls(), ["set_focus", "attention"]);
    }

    #[test]
    fn a_window_in_front_is_left_as_it_is() {
        // A setup or a dialog open in it stays open: no call at all.
        let window = Recorder::new(true, false, true);
        assert_eq!(
            answer(Some(&window), &launch(&[]), &tray()),
            LaunchWindow::Show
        );
        assert!(window.calls().is_empty());
    }

    #[test]
    fn a_second_start_at_login_leaves_the_window_in_the_tray() {
        let window = Recorder::new(false, false, false);
        let answer = answer(Some(&window), &launch(&[AUTOSTART_ARG]), &tray());
        assert_eq!(answer, LaunchWindow::StayInTray);
        assert!(window.calls().is_empty());
    }

    #[test]
    fn a_start_by_hand_after_a_start_at_login_shows_the_window() {
        // The first copy started at login and waits in the tray, hidden.
        let window = Recorder::new(false, false, false);
        let answer = answer(Some(&window), &launch(&["--some-file.ttf"]), &tray());
        assert_eq!(answer, LaunchWindow::Show);
        assert!(window.calls().contains(&"show"));
    }

    #[test]
    fn the_arguments_are_those_after_the_program() {
        let l = launch(&["a.ttf", "b c.otf"]);
        assert_eq!(l.arguments(), ["a.ttf", "b c.otf"]);
        let empty = SecondLaunch {
            args: Vec::new(),
            cwd: PathBuf::new(),
        };
        assert!(empty.arguments().is_empty());
    }
}
