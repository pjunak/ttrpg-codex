# Core campaign data

Campaign records are stored in SQLite as opaque JSON with storage-owned
metadata around them. The host validates the fields it uses but never drops
fields it does not know, so add-on data and unknown fields survive edits.

## Record shape

| Campaign behaviour | Storage representation |
|---|---|
| List collections keep meaningful insertion order | Every record has a stable `position`; updates retain it and new records append after the highest surviving position. |
| Keyed collections store values under an outer key | The outer key is stored separately from the JSON value, so settings arrays, campaign `main` and faction records round-trip. |
| Relationships use `(source, target, type)` rather than `id` | The tuple is encoded into a collision-free internal key while the original relationship object remains unchanged. |
| Existing IDs never change on rename | Record keys are accepted as bounded UTF-8 and are never regenerated or slug-normalized. |
| A collection that was never saved uses defaults; a saved empty collection stays empty | `campaign_collections.materialized` distinguishes absent from materialized-empty collections. |
| Record-owned fields, including `addonData`, survive | `body_json` retains the complete validated JSON record; the storage layer does not whitelist current UI fields. |

## SQLite ownership

`campaign_collections` owns collection shape, materialization state, and a
monotonic collection revision. `campaign_records` owns the outer key, list
position, opaque JSON value, materialized visibility, record revision, and
timestamps. The fixed core collection set is seeded by migration 0005 and
finalized by 0024;
add-on collections remain under the separate v3 collection contract rather
than being smuggled into this table.

Multi-collection snapshots use one read transaction, so a backup or later
export coordinator cannot combine collection states from different moments.

Every write supplies an expected record revision. Revision `0` means the key
has never existed; a positive value must match its live or deleted revision.
Deletion retains a revision-only tombstone, so undo/recreate advances the same
monotonic sequence and a stale pre-delete edit cannot match a new record by
accident. A transaction rejects duplicate targets before opening a write,
validates every record and identity, then applies at most 500 mutations in one
SQLite transaction. A conflict rolls the whole operation back.

The same transaction records a payload-free audit row, advances each touched
collection once, and appends durable `campaign-data-changed` events. Live SSE
subscribers are notified only after commit. If the process stops between
commit and notification, normal event replay remains authoritative.

Public changes emit a public invalidation. DM-only changes emit a DM
invalidation. Moving a formerly public record to DM still emits publicly so a
player client knows to remove it. Event metadata contains collection and count,
never record bodies or private keys.

Ordinary creation and editing of visibility-bearing records stamp `updatedAt`
from the server clock as Unix milliseconds. Client-supplied or stale timestamps
cannot forge the save time. Derived reference changes use the same timestamp
representation.

The transaction planner also owns `lastChange` metadata with
`contractVersion: "activity.v1"` and separate `dm`/`public` summaries. Each summary
contains only `kind` (created/updated), changed field identities and server `at`
milliseconds. It compares original and resulting role projections, ignores
incoming client summaries, and retains the previous meaningful summary on a
no-op or empty-field normalization. Relationship changes touch their source
character in the same transaction, preserving the source revision check.
`GET /api/campaign` exposes only `{contractVersion, change}` for the reader's
role, never both stored summaries. A null change means no activity for that role.

The core campaign overview shows the thirty most recently changed visible
entries beneath the last session. It uses the role-specific summary timestamp;
private-only changes do not reorder the public feed. Records without current
activity metadata use existing numeric/ISO save timestamps and a generic update
description; specific summaries begin with subsequent meaningful writes. This
is latest activity per record, not a history store or data migration. Labels
resolve from current authorized records rather than saved historical text.
It is available to players and anonymous readers through their
existing role-filtered dataset, with a signed-in empty state. It needs no
add-on; DM Tools retains its separate private planner activity. The real-host
`overview-activity.browser.mts` checks player creation/editing, readable summaries,
private-reference protection, live refresh, record links, and removal when a
record becomes private on desktop and phone. See the
[search/activity workflow reference](SEARCH_ACTIVITY_MAP.md) for presentation.

## Deliberate boundaries

The application layer publishes `GET /api/campaign` as
`campaign-data.v1`. Anonymous and player requests receive a closed public
projection: DM records are removed, references to
hidden identities are removed, and relationship/map settings are filtered so
they cannot disclose hidden records. A DM session receives the exact stored
snapshot. The transport never accepts a requested role; authority comes only
from the resolved session.

Which fields reference other records, and which fields are DM-only, is
declared once in [`internal/domain/campaign/references.go`](../../internal/domain/campaign/references.go).
The public projection, player-save checks and delete cleanup all read that
table; relationships and companion owners are polymorphic and handled
separately. A Go test writes the table to
`frontend/test/fixtures/campaign-references.json` and a frontend test checks
the record editors against it. After changing the table, run
`go test ./internal/domain/campaign -update-references`.

Links in article text follow the same rule (`campaigndata/hidden.go`): a
`[[wiki link]]` or a Markdown link to a hidden record reaches players as its
plain words, without the link or the record's key. A bare name counts as hidden
only when no visible record has it. When a player saves the record, unchanged
lines get their hidden links back. Words themselves are never removed, so a DM
who writes a secret name in a public article shows that name.

Companions have no visibility of their own. A companion owned by a hidden
character or faction is hidden with its owner; if the owner was deleted, the
companion stays, without an owner.

An event's `consequence` names the event it leads to (shown as **Leads to**);
like other references it is removed from the public projection when that event
is hidden, and cleared when that event is deleted.

Map placement is handled as a unit: hiding or deleting a location's `parentId`
or an event's `mapParentId` also hides or removes its coordinates. Clients
must not reinterpret those local coordinates as world coordinates.
Full-record player saves preserve the unavailable parent and coordinates,
including absence of a placement, while applying visible field edits.

The record store itself still validates storage invariants, not all campaign
rules. The application service owns visibility and mutation policy above it.

`POST /api/campaign/transactions` accepts the exact
`campaign-mutation.v1` contract. Every requested put/delete carries an
expected record revision and the authenticated session identity is supplied by
the host, never the request body. All writes require the session-bound CSRF
token. The response is a payload-free `campaign-commit.v1` receipt containing
only requested record results plus affected collection revisions; derived or
private record keys stay internal.

Before one atomic SQLite transaction, the application service:

- forces player-created/edited visibility to the existing public space,
  and merges
  omitted add-on namespaces;
- treats guessed hidden and missing references alike, and rejects player
  references outside the current public identity graph;
- keeps location connections symmetric while preserving a player's existing
  links to peers that are not visible/editable to that player;
- expands character, location, faction and event deletion into reference cleanup,
  including relationships, maps, settings, ownership, and audit marks;
- rechecks every requested and derived expected revision in the storage
  transaction, so a race rolls the complete plan back.

### Revealing and hiding a record

Every record exists once ([ADR-0010](../decisions/0010-one-record-revealed-whole.md)).
The DM prepares it hidden and reveals it whole; there are no hidden parts and no
separate player copies. DM articles show who sees the record in the page's
top-right actions: a purple shield (**Hidden**) or a green eye (**Visible**).
The button and the record's right-click menu reveal or hide it, against the
revision the menu opened with. Open pages follow without a reload, and every
reference to the record appears or disappears with it. Party characters are
always visible. The full form keeps the same choice for creation.

`settings/preparation` (Settings → DM preparation) holds `newEntries`, what the
DM's new entries start as (hidden unless set to `public`; a map pin placed as a
new location follows it too), `vault`, the name of the DM's Obsidian vault, and
`vaultReading`, how the site [reads its notes](OBSIDIAN_VAULT.md) once connected.
Players never receive this record. With a vault named, every article shows the
DM an Obsidian link that searches the vault for the note whose `site` property
is `<collection>/<key>`. Notes carry that property; the site stores no path, so
moving or renaming a note keeps the link.

### Notebook fields and history

Any page record may hold `questions` (`[{text, answer}]`); an answer closes a
question. A mystery also holds `theories` (`[{id, text, state}]`, where `state`
is empty, `accepted` or `ruledOut`), `clues`
(`[{id, text, theory, against, collection, key}]`) and `related` (mystery keys).
Only `id` and `text` are always present. A clue whose entry is hidden is left
out of the public projection and kept when a player saves the mystery. Deleting
the entry leaves the clue's words, or the entry's name if it had none; a clue
about an entry hidden from players goes with it
([ADR-0012](../decisions/0012-players-notebook.md)).

`campaign_record_history` (migration 0033) keeps each record's last 50 versions
with their time and the writer's role. Signed-in clients read it through:

| Route | Behaviour |
| --- | --- |
| `GET /api/campaign/history/{collection}/{key}` | The entry's versions the reader may see, newest first, each projected for the reader |
| `GET /api/campaign/deleted` | Entries that are deleted now, newest first |
| `POST /api/campaign/history/restore` | Writes a version's value back as a new version, through the ordinary mutation policy |

### Private location notes

The retained location field `notes` is DM-owned Markdown, separate from
`description` and `mapNotes`. DMs can read it on the location article and
edit it with the normal revision-checked record form. Public/player projections
remove it, and public activity summaries never name it. Player writes
cannot supply it; ordinary public edits preserve its exact stored value,
including unfamiliar retained shapes. No conversion, migration or public-copy
operation is needed. Backup/recovery still retains the original field.

`record-workflows.browser.mts` exercises real-host DM editing, reload and player
edits without losing the private text. Backend tests cover long, empty and
unrecognized values, forged writes and old activity envelopes.

Settings enum deletion is also an explicit DM operation rather than a generic
settings edit. `POST /api/campaign/enums/delete` accepts the exact
`campaign-enum-delete.v1` contract and one of three unambiguous modes:
reject if referenced, replace every reference, or clear every reference.
The application recognizes only the six host-owned enum categories and their
typed usage fields. It verifies the loaded settings revision and replacement,
updates every affected record and removes the definition in one transaction,
so no reference is left dangling. A relationship's type is part of its record
key, so relationship types cannot be replaced: clearing one deletes the
relationships that use it.

The TypeScript client has one canonical route/descriptor registry for the
nine user-facing record collections. Its list, search, detail, create, edit,
and delete surfaces share optimistic-revision preparation. Editors use the
canonical stored shapes for scalar and multi-record references, attitudes,
ownership, tags, string lists, location hierarchy, and event links. Each edit
merges into the current record, so fields not yet represented and add-on
namespaces survive. Navigation, role switching, sign-out, cancellation, and
browser unload protect dirty forms.

[Markdown recovery and collection browsing](EDITOR_BROWSING.md) adds local
text recovery to these host editors and descriptor-driven list controls. Local
copies never bypass record revisions or automatically write to campaign data;
the reference documents recovery limits, role scoping and browser preferences.

A character may have one title or role in `title` and needs a name or a title.
`frontend/src/app/record-name.ts` owns how both are shown: the title goes above
the name in cards, articles, search results and the graph, pickers read
"Name · Title", and lines with room for one show the name. Without a name the
title takes its place everywhere, sorting included. Party members' titles hold
their class and stay below the name. An article link may use a title like a
name when no visible record has that name; the server's `hidden.go` follows the
same rule, so a hidden character's title never becomes a link for players.
Leave a name the players do not know empty: every field of a visible character
is visible to them.

Cards show the party's emblem and any status except `alive` as small marks on
the portrait (`character-marks.ts`); the character's page writes them out.

Attitude presentation reads only the role-projected dataset. Explicit entries
retain their order and take precedence over faction inheritance; a character
without entries inherits its visible faction's attitudes or the configured
party color. Unknown IDs do not render, duplicate IDs are collapsed, and
strength comes from the shared definition rather than an entity entry.
Portraits (including placeholders) carry a solid 2px border per attitude inside
a soft glow; group membership is never shown by the border. Location/faction
glyphs use silhouette filters on the glyph alone, with a 10px outer and 4px
inner glow. The shared glow helper also provides
the size-dependent segmented map rendering described in [MAPS.md](MAPS.md).

An open record or enum form retains the campaign snapshot and
revisions it was opened against. Live refresh still updates the shell's
authoritative dataset, but cannot replace form inputs, remove a draft after a
remote deletion, or silently advance the revision used by save/delete.
Character relationship replacement additionally carries the complete reviewed
key/revision set, including removed rows. Preparation rejects a changed set
before constructing deletes, so a relationship added in another tab cannot be
mistaken for a user-requested removal. Unrelated campaign changes remain
saveable. Cancel/reopen or successful save completion releases the old base.
Chromium regressions in `frontend/test/browser/` exercise these component and
preparation boundaries.

The dashboard's campaign name and tagline editor likewise retains its opening
`campaign/main` revision. It prepares only the edited field, preserves the other
identity field and unknown data, and requires the existing DM campaign-write
authority. Live changes cannot advance its revision or replace its text. Save
conflicts keep the draft visible; cancel/reopen reviews the latest version.
The party creation route uses the ordinary character editor and transaction,
with public party defaults and only a currently defined alive status. It does
not write campaign records until the completed form is submitted.

Player writes arrive as full records built from a role-filtered projection. The
mutation planner therefore restores any existing scalar, array, object-array,
or polymorphic-owner reference that points to a DM-only record before commit.
Unavailable values supplied by the player are ignored when that field already
contains a hidden reference, avoiding both accidental deletion and a hidden-ID
oracle. Visible references still use the normal validation and compound
policies. The host also re-applies authorization, visibility, identity,
reference, and revision policy; browser validation is only an earlier usability
boundary.

The TypeScript archive editors cover the nested campaign shapes that are
not useful as generic text fields: faction rank chains,
character rank assignments and location roles, and character relationships.
Relationship source, target, and type changes are prepared as one compound
delete/put transaction because those three fields form the record identity.
Rank-chain and location-role editors retain existing nested extension fields by
their stable IDs while keeping player-invisible references under the server's
preservation policy.

Character profiles support direct, independent edits. Short values confirm on
Enter or blur and cancel on Escape; choices save when selected. Circumstances
save after a 700 ms pause, retain failed drafts, and expose Undo. Wiki text and compound relationship, rank, location-role, portrait and
visibility changes keep explicit local Save/Cancel controls. The existing full
form is **Edit** in the page's ⋯ menu, and creation uses a short version of it.

Each independent draft retains its opening record. Before writing, the client
compares the touched fields and their dependencies against the latest visible
snapshot, preserves unrelated fields, and submits the resulting record with
the latest expected revision. Faction changes also check rank and attitude
dependencies; relationship edits retain their own reviewed revision set.
Same-field conflicts require review before retrying. The server's transaction,
visibility, CSRF, and preservation policies remain authoritative. Writes from
one profile are queued; saving one section does not reset another section's
draft or its navigation guard.

The shared Markdown writer has formatted, editable Markdown, and preview views,
a single-row toolbar (with the full-screen button at its end) and a quiet
recovery-status line beneath the text. Full screen opens a modal window with a
title bar, a readable centred column for formatted text, and source beside its
preview when opened from the Markdown view. ProseMirror edits a
bounded document model; storage remains Markdown. The existing safe renderer
accepts only registered semantic color, highlight, effect, size, font and
alignment tokens. Arbitrary HTML remains inert. Unsupported blocks (including
task-list source) remain visible source nodes, editable in Markdown view;
untouched blocks retain their authored source when surrounding text changes.
Expansion retains the same editor and draft. In the full form, its Save action
saves the entry; in a character's wiki section it saves only the wiki text.

The DM settings folio manages the six host-owned enumeration categories over
the same optimistic campaign transaction boundary. Definition edits retain
unknown extension fields and permanent IDs; character gender/status and event
priority editors consume the shared definitions. Deletion uses the explicit Go
operation above, shows current usage, and requires an intentional reject,
replacement, or clear policy rather than creating dangling stored IDs.

Each definition's form uses the record form's controls: colours have a picker
beside the hex code, a status symbol has a grid of common symbols, short
choices such as line style and target are joined buttons, a marker type picks
its bundled icon by picture, and glow strength is a slider. A location
relationship type shows a note instead of direction checkboxes, because it
always points from the character. Beside the fields a preview shows the
definition as the campaign draws it (a relationship line, status chip and
symbol, priority flag, attitude badge and glow, or map marker) and follows
every change; the list shows the same mark for each definition.
`settings-definition-preview.ts` draws both.

The site theme and site languages are shared campaign settings changed by the
DM through the normal optimistic settings transaction: `settings/appearance`
holds the default `theme` and `settings/language` holds `defaultLocale` and
`enabledLocales` (English is always enabled; unknown fields survive edits).
Each browser may also keep a personal theme (`codex_personal_theme`) and
language (`codex_lang`), stored outside campaign data in `localStorage`, so one
reader never changes another reader's view. A personal theme always applies; a
personal language applies while the site still enables it
([ADR-0007](../decisions/0007-interface-languages.md)). Otherwise the browser
follows the site default. The browser caches the last accepted site theme
(`codex_theme`) and site languages to avoid a flash of the defaults during
startup, including on the sign-in page; the campaign records remain
authoritative and replace those caches as soon as they load.

World/local map viewing and editing use the same transaction and media
boundaries. Coordinates, map scope, saved views, draft revisions, and image
replacement are described in [`MAPS.md`](MAPS.md).

The session timeline at `/timeline` uses the role-filtered `events` collection;
historical events remain a separate archive. Columns use stored `sitting`
numbers and stable `order` sorting. Missing, zero, or invalid session numbers
display in session 1 without rewriting the stored value. Empty columns remain
visible through session 200; larger sparse timelines show occupied sessions
and the first session without allocating every intervening number.

Drag, up/down buttons, and session selectors produce a local order draft. The
opening event keys and revisions are captured before the first move (or drag
start); live refresh cannot replace that draft. Save checks the snapshot against
the currently loaded projection, then submits changed records in one existing
optimistic transaction. Only affected sessions are renumbered. Record content,
map placement, references, and extension fields are retained; the
server continues to enforce hidden-field preservation and write authority.
Per-record revision checks protect writes that race after the browser's check;
this does not add a collection-membership lock. Moves above the existing
500-mutation limit are rejected without splitting the save. Failed or stale
saves keep the draft, and cancellation/navigation use the unsaved-edit guard.

The timeline has column/card styling, stacking, horizontal
scroll slider, and responsive shell. Editing expands stacks to expose the
keyboard and phone move controls. Session-scoped creation and card editing use
the common event form; deleting an event returns to the board. A new event, or
one whose session changes in the form or in place, is ordered after the events
already in that session. Creation without a chosen session (the toolbar, or
**Event here** on a location) starts in the latest session; an empty board
shows only session 1 until it has an event. Navigation and
timeline messages use the English/Czech catalogs. Preparation tests live in
`frontend/test/campaign-timeline.test.ts`; production browser scenarios in
`frontend/test/browser/timeline.browser.mts` cover desktop/phone layout, native
drag, keyboard moves, reload, empty views, creation/edit/deletion,
anonymous access, live conflicts, failed saves, and navigation guards.
The four additive timeline slots mount add-on elements
with bounded, permission-filtered event identities. `installed-timeline.browser.mts`
uses real reviewed ZIPs and a disposable Go host to verify the board,
widget state across refreshes, role/read grants, replacement and disable, and
protection of core order drafts.

Mind Palace has faction, relationship, and mystery modes at `/graph/factions`,
`/graph/relationships`, and `/graph/mysteries`. `projectRelationshipGraph` reads characters, relationship records,
shared enum definitions, and faction/party presentation
from the current role projection. Canonical relationship record keys identify
edges, including multiple relationships between the same characters. Missing
endpoints and location-target relationships are excluded from this character
view rather than binding to a different record that happens to share a key.
The graph never loads a second, independently authorized record cache.

`projectCampaignGraph` adds faction hubs, member command chains, deduplicated
places from members' location/role fields, and mysteries with the characters
their clues point to and their related mysteries. Only
command-chain roots connect directly to their faction hub. Party and neutral
characters remain visible without faction hubs. A mystery's card, and the
characters its clues point to, show its accepted theory or else its first open
question. A shared
place or mystery hides only when all its linked factions are hidden; unlinked
cards remain available. Every card opens its collection-specific detail.

Mixed graph modes qualify node identities by collection and encode generated
edge identities as tuples. Equal character, location, mystery, and hub IDs
therefore cannot join the wrong records or overwrite each other's arrangement.

Arrangement is a browser preference stored under
`codex-graph:<mode>:positions`. Relationships key node centers by permanent
character IDs; factions and mysteries use collection-qualified keys.
Pointer, touch, and keyboard moves save local coordinates only; no campaign
mutation is sent.
Valid saved positions win over the deterministic initial placement of new nodes.
Malformed or extreme coordinates are ignored, and storage failures retain the
in-memory arrangement with an explicit retry. Pointer movement uses a disposable
`GraphMotion` draft: edge control points lag with the original spring/damping
values, and collisions push nearby visible cards while other cards retain their
saved rest positions. Connected neighbours are not pulled toward the pointer.
The dropped card stays pinned to the chosen center while touched cards settle.
Only the settled arrangement is adopted and saved; filters never serialize a
half-finished motion draft. Keyboard nudges remain immediate precision moves.

The component runs the draft at fixed 60 Hz simulation steps with bounded
frame catch-up and settling. Collision queries are limited to touched regions
and bounded for dense graphs; a final bounded separation pass removes residual
overlap in ordinary layouts. Reduced motion uses direct collision adjustment
during dragging and finishes settling without animation. Idle graphs schedule
no frames, and reduced-motion changes stop the animated loop immediately.

Escape, pointer cancellation, and lost capture restore the complete pre-drag
arrangement, including any displaced neighbours. A live projection change
cancels a held drag and removes unavailable endpoints. A completed drop is
finished and saved before navigation, mode changes, live refresh, blur, or
page hiding; it is always written under its originating mode's preference key.
Escape can also cancel post-release settling. A concurrent browser-tab
preference change cancels both held and settling drafts before loading the
other tab's saved arrangement, preventing delayed overwrites. The owning
component cleans up animation frames, media-query listeners, and page/window
listeners on disconnection.

The views use 168px cloud cards, 210px rounded faction hubs,
faction territory glows, purple mystery and green location variants, typography
and edge palette, parallel edge routing, full wrapped/rotated labels, fixed zoom
ladder with a 100% step, zoom-dependent detail, chip filters,
relationship-type dimming, faction visibility, neighborhood focus,
and detail/context navigation. Text uses native CSS dimensions at each zoom
instead of scaling a rendered canvas texture. Filter preferences use
`codex-graph:<mode>:filters` and `codex-graph:<mode>:hidden-factions`.

`frontend/test/campaign-graph.test.ts` and `campaign-graph-modes.test.ts` cover
projection, typed identity collisions, command chains, question shapes,
unambiguous old positions, shared-node visibility, layout input, filters, focus,
zoom, and rectangular/rounded edge geometry. `campaign-graph-motion.test.ts`
covers spring settling, exact dropped points, collision separation, hidden and
unaffected positions, bounded work, and animated edge geometry. Browser cases in
`frontend/test/browser/relationship-graph.browser.mts` cover desktop/phone
geometry, pointer and keyboard arrangement, wheel/pan behavior, detail links,
context actions, filtering, reload, live removal, cross-tab interruption,
storage failure/retry, mode isolation, touch input with and without reduced
motion, and anonymous Czech use of every graph view. Motion cases
also verify deferred saves, idle frame shutdown, complete cancellation,
navigation during settling, live projection changes, cross-tab races, and
runtime reduced-motion changes. `campaign-addon-graph.test.ts` verifies model
validation, permission-filtered references, namespaced identities, bounded
work, and cancellation. `installed-graph.browser.mts` exercises graph providers
on a disposable Go host through the reviewed package
lifecycle, including local movement, role restrictions, detail navigation,
replacement, and disable. Real-campaign visual acceptance remains open.

`settings/playerParty` owns the shared party name, icon, badge and color.
Membership remains `character.faction === "party"`; settings never store
a second roster or create a faction record. The DM panel edits the name, icon
and color and mirrors the submitted icon into `badge`, preserving unknown
fields (including a `textColor` saved by earlier versions, which nothing reads
now). Saves use the opening record revision, reject malformed record shapes,
and keep drafts on failed or stale writes. Clean forms follow live refresh;
cancel reloads the current values. Colors are validated hex values before use
in CSS. The identity is shared by roster headings, character placeholders and
badges, inherited party glows, faction options, article facts, and companion
ownership labels. The linked member list uses only the current role projection.
`frontend/test/campaign-party.test.ts` and
`frontend/test/browser/party-settings.browser.mts` cover preparation and these
production UI paths, including desktop/phone layout and English/Czech copy.

`settings/branding` provides the shared sidebar wordmark, tab title, and
logo/favicon. The Appearance panel has a branding section with an
84px preview. A selected logo remains in the draft until Save; the normal
`branding-logo/main` media upload precedes the optimistic settings transaction.
An upload or settings failure keeps both text and the file for retry. Resetting
the logo clears only its reference, preserving immutable old media and unrelated
fields. Without a custom logo the shell uses `/logo.svg`, a stable address that
external catalogs such as the owner portal can link. Raw or external image URLs never enter the shell. Theme and branding
forms cannot save over each other's pending drafts.

`settings/sidebarLayout` stores ordered sections and their page routes plus a
hidden-page list. Section names, icons, collapse/default-open flags, DM-only
visibility, moves, hiding, add/delete, reset, and drag ordering are editable.
The four built-in sections read in each reader's language while they have no
name or their default name in any interface language; a name the DM types is
shown as written.
Section IDs and unknown fields survive ordinary edits. Preserved core routes
resolve through the implemented page registry; unavailable routes stay in the
editor without becoming broken links. New registry pages start hidden in a
curated layout. Invalid stored layouts are reported, never overwritten by the
fallback navigation. Collapse choices use the original per-browser
`sidebar_section_open:<id>` keys.

`settings/addonSidebarVisibility` holds `everyone`, `dm`, or `hidden` per
`<addonId>:<route>` key. Pages without a saved choice show as `everyone`, which
still follows each add-on's own role restrictions; the DM can limit them to DM
view or hide them. An optional host navigation filter runs after the existing
generation and role checks, so settings cannot grant access. Layout and changed
visibility preferences save atomically with separate opening revisions, keeping
inactive route keys. Changing a package's route identity gives it a new key, so
an earlier choice for that page no longer applies.

The production browser scenarios in `chrome-settings.browser.mts` and the unit
checks in `campaign-chrome.test.ts` cover the controls, extensions, stale/deleted
revisions, upload retry, safe URL projection, role-filtered navigation, collapse
persistence, page/section drag, and mobile layout. The public Add-on API and
package descriptors are unchanged.

## Related services and boundaries

[Authentication and password settings](AUTHENTICATION.md) and campaign recovery
points are implemented by their owning application services. Planning import
publication is coordinated by the DM Tools worker through host add-on
transactions. The [campaign-bundle coordinator](../decisions/0001-campaign-bundle-imports.md)
retains a host-owned reviewed plan and composes both stores inside one SQLite
transaction with deferred event notifications. These policies remain above the
generic record store.

Value-transforming add-on collection migrations and extra relational query
indexes are [backlog ideas](../BACKLOG.md#ideas). Domain
policies belong above the storage layer, not in transport-handler SQL.

Native whole-host recovery archives and offline journaled restore are
documented in [`BACKUP_RESTORE.md`](BACKUP_RESTORE.md).
