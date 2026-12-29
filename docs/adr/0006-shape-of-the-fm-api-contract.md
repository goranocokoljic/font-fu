# 0006 — Shape of the fm-api contract

Status: Accepted (2026-10-16, E1.3)

## Context

`fm-api` is the only way into `fm-core`. Four adapters sit on it: Tauri commands
(in-process), the localhost endpoint for the CLI and plugins, the MCP server, and the
CLI's direct-link mode. The UI is generated from it (`pnpm gen:types`), and from v1.0 it
is a public contract. Its shape has to suit all four and survive additive change.

## Decision

- **One trait per service:** Library, Search, Preview, Activation, Organization,
  Export, Workflows, plus `EventSource`. `Api` is all of them; it has a blanket impl, so
  an adapter holds `Arc<dyn Api>` and does not care whether it talks to the core or to
  `MockApi`. Catalogs (phase 3) arrive as a new trait added to `Api`.
- **One request value in, `ApiResult<T>` out.** A method takes a request struct (or a
  single id) so a field can be added without changing a signature.
- **Synchronous `&self` methods.** They stay object-safe and trivial to mock. Long work
  (a scan) returns a `JobId` at once and reports through `Event`s; async adapters
  (Tauri, rmcp, the endpoint) call the services from `spawn_blocking`.
- **Events, not polling.** `EventSource::subscribe` returns a `std::sync::mpsc`
  receiver; every subscriber sees every event sent after it subscribed.
- **Errors are data.** `ApiError { code, message, detail }`: a stable `ErrorCode` for
  programs, one plain sentence for the user, developer detail on the side. `fm-core`'s
  `FmError` (E1.7) maps into it. Activation never fails all-or-nothing: each face gets
  its own `OutcomeStatus`.
- **Every error has its own code and its values (E59.2).** `ApiError` gains two optional
  fields, both `#[serde(default)]` and left out of the JSON when empty: `key`, the
  error's own code (`folder.notFound`), and `params`, its values by name (`path`:
  `D:\Fonts`, all strings). `code` stays the kind (`ErrorCode`, nine values) and
  `message` stays the English sentence, so an older caller reads what it read before.
  The rule for a key: a name, not a number; two camelCase parts joined by a dot, the
  thing and what happened (`collection.nameTaken`, `export.licenseForbids`); once
  released it is never renamed, renumbered or used for another error
  (`error_key/released.txt` and its test). The keys are one list, `fm_api::error_key`
  (in `fm-api`, because the validators and `MockApi` there make errors and `fm-api`
  depends on nothing): each key with its kind, its English sentence with
  `{placeholders}` and one sample of values. `FmError` and `ApiError` are built from a
  key and values, and the sentence is made from them in one place
  (`ErrorKey::render`). A path, a file name or a font's name is always a value. A bug
  (`ErrorCode::Internal`) has no key: one general message for the user, the detail for
  the log. `pnpm gen:types` writes the list into `types.ts` (`ERROR_KEYS`) for the UI;
  it is also the one source for the website's pages on error codes, later. The CLI and
  MCP stay English and give the key: `fm` prints it in brackets after the message and
  as `key` in `--json`; an MCP tool error carries `key` and `params` in its structured
  content. Decided under rule 6 by Goran, 29 Nov 2026: named codes, not numbers; the
  CLI and MCP are not translated. E59.2 converts fm-api, fm-platform's mapped errors,
  the shell and fm-core's api, activation and settings; the rest of fm-core keeps
  `FmError::uncoded_*` (no key, the same message) until E59.3.
- **Wire format for TypeScript.** Fields are camelCase. Enums with data are tagged
  (`kind`, `status`, or `type` for events). Ids are `u32` newtypes and sizes are `u32`:
  specta refuses 64-bit integers, because JavaScript numbers lose precision above 2^53.
  Timestamps are RFC 3339 strings in UTC. `f32` fields come out as `number | null`,
  because serde_json writes NaN as `null`.
- **The API never prompts.** A choice the user must make (a font conflict) is a request
  field (`ConflictPolicy`); the UI asks, the API obeys.
- **`MockApi`** lives in `fm-api` with no extra dependencies. It implements every trait
  on sample data, behaves like the contract (per-face outcomes, no deactivation of fonts
  the app did not register, the license guard, events) and touches no file and no OS.

## Consequences

- Until v1.0 (`API_VERSION` 0.x), E1 and E25 may reshape types freely; after that, only
  additive changes: new fields are `Option<T>` or `#[serde(default)]`.
- **The contract of rule 6 starts at 1.0.0 (E62.7, December 2026).** `API_VERSION` is
  1.0.0 with the app's version 1.0.0; it holds everything up to and including epic E62
  (the sort key Shuffle, `FamilyOrder`'s seed, `AppInfo`'s author, licence and
  addresses, the licence list of the shipped libraries). From here an existing type
  changes only by adding: a new `Option<T>` or `#[serde(default)]` field, a new type, a
  new method. Anything else needs a human decision and, if it breaks, the next major
  (ADR 0015, "Versions").
- **1.1.0 (December 2026), with the app's version 1.1.0.** Epic E65 added to the
  contract and removed nothing: new `serde(default)` fields on `DuplicateSet`,
  `DuplicateSetCopy`, `KeptCopy` and `DuplicatesOverview`, and one new value each of
  `KeeperOutcome`, `KeptBecause` and `RecommendationFilter` (Goran, 28 Dec 2026). An
  addition moves the minor number (ADR 0015, "Versions").
- A new type that crosses the API must be added to `fm_api::types()`, or the UI will not
  see it; CI fails when the committed `types.ts` differs from a fresh `pnpm gen:types`.
- The UI can be built against `MockApi` before the core exists.
- A file over 4 GB does not fit `file_size: u32`. Fonts are far smaller; a library-wide
  total will need `f64` or a string if one is ever added.
