# 0031 — Ratings: shown and set per family, kept per face

Status: Accepted (2026-12-01, E60.1)

## Context

A rating (1 to 5 stars) has been user metadata of a face since E13: the
`user_meta.rating` column, mirrored to the sidecar JSON (ADR 0003), set with
`update_user_meta` and filtered with `minRating`. It was seen only in Info.
E60 shows the rating where the fonts are listed (List, Grid, Waterfall, the
table) and lets the user set it there. The owner decided on 1 Dec 2026 that
a rating is the family's: rating a family rates all its styles, and a family
shows one rating. Changing `fm-api` types for this is the human decision rule
6 of `CLAUDE.md` asks for (Goran, 1 Dec 2026; E60 is in `contract_epics`).

## Decision

1. **Kept per face.** The index keeps one rating per face, as before:
   `user_meta.rating`, the sidecars, the duplicate merge (ADR 0027) and the
   `minRating` filter and its counts are unchanged. No family table is added.
2. **Shown per family.** `FamilySummary.rating` is the highest rating among
   the family's visible faces; absent when none is rated. `FaceSummary.rating`
   gives each face's own. Both are `#[serde(default)]` additions.
3. **Set per family.** `UserMetaUpdate.families` names whole families: the
   change applies to every face each family has now, together with `faces`,
   in one transaction, and one `LibraryChanged` lists every face it changed.
   0 clears, as for faces. An unknown family is `NotFound` and nothing is
   written. `fm rate <family> <stars>` does the same from the CLI.
4. **A face indexed later has no rating.** A face scanned into a rated family
   after the rating was set is not rated: the family's rating stays the
   highest of its faces, so the family still shows it, but the new face
   counts as unrated (in `minRating`, in its own row) until the family is
   rated again.
5. **Sort.** `FamilySortKey::Rating` orders by the family's rating;
   `descending: true` puts the highest first. As for every key, families
   without a rating come last in both directions and ties go by name.

## Consequences

- The data model, the sidecars and the backups do not change; old clients
  that send only `faces` work as before, and a request without `faces` is
  refused by deserialisation as before.
- A family whose styles were rated one by one shows its best style's rating;
  rating the family makes them all equal again.
- The rating counts of `minRating` count families with at least one face that
  reaches the value, as they did.
