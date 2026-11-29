//! The test that keeps every error coded (E59.3): it reads the source of
//! every crate, not a list kept by hand.

use std::path::{Path, PathBuf};

/// `source` with its comments, its string and char literals and its test
/// code (`#[cfg(test)]` items) blanked out; newlines stay, so a byte keeps
/// its line.
fn code_only(source: &str) -> String {
    let b = source.as_bytes();
    let mut out = b.to_vec();
    let blank = |out: &mut Vec<u8>, from: usize, to: usize| {
        for c in &mut out[from..to.min(b.len())] {
            if *c != b'\n' {
                *c = b' ';
            }
        }
    };
    let mut i = 0;
    while i < b.len() {
        match b[i] {
            b'/' if b.get(i + 1) == Some(&b'/') => {
                let end = source[i..].find('\n').map_or(b.len(), |n| i + n);
                blank(&mut out, i, end);
                i = end;
            }
            b'/' if b.get(i + 1) == Some(&b'*') => {
                let end = source[i + 2..].find("*/").map_or(b.len(), |n| i + n + 4);
                blank(&mut out, i, end);
                i = end;
            }
            b'r' if matches!(b.get(i + 1), Some(b'"' | b'#'))
                && (i == 0 || !(b[i - 1].is_ascii_alphanumeric() || b[i - 1] == b'_')) =>
            {
                let hashes = b[i + 1..].iter().take_while(|&&c| c == b'#').count();
                if b.get(i + 1 + hashes) != Some(&b'"') {
                    i += 1;
                    continue;
                }
                let close = format!("\"{}", "#".repeat(hashes));
                let body = i + 2 + hashes;
                let end = source[body..]
                    .find(&close)
                    .map_or(b.len(), |n| body + n + close.len());
                blank(&mut out, i + 1, end);
                i = end;
            }
            b'"' => {
                let mut j = i + 1;
                while j < b.len() && b[j] != b'"' {
                    j += if b[j] == b'\\' { 2 } else { 1 };
                }
                blank(&mut out, i + 1, j);
                i = j + 1;
            }
            // A char literal: '{', '\'', '\u{7b}'. A lifetime has no
            // closing quote and is left alone.
            b'\'' if b.get(i + 1) == Some(&b'\\') => {
                let end = source[i + 2..].find('\'').map_or(b.len(), |n| i + n + 3);
                blank(&mut out, i + 1, end - 1);
                i = end;
            }
            b'\'' => {
                let len = source[i + 1..].chars().next().map_or(0, char::len_utf8);
                if len > 0 && b.get(i + 1 + len) == Some(&b'\'') {
                    blank(&mut out, i + 1, i + 1 + len);
                    i += len + 2;
                } else {
                    i += 1;
                }
            }
            _ => i += 1,
        }
    }
    // Blanking replaced whole UTF-8 sequences by spaces, byte for byte.
    let mut code = String::from_utf8_lossy(&out).into_owned();
    // Test code: the item after `#[cfg(test)]`, up to its `;` or its
    // matching `}`.
    while let Some(at) = code.find("#[cfg(test)]") {
        let bytes = code.as_bytes();
        let mut j = at;
        let mut depth = 0usize;
        while j < bytes.len() {
            match bytes[j] {
                b';' if depth == 0 => break,
                b'{' => depth += 1,
                b'}' => {
                    depth = depth.saturating_sub(1);
                    if depth == 0 {
                        break;
                    }
                }
                _ => {}
            }
            j += 1;
        }
        let end = (j + 1).min(bytes.len());
        let blanked: String = code[at..end]
            .chars()
            .map(|c| if c == '\n' { '\n' } else { ' ' })
            .collect();
        code.replace_range(at..end, &blanked);
    }
    code
}

/// The places in `source` that make an error of a kind other than
/// `Internal` without a key: `FmError::new(` or `ApiError::new(` whose
/// first argument is not `ErrorCode::Internal`, and an `ApiError { .. }`
/// made by hand. As `line: text`.
fn uncoded_errors(source: &str) -> Vec<String> {
    let code = code_only(source);
    let line_of = |at: usize| code[..at].matches('\n').count() + 1;
    let text_of = |at: usize| {
        source
            .lines()
            .nth(line_of(at) - 1)
            .unwrap_or("")
            .trim()
            .to_owned()
    };
    let mut found = Vec::new();
    for call in ["FmError::new(", "ApiError::new("] {
        for (at, _) in code.match_indices(call) {
            let first: String = code[at + call.len()..]
                .split([',', ')'])
                .next()
                .unwrap_or("")
                .split_whitespace()
                .collect();
            if first
                .trim_start_matches("fm_api::")
                .trim_start_matches("crate::")
                != "ErrorCode::Internal"
            {
                found.push((at, format!("{}: {}", line_of(at), text_of(at))));
            }
        }
    }
    for (at, _) in code.match_indices("ApiError {") {
        let before = code[..at].rsplit('\n').next().unwrap_or("");
        let is_type = ["struct ", "impl", "for ", "->", "enum "]
            .iter()
            .any(|w| before.contains(w));
        if !is_type {
            found.push((at, format!("{}: {}", line_of(at), text_of(at))));
        }
    }
    found.sort();
    found.into_iter().map(|(_, place)| place).collect()
}

/// Every `.rs` file of the production code under `dir`, without the test
/// files.
fn production_files(dir: &Path, out: &mut Vec<PathBuf>) {
    let Ok(entries) = std::fs::read_dir(dir) else {
        return;
    };
    for entry in entries.flatten() {
        let path = entry.path();
        let name = entry.file_name();
        let name = name.to_string_lossy();
        if path.is_dir() {
            if !matches!(
                name.as_ref(),
                "target" | "node_modules" | "tests" | "benches" | "examples" | "fixtures"
            ) {
                production_files(&path, out);
            }
        } else if name.ends_with(".rs") && name != "tests.rs" {
            out.push(path);
        }
    }
}

#[test]
fn every_error_a_user_can_meet_has_a_key() {
    let root = Path::new(env!("CARGO_MANIFEST_DIR")).join("../..");
    let mut files = Vec::new();
    for dir in ["crates", "apps/desktop/src-tauri/src", "plugins"] {
        production_files(&root.join(dir), &mut files);
    }
    assert!(
        files.len() > 100,
        "the walk finds the crates: {} files",
        files.len()
    );
    let mut found = Vec::new();
    for file in &files {
        let source = std::fs::read_to_string(file).unwrap();
        let shown = file
            .strip_prefix(&root)
            .unwrap_or(file)
            .display()
            .to_string();
        for place in uncoded_errors(&source) {
            found.push(format!("{}:{place}", shown.replace('\\', "/")));
        }
    }
    assert!(
        found.is_empty(),
        "{} error(s) of a kind other than Internal are made without a key; \
         give each its ErrorKey (FmError::coded, ApiError::coded):\n{}",
        found.len(),
        found.join("\n")
    );
}

#[test]
fn the_source_reader_finds_an_uncoded_error_and_nothing_else() {
    let source = r##"
use fm_api::ApiError;
// ApiError::new(ErrorCode::Io, "in a comment")
/* FmError::new(ErrorCode::Io, "in a block comment") */
fn coded<'a>() -> ApiError {
    let _ = "FmError::new(ErrorCode::Io, \"in a string\")";
    let _ = r#"ApiError::new(ErrorCode::Io, "in a raw string")"#;
    let _ = ('{', '\'', 'ü');
    let _ = FmError::new(
        ErrorCode::Internal,
        "a bug",
    );
    ApiError::coded(ErrorKey::FolderNotFound, [("path", "D:\\Fonts")])
}
fn uncoded(code: ErrorCode) {
    let _ = FmError::new(ErrorCode::NotFound, "Face 7 was not found.");
    let _ = ApiError::new(
        code,
        "The folder could not be read.",
    );
    let _ = ApiError { code, message: String::new(), detail: None, key: None, params: Default::default() };
}
impl From<FmError> for ApiError {
    fn from(e: FmError) -> ApiError { todo!() }
}
#[cfg(test)]
mod tests {
    fn made_up() { let _ = ApiError::new(ErrorCode::Io, "offline {"); }
}
#[cfg(test)]
fn also_made_up() { let _ = FmError::new(ErrorCode::Io, "offline"); }
fn after_the_tests() { let _ = ApiError::new(ErrorCode::Busy, "A scan is running."); }
"##;
    let found = uncoded_errors(source);
    let lines: Vec<&str> = found.iter().map(|f| f.split(':').next().unwrap()).collect();
    assert_eq!(lines, ["16", "17", "21", "32"], "{found:#?}");
}
