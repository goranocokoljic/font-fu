//! The characters of a copy, as the character guard weighs them (E65.4,
//! ADR 0027): which of them a cleanup would lose.
//!
//! They come from the coverage the index holds for each face
//! ([`crate::index::Index::face_characters`]); no font file is opened.

use fm_api::library::{CHARACTER_ALLOWANCE, GlyphChange, character_counts};

use crate::coverage::CodePointSet;

/// The most characters a copy can have alone before the guard keeps it: the
/// few a converter adds or leaves out are no loss. ADR 0027 has the numbers;
/// the tests of this module hold it to the labelled fixture pairs.
pub const ALLOWANCE: usize = CHARACTER_ALLOWANCE;

/// How many of the characters only one copy has the answer names.
const FIRST: usize = 10;

/// The characters that count which `copy` maps and `kept` does not,
/// ascending.
pub fn only_in(copy: &CodePointSet, kept: &CodePointSet) -> Vec<u32> {
    copy.minus(kept)
        .iter()
        .filter(|&cp| char::from_u32(cp).is_some_and(character_counts))
        .collect()
}

/// `characters` as the answer carries them: how many, and the first of them.
pub(crate) fn change(characters: &[u32]) -> GlyphChange {
    let first = &characters[..characters.len().min(FIRST)];
    GlyphChange {
        count: u32::try_from(characters.len()).unwrap_or(u32::MAX),
        first: first.iter().map(|&cp| label(cp)).collect(),
        code_points: first.iter().map(|&cp| Some(cp)).collect(),
    }
}

/// A character as the comparison of two copies names it: `ä (U+00E4)`.
pub(crate) fn label(cp: u32) -> String {
    match char::from_u32(cp).filter(|c| !c.is_control()) {
        Some(c) => format!("{c} (U+{cp:04X})"),
        None => format!("U+{cp:04X}"),
    }
}

#[cfg(test)]
mod tests;
