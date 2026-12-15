//! Proof that Font Fu sends nothing it does not say it sends (E36.2).
//!
//! - Every server address in the app's code is in `allowed-hosts.txt`, next to
//!   this file, and every host it lists as reachable is named in `PRIVACY.md`.
//! - With `"telemetry": true` in the config file, no report leaves: the free
//!   app hands in no `TelemetrySink` (ADR 0005, ADR 0007), and the key is kept
//!   as it is on disk.

#![allow(clippy::unwrap_used, clippy::expect_used, clippy::panic)]

use std::collections::BTreeSet;
use std::fs;
use std::path::{Path, PathBuf};
use std::time::{SystemTime, UNIX_EPOCH};

use fm_core::{Config, Telemetry};

/// The root of the repository.
fn repo_root() -> PathBuf {
    Path::new(env!("CARGO_MANIFEST_DIR"))
        .join("../..")
        .canonicalize()
        .expect("repository root")
}

/// The folders that hold the app's code and its data, from the root.
const SCANNED: [&str; 4] = ["crates", "apps/desktop", "plugins", "data"];

/// Folders that hold no shipped code: build output (the browser demo's too, E64.5),
/// packages, tests, and the help pages built from `docs/user` into
/// `apps/desktop/public/help`.
const SKIPPED_DIRS: [&str; 13] = [
    "target",
    "node_modules",
    "dist",
    "dist-demo",
    "gen",
    "tests",
    "test",
    "e2e",
    "e2e-demo",
    "fixtures",
    "test-results",
    "playwright-report",
    "public",
];

/// The file types that are code or data the app reads.
const EXTENSIONS: [&str; 12] = [
    "rs", "ts", "tsx", "js", "mjs", "cjs", "vue", "json", "toml", "html", "xml", "jsx",
];

/// Whether `path` is a test or a test double, not shipped code.
fn is_test_file(path: &Path) -> bool {
    let name = path.file_name().and_then(|n| n.to_str()).unwrap_or("");
    let stem = name.split('.').next().unwrap_or("");
    name.contains(".test.")
        || name.contains(".spec.")
        || stem == "tests"
        || stem == "test_support"
        || stem.starts_with("mock")
        || name == "package-lock.json"
}

/// The files to scan, below `dir`.
fn walk(dir: &Path, out: &mut Vec<PathBuf>) {
    let Ok(entries) = fs::read_dir(dir) else {
        return;
    };
    for entry in entries.flatten() {
        let path = entry.path();
        let name = entry.file_name();
        let name = name.to_string_lossy();
        if path.is_dir() {
            if !name.starts_with('.') && !SKIPPED_DIRS.contains(&name.as_ref()) {
                walk(&path, out);
            }
        } else if path
            .extension()
            .and_then(|e| e.to_str())
            .is_some_and(|e| EXTENSIONS.contains(&e))
            && !is_test_file(&path)
        {
            out.push(path);
        }
    }
}

/// The text of a source file without its inline Rust test modules.
fn shipped_text(path: &Path) -> Option<String> {
    let text = fs::read_to_string(path).ok()?;
    if path.extension().is_some_and(|e| e == "rs") {
        return Some(without_test_modules(&text));
    }
    Some(text)
}

/// `text` without each `#[cfg(test)] mod <name> { … }` block. Every other
/// `#[cfg(test)]` item (a `const`, a `use`, a `mod tests;` line) stays, so the
/// shipped code after it is scanned too. The block ends at its matching brace;
/// an unbalanced brace in a literal at worst scans more test code, never less
/// shipped code than the block's own end.
fn without_test_modules(text: &str) -> String {
    const ATTR: &str = "#[cfg(test)]";
    let mut out = String::with_capacity(text.len());
    let mut rest = text;
    while let Some(at) = rest.find(ATTR) {
        out.push_str(&rest[..at]);
        let after = &rest[at + ATTR.len()..];
        match test_module_len(after) {
            Some(len) => rest = &after[len..],
            None => {
                out.push_str(ATTR);
                rest = after;
            }
        }
    }
    out.push_str(rest);
    out
}

/// The length of `mod <name> { … }` at the start of `text` (after
/// whitespace), through its closing brace; `None` when `text` does not start
/// with an inline module.
fn test_module_len(text: &str) -> Option<usize> {
    let body = text.trim_start();
    let name = body.strip_prefix("mod ")?.trim_start();
    let ident = name
        .find(|c: char| !(c.is_ascii_alphanumeric() || c == '_'))
        .unwrap_or(name.len());
    if ident == 0 {
        return None;
    }
    let open = name[ident..].trim_start();
    if !open.starts_with('{') {
        return None;
    }
    let start = text.len() - open.len();
    let mut depth = 0usize;
    for (i, c) in text[start..].char_indices() {
        match c {
            '{' => depth += 1,
            '}' => {
                depth = depth.saturating_sub(1);
                if depth == 0 {
                    return Some(start + i + 1);
                }
            }
            _ => {}
        }
    }
    Some(text.len())
}

/// Every shipped source file with its text.
fn sources() -> Vec<(String, String)> {
    let root = repo_root();
    let mut files = Vec::new();
    for dir in SCANNED {
        walk(&root.join(dir), &mut files);
    }
    assert!(files.len() > 100, "the scan found too few files");
    files
        .into_iter()
        .filter_map(|path| {
            let text = shipped_text(&path)?;
            let shown = path
                .strip_prefix(&root)
                .unwrap_or(&path)
                .to_string_lossy()
                .replace('\\', "/");
            Some((shown, text))
        })
        .collect()
}

/// The hosts of the web addresses in `text`: `http://`, `https://`, `ws://`,
/// `wss://`, and a quoted scheme-relative `//host`. An address whose host is
/// built at run time (`http://{addr}`) or is an IPv6 literal has no host
/// here; those are the loopback endpoints and their tests.
fn hosts(text: &str) -> Vec<String> {
    let mut found = Vec::new();
    for scheme in [
        "http://", "https://", "ws://", "wss://", "\"//", "'//", "`//",
    ] {
        let mut rest = text;
        while let Some(at) = rest.find(scheme) {
            rest = &rest[at + scheme.len()..];
            let host: String = rest
                .chars()
                .take_while(|c| c.is_ascii_alphanumeric() || matches!(c, '.' | '-' | '_'))
                .collect();
            let host = host.trim_end_matches('.').to_ascii_lowercase();
            // A name without a dot is no server on the internet (`https://x`
            // in a doc comment, `https://www[.]` in a pattern); `localhost` is.
            if host.contains('.') || host == "localhost" {
                found.push(host);
            }
        }
    }
    found
}

/// The allowed list: (reachable hosts, all patterns).
fn allowed() -> (Vec<String>, Vec<String>) {
    let text =
        fs::read_to_string(Path::new(env!("CARGO_MANIFEST_DIR")).join("tests/allowed-hosts.txt"))
            .expect("allowed-hosts.txt");
    let mut network = Vec::new();
    let mut all = Vec::new();
    let mut in_network = false;
    for line in text.lines().map(str::trim) {
        if line.is_empty() || line.starts_with('#') {
            continue;
        }
        if line.starts_with('[') {
            in_network = line == "[network]";
            continue;
        }
        if in_network {
            network.push(line.to_owned());
        }
        all.push(line.to_owned());
    }
    (network, all)
}

fn matches(pattern: &str, host: &str) -> bool {
    match pattern.strip_prefix("*.") {
        Some(suffix) => host.ends_with(&format!(".{suffix}")),
        None => host == pattern,
    }
}

#[test]
fn every_server_address_in_the_code_is_on_the_allowed_list() {
    let (_, allowed) = allowed();
    let mut unknown = BTreeSet::new();
    let mut seen = BTreeSet::new();
    for (file, text) in sources() {
        for host in hosts(&text) {
            seen.insert(host.clone());
            if !allowed.iter().any(|p| matches(p, &host)) {
                unknown.insert(format!("{host} ({file})"));
            }
        }
    }
    // The scan reaches the code that connects: the updater and both catalogs.
    for host in ["github.com", "fonts.google.com", "api.fontshare.com"] {
        assert!(seen.contains(host), "the scan did not find {host}");
    }
    assert!(
        unknown.is_empty(),
        "server addresses that are not in crates/fm-core/tests/allowed-hosts.txt: \
         add them there and to PRIVACY.md (with the owner's word), or remove them:\n{}",
        unknown.into_iter().collect::<Vec<_>>().join("\n")
    );
}

#[test]
fn the_privacy_policy_names_every_reachable_host() {
    let (network, _) = allowed();
    assert!(!network.is_empty());
    let policy = fs::read_to_string(repo_root().join("PRIVACY.md")).expect("PRIVACY.md");
    let missing: Vec<_> = network
        .iter()
        .filter(|host| !policy.contains(host.as_str()))
        .collect();
    assert!(missing.is_empty(), "PRIVACY.md does not name {missing:?}");
}

#[test]
fn the_host_scan_finds_an_address_and_skips_built_ones() {
    assert_eq!(
        hosts(
            "a \"https://Evil.Example.net/x\" b http://{addr} https://[::1]:80              https://a.b. https://www[.]x http://localhost:1"
        ),
        vec!["localhost", "evil.example.net", "a.b"]
    );
    assert_eq!(
        hosts("x = \"//cdn.a.example/f\"; wss://b.example/s // https and //c.d in a comment"),
        vec!["b.example", "cdn.a.example"]
    );
    assert!(matches("*.localhost", "ipc.localhost"));
    assert!(!matches("*.localhost", "localhost.evil.com"));
    assert!(!matches("github.com", "github.com.evil.com"));
}

#[test]
fn only_inline_test_modules_are_left_out_of_the_scan() {
    let text = "#[cfg(test)]
const STYLE: u8 = 1;
fn shipped() { \"https://kept.example\" }
                #[cfg(test)]
mod tests;
fn more() { \"https://kept2.example\" }
                #[cfg(test)]
mod tests {
    fn t() { let _ = \"https://gone.example\"; }
}
                fn after() { \"https://kept3.example\" }
";
    let shipped = without_test_modules(text);
    assert_eq!(
        hosts(&shipped),
        vec!["kept.example", "kept2.example", "kept3.example"]
    );
    assert!(shipped.contains("const STYLE"));
    assert!(!shipped.contains("gone.example"));
}

#[test]
fn the_app_hands_in_no_telemetry_sink() {
    let mut sinks = Vec::new();
    for (file, text) in sources() {
        if file == "crates/fm-core/src/telemetry.rs" {
            continue;
        }
        for needle in ["Telemetry::new(", "TelemetrySink for", "TelemetrySink>"] {
            if text.contains(needle) {
                sinks.push(format!("{file}: {needle}"));
            }
        }
        // Nothing reads the config file's switch to send (ADR 0007).
        if file != "crates/fm-core/src/config.rs" && text.contains(".telemetry") {
            sinks.push(format!("{file}: reads .telemetry"));
        }
    }
    assert!(
        sinks.is_empty(),
        "a telemetry sender needs a new story and the owner's word (ADR 0007):\n{}",
        sinks.join("\n")
    );
}

#[test]
fn telemetry_true_in_the_config_file_sends_nothing_and_is_kept() {
    let nanos = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_nanos())
        .unwrap_or(0);
    let dir = std::env::temp_dir().join(format!("fm-privacy-{}-{nanos}", std::process::id()));
    fs::create_dir_all(&dir).expect("temp dir");
    let path = dir.join("config.json");
    let on_disk = r#"{"telemetry": true, "usageStatistics": true, "crashReports": true}"#;
    fs::write(&path, on_disk).expect("write");

    // The key stays readable, and reading never rewrites the file.
    let config = Config::load_or_create(&path).expect("loaded");
    assert!(config.telemetry);
    assert_eq!(fs::read_to_string(&path).expect("read"), on_disk);

    // A save keeps it as it is.
    config.save(&path).expect("saved");
    let saved: serde_json::Value =
        serde_json::from_str(&fs::read_to_string(&path).expect("read")).expect("json");
    assert_eq!(saved["telemetry"], true);

    // The app's telemetry has no sink, so no report can leave, whatever the
    // file says.
    let telemetry = Telemetry::default();
    assert!(!telemetry.usage("scan.finished"));
    assert!(!telemetry.crash(fm_core::CrashReport {
        message: "boom".into(),
        location: None,
    }));
    assert!(!telemetry.install_crash_hook());

    let _ = fs::remove_dir_all(&dir);
}
