fn main() -> std::io::Result<()> {
    tauri_build::build();
    embed_catalogs()?;
    embed_licenses()?;

    // tauri-build embeds the Common Controls v6 manifest in the app binary
    // only. Without it a Windows test binary that links Tauri aborts at load
    // with STATUS_ENTRYPOINT_NOT_FOUND, so the integration tests get it too.
    let target_os = std::env::var("CARGO_CFG_TARGET_OS").unwrap_or_default();
    let target_env = std::env::var("CARGO_CFG_TARGET_ENV").unwrap_or_default();
    if target_os == "windows" && target_env == "msvc" {
        let dir = std::env::var("CARGO_MANIFEST_DIR").unwrap_or_default();
        let manifest = std::path::Path::new(&dir).join("tests/windows-test.manifest");
        println!("cargo:rerun-if-changed={}", manifest.display());
        println!("cargo:rustc-link-arg-tests=/MANIFEST:EMBED");
        println!(
            "cargo:rustc-link-arg-tests=/MANIFESTINPUT:{}",
            manifest.display()
        );
    }
    Ok(())
}

/// Writes `$OUT_DIR/licenses.json`: the list of the libraries shipped in the
/// app that `scripts/licenses/licenses.mjs` made before this build
/// (`gen/licenses/licenses.json`, E62.7), or `[]` when it made none.
fn embed_licenses() -> std::io::Result<()> {
    let dir = std::env::var("CARGO_MANIFEST_DIR").unwrap_or_default();
    let gen_dir = std::path::Path::new(&dir).join("gen/licenses");
    // Watched as a folder, so the list appearing later is seen too.
    std::fs::create_dir_all(&gen_dir)?;
    println!("cargo:rerun-if-changed={}", gen_dir.display());
    let list = match std::fs::read_to_string(gen_dir.join("licenses.json")) {
        Ok(text) => text,
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => "[]".to_owned(),
        Err(e) => return Err(e),
    };
    let target =
        std::path::Path::new(&std::env::var("OUT_DIR").unwrap_or_default()).join("licenses.json");
    std::fs::write(target, list)
}

/// Writes `$OUT_DIR/catalogs.rs`: every `<tag>.json` of `src/locales` as a
/// `(tag, include_str!(...))` pair, sorted by tag, for `shell_text` (E59.1,
/// ADR 0030). A catalog added later needs no change in Rust.
fn embed_catalogs() -> std::io::Result<()> {
    use std::fmt::Write as _;
    let dir = std::env::var("CARGO_MANIFEST_DIR").unwrap_or_default();
    let locales = std::path::Path::new(&dir).join("../src/locales");
    println!("cargo:rerun-if-changed={}", locales.display());
    let mut catalogs = Vec::new();
    for entry in std::fs::read_dir(&locales)? {
        let path = entry?.path();
        if path.extension().is_none_or(|e| e != "json") {
            continue;
        }
        let tag = path
            .file_stem()
            .and_then(|s| s.to_str())
            .unwrap_or_default()
            .to_owned();
        let valid = !tag.is_empty()
            && tag
                .bytes()
                .all(|b| b.is_ascii_lowercase() || b.is_ascii_digit() || b == b'-');
        if !valid {
            println!(
                "cargo:warning=skipped a catalog whose name is not a lower-case tag: {}",
                path.display()
            );
            continue;
        }
        catalogs.push((tag, path));
    }
    catalogs.sort();
    let mut out = String::from("&[\n");
    for (tag, path) in &catalogs {
        let _ = writeln!(
            out,
            "    ({tag:?}, include_str!({:?})),",
            path.display().to_string()
        );
    }
    out.push(']');
    let target =
        std::path::Path::new(&std::env::var("OUT_DIR").unwrap_or_default()).join("catalogs.rs");
    std::fs::write(target, out)
}
