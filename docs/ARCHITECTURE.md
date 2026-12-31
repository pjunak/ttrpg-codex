# Architecture

TTRPG Codex is one Go process serving a compiled TypeScript application and
a versioned add-on platform. Accepted design decisions live under
[`decisions/`](decisions/); detailed subsystem contracts live under
[`reference/`](reference/).

## System shape

```text
browser
  |  HTTP + SSE
  v
Go host
  |-- authentication and role projection
  |-- campaign application commands
  |-- add-on package/data/service brokers
  |-- supervised native workers over framed RPC
  |-- SQLite metadata and records
  `-- immutable blobs and add-on generations
```

The campaign runtime is rules-neutral: D&D calculations and character UI live
in add-ons. The optional first-party service graph is:

```text
D&D 5.5e Compendium --rules-data v3--> D&D Engine
Homebrew -----------rules-data v3-->          |
                                  rules-engine v6
                                              v
                                    Character Sheets
                                 character v4 / schema 6

DM Tools is independent and owns planning/world-building workflows.
```

## Host composition

`cmd/codex` acquires an exclusive data-directory lock, recovers an interrupted
restore, opens SQLite, verifies migrations, composes services, recovers active
add-on generations in dependency order, then starts HTTP. Shutdown first stops
new requests and then tears workers down in reverse dependency order.

The first start requires `CODEX_DM_PASSWORD`; an optional
`CODEX_PLAYER_PASSWORD` enables player edits. Versioned password hashes then
persist in SQLite and can be changed in Settings → Server access. Later starts
use saved credentials rather than the bootstrap environment. Sessions are random
HttpOnly cookies whose digests persist in SQLite, so restarts and deploys keep
people signed in. State-changing requests additionally require a session-bound
`X-Codex-CSRF` token. Restoring a backup signs everyone out.

## Campaign data

Core collections retain their established list or keyed shapes. SQLite stores
each opaque JSON record with a stable key, order, visibility, revision, and
audit metadata. Application commands plan ordinary mutations and enum cascades before one transaction commits the complete effect.

Reads return either the authoritative DM dataset or a reference-closed player
projection. Unknown JSON fields survive edits. Optimistic revisions reject
stale writes instead of silently overwriting another browser.

Media bytes are validated and published as immutable content-addressed blobs.
SQLite owns their logical target, visibility, and deletion state; filenames and
filesystem paths are never public identity.

## Live updates

Every committed campaign or add-on data change appends a role-scoped event in
the same durable transaction; an add-on lifecycle change publishes its
`browser-addons-changed` event after it commits. `/api/events` provides monotonic Server-Sent Event replay, reset
recovery, heartbeats, bounded queues, and slow-client eviction. The browser
keeps one event connection and refreshes authoritative state after validated
invalidation events.

## Add-on API v3

An add-on is a reviewed ZIP containing `addon.json`, `checksums.json`, declared
schemas, assets, and optional target-specific worker binaries. Production never
builds package source.

The lifecycle is intentionally explicit:

```text
upload -> inspect/stage -> review -> approve exact grants -> activate
                                                  |
                                             reject safely
```

Generations are named by archive SHA-256. Activation resolves dependencies and
services, starts and health-checks the candidate, then switches routing without
mixing generations. The default retention policy keeps only the selected build
after successful updates and at startup, preserving pending review candidates
until resolved or expired. Removed builds must be uploaded again for rollback.
Campaign recovery remains independent of removed add-on recovery contexts.
Disable stops routing while preserving current user data and the selected build.

Add-on data uses package-declared JSON Schemas. Collections and record
extensions live in host SQLite with revisions, visibility, ownership, and core-
record lifetime binding. Service calls use versioned schema documents and
generation-bound handles; consumers never branch on a provider's add-on ID.

Native Go workers communicate through bounded Content-Length-framed JSON-RPC.
They inherit no host environment, receive host-authoritative actor/deadline
metadata, and can call only granted host methods. A native process boundary
improves failure isolation but is not an OS security sandbox.

Browser add-ons receive a strict TypeScript SDK and generation scope. Their
modules run in the application page as trusted code and register only declared
surfaces. Abort-first, LIFO, once-only cleanup prevents stale handlers and
services after reloads.

## Imports

The DM page creates entries in bulk. Vault notes become one ordinary campaign
transaction prepared in the browser; a campaign bundle file is reviewed and
written by the host's importer
([ADR-0001](decisions/0001-campaign-bundle-imports.md)).

DM Tools supplies a format-routed Import Center and a planning adapter
through `codex.import-adapter` v2. Its worker retains the reviewed plan and
commits guarded add-on mutations through host transactions. A host-owned
campaign-bundle adapter v3 supplies scoped contributor v1 previews, atomic core
and add-on publication, and receipt reconciliation. The host lends it to the
Import Center; it owns authorization, exact retained plans and recovery.

## Frontend

The Lit shell validates every API response before accepting it. It owns auth,
campaign refresh, core navigation, generic record editing, media clients, and
browser add-on composition. `codex-app` wires one controller for each: the
session (`session-controller.ts`), campaign loading (`campaign-controller.ts`),
writes (`campaign-write-controller.ts`), add-on outlets
(`addon-outlets-controller.ts`) and the address bar with open edits
(`navigation-guard.ts`). Pages are paths (`/locations/<key>`); the guard opens
same-origin links in place through the History API. Add-ons own specialized
campaign experiences. The production Go server answers `/api/`, the
fingerprinted `/assets/` output from Vite and the default icons itself, and
serves `index.html` for every other path. Node.js is absent from the runtime
image.

The [shared UI foundations](reference/UI_FOUNDATIONS.md) preserve the goal of
reusable, themeable controls serving both the host and add-ons. The versioned
`ui.controls.v1` capability lends one implementation of fields, search/comboboxes,
buttons, states, tabs and modal focus to contributions. Semantic tokens
style that implementation. DM Tools, Compendium and Character Sheets use it;
records, rules, saving and specialized layouts remain with their owners.
Contribution framing, Markdown and serializable rule details are separate public
surfaces.

[Markdown recovery and collection browsing](reference/EDITOR_BROWSING.md) share
host editor descriptors, current role projections, and existing record saves.
IndexedDB holds local text recovery snapshots; small per-role collection-view
preferences live in localStorage and the route. Neither is campaign authority.

## Backups

Settings downloads a `codex-backup-bundle.v1` ZIP: the newest recovery point of
the campaign and of each add-on with the files they use. Importing one adds its
parts as recovery points, which restore without a restart. The maintenance
command's `codex-backup.v2` full archive contains an online SQLite backup plus
every referenced blob and immutable add-on generation, all inventoried by hash.
Verification uses an isolated database copy. A full restore, with the host
stopped, is staged inside the data directory and installed by a journaled move
of its entries that keeps `credentials/`; startup resumes an interrupted one.

## Failure model

- Invalid packages never become active.
- Direct single-package failures preserve the previous runtime. Reviewed cold
  cohort switches can report failed recovery after committing the selected
  generation; they do not promise uninterrupted old workers or automatic fallback.
- Malformed client or add-on payloads fail at their schema boundary.
- Stale revisions fail with conflicts.
- Missing optional providers degrade explicitly.
- Interrupted restores are recovered before the database opens.
- Logs keep correlation and generation identity while public errors omit
  internal paths and secrets.
