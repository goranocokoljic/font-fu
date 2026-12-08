//! E62.5 (ADR 0010): one Font Fu at a time, on the OS itself.
//!
//! Each test starts real app processes: this test binary again, with
//! `FM_SI_ROLE=app`, running a Tauri app on the OS runtime with the
//! single-instance plugin first and the shell's own `on_second_launch` as its
//! callback, a main window, and after them a probe plugin that stands for
//! the app's state plugin (it writes `setup-<pid>`). The lock is made from a
//! scratch identifier through `fm_platform::single_instance::lock_identifier`,
//! so a Font Fu the developer runs is never reached.
//!
//! - A second launch exits with success, never reaches the plugins after the
//!   single-instance one, and the first copy shows (from the tray) or
//!   restores (from the Dock or the taskbar) its window and brings it to the
//!   front; its arguments and working folder reach `on_second_launch`. On
//!   macOS this is the start from a terminal: the Dock keeps one copy itself.
//! - A restart (`AppHandle::restart`, what "install now" does after the
//!   installer) starts a new copy that runs: the old one let go of the lock
//!   before it started it. A quit ("install when I quit" never restarts) lets
//!   the next launch run.
//! - The MCP stdio shim (`fm-app --mcp-stdio`) and the `fm` command are not
//!   launches of the app: they never reach the running copy.
//!
//! Linux: the lock is a name on the session bus; without one (CI under
//! `xvfb-run`), the test runs itself under `dbus-run-session`. X11 without a
//! window manager (CI) gives no focus: there the window must be shown and
//! restored; the focus is asserted on Windows and macOS. AppKit needs the main
//! thread, so the file has its own `main` (`harness = false`).
#![allow(clippy::expect_used, clippy::unwrap_used, clippy::panic)] // a test binary

use std::io::{BufRead as _, BufReader, Write as _};
use std::path::{Path, PathBuf};
use std::process::{Child, Command, ExitCode, Stdio};
use std::time::{Duration, Instant};

use fm_app_lib::single_instance::{SecondLaunch, on_second_launch};
use fm_app_lib::tray::MAIN_WINDOW;
use fm_platform::mcp_shim::SHIM_ARG;
use tauri::{Manager, WebviewUrl, WebviewWindowBuilder};

const ROLE: &str = "FM_SI_ROLE";
const DIR: &str = "FM_SI_DIR";
const ID: &str = "FM_SI_ID";
/// How the first copy's window starts: `hidden` (in the tray), `minimized`, `shown`.
const START: &str = "FM_SI_START";
/// What the copy does once it runs: `stay` (until `stop`), `restart`, `quit`.
const MODE: &str = "FM_SI_MODE";
const IN_BUS: &str = "FM_SI_IN_BUS";

const WAIT: Duration = Duration::from_secs(60);
/// How long the first copy waits for its window to come to the front.
const SETTLE: Duration = Duration::from_secs(5);
/// How long a launch that is not one is watched for.
const QUIET: Duration = Duration::from_secs(3);

/// The tests of this binary, by name.
const TESTS: [(&str, fn()); 6] = [
    (
        "a_second_launch_shows_the_window_hidden_in_the_tray",
        second_launch_shows_a_hidden_window,
    ),
    (
        "a_second_launch_restores_a_minimized_window",
        second_launch_restores_a_minimized_window,
    ),
    (
        "a_restart_starts_a_new_copy_that_runs",
        restart_starts_a_copy_that_runs,
    ),
    (
        "a_quit_lets_the_next_launch_run",
        quit_lets_the_next_launch_run,
    ),
    (
        "the_shim_and_the_fm_command_are_not_launches",
        shim_and_cli_are_not_launches,
    ),
    (
        "the_app_registers_the_plugin_first_and_starts_after_it",
        run_registers_the_plugin_first,
    ),
];

fn main() -> ExitCode {
    if std::env::var_os(ROLE).is_some_and(|r| r == "app") {
        return app_child();
    }
    let args: Vec<String> = std::env::args().skip(1).collect();
    let has = |flag: &str| args.iter().any(|a| a == flag);
    if has("--list") {
        if !has("--ignored") {
            for (name, _) in TESTS {
                println!("{name}: test");
            }
        }
        return ExitCode::SUCCESS;
    }
    let filters: Vec<&String> = args.iter().filter(|a| !a.starts_with('-')).collect();
    let selected: Vec<(&str, fn())> = TESTS
        .into_iter()
        .filter(|(name, _)| {
            filters.is_empty()
                || filters.iter().any(|f| {
                    if has("--exact") {
                        *f == name
                    } else {
                        name.contains(f.as_str())
                    }
                })
        })
        .collect();
    if selected.is_empty() || has("--ignored") {
        println!("running 0 tests");
        return ExitCode::SUCCESS;
    }
    if let Some(code) = under_a_session_bus() {
        return code;
    }
    println!("running {} test(s)", selected.len());
    let mut passed = true;
    for (name, test) in selected {
        let ok = std::panic::catch_unwind(test).is_ok();
        println!("test {name} ... {}", if ok { "ok" } else { "FAILED" });
        passed &= ok;
    }
    if passed {
        ExitCode::SUCCESS
    } else {
        ExitCode::FAILURE
    }
}

/// Linux without a session bus: runs this test binary again under
/// `dbus-run-session` and returns its exit code. `None` elsewhere.
fn under_a_session_bus() -> Option<ExitCode> {
    if !cfg!(target_os = "linux")
        || std::env::var_os("DBUS_SESSION_BUS_ADDRESS").is_some()
        || std::env::var_os(IN_BUS).is_some()
    {
        return None;
    }
    let status = Command::new("dbus-run-session")
        .arg("--")
        .arg(std::env::current_exe().expect("test binary"))
        .args(std::env::args_os().skip(1))
        .env(IN_BUS, "1")
        .status()
        .expect("dbus-run-session (the dbus package) runs the test with a session bus");
    Some(if status.success() {
        ExitCode::SUCCESS
    } else {
        ExitCode::FAILURE
    })
}

// ---------------------------------------------------------------- the app

fn env(name: &str) -> String {
    std::env::var(name).unwrap_or_default()
}

/// An app copy: the single-instance plugin, then the probe plugin, then a
/// main window. Writes `ready-<n>` (n: the how-many-th copy that ran in the
/// folder) with its process id once it runs.
fn app_child() -> ExitCode {
    let dir = PathBuf::from(env(DIR));
    let start = env(START);
    let mode = env(MODE);
    let mut context = tauri::test::mock_context(tauri::test::noop_assets());
    context.config_mut().identifier = fm_platform::single_instance::lock_identifier(&env(ID));
    let report = dir.clone();
    let probe = dir.clone();
    let app = tauri::Builder::default()
        .plugin(tauri_plugin_single_instance::init(move |app, args, cwd| {
            let launch = SecondLaunch {
                args,
                cwd: PathBuf::from(cwd),
            };
            let answer = on_second_launch(app, launch.clone());
            let app = app.clone();
            let report = report.clone();
            std::thread::spawn(move || report_window(&app, &report, &launch, answer));
        }))
        .plugin(
            tauri::plugin::Builder::<tauri::Wry>::new("probe")
                .setup(move |_, _| {
                    std::fs::write(probe.join(format!("setup-{}", std::process::id())), "")?;
                    Ok(())
                })
                .build(),
        )
        .setup(move |app| {
            let window = WebviewWindowBuilder::new(app, MAIN_WINDOW, WebviewUrl::default())
                .title("single instance test")
                .visible(start != "hidden")
                .build()?;
            if start == "minimized" {
                window.minimize()?;
            }
            let n = (1..)
                .find(|n| !dir.join(format!("ready-{n}")).exists())
                .unwrap_or(1);
            std::fs::write(
                dir.join(format!("ready-{n}")),
                std::process::id().to_string(),
            )?;
            let handle = app.handle().clone();
            std::thread::spawn(move || after_start(&handle, &dir, &mode, n));
            Ok(())
        })
        .build(context)
        .expect("the test app builds");
    app.run(|_, _| {});
    ExitCode::SUCCESS
}

/// What a copy does once it runs, by `mode`.
fn after_start(app: &tauri::AppHandle, dir: &Path, mode: &str, n: u32) {
    std::thread::sleep(Duration::from_millis(300));
    match (mode, n) {
        // The first copy restarts, as "install now" does; the new one quits.
        ("restart", 1) => app.restart(),
        ("restart" | "quit", _) => app.exit(0),
        _ => {
            let deadline = Instant::now() + WAIT * 2;
            while !dir.join("stop").exists() && Instant::now() < deadline {
                std::thread::sleep(Duration::from_millis(100));
            }
            app.exit(0);
        }
    }
}

/// Waits for the main window to be shown, restored and focused (at most
/// [`SETTLE`]), then writes what it is in `second-<pid>`.
fn report_window(
    app: &tauri::AppHandle,
    dir: &Path,
    launch: &SecondLaunch,
    answer: fm_core::lifecycle::LaunchWindow,
) {
    let window = app.get_webview_window(MAIN_WINDOW).expect("main window");
    let deadline = Instant::now() + SETTLE;
    let view = loop {
        let visible = window.is_visible().unwrap_or(false);
        let minimized = window.is_minimized().unwrap_or(true);
        let focused = window.is_focused().unwrap_or(false);
        if (visible && !minimized && focused) || Instant::now() > deadline {
            break (visible, minimized, focused);
        }
        std::thread::sleep(Duration::from_millis(50));
    };
    let text = format!(
        "answer={answer:?}\nvisible={}\nminimized={}\nfocused={}\ncwd={}\nargs={}\n",
        view.0,
        view.1,
        view.2,
        launch.cwd.display(),
        launch.arguments().join("\u{1f}"),
    );
    std::fs::write(dir.join(format!("second-{}", std::process::id())), text).expect("report");
}

// ------------------------------------------------------------- the parent

/// A scratch folder and identifier, removed at the end.
struct Scratch {
    dir: PathBuf,
    id: String,
    children: Vec<Child>,
}

impl Scratch {
    fn new(label: &str) -> Self {
        let pid = std::process::id();
        let dir = std::env::temp_dir().join(format!("fm-single-instance-{label}-{pid}"));
        let _ = std::fs::remove_dir_all(&dir);
        std::fs::create_dir_all(dir.join("cwd")).expect("scratch");
        Self {
            dir,
            // D-Bus name elements may not start with a digit.
            id: format!("app.fontfu.test.si{label}p{pid}"),
            children: Vec::new(),
        }
    }

    fn command(&self, start: &str, mode: &str) -> Command {
        let mut cmd = Command::new(std::env::current_exe().expect("test binary"));
        cmd.env(ROLE, "app")
            .env(DIR, &self.dir)
            .env(ID, &self.id)
            .env(START, start)
            .env(MODE, mode)
            .stdin(Stdio::null());
        cmd
    }

    /// Starts the first copy and waits until it runs.
    fn first(&mut self, start: &str, mode: &str) -> u32 {
        let child = self.command(start, mode).spawn().expect("first copy");
        let pid = child.id();
        self.children.push(child);
        let ready = wait_for(&self.dir.join("ready-1"), "the first copy to run");
        assert_eq!(
            ready,
            pid.to_string(),
            "the first copy is the one that runs"
        );
        pid
    }

    fn first_is_running(&mut self) -> bool {
        matches!(self.children[0].try_wait(), Ok(None))
    }

    fn file(&self, name: &str) -> PathBuf {
        self.dir.join(name)
    }
}

impl Drop for Scratch {
    fn drop(&mut self) {
        let _ = std::fs::write(self.dir.join("stop"), "");
        for child in &mut self.children {
            let deadline = Instant::now() + Duration::from_secs(10);
            while matches!(child.try_wait(), Ok(None)) && Instant::now() < deadline {
                std::thread::sleep(Duration::from_millis(50));
            }
            let _ = child.kill();
            let _ = child.wait();
        }
        let _ = std::fs::remove_dir_all(&self.dir);
    }
}

/// Waits for `path` and returns its text.
fn wait_for(path: &Path, what: &str) -> String {
    let deadline = Instant::now() + WAIT;
    loop {
        if let Ok(text) = std::fs::read_to_string(path)
            && !text.is_empty()
        {
            return text;
        }
        assert!(Instant::now() < deadline, "timed out waiting for {what}");
        std::thread::sleep(Duration::from_millis(50));
    }
}

fn wait_exit(child: &mut Child, what: &str) -> std::process::ExitStatus {
    let deadline = Instant::now() + WAIT;
    loop {
        if let Some(status) = child.try_wait().expect("wait") {
            return status;
        }
        if Instant::now() > deadline {
            let _ = child.kill();
            panic!("{what} did not exit");
        }
        std::thread::sleep(Duration::from_millis(50));
    }
}

/// The report of the first copy as `key=value` lines.
fn report(scratch: &Scratch, first: u32) -> std::collections::HashMap<String, String> {
    wait_for(
        &scratch.file(&format!("second-{first}")),
        "the first copy's report",
    )
    .lines()
    .filter_map(|l| l.split_once('='))
    .map(|(k, v)| (k.to_owned(), v.to_owned()))
    .collect()
}

/// Starts a second copy from `cwd` with `args`: it must exit with success
/// before any plugin after the single-instance one ran in it.
fn second_launch(scratch: &mut Scratch, args: &[&str]) {
    let mut second = scratch
        .command("shown", "stay")
        .args(args)
        .current_dir(scratch.file("cwd"))
        .spawn()
        .expect("second copy");
    let pid = second.id();
    let status = wait_exit(&mut second, "the second launch");
    assert!(
        status.success(),
        "the second launch exits with success: {status}"
    );
    assert!(
        !scratch.file(&format!("setup-{pid}")).exists(),
        "the second launch never made the app's state"
    );
    assert!(
        !scratch.file("ready-2").exists(),
        "the second launch never ran as a copy of its own"
    );
    assert!(
        scratch.first_is_running(),
        "the first copy runs on: one process"
    );
}

fn assert_in_front(report: &std::collections::HashMap<String, String>) {
    println!("single-instance report: {report:?}");
    assert_eq!(report["answer"], "Show");
    assert_eq!(report["visible"], "true", "the window is shown");
    assert_eq!(report["minimized"], "false", "the window is restored");
    // X11 without a window manager (CI) and Wayland give the focus at their
    // own choice; the window asks for attention there (ADR 0010).
    if cfg!(any(windows, target_os = "macos")) {
        assert_eq!(report["focused"], "true", "the window is in front");
    }
}

fn second_launch_shows_a_hidden_window() {
    let mut scratch = Scratch::new("hidden");
    let first = scratch.first("hidden", "stay");
    second_launch(&mut scratch, &["--fm-test", "a b.ttf"]);
    let report = report(&scratch, first);
    assert_in_front(&report);
    assert_eq!(
        report["args"], "--fm-test\u{1f}a b.ttf",
        "the arguments reach the running copy"
    );
    let cwd = PathBuf::from(&report["cwd"]);
    assert_eq!(
        cwd.file_name().and_then(|n| n.to_str()),
        Some("cwd"),
        "the working folder reaches the running copy: {}",
        cwd.display()
    );
}

fn second_launch_restores_a_minimized_window() {
    let mut scratch = Scratch::new("minimized");
    let first = scratch.first("minimized", "stay");
    second_launch(&mut scratch, &[]);
    assert_in_front(&report(&scratch, first));
}

fn restart_starts_a_copy_that_runs() {
    let mut scratch = Scratch::new("restart");
    let first = scratch.first("shown", "restart");
    let new = wait_for(&scratch.file("ready-2"), "the restarted copy to run");
    assert_ne!(new, first.to_string(), "a new copy runs after the restart");
    let status = wait_exit(&mut scratch.children[0], "the old copy");
    assert!(status.success(), "the old copy exits: {status}");
}

fn quit_lets_the_next_launch_run() {
    let mut scratch = Scratch::new("quit");
    scratch.first("shown", "quit");
    let status = wait_exit(&mut scratch.children[0], "the copy that quit");
    assert!(status.success(), "the copy quits: {status}");
    let next = scratch.command("shown", "quit").spawn().expect("next copy");
    scratch.children.push(next);
    wait_for(&scratch.file("ready-2"), "the next launch to run");
}

fn shim_and_cli_are_not_launches() {
    let mut scratch = Scratch::new("shim");
    let first = scratch.first("hidden", "stay");
    let home = scratch.file("home");
    std::fs::create_dir_all(home.join("data")).expect("home");

    // The shim: no app endpoint in its home, so it answers its error.
    let mut shim = Command::new(env!("CARGO_BIN_EXE_fm-app"))
        .arg(SHIM_ARG)
        .env("FM_HOME", &home)
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .stderr(Stdio::null())
        .spawn()
        .expect("shim");
    let mut stdin = shim.stdin.take().expect("stdin");
    writeln!(
        stdin,
        r#"{{"jsonrpc":"2.0","id":1,"method":"initialize","params":{{"protocolVersion":"2025-06-18","capabilities":{{}},"clientInfo":{{"name":"test","version":"1"}}}}}}"#
    )
    .expect("write");
    drop(stdin);
    let mut line = String::new();
    BufReader::new(shim.stdout.take().expect("stdout"))
        .read_line(&mut line)
        .expect("read");
    assert!(line.contains("jsonrpc"), "the shim answers: {line}");
    wait_exit(&mut shim, "the shim");

    // The `fm` command, built beside the app by the workspace.
    let fm = Path::new(env!("CARGO_BIN_EXE_fm-app"))
        .with_file_name(format!("fm{}", std::env::consts::EXE_SUFFIX));
    if fm.exists() {
        let out = Command::new(&fm)
            .arg("--version")
            .env("FM_HOME", &home)
            .output()
            .expect("fm");
        assert!(out.status.success(), "fm --version works");
    } else {
        println!("fm is not built beside fm-app: its manifest check stands for it");
    }

    std::thread::sleep(QUIET);
    assert!(
        !scratch.file(&format!("second-{first}")).exists(),
        "neither reached the running copy"
    );
    assert!(
        !scratch.file("ready-2").exists(),
        "neither started a window"
    );
    assert!(scratch.first_is_running());

    // Neither can: the CLI and the MCP server link no Tauri, and the app's
    // executable runs the shim before it builds the app (main.rs).
    let root = Path::new(env!("CARGO_MANIFEST_DIR"))
        .ancestors()
        .nth(3)
        .expect("root");
    for manifest in ["crates/fm-cli/Cargo.toml", "crates/fm-mcp/Cargo.toml"] {
        let text = std::fs::read_to_string(root.join(manifest)).expect("manifest");
        assert!(!text.contains("tauri"), "{manifest} links no Tauri");
    }
    let main = std::fs::read_to_string(Path::new(env!("CARGO_MANIFEST_DIR")).join("src/main.rs"))
        .expect("main.rs");
    let shim_at = main.find("is_shim_launch").expect("the shim check");
    let run_at = main.find("fm_app_lib::run()").expect("the app start");
    assert!(shim_at < run_at, "the shim returns before the app is built");
}

/// The real app's `run()` cannot be launched here (it has no scratch home and
/// would reach the developer's Font Fu), so its order is checked in its
/// source: the single-instance plugin is the first plugin; the start-up (the
/// index, activation) is made only by the state plugin `setup_with` adds
/// after it; the plugin hands every second launch to `on_second_launch`.
/// Criterion 1 and "a second launch never opens the index" fail here when
/// `run()` drops the plugin, moves it, or starts before the app is built.
fn run_registers_the_plugin_first() {
    let src = Path::new(env!("CARGO_MANIFEST_DIR")).join("src");
    let lib = std::fs::read_to_string(src.join("lib.rs"))
        .expect("lib.rs")
        .replace("\r\n", "\n");
    let body_at = lib.find("pub fn run()").expect("run()");
    let body_end = body_at + lib[body_at..].find("\n}\n").expect("the end of run()");
    let run = &lib[body_at..body_end];
    let at = |needle: &str| {
        run.find(needle)
            .unwrap_or_else(|| panic!("run() has `{needle}`"))
    };

    let plugin = at(".plugin(single_instance::plugin())");
    let plugins: Vec<usize> = run.match_indices(".plugin(").map(|(i, _)| i).collect();
    assert_eq!(
        plugins.first(),
        Some(&plugin),
        "the single-instance plugin is the first plugin in run()"
    );
    let state = at("setup_with(builder");
    let start = at("start()");
    let build = at("builder.build(");
    assert!(
        plugin < state,
        "the state plugin comes after the single-instance plugin"
    );
    assert!(
        state < start && start < build,
        "start() runs only in the state plugin"
    );
    assert_eq!(
        run.matches("start()").count(),
        1,
        "run() starts in one place"
    );
    assert_eq!(
        lib.matches("startup::init_checking(").count(),
        1,
        "only start() opens the app's start-up"
    );
    let start_fn = lib.find("fn start()").expect("fn start()");
    assert!(
        lib[start_fn..].contains("startup::init_checking("),
        "the start-up is opened in start()"
    );

    let shell = std::fs::read_to_string(src.join("single_instance.rs"))
        .expect("single_instance.rs")
        .replace("\r\n", "\n");
    let plugin_fn = shell.find("pub fn plugin").expect("plugin()");
    let plugin_end = plugin_fn
        + shell[plugin_fn..]
            .find("\n}\n")
            .expect("the end of plugin()");
    assert!(
        shell[plugin_fn..plugin_end].contains("on_second_launch("),
        "the plugin hands every second launch to on_second_launch"
    );
}
