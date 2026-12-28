//! Whether two copies of one name draw the same font (E65.3, ADR 0027).
//!
//! One PostScript name is no proof of one font: old conversions and free
//! fonts reuse names. The index holds a drawing of every face with Latin
//! letters ([`crate::fingerprint`]), so the listing compares the copies of a
//! name set by it and opens no font file.
//!
//! The thresholds lean to "not alike": a wrong "not alike" costs a
//! recommendation, a wrong "alike" can cost a font. They come from the
//! labelled pairs of `fixtures/duplicates/design-cases.json`; the tests of
//! this module hold them to it and print the numbers ADR 0027 records.

use crate::fingerprint::Fingerprint;
use crate::similar::correlation;

/// The lowest correlation of two drawings that are one font. The closest
/// labelled pair of two fonts correlates 0.9985 (Nunito ExtraLight and its
/// italic); the versions and formats of one font correlate 0.9996 or more.
pub const MIN_CORRELATION: f32 = 0.999;
/// The largest difference of two x-heights over their cap heights.
pub const MAX_X_HEIGHT: f32 = 0.01;
/// The largest difference of two mean advances, relative to the larger.
pub const MAX_WIDTH: f32 = 0.025;

/// Whether two faces draw alike: their letter shapes, their measured
/// x-height and their measured width are all within the thresholds. A
/// measure that is not a number is never alike.
pub fn draws_alike(a: &Fingerprint, b: &Fingerprint) -> bool {
    let width = (a.advance_ratio - b.advance_ratio).abs();
    let wider = a.advance_ratio.abs().max(b.advance_ratio.abs());
    (a.x_height_ratio - b.x_height_ratio).abs() <= MAX_X_HEIGHT
        && width <= wider * MAX_WIDTH
        && correlation(&a.vector, &b.vector) >= MIN_CORRELATION
}

#[cfg(test)]
mod tests;
