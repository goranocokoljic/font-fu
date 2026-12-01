# 0032 — Layout width: the fixed width is kept, and only presets with body text start fixed

Status: Accepted (2026-12-01, E60.7)

## Context

A layout's text has a width (E12.4): locked (`widthLocked`), the text keeps a
width, centred; unlocked, it follows the window. `widthPx` is the locked width;
none means a readable line length, 33 em of the body block (the block with the
most text). Every preset started locked at that readable width.

Two problems came up while using the app (E60, 1 Dec 2026):

- Turning the lock on again took the width the window happened to have, so a
  width the user had fixed was lost after one unlock.
- Characters and Waterfall have no body text. Their "readable" width is 33 em
  of their largest line: Waterfall's is about 3,170 px. The page is centred,
  so its start (and the block labels in it) lay outside the pane where nothing
  scrolls to.

## Decision

1. **The fixed width is the layout's.** `LayoutService::set_layout_width_lock`
   (`fm_core::layout::set_width_lock`) is the one place that locks and unlocks:
   - unlocking keeps `widthPx` (a number given with an unlock is ignored);
   - locking without a number returns to the kept `widthPx`, and only a layout
     never fixed (`widthPx` none) gets the readable width;
   - a finite number given with the lock wins and becomes `widthPx`;
   - the result is clamped like `clamp_layout` (`WIDTH_PX`).
   The UI decides only which number it sends (for example the width on screen
   for the first Fixed of a layout never fixed, E60.8); it computes nothing.
2. **Presets without body text start at Fit.** Characters and Waterfall start
   unlocked; Book, Columns, Magazine and Quote start locked at the readable
   width, as before.
3. **Files the user has are not rewritten.** Preset files are written once, on
   first use (E12.5); a Characters or Waterfall file written by an older
   version stays locked until the user changes it. Reset of a preset
   (`revert_layout` with `toOriginal`) gives the new start.

No existing `fm-api` type changes shape: `SetLayoutWidthLockRequest` and the
method are new.

## Consequences

- The Width control of the Layout pane (E60.8) builds on rule 1: Fit and Fixed
  are an unlock and a lock, and a later Fixed returns to the layout's own width.
- The MockApi (Rust and TypeScript) copies both rules; a core test checks that
  the mock answers the same.
