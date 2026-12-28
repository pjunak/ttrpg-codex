# Add-on API v3

> Normative contract for the Go/TypeScript Add-on API v3 implementation.
> [`AUTHORING.md`](AUTHORING.md) is the concise authoring guide and
> [`contracts/addons/v3`](../../contracts/addons/v3) contains the exact
> machine-readable package and protocol schemas.

Add-on API v3 is a package, browser, worker, service, and lifecycle contract.
It is deliberately not a general-purpose plugin escape hatch. Add-ons receive
only declared host surfaces and capability-scoped handles, so the host can
explain, cancel, update, and recover their work.

The words MUST, MUST NOT, SHOULD, SHOULD NOT, and MAY describe compatibility
requirements. Machine-readable definitions live in
[`contracts/addons/v3`](../../contracts/addons/v3/README.md).

## What is available

| Area | Available |
| --- | --- |
| Package lifecycle | ZIP inspection and staging, permission and compatibility review, approval, activation, reload, disable, uninstall and start-up recovery. Only the selected build of each add-on is kept; older builds must be uploaded again to roll back. |
| Browser SDK | `addon`, `signal`, `capabilities`, `permissions`, `ui`, `data`, `content`, `services` and `i18n`. `ui.navigate` opens app pages ([navigation](#settings-navigation-events-and-logs)). Contributions also receive host context, navigation and edit guards. |
| Languages | `message-catalog.v1` files per language, inspected and served by the host; `ui.i18n` lends `context.i18n` for translations that follow the site's language ([message catalogs](#message-catalogs)). |
| Shared controls | `ui.controls.v1` lends `ui.enhance(ownRoot)` for native fields, searchable choices, states, actions, tabs and modal focus ([shared UI](../../docs/reference/UI_FOUNDATIONS.md)). |
| UI contributions | Routes, sidebar items, settings panels, article actions and sections, editor panels, named slots, wiki providers, graph views and graph contributors. |
| Workers | Native Go workers with lifecycle, health, cancellation, brokered service calls and package data. |
| Imports | Import adapters (`codex.import-adapter` v2) with reviewed preview and commit; the host's campaign-bundle adapter (v3) with contributor v1. |
| Saved-data updates | On update, the DM keeps compatible values or resets the add-on's data, with an optional backup download. |
| Diagnostics | Worker health, exit and request timing, redacted correlation references and tab-local browser failures in Settings → Add-ons. |

Not available: WASI workers, worker blob/event/network/progress calls, HTTP
endpoints, record renderers, custom graph node kinds, enum injection,
value-transforming data migrations, package signatures and OS resource limits.
The manifest schema rejects the unavailable surfaces and worker types; others
are listed as [backlog ideas](../../docs/BACKLOG.md#ideas).

The runtime composition in [cmd/codex](../../cmd/codex/main.go),
[browser SDK](../../frontend/src/addons/browser-sdk.ts), and
[worker dispatcher](../../internal/addons/workerhost/data.go) is authoritative
for available handles and methods. Use the owning references for exact limits.

## Design principles

The public [rule-details contract](../../docs/reference/RULE_DETAILS.md)
defines `ui.rule-details`, the component and the equivalent
`ui.showRuleDetails` operation. These extend API v3 without
making domain-specific character rules part of the host.

1. **Inspect before executing.** A package's requested authority and occupied
   surfaces are visible before any of its code runs.
2. **Stable IDs over implementation knowledge.** Host code addresses public
   contracts, contribution IDs, and collection IDs, never provider add-on IDs.
3. **Host-mediated effects.** Data, services, imports, blobs, outbound HTTP,
   and events pass through host authorization and tracing.
4. **Generation-scoped lifetime.** Every handle, request, subscription, and UI
   contribution belongs to one activation generation and expires with it.
5. **Reviewable mutation.** Imports, migrations, and generated suggestions are
   plans until a user or explicit policy commits them.
6. **Honest isolation.** A process boundary contains crashes; it is not
   described as a security boundary.
7. **Schema at every durable boundary.** Manifests, service payloads,
   collections, protocol envelopes, and HTTP models are machine validated.

## Package format

An add-on release is an immutable archive. Paths use `/`, are relative to the
archive root, and MUST NOT contain `..`, drive letters, symlinks escaping the
root, or case-colliding names. Install limits apply to compressed size,
expanded size, file count, individual file size, and manifest size.

The archive contains:

```text
addon.json                    required v3 manifest
checksums.json                required hashes of packaged files
web/                          optional prebuilt browser assets
worker/                       optional native worker binaries
contracts/                    service and collection JSON Schemas
content/                      immutable content sets
locales/                      message-catalog.v1 files, one per language
```

Every `runtime.ui.entry` is a `.js` or `.mjs` module and every
`runtime.ui.styles` item is CSS under `web/`. Browser modules may use
additional files from that subtree; `runtime.ui.mode` is always `integrated`.
Stylesheets read the host's design tokens (colours, type, spacing, radii,
shadows, motion and stacking layers) as CSS custom properties. The names in
[`design-tokens.json`](../../contracts/addons/v3/design-tokens.json) are public
and follow the active theme; use them without fallback values, never redefine
them, and prefix any custom property of your own with your add-on's name.
[`style-check.mts`](../../contracts/addons/v3/style-check.mts) checks a source
tree against these rules.
The host never serves worker binaries, contracts, content
sets, locale files, or package metadata through the browser asset route;
browsers get the inspected catalogs from their own route instead (see
[Content and localization](#content-and-localization)).

Production installation MUST NOT invoke npm, Go, Python, a shell, or any other
build tool. The release pipeline builds target artifacts before packaging.

### Manifest concepts

The strict manifest schema is
[`manifest.schema.json`](../../contracts/addons/v3/manifest.schema.json), with a
complete [reference package](../../contracts/addons/v3/examples/reference-addon.json).

The top-level declarations have distinct meanings:

| Declaration | Meaning |
|---|---|
| `compatibility` | Versions of the host, Add-on API, and worker protocol this package understands |
| `capabilities` | Host features that must or may exist; capabilities do not grant authority |
| `permissions` | Reviewed authority over resources or effects |
| `runtime` | Prebuilt TypeScript UI and optional worker artifacts |
| `contributions` | Stable UI or HTTP surfaces the package may occupy |
| `collections` | Add-on-owned durable document collections and their schemas |
| `recordExtensions` | Add-on-owned state attached to records in a core collection |
| `services` | Versioned contracts provided or consumed |
| `content` | Immutable host-indexed datasets |
| `dependencies` | Identity-specific collaboration that cannot be expressed as a service |

Unknown required capabilities prevent activation. Unknown optional
capabilities are reported and ignored. A permission is never inferred from a
capability, contribution, or dependency.

### Stable namespaces

The following IDs become durable once released:

- add-on ID;
- contribution ID within the add-on;
- collection ID within the add-on;
- content-set ID within the add-on;
- service contract ID and major version.

Renaming display text is harmless. Reusing a durable ID for different semantics
is a breaking change. Add-on storage is namespaced by stable ID, never by an
installation path or display name.

## Trust and runtime profiles

### Integrated TypeScript UI

Reviewed UI code is loaded as ESM into the application realm. It can render
custom elements and use the scoped SDK. This is a lifecycle boundary, not a
security sandbox. Browser packages MUST be treated as trusted browser code;
install only add-ons whose code you trust.

### Native Go worker

A native worker is a normal target-specific executable supervised by the host.
It provides crash isolation, deadlines, resource monitoring, and a narrow API.
It is not a security sandbox by itself. Packages requiring untrusted native
execution need an additional operating-system sandbox that is outside the v3
minimum contract.

Go `plugin` modules are not an add-on profile.

## Installation and lifecycle

Each add-on has one durably selected active generation. Other saved packages
remain inactive. The implemented administrative sequence is:

```text
upload/download -> inspect and stage -> review exact changes -> approve -> activate
```

Inspection validates archive bounds, checksums, schemas and declared artifacts
without running package code. Staging alone grants no execution authority.
Review binds the exact candidate, current state, grants, dependencies, source
choices and schema blockers. Approval and activation recheck that immutable
proposal; any relevant state change requires another review.

A direct single-package switch preserves the prior runtime when candidate
startup or commit fails. A reviewed change affecting consumers uses the
[coordinated cold transition](../../docs/reference/PACKAGE_LIFECYCLE.md#coordinated-cold-activation):
stop the graph, commit the selected target, then recover in dependency order.
A recovery failure after commit leaves that selected generation recorded and
reports failure; it does not guarantee uninterrupted previous workers or
silently select an older package. Browser generations also restart as a whole.

Rollback reuses exact-package review and current data compatibility checks.
Reviewed disable previews transitive required dependents, optional consumers,
stop order and remaining restart attempts, then commits the exact disabled set
through the cold coordinator. It preserves packages, grants, sources and authored
data; re-enabling uses activation review. The single-package expected-revision
primitive still refuses live dependents. Reviewed uninstall disables required
dependents, unregisters the package and preserves
its data/history and saved generations. Restaging requires ordinary review.
See [the lifecycle owner](../../docs/reference/PACKAGE_LIFECYCLE.md).

Incompatible saved data blocks activation until the DM chooses, in the update
confirmation, to keep compatible values or reset the add-on's data (with an
optional backup download). There are no value-transforming migrations.
Permanently deleting an add-on's data is an offline maintenance command.
Crash-loop suppression is in memory; there is no persistent quarantine command.
Saved package archives are cleaned up automatically by the lifecycle owner. Never simulate lifecycle changes by changing package files or database rows.

## Browser SDK

An integrated entry module exports one activation function:

```ts
export async function activate(context: AddonContext): Promise<void | Disposable> {
  // Define custom elements, bind declared contributions, and acquire handles.
}
```

The host supplies a fresh context for every generation:

```ts
interface AddonContext {
  readonly addon: {
    readonly id: string;
    readonly version: string;
    readonly generation: string;
  };
  readonly signal: AbortSignal;
  readonly capabilities: CapabilityApi;
  readonly permissions: PermissionApi;
  readonly ui: UiApi;
  readonly data: DataApi;
  readonly content: ContentApi;
  readonly services: ServiceApi;
  readonly i18n: I18nApi; // Requires ui.i18n.
}

interface Disposable {
  dispose(): void | Promise<void>;
}
```

The actual SDK is generated and versioned; these excerpts define its shape,
not a hand-copied source file.

### Contribution binding

The manifest declares a contribution before activation. Runtime code binds a
custom element or handler to that declared ID:

```ts
context.ui.bind("planner.route", {
  kind: "element",
  tag: "dm-tools-planner-page",
});
```

The host rejects undeclared IDs or surfaces. Contributions receive documented
properties and emit documented `CustomEvent` payloads. They MUST NOT depend on
private host selectors, global variables, string action names, or raw HTML
injection.

The initial binding shapes are discriminated and host validated:
`{ kind: "element", tag }` for visual custom-element surfaces,
`{ kind: "action", run }` for article actions, and
`{ kind: "model-provider", provide }` for graph views, contributors, and wiki kinds.
Sidebar declarations are navigation metadata and do not bind executable code.
The host publishes that metadata automatically after graph validation; add-on
modules MUST NOT call `context.ui.bind()` for sidebar declarations.
Route metadata is exact `{ "path": "segment[/segment]" }`; paths use lowercase
letters, digits, and internal hyphens and never start with `/`. Sidebar
metadata is exact `{ "route": "local.route-id" }` and may only name a route
declared by the same add-on generation. The browser exposes the resulting page
under the host-owned `/addons/<addon-id>/<path>` namespace. It does not accept
manifest-provided URLs, executable click handlers, cross-add-on targets, or a
sidebar link whose route is not active for the current role.
Every callback is wrapped in the generation abort signal.

Each mounted visual element, in either UI mode, receives a scoped
`codexContribution.edits` handle:

```ts
edits.set({ dirty: true, saving: false, retainOnQueryChange: true });
```

Only `dirty`, `saving`, and optional `retainOnQueryChange` booleans are accepted.
The guard retains flags; optional transient handoffs are described below.
Publish state when a draft changes, is saved or discarded, and when a write
starts or finishes. The shell asks
before leaving or signing out with dirty views and blocks those actions while
a write is in progress. Browser reload/close uses the browser's own unsaved-edit
prompt; it is a warning, not draft persistence or a guarantee against closure.
Forced generation or authority teardown is never delayed by these flags.

Handles belong to one mounted instance, survive ordinary context refresh, and
expire on removal or generation abort. A stale handle cannot affect another
mount. All mounted views contribute independently to the shell guard. By
default a route query change also requires confirmation. A route may set
`retainOnQueryChange: true` only when it preserves all drafts across its query
updates, including invalid targets. This exemption applies only to that same
route's dirty state; it never exempts a pending write or another mounted view.

### Pending record edits during generation replacement

`article-section` elements mounted for a campaign record receive
`edits.handoff` ([public types](../../contracts/addons/v3/contribution-edits.d.ts));
other outlets do not.

```ts
const recovered = edits.handoff?.take(); // detached, once per mounted instance
edits.set({ dirty: true, saving: false });
edits.handoff?.checkpoint({ version: "my-edit.v1", revision, inputs, request });
```

Checkpoint only pending domain input, the original saved base/revision, and exact
uncertain request identities. The host copies plain JSON immediately and rejects
non-finite numbers, executable/accessor values, non-plain objects, cycles, sparse
arrays, forbidden prototype keys, more than 2 MiB of UTF-8 JSON, depth above 40,
or more than 100,000 values. `undefined` clears the checkpoint. Invalid updates
leave the previous valid checkpoint unchanged. Clear the checkpoint and flags
after saving or deliberate discard.

A dirty or saving instance transfers its latest checkpoint only when its
generation stops for reload or update. The same outlet, add-on, contribution
and record can receive it, including when the package generation is unchanged.
The navigation guard stays dirty, with saving reset to false, between mounts;
a failed mount retains the copy and shows a localized waiting notice. A replacement
that only understands edit flags cannot clear an unclaimed handoff: the guard
and notice remain until it explicitly takes, replaces or clears the checkpoint.
A successful `take()` does not confirm a save. Keep the inherited guard and
checkpoint while checking saved state, including when that read fails.

The replacement must validate its own checkpoint version, check the current
actor/role and record through fresh authorized handles, and visibly distinguish
pending input from saved state. Preserve original revisions and uncertain
operation IDs. Do not silently replay commands, approve a new import preview,
or rebase non-idempotent actions onto another editor's revision. An old
generation's SDK handles remain aborted and cannot read or update the handoff.

Copies exist only in the current page's memory. They clear on ordinary removal,
record departure, outlet/authority disposal, disable/uninstall, or removal of
the contribution from the settled graph. They do not survive page reload,
closure, another tab, or another actor, and do not replace add-on persistence,
history or backup. Unsubmitted dialog-only values must be explicitly included
by the owning add-on if it wants them covered.

### Route and record contexts

Route elements in either UI mode receive a frozen `codexContribution.host`:

```ts
interface AddonRouteHostContext {
  readonly contractVersion: "addon-route-context.v1";
  readonly locale: string;
  readonly query: readonly (readonly [string, string])[];
  readonly recordReferences?: {
    readonly ready: boolean;
    readonly truncated: boolean;
    readonly records: readonly { readonly collection: string; readonly id: string; readonly label: string; readonly href: string }[];
  };
}
```

An optional `?key=value` suffix supplies decoded, ordered query pairs; repeated
keys remain separate. The host matches only the exact registered path before
`?`, and keeps an unchanged route element/frame mounted across query or locale
updates. Consumers validate their own supported parameters and must not reset
an unchanged editor on every context assignment. Query values carry no record
access or write authority. Reads still use the generation-scoped public SDK.

`recordReferences` is present only for routes with approved `core.data.read`
grants for supported campaign collections. It contains names and host-built
page links (`/<collection-page>/<encoded key>`) from the current role-visible
campaign snapshot, restricted to those grants. It includes no record bodies, revisions, or write authority. The host
refreshes the context when that snapshot changes without replacing the mounted
editor. `ready: false` means no campaign snapshot is available; an empty ready
list means there are no matching visible records. At most 1,000 records and
48,000 UTF-8 bytes of serialized entries are included, with labels limited to
200 UTF-16 code units; `truncated` reports omissions. This is a bounded picker
catalog, not proof that an omitted record was deleted. Consumers must preserve
unavailable saved references when editing unrelated fields.

The page address (path and query) is limited to 4,096 UTF-8 bytes, with at
most 32 pairs, nonempty keys of at most 64 UTF-16 code units and values of at
most 1,024. Malformed percent escapes/UTF-8 and decoded control characters are
rejected. `+` decodes to a space. Parameters are navigation input; they reach
the server and its logs like any URL, so they must not contain secrets.

An `article-section` declaration targets one core record collection with
`config.collection`. Its custom element receives the ordinary generation and
contribution fields plus a frozen `codexContribution.host` value:

```ts
interface RecordContributionHostContext {
  readonly kind: "campaign-record";
  readonly locale: string; // The reader's interface language, a BCP 47 tag.
  readonly collection: string;
  readonly key: string;
  readonly revision: number;
  readonly value: unknown;
  readonly canEdit: boolean;
}
```

The host refreshes this property when the authoritative record revision or
browser language changes. A language update keeps the mounted element and its
drafts.
Add-ons must persist their own state through a declared
`recordExtension`; the projected core value is read-only and never contains
another add-on's extension data.

Initial surfaces cover existing suite needs:

| Surface | Purpose |
|---|---|
| `route` | Application page under an add-on route namespace |
| `sidebar` | DM or player navigation item |
| `settings` | Named panels in the add-on's own Settings → Add-ons tab |
| `article-action` | Contextual action for a visible record |
| `article-section` | Additive schema-backed section on a record page |
| `editor-panel` | Structured editor extension |
| `slot` | Named host composition point |
| `wiki-kind` | Bounded wiki reference and optional search provider |
| `graph-view` | Named graph view with a bounded model provider |
| `graph-contributor` | Additive nodes and edges for an existing graph view |

A `slot` contribution without a named `slot` config appears under Campaign
tools on the campaign overview and receives
`{ contractVersion: "overview-context.v1", locale }`.

Any future override must use a versioned serializable renderer contract and
explicit selection policy. There is no current override/renderer-selection
implementation; ordinary article sections and editor panels are additive.

### Add-on settings

A `settings` contribution binds a custom element. The host lists its localized `label` in the owning add-on's tab in
Settings → Add-ons, alongside its sourcebook and provider controls when
available. Panels follow declaration `order` and normal registry ordering. The host filters declarations by
session role and granted capabilities. Add-ons without visible settings
have no empty settings outlet; player views contain only their available settings,
without installation, credential, sourcebook, or provider administration.

`/settings/addons` opens the add-on category. The stable
`/settings/addons/<addon-id>` link selects that add-on's tab. An absent,
disabled, loading, or role-inaccessible target shows an unavailable message;
links never confer access. No additional route contribution is required.

Each settings element receives this frozen `codexContribution.host` context:

```ts
interface AddonSettingsHostContext {
  readonly contractVersion: "addon-settings-context.v1";
  readonly locale: string;
  readonly role: "dm" | "player";
}
```

The role describes presentation, not write authority; the server checks every
data or service operation. Use the existing generation-scoped data/service
handles for persistence, schema validation, revisions, and errors. This
surface adds no generic settings storage or server-configuration access.
Label each panel's scope clearly: personal preferences, shared campaign
settings, or read-only information. Role-visible public data is shared data,
not a personal preference store. Host GitHub secrets remain in the credential
manager and must not be requested or stored by contributed settings.

Panels mount on the first visit to their tab. Switching tabs preserves mounted
elements, frames, and draft values while the category remains mounted. Publish
`codexContribution.edits.set({ dirty, saving })` on every edit and save
transition. Category and shell navigation ask before discarding dirty views;
saving blocks navigation. Local package activation, reload, disable, uninstall,
and source/provider application also check these flags before changing the
runtime. Mount retries preserve successfully mounted sibling panels.

Generation replacement, disable, uninstall, authority loss, or leaving the
category disposes the outlet and retires its edit handles. The current browser
runtime restarts its entire add-on graph when that graph changes. A forced
update from another session can therefore discard unsaved drafts in other
add-ons too; the host cannot persist their contents. Durable settings remain
under their existing storage contract.
Elements must clean up subscriptions/requests on disconnect and generation
abort, and preserve drafts when an unchanged context is reassigned.

### Record editor and map panels

Declare `editor-panel` with exact config
`{ "contractVersion": 1, "collection": "locations" }`, or `slot` with
`{ "contractVersion": 1, "slot": "map:pin:panel" }`. Both accept optional
localized `labels`. Editor collections must have a core record page. The map
slot belongs to the selected saved location's read-only details. Both require
an approved `core.data.read` grant for that collection and an allowed role.
DM Tools' related-planning map list is a first-party consumer.

Elements receive this frozen context:

```ts
interface RecordHostContext {
  readonly contractVersion: "record-context.v1";
  readonly locale: string;
  readonly readOnly: boolean;
  readonly record: {
    readonly collection: string;
    readonly id: string;
    readonly revision: number;
    readonly label: string; // At most 200 characters.
    readonly href: string;
  };
}
```

Only the current role-visible saved record's identity is projected; no body,
draft fields, hidden record catalog, or host internals are included. Record
changes retire the old outlet. Disappearance, role loss and generation
replacement remove its panels and edit handles. A refreshed revision/context
on the same record must not overwrite an add-on's unsaved draft or rebase its
write revision.

Map panels are read-only: show related information and navigation, with no
mutations or editable controls. Editor panels mount below the core form for
existing records, with their own labeled Save and Discard actions. Use current
data/extension APIs and exact revisions. Publish `edits.set` transitions and
clean up requests/subscriptions on disconnect and generation abort. A core
Save saves only core fields; the host keeps the editor open while an add-on
has unsaved changes. An add-on save failure retains that add-on's draft and
does not undo a successful core save. There is no combined save transaction,
arbitrary core-field injection, or automatic serialization of panel inputs.
New records must be saved before editor panels can attach.

### Markdown for integrated add-ons

Require capability `ui.markdown` and create the host-owned integrated component:

```ts
const prose = document.createElement("codex-addon-markdown") as HTMLElement & {
  source: string;
};
prose.source = savedMarkdown;
container.append(prose);
```

The reactive `source` property accepts a string of at most 200,000 characters.
It uses the host's safe Markdown renderer for headings, lists, tables, code,
emphasis, links, images and supported inline formatting. Raw HTML stays text;
unsafe URLs do not become links. Heading IDs are unique per component. The
component receives no campaign data, so wiki references never link campaign
records: each `[[Label|kind:id]]` becomes a [rule-details](../../docs/reference/RULE_DETAILS.md)
link resolved through the active [wiki providers](#wiki-references-and-library-search),
and a reference no provider resolves says so when opened. Invalid/oversized
input shows an error without truncating or changing stored text. It is a
browser component, not an HTML-returning service.

### Markdown writer for integrated add-ons

Require capability `ui.markdown-editor` and create the host's writer:

```ts
const writer = document.createElement("codex-addon-markdown-editor") as HTMLElement & {
  value: string;
  name: string;
  label: string;
  maximumLength: number;
  disabled: boolean;
};
writer.name = "description";
writer.label = "Description";
writer.value = savedMarkdown;
writer.addEventListener("markdown-change", (event) => {
  draft = (event as CustomEvent<{ value: string }>).detail.value;
});
form.append(writer);
```

It is the campaign writer (formatted, Markdown and preview views, the
full-screen writer) without campaign data or local draft storage. A field
named by `name` carries the Markdown, so `new FormData(form)` reads it like a
textarea. `maximumLength` defaults to 200,000 characters. `markdown-save`
fires for Ctrl+S and the full-screen writer's Save button. The element marks
itself `data-ui-skip`, so `ui.enhance` leaves its own controls alone.

Links go only to add-on references. Selecting text shows a small toolbar with
"Link to…"; right-click, Ctrl+K and typing `[[` open the same search over the
active wiki providers that declare `search: true`. A chosen match keeps the
selected words and points at the match's `hint`, written as
`[[selected words|kind:id]]`. A match without a hint is written by its label.

### Wiki references and library search

Declare a `wiki-kind` contribution with exact config:

```json
{ "contractVersion": 1, "kinds": ["spell", "armor"], "search": true, "preview": true }
```

`kinds` contains 1–64 unique lowercase kind slugs. `search` and `preview`
default to false. Bind
`{ kind: "model-provider", provide(request, { signal }) }` in either UI mode.
The [wiki-links schema](../../contracts/addons/v3/wiki-links.schema.json)
defines the versioned JSON boundary. The host sends one of:

```ts
{ contractVersion: "wiki-links.v1", operation: "resolve", references: [
  { label: "Shield", hint: "spell" },
  { label: "My ward", hint: "spell:shield" }
] }
{ contractVersion: "wiki-links.v1", operation: "search", query: "shield", limit: 20 }
```

References are requested only for displayed article text/editor previews after
the core wiki resolver finds no match. Typed hints are offered only to providers
declaring that kind; untyped labels are offered to all active wiki providers.
Providers receive the requested label/hint, never the article, campaign, or
record key.

Return only unique matches (omit missing/ambiguous references):

```json
{ "contractVersion": "wiki-links.v1", "matches": [
  { "index": 0, "target": { "route": "library.route", "query": [["kind", "spell"], ["id", "shield"]] } }
] }
```

For resolve, `index` is the reference's position. Search uses unique indices
below the requested limit and requires a plain-text `label` (1–200 characters);
optional `description` is plain text of at most 500 characters (write wiki
links as their words and leave tables out). An optional search `hint`
(`kind:id`, at most 300 characters, the kind one of the provider's declared
kinds, without `[`, `]` or `|`) names the exact entry, so a writer can link
other words to it; resolve responses must omit it. All returned targets must name
an active, role-visible route contribution in the provider's own generation.
The host constructs and validates the URL; providers cannot supply arbitrary
URLs. Query strings follow the ordinary route query limits. Responses are
bounded to 48,000 UTF-8 bytes; duplicate/out-of-range indices, invalid targets,
control characters and unknown fields reject the response as a whole.

#### Preview cards

A provider declaring `preview: true` also answers, for a reference it resolved:

```ts
{ contractVersion: "wiki-links.v1", operation: "preview", reference: { label: "Shield", hint: "spell" } }
```

with `{ "contractVersion": "wiki-links.v1", "preview": { … } }`, or without
`preview` when it has no card. The host asks only the provider that resolved
the reference, the first time a reader hovers, focuses or opens it, and caches
the card like resolved links. The card (`WikiPreview` in
[browser-sdk.d.ts](../../contracts/addons/v3/browser-sdk.d.ts)) is data the host
lays out; it never carries HTML:

```json
{ "title": "Fireball", "kind": "Spell", "subtitle": "Level 3 Evocation",
  "badges": [{ "label": "Concentration", "tone": "accent" }],
  "tiles": [{ "label": "Casting time", "value": "Action" }, { "label": "Range", "value": "150 ft" }],
  "pairs": [{ "label": "Classes", "value": "[[Sorcerer|class:sorcerer]], [[Wizard|class:wizard]]" }],
  "body": "A bright streak flashes from you…", "more": false }
```

`title` is required. `tiles` (up to 12) are the main facts, `scores` (12) small
equal cells such as ability scores, `pairs` (16) label/value lines and `steps`
(40) a dense two-column list; each item has a `label` (60 characters), `value`
(1,000) and optional `note` (120); a `[[Label|kind:id]]` reference in a
`value` opens its own card over this one. `badges` (8) take a tone: `neutral`,
`accent`, `positive`, `info`, `special` or `danger`. `body` is Markdown up to
12,000 characters, rendered by the host's safe renderer, whose references open
the same way. Set `more` when the full entry has more than the card.
`footnote` (120) is a minor fact the card shows small in its bottom corner,
such as an item's price; leave the sourcebook to the full entry. Texts other
than `body` are single-line plain text. Show the
rules a reader needs at the table and leave lore, tables and repeated facts to
the full entry, which the card's title opens. A consumer that passes its own
`summary` or explanation to [rule details](../../docs/reference/RULE_DETAILS.md)
keeps it instead of the card; a failed or missing preview falls back to the
resolve `description`.

Only one matching provider may resolve a reference. Multiple matches remain
unresolved instead of choosing an installation-order winner. Failures offer
Retry, while ordinary campaign links and healthy search groups remain usable.
Requests have a ten-second deadline, combine view/generation abort signals,
and discard late results after replacement, role changes, or detach. The host
batches references (up to 100 per request), caches them for the mounted view,
and clears results on binding changes. Search is debounced, limited to 20
results per provider, and cancels superseded terms. No library integration is
hard-coded to an add-on ID.

### Timeline slots

Timeline extensions use the `slot` surface with exact config:

```json
{ "contractVersion": 1, "slot": "timeline:card:extra" }
```

Supported names are `timeline:toolbar`, `timeline:column:header`,
`timeline:column:footer`, and `timeline:card:extra`. Bind a custom element in
the usual way. The host mounts these additive slots in the existing session
board, outside event links and core editing controls. Named timeline slots do
not also appear in the dashboard's Campaign tools outlet. Core card replacement
and arbitrary fragment/DOM overrides are not part of this contract.

Elements receive frozen `codexContribution.host` values with this shape:

```ts
interface TimelineContributionHostContext {
  readonly contractVersion: "timeline-context.v1";
  readonly locale: string;
  readonly slot: "timeline:toolbar" | "timeline:column:header"
    | "timeline:column:footer" | "timeline:card:extra";
  readonly editing: boolean;
  readonly sitting: number | null;
  readonly events: readonly { readonly key: string; readonly revision: number }[];
  readonly truncated: boolean;
}
```

`locale` is the reader's interface language, and the host reassigns the
context when it changes. Toolbar context has `sitting: null` and no event references. Column and card
contexts identify their displayed session and events; a card has at most one
reference. References require an approved `core.data.read` grant for `events`
and must still exist in the latest role projection, even while the user keeps
an older order draft. The revision identifies the displayed record snapshot;
`editing` and `sitting` describe the current UI, including unsaved ordering.
They do not grant write authority or confirm that a draft has been saved.
Record bodies, hidden references, credentials, and host DOM are never passed.
The host limits each context to 256 references and 24,000 JSON bytes for the
references, setting `truncated` when this bound omits references.

The host reassigns the context property on changes. Use an accessor or reactive
property to observe it, preserving the user's in-progress widget state.
Ordinary refresh retains the mounted element/frame. Unopened columns and cards
start their widgets when first visible; started widgets remain mounted until
their slot is removed, navigated away from, or its role/generation changes.
Clean up component resources on disconnection as well as generation disposal.
Add-on controls cannot initiate core event dragging or enter the core order
transaction. Author narrow widgets that fit the board's design.

### DM dashboard

The stable `/dm` route accepts additive `slot` contributions with exact config
`{ "contractVersion": 1, "slot": "dm:dashboard" }`. Bind a custom element
through the usual UI contract. The host checks
DM authority before mounting this outlet, even if the manifest
declares broader roles. It passes the frozen host context
`{ contractVersion: "dm-dashboard-context.v1", locale }`, with updates when the selected language changes. It passes no campaign
bodies; add-ons read their own collections through the public SDK.
These named slots do not also appear on the campaign overview.

Successful contributions appear directly below the DM panel heading, without
generic contribution headings or cards. The host owns slot lifetime and keeps
unchanged widgets connected during campaign refresh. Leaving the route,
changing role, replacing a generation, or disabling it disposes the old outlet.

Below the contributions the host always shows hidden-record counts. Once a
browser add-on is loaded, or starting them failed, it also shows browser add-on
status, with a reload action while an add-on is not ready. When no
dashboard mounts, or an add-on reports a display failure, the host also links
to active role-allowed add-on routes, independent of the optional sidebar
preference. A dashboard should therefore link its own add-on's tools. None of
this replaces the administrative package inspector or the add-on's own
workflow pages.

### Mind Palace graph providers

The implemented `graph-view` and `graph-contributor` surfaces bind
`{ kind: "model-provider", provide(request, { signal }) }`. The host renders
their models with the existing Mind Palace cards, filtering, zoom, keyboard
controls, and browser-local movement. Add-ons do not receive graph-library
objects or modify core nodes/edges.

A named view declares exact config `{ "contractVersion": 1 }`. It appears as
a role-visible tab at `/graph/addons/<addon-id>/<contribution-id>`.
A contributor declares exact config
`{ "contractVersion": 1, "view": "relationships" }`; `factions` and `mysteries`
are the other supported targets. Timeline extensions use the slot contract
above. Graph contributors to other add-on views are not yet supported.

The request is `{ contractVersion: 1, viewId, coreNodes }`. For named views,
`viewId` is `addon:<addon-id>:<contribution-id>` and `coreNodes` is empty.
For core views, each reference is `{ id, kind, key }`: an opaque endpoint ID,
the singular core kind, and the stored record key. References are limited to
the current role projection AND the provider's approved `core.data.read`
resources. No record bodies or unrelated nodes are included. At most 512
references, with a combined JSON byte size of 24,000, are sent; missing
references must be treated as unavailable, not inferred. Providers without
core read grants can still contribute standalone cards.

The response follows
[`graph-model.schema.json`](../../contracts/addons/v3/graph-model.schema.json):

```json
{
  "contractVersion": 1,
  "nodes": [{
    "id": "clue", "label": "Northern road", "summary": "Follow the old tracks.",
    "color": "#987442", "position": { "x": 300, "y": 0 },
    "detail": { "route": "notes.route" }
  }],
  "edges": []
}
```

Node IDs and edge IDs are unique within their respective response arrays.
Edges require `id`, `source`, `target`, `type` (filter label), and `label`;
optional `color` and `style` choose hex colors and solid/dashed/dotted lines.
An endpoint is exactly `{ "node": "clue" }` for a node in the same model or
`{ "core": "<id from request>" }`. Unknown endpoints reject the whole response.
The host namespaces node IDs, edge IDs, and edge types by add-on and
contribution, retaining identity across generation replacement. Optional
`detail.route` must name an active, role-visible route in the same generation.
Arbitrary URLs, HTML, styles, callbacks, and cross-provider endpoints are not
accepted. `summary` is plain text and supplies both the card description and
accessible label. Cards without a detail route remain keyboard-selectable.

Each JSON response is limited to 48,000 UTF-8 bytes, 250 nodes, and 500 edges.
The host invokes at most eight matching providers in registry order; excess,
invalid, failed, and timed-out providers get a visible failure with Retry.
Healthy providers and the core graph remain usable. Providers must observe
the invocation signal and finish within ten seconds. Navigation, campaign
refresh, role changes, disposal, and generation replacement cancel outstanding
work; late results cannot restore stale content. Models are re-requested when
the campaign or contribution registry changes. There is no provider-driven
invalidation API yet. Default positions apply only to unsaved nodes; the host
never writes node movement to campaign or add-on records.

### Data handles

Data APIs are collection and revision aware:

```ts
const notes = context.data.collection<Note>("dm_notes");
const current = await notes.get(noteId, { signal: context.signal });

await notes.put(noteId, nextNote, current.revision, {
  signal: context.signal,
});

await context.data.transact([{
  operation: "delete",
  kind: "collection",
  dataId: "dm_notes",
  key: obsoleteNoteId,
  expectedRevision: obsoleteRevision,
}], { signal: context.signal });
```

Core collections are addressed by public contract IDs and separately granted
permissions. Add-on-owned collection names are automatically scoped to the
caller. Queries are structured, bounded, and schema checked; the SDK does not
accept raw SQL or host filesystem paths.

DM and system callers can protect invariants that depend on multiple documents
or collections. Query with `includeDataRevision: true` to receive `dataRevision`
alongside `documents` and `nextCursor`. Pass that revision as
`expectedDataRevision` on subsequent pages; a changed collection returns a
conflict instead of a mixed page. The revision covers the entire data set,
including records outside a query filter. Zero means never written; emptying
a previously written collection does not reset its revision.

Pass the observed read dependencies to
`context.data.transact(mutations, { signal, expectedDataSets })`, where
`expectedDataSets` is an array of `{ kind, dataId, revision }`. Each of up to 256
entries must name a distinct declared collection or record extension and carry
a nonnegative integer revision. Dependencies need not be mutated. The host
checks all of them in the same SQLite transaction before any write. A conflict
publishes no documents, revision increments, audit entries, or events. Exact
per-document `expectedRevision` values remain required. Keep the original
read dependencies with a reviewed plan; do not refresh them at commit time.

These options use the existing v1 data request contracts. Responses include
`dataRevision` only when requested by either query option, preserving older
strict decoders. Clients requiring guards must reject missing revision data;
they must not retry without guards. Players cannot request data-set revisions
or guards because these could reveal changes to hidden extension records.
Collection guards do not cover core-record changes or package content.

Ordinary per-record add-on state uses a separately declared extension handle
rather than being merged into the core record body. Retained, worker-authorized
extensions use their command service instead of browser writes:

```ts
const annotations = context.data.recordExtension<LocationAnnotations>(
  "locations",
  "annotations",
);

await annotations.put(locationId, nextAnnotations, expectedRevision, {
  signal: context.signal,
});
```

The host stores this value under `(target collection, record ID, add-on ID,
extension ID)`. The add-on can write only its own extension. Reading other core
fields or another add-on's extension remains separately permissioned. This
preserves the useful v2 `addonData` ownership rule without letting add-on JSON
change the core entity schema.

Browser data subscriptions use the host's shared event connection in both UI
modes. Feature-detect this optional method when supporting earlier v3 hosts:

```ts
const unsubscribe = context.data.subscribe?.((change) => {
  // Coalesce notifications and preserve dirty drafts and their opening revisions.
  if (change.reason === "reset" ||
      (change.kind === "collection" && change.dataId === "planning_items")) {
    scheduleAuthoritativeReload();
  }
}, { signal: contribution.signal });
// Explicit cleanup is also supported: unsubscribe?.();
```

`changed` contains only `reason`, `kind` (`collection` or `record-extension`),
and `dataId` within the subscribing add-on. `reset` contains only `reason` and
means a new connection, replay gap, or campaign recovery requires a fresh read.
No document keys, bodies, global revisions or other packages' changes cross
this API. Visibility follows the authenticated event audience; HTTP reads
remain authoritative. A callback may run for the caller's own writes or repeat
an invalidation. It is synchronous, must schedule/catch any asynchronous work,
and should not blindly retry writes. The generation signal, caller signal, or
returned disposer ends the subscription. Each host composition bounds listeners
to 1,024; a throwing listener is diagnosed independently.

### Immutable content handles

Package-owned reference data uses a separate read-only API. The host validates
and indexes every record before activation, then binds reads to the exact
archive-hash generation:

```ts
const rules = context.content.set<RuleRecord>("rules");
const shield = await rules.get("spell", "shield", {
  signal: context.signal,
});
const firstPage = await rules.query({
  kind: "spell",
  limit: 50,
  signal: context.signal,
});
```

`context.content.catalog()` describes available sets, immutable revisions,
record counts, kinds, schema digests, and optional source-group metadata.
Queries are deterministically ordered and bounded by record count and response
bytes. Their opaque cursor is meaningful only for that package generation and
query filter. Content handles cannot write package files or campaign state;
overlays and source-selection policy use host or add-on data instead.

### Services

Services exchange serializable schema-validated requests and responses:

```ts
const engine = await context.services.connect("dnd5e.rules-engine", {
  range: "^4.0.0",
  cardinality: "one",
  signal: context.signal,
});

const result = await engine.call("evaluate-character", request, {
  deadlineMs: 20_000,
  signal: context.signal,
});
```

No provider object or function reference crosses the broker. A handle records
the selected provider, contract version, binding revision, and generation.
When any of those becomes stale, calls fail explicitly with `STALE_BINDING`;
the host does not silently select a different single provider.

An optional service with no current provider returns a handle with
`available === false` and an empty `providers` list. Calling it fails with
`SERVICE_UNAVAILABLE`, so packages can keep an explicit standalone path. A
cardinality-many handle requires `providerAddonId` on each call; the ID must be
one of the providers captured by that handle. Browser modules call an
authenticated, CSRF-protected HTTP boundary that enters the package manager's
stored exact-generation handle and the service broker's request/response
schemas.

Browser code may explicitly add its own worker provider to discovery:

```ts
const adapters = await context.services.connect("codex.import-adapter", {
  range: "^2.0.0", cardinality: "many", includeOwn: true,
  signal: context.signal,
});
```

`includeOwn` is an optional boolean, false by default. The active manifest must declare the exact consumer requirement
and a compatible `worker` provider for that contract. The extra provider is
always the caller's own active generation, with binding revision `0`; callers
cannot name another package as their own. An absent own provider leaves the
ordinary optional result intact. External provider selection and operator
bindings remain unchanged. A `one` connection with both an external and own
provider is ambiguous; use `many` and select from the returned handles.

To reach only your own worker, for example the service behind your own UI,
require capability `services.own` and use `own`:

```ts
const sheets = await context.services.own("dnd5e.character", { signal: context.signal });
const loaded = await sheets.call("load", request);
```

The manifest must provide that contract with `transport: "worker"`; no consumer
declaration is needed and calls need no `providerAddonId`. The handle's `range`
is the provided version, and `available` is false while the worker is stopped.
A contract used only this way needs no other package to consume it, but
signed-in clients outside the browser can still call it (see below); version
it like any contract another program relies on.

Signed-in clients that are not add-ons, such as the Android companion, reach
any worker service by contract through the host's
[client API](../../docs/reference/CLIENT_API.md#add-on-services), acting as the
session's DM or player. Treat every method as callable by any signed-in session
and check the actor it receives.

This is browser discovery, not an additional permission or a worker dependency.
Workers continue to exclude themselves from service resolution and initialization
bindings. Own-worker calls retain schema validation, deadlines, idempotency,
host-issued actor lineage, cancellation, and generation checks before and after
execution. The worker must enforce the method's actor requirements; an installed
DM Tools worker accepts import methods only for a host-issued DM actor.

Worker conflicts return `409 CONFLICT`, missing/expired resources return
`404 NOT_FOUND`, and forbidden operations return `403 FORBIDDEN`. Validation,
rate limits, cancellation, timeouts and unavailable providers also retain stable
host error codes. A browser call rejects with a `ServiceError` whose `code` is
that host code; branch on `code`, never on the error message.

Worker error messages and details are not copied into browser responses, with
one exception: when a worker rejects with `INVALID_REQUEST` or
`VALIDATION_FAILED` and sets the string `details.issue` (see
[Errors](#errors)), the browser's `ServiceError` has that text as `issue`. The
host makes it one line: control, format (including bidi) and line-separator
characters become spaces, runs of whitespace collapse, and text over 300
characters is cut to 299 plus `…`. Show `issue` next to your own message, as
text only (`textContent`), never as HTML or Markdown:

```ts
try {
  await importer.call("preview", request, { providerAddonId, signal });
} catch (error) {
  const issue = (error as Partial<ServiceError> | undefined)?.issue;
  notice.textContent = issue === undefined ? previewFailed : `${fixThisProblem} ${issue}`;
}
```

After a failed or uncertain single-use commit, inspect current state
and obtain a new preview rather than replaying a consumed token.

Installed provider declarations and operator bindings survive a host restart;
live generations and callable transports do not. A provider is unavailable
until the matching package generation completes activation again. This avoids
advertising a dead pre-restart worker from durable state.

Each `services.provides[].schema` path points to a service document rather than
directly to one payload schema:

```json
{
  "$schema": "https://junak.eu/ttrpg-codex/contracts/addons/v3/service-document.schema.json",
  "contract": "dnd5e.rules-engine",
  "version": "4.0.0",
  "allowsExclusive": false,
  "methods": {
    "evaluate-character": {
      "requestSchema": "contracts/character.request.schema.json",
      "responseSchema": "contracts/character.response.schema.json",
      "maxDeadlineMs": 20000,
      "idempotency": "none",
      "errors": ["INVALID_REQUEST", "UNAVAILABLE", "VALIDATION_FAILED", "STALE_BINDING"]
    }
  }
}
```

The manifest and document contract/version must match exactly. The host
compiles method schemas from verified package resources before activation and
binds that immutable registry to the exact live generation; a consumer cannot
supply replacement validators. `maxDeadlineMs` is a hard method limit, so a
shorter caller or parent-context deadline wins. `none` rejects an idempotency
key, `optional` accepts one, and `required` rejects calls without one. Error
kinds are declared contract outcomes; transport and protocol errors remain
separate.

A provider with `transport: "content"` needs no worker. Its service document
may declare only the host-owned immutable-content methods:

| Method | Request | Result |
|---|---|---|
| `catalog` | `{}` | Set IDs, revisions, groups, schema digests, counts, and kinds |
| `get` | `{ setId, kind, id }` | One exact immutable record |
| `query` | `{ setId, kind?, cursor?, limit? }` | A bounded, deterministic page and optional next cursor |

The host routes those methods to the already validated index for the provider's
exact generation. The package still owns the service request and response
schemas, so normal broker validation, deadlines, idempotency policy, stale
handle checks, and operator selection apply. A consumer connects to the
contract; it must not identify or inspect the provider package directly.

### Settings, navigation, events, and logs

The activation context does not expose standalone `settings`, `navigation`,
`events` or `log` objects. Contribution contexts carry the reader's language
and role (`context.i18n` translates; see
[Content and localization](#content-and-localization)),
public navigation and edit guards. Add-ons choose their own settings storage
through permitted data APIs or personal browser state. `data.subscribe` supplies
payload-free invalidation, not arbitrary package event publication.

App pages are paths, such as `/locations/<encoded key>` or an add-on route at
`/addons/<addon-id>/<path>?<query>`. The host opens same-origin links to them
in place, so ordinary `<a href>` elements need no script. To navigate from
code, call `context.ui.navigate(href, { replace })` (host 2.1.0 and later). It
asks about unsaved edits first and returns false when the host refused.
`replace: true` changes only the query of the page that is showing, without
reopening it, for filters and selections. Add-ons must not write `location` or
`history` themselves, because the host then loses track of the shown page.

Scoped settings, event publication, job progress and add-on logging are not
available. Source and provider credential controls are host-owned.

## Worker protocol

### Transport and framing

Workers use bidirectional JSON-RPC 2.0. Native workers read stdin and write
stdout. Each UTF-8 JSON message is
framed as:

```text
Content-Length: <decimal byte length>\r\n
\r\n
<JSON bytes>
```

Headers and bodies have independent limits. Duplicate or malformed length
headers, invalid UTF-8, oversized messages, invalid JSON-RPC envelopes, and
output before initialization terminate the generation with a precise protocol
failure. Stdout contains only framed protocol messages. Human or structured
diagnostic output goes to stderr.

Protocol v1 accepts exactly one case-insensitive `Content-Length` header with a
positive decimal byte count. It requires CRLF line endings and rejects every
other header; extending the header block is therefore a negotiated protocol
change rather than something an old host silently ignores.

Framing and envelope failures use stable diagnostic codes:

| Code | Meaning |
|---|---|
| `HEADER_TOO_LARGE` | Header bytes exceeded the negotiated limit |
| `MALFORMED_HEADER` | Header syntax or CRLF framing is invalid |
| `UNSUPPORTED_HEADER` | A v1 frame included a header other than `Content-Length` |
| `MISSING_CONTENT_LENGTH` | No length header was provided |
| `DUPLICATE_CONTENT_LENGTH` | More than one length header was provided |
| `INVALID_CONTENT_LENGTH` | The length is empty, zero, or not decimal |
| `FRAME_TOO_LARGE` | The declared or encoded body exceeds the negotiated limit |
| `TRUNCATED_FRAME` | The stream ended before the declared body length |
| `INVALID_UTF8` | The body is not UTF-8 |
| `INVALID_JSON` | The body is not exactly one JSON value |
| `INVALID_ENVELOPE` | JSON does not match the negotiated JSON-RPC envelope |

The envelope schema is
[`protocol.schema.json`](../../contracts/addons/v3/protocol.schema.json).

### Initialization

The first request is `codex/initialize`:

```json
{
  "jsonrpc": "2.0",
  "id": "init-1",
  "method": "codex/initialize",
  "params": {
    "protocolVersion": "1.0.0",
    "addon": {
      "id": "dm-tools",
      "version": "1.0.0",
      "generation": "01J..."
    },
    "host": {
      "version": "2.0.0",
      "locale": "en",
      "timeZone": "Europe/Prague"
    },
    "grants": [],
    "services": [],
    "limits": {
      "maxFrameBytes": 4194304,
      "maxConcurrentRequests": 16,
      "defaultDeadlineMs": 5000
    }
  }
}
```

The worker returns its negotiated protocol version, implemented optional
capabilities, declared method versions, and health-check support:

```json
{
  "protocolVersion": "1.0.0",
  "capabilities": ["worker.health"],
  "methods": {
    "codex/health": "1.0.0"
  },
  "healthCheck": true
}
```

Capabilities must be unique, method names and versions must be non-empty, and
`codex/health` must have an explicit method version.

The host then sends `codex/start`, which returns `{ "ready": true }`, followed
by an initial `codex/health`, which must return `{ "status": "ok" }`. Later
health checks may report `ok` or `degraded` with optional structured `details`.
No domain request is sent until the initial health check succeeds. Graceful
termination uses `codex/shutdown`, after which the worker must exit without new
host calls.

Go workers should use `workerrpc.RunNativeWorker` as their process composition
root. It validates and answers the serialized startup sequence, creates the
concurrent generation-scoped peer, requires metadata on domain calls, serves
runtime health, and exits only after the shutdown response has been written.
The negotiated `maxConcurrentRequests` remains the zero-queue domain budget.
The Go peer additionally reserves one bounded slot in each direction for
metadata-free `codex/health` and `codex/shutdown`, so ordinary saturation does
not masquerade as worker failure. Other methods and requests with domain
metadata cannot use that slot. Health and shutdown retain their normal
cancellation, deadline and response validation. Rebuild native worker packages
against the updated SDK to receive the incoming reservation; no protocol,
schema, manifest or service-version change is required.
The handler factory receives the verified initialization snapshot and the peer
used by `NewAddonDataClient` and `NewServiceClient`; it must not make host calls
until `codex/start`:

```go
err := workerrpc.RunNativeWorker(ctx, workerrpc.NativeWorkerConfig{
    Reader: os.Stdin,
    Writer: os.Stdout,
    Methods: map[string]string{
        "service/codex.example/evaluate": "1.0.0",
    },
    HandlerFactory: workerrpc.NativeWorkerHandlerFactoryFunc(
        func(worker workerrpc.NativeWorkerContext) (workerrpc.RequestHandler, error) {
            services, err := workerrpc.NewServiceClient(worker.Peer)
            if err != nil { return nil, err }
            return newHandler(services), nil
        },
    ),
})
```

The native supervisor launches the exact executable selected from the
verified package; it does not invoke a shell or search `PATH`. Workers receive
only host-supplied environment entries and do not inherit the host process
environment. The supervisor serializes lifecycle and health calls. The shared
RPC peer and service broker provide concurrent domain calls, cancellation,
schema-validated routing, and generation-safe worker-to-host data and service
calls.

### Message metadata

Every domain request includes:

```ts
interface RpcMeta {
  requestId: string;
  correlationId: string;
  generation: string;
  deadline: string;          // RFC 3339 timestamp
  actor?: { role: "dm" | "player" | "system"; id?: string };
  idempotencyKey?: string;
  traceparent?: string;
}
```

Actor metadata originates from the host and is not a reusable credential. A
worker-to-host call only echoes claimed lineage; the host resolves that lineage
to its own authoritative actor, deadline, and correlation context before
authorization. Writing `actor.role = "dm"` never grants DM authority.

Workers MUST check cancellation and deadlines during long operations. Waiting
for the shared Go codec's serialized writer observes the call deadline. A
cancelled, wholly unsent request stays local and leaves the stream reusable.
After a complete request is sent, either peer sends the standard
`$/cancelRequest` notification with the JSON-RPC
message ID in `params.id`; this is distinct from `meta.requestId`. A late
response is discarded and recorded; it cannot resurrect a cancelled
transaction.

A write interrupted after publishing a frame prefix makes the transport
unusable. The codec MUST NOT append another frame to that prefix; the peer stops
and its owner closes the streams. A context error during a partial write is
therefore terminal, unlike cancellation before publication. The Go supervisor
terminates the failed worker without replaying its domain calls.

The Go peer scopes routing and writes to its lifetime. Closing it cancels queued
calls, replies and cancellation notices, and discards frames completing an
earlier read; these frames cannot start new handlers. Calls retain the original
terminal error even when they have not acquired the writer. The stream owner
still closes I/O already blocked in the operating system, and handlers must
cooperate with cancellation. Rebuild native worker ZIPs against the updated SDK
to receive this behavior; wire schemas and service versions are unchanged.

### Required protocol methods

Lifecycle methods are required for native workers. Service and data callbacks
are available only through the corresponding declarations and host authority.
The currently composed methods are:

| Direction | Method | Purpose |
| --- | --- | --- |
| Host -> worker | `codex/initialize` | Negotiate protocol, grants, limits and generation |
| Host -> worker | `codex/start` | Finish startup |
| Host -> worker | `codex/health` | Bounded liveness/readiness primitive |
| Host -> worker | `codex/shutdown` | Graceful teardown |
| Either | `$/cancelRequest` | Cooperative request cancellation |
| Host -> worker | `service/<contract>/<method>` | Invoke a declared service method |
| Worker -> host | `host/data.get` | Read an authorized package document |
| Worker -> host | `host/data.query` | Run a bounded package query |
| Worker -> host | `host/data.transact` | Submit schema-checked mutations, optionally guarded by data-set revisions |
| Worker -> host | `host/service.call` | Call an exact bound service |

These method families do not exist: `addon/http.handle`,
`addon/import.preview`, `addon/import.contribute`, `addon/migration.plan`,
`addon/migration.apply`, `host/blob.create`, `host/blob.read`,
`host/event.publish`, `host/http.fetch` and `host/progress.report`.
Planning imports instead use the adapter's `describe`, `preview` and `commit`
service methods. Declaring a method or grant never installs its missing transport.

The implemented data methods use `host-data-get.v1`, `host-data-query.v1`, and
`host-data-transaction.v1` request contracts. Workers must propagate the
host-issued `Meta` from the service or job request that caused the operation;
invented actor or generation metadata is rejected. Go workers can use
`workerrpc.NewAddonDataClient(peer)` instead of constructing these envelopes
by hand.

A `host/data.get` for a deleted key fails with `NOT_FOUND` whose
`data.details` is `{"deletedRevision": N}`. Revisions never restart, so a put
that recreates the key must expect `N`; a key that never existed expects `0`.
Go workers read it with `workerrpc.DeletedRevision(err)`.

`host/service.call` accepts only service handles that the package manager bound
to the exact worker generation. Omitting `providerAddonId` is valid when the
contract resolves to one handle; a cardinality-many consumer supplies it to
select one of its already-bound providers. The worker does not send a version,
transport, generation, or binding revision because those are host authority:

```json
{
  "contractVersion": "host-service-call.v1",
  "contract": "dnd5e.rules-data",
  "providerAddonId": "dnd-2024-compendium",
  "method": "query",
  "params": { "kind": "spell" },
  "idempotencyKey": "optional-method-specific-key"
}
```

The result identifies the exact provider used. Include these fields in any
derived cache identity so activation cannot mix results across generations:

```json
{
  "contractVersion": "host-service-result.v1",
  "contract": "dnd5e.rules-data",
  "providerAddonId": "dnd-2024-compendium",
  "providerContractVersion": "3.0.0",
  "providerGeneration": "<64 lowercase hexadecimal characters>",
  "result": { "items": [] }
}
```

The host derives the downstream actor, deadline, correlation ID, and trace
lineage from the authoritative incoming request context. Only the optional
method-specific idempotency key comes from this envelope. Go workers can use
`workerrpc.NewServiceClient(peer)` and `workerrpc.DecodeServiceResult` instead
of constructing or decoding these envelopes directly.

Methods are independently versioned in the negotiated capability set. New
optional methods may be added without changing the framing protocol.

### Errors

JSON-RPC `error.code` is stable for protocol-level handling. `error.data`
contains a stable application shape:

```json
{
  "kind": "VALIDATION_FAILED",
  "message": "The import plan did not match its schema.",
  "retryable": false,
  "details": { "issues": [] }
}
```

Initial application error kinds are:

- `INVALID_REQUEST`
- `UNAUTHORIZED`
- `NOT_FOUND`
- `CONFLICT`
- `STALE_BINDING`
- `VALIDATION_FAILED`
- `RATE_LIMITED`
- `UNAVAILABLE`
- `DEADLINE_EXCEEDED`
- `CANCELLED`
- `INTERNAL`

Messages are diagnostic text and may improve. Logic depends on `kind`, not
message text. Unknown error kinds are treated as `INTERNAL` and preserved in
diagnostics.

`details` is private to the host and to worker callers, except
`details.issue`. For `INVALID_REQUEST` and `VALIDATION_FAILED`, set it to one
plain sentence that tells the calling user what to fix, such as
`items[3]: effect 1: target "speed" is not supported`. The host passes it to browser
callers as `ServiceError.issue`, cleaned to one line of at most 300
characters. Write it in English for that user and never include data they
cannot read. To make it translatable, also set `details.issueKey` (a key in
your add-on's message catalog, at most 500 characters) and optionally
`details.issueArgs` (at most 16 placeholder values: strings of at most 300
characters or finite numbers); the Go SDK's `workerrpc.IssueDetails` builds
all three from a `LocalizedText`. The host forwards a well-formed key and its
arguments, and the browser's `ServiceError.issueText` carries them with
`addon` set to your add-on, so a consumer shows
`context.i18n.message(error.issueText)`. Workers always receive `host.locale`
`en`; they never translate.

### Backpressure and resilience

The initialize response establishes frame, concurrency, and deadline limits.
Protocol v1 has no waiting queue: peers reject excess work with `RATE_LIMITED`
rather than growing an unbounded queue. A worker restart does not replay
non-idempotent requests.
Idempotent calls may be retried only within the original deadline and with the
same idempotency key.

A crashed or unhealthy worker fails its process/transport scope. The production
host monitors health and withdraws affected consumers through the package
coordinator. It makes up to three automatic recovery attempts with bounded
backoff, preserves optional-provider fallback, and stops retrying after repeated
failure. Recovery revalidates the exact selected packages; it never replays a
save or other domain call. Manual Reload resets an unavailable worker's retry
budget. See [worker supervision](../../docs/reference/WORKER_SUPERVISION.md#restart-policy)
for timing, stability, shutdown and validation boundaries.

## Permissions

Permissions use an ID, bounded resources, a human reason, and whether they are
optional. Broad wildcards are rejected unless the permission definition
explicitly supports them.

The schema recognizes the following permission families. Only implemented
handlers can exercise them; blob, network and event permissions do not make
the missing worker calls available.

Permission families are:

| Family | Examples |
|---|---|
| `core.data.read` / `core.data.write` | `characters`, `locations`, selected fields |
| `addon.data` | own declared collections; enabled by collection declaration |
| `core.extension` | own declared record-extension values on selected targets |
| `blob.read` / `blob.write` | import sources, exports, attachments |
| `network.fetch` | exact HTTPS origins and method classes |
| `event.publish` / `event.subscribe` | declared versioned event names |
| `import.provide` | preview and bundle contribution formats |
| `http.expose` | declared endpoint IDs and request limits |
| `secret.use` | named credential scope without secret disclosure |

UI surfaces and services are still independently declared. For example,
permission to read characters does not grant a route, and a declared service
does not grant outbound network access.

## Services and provider binding

A service contract owns:

- a stable namespaced ID;
- a semantic version;
- method names and request/response schema URIs;
- behavioral invariants, errors, deadlines, and idempotency rules;
- whether providers may be exclusive.

Consumers request `one` or `many` compatible providers. A required consumer
must resolve before activation. Optional consumers retain useful standalone
behavior when no provider exists or fails. Operator selection is persisted by
consumer, contract, scope, and binding revision. Removing a selected provider
creates a visible stale binding; it does not silently change campaign behavior.

Without an explicit binding, exactly one live compatible `one` provider may be
used automatically with binding revision `0`. Several compatible providers are
ambiguous and remain unresolved. Adding another compatible provider makes an
existing automatic handle stale; it does not preserve the earlier choice by
install order. `many` consumers either receive every compatible provider in
stable add-on-ID order or an operator-selected target set, according to their
declared selection policy.

Exclusive-provider conflicts are detected during package resolution, before
execution. The host shows the installed providers and the exact contract major
version in conflict.

## Collections, transactions, and migrations

An add-on collection declares its JSON Schema, schema version, key mode,
visibility, and optional bounded indexes. A record extension additionally
declares its core target. The host stores every document with its add-on,
collection or extension identity, key, revision, schema version,
created/updated audit metadata, and JSON value.

Core and add-on mutations currently use separate host application commands.
Each validates its authorized preconditions and schemas before committing.
Add-on transactions can guard participating package data sets, but do not grant
core write authority. The private host campaign-bundle coordinator can compose
both stores in one SQLite transaction after an exact reviewed preview.

The host's Settings update review checks compatibility, requirements and grants.
Saved-data conflicts open one confirmation with an optional scoped backup,
validated **Heal and update**, explicit **Remove data and update**, and Exit.
The host owns stopping/restarting runtimes, the immutable data plan, atomic
package selection, stale checks, rollback and retry receipts. Healing preserves
exact saved values; removal never includes core records or other add-ons.
No worker migration method or browser add-on permission is introduced.
See [the host contract](../../docs/reference/ADDON_DATA.md#reviewed-compatible-schema-upgrades).

Value-transforming migrations are not available. Removed definitions, changed
key or core-target identity, invalid values and conflicting unique indexes keep
an update blocked until the DM resets that add-on's data. A worker never
executes DDL or edits storage files.

## Imports and campaign bundles

DM Tools owns the visible Import Center. It discovers compatible `codex.import-adapter` v2/v3
services and calls `describe` for exact supported JSON `format` strings.
Unknown or multiply claimed formats are blocked before preview. There is no
confidence-based probing or live-object `open(File)` contract.

The description's `label` and `description` and the preview's `warnings` are
English. To make them translatable, a provider adds optional `labelKey` and
`descriptionKey` (keys in its message catalog) and `warningTexts`: the same
warnings, in order, as `LocalizedText` without `addon`. The Import Center
shows them, and a rejected preview's `ServiceError.issueText`, with
`i18n.message` naming the provider. The host's adapter keys its texts in the
host's catalog under the provider ID `codex-core`.

The planning worker supports `dm-tools-planning`. It normalizes the candidate,
retains exact guarded mutations behind a bounded 15-minute, generation-local
token, and commits them in one host add-on transaction. Commit consumes the
token and never reconstructs mutations from the submitted source. Worker
replacement expires outstanding previews; a lost commit response requires
checking saved data before another attempt. See [the current import guide](../../../addon-dm-tools/docs/IMPORTING.md).

The host-owned `codex-core` provider advertises adapter 3.0.0 for
`ttrpg-codex-campaign-bundle` schema 1. It reserves core IDs, shows resulting
DM/player views and commits the exact retained core and optional add-on plans
atomically. Optional description `features` include `record-views`, `cancel`
and `receipt-status`; the consumer checks those capabilities, not provider IDs.
`cancel` and `status` accept `{contractVersion:"import-cancel.v1"|"import-status.v1",token}`.
Commit requires the token as idempotency key; it is single-use even after failure.
Status reads a durable receipt and never reruns a commit. A missing receipt is
ambiguous while a request may still be in flight.

Scoped contributors provide `codex.campaign-bundle-contributor` v1. They prepare
only declared collection mutations under host-issued read-only authority,
including all dataset guards. Nested calls preserve that authority; the host
validates schemas and namespace ownership again. See
[ADR-0001](../../docs/decisions/0001-campaign-bundle-imports.md) for the complete
format, contribution and transaction contract, and the
[bundle guide](../../docs/reference/CAMPAIGN_BUNDLES.md) for writing bundles. A standalone planning import
still cannot create core records. Full backup restoration remains separate.

## Content and localization

Rules and sources follow the [instance rules contract](../../docs/reference/RULES_SOURCES.md).
Optional `rules.supports` names supported ruleset IDs; `rules.defines` identifies
the complete profile establishing the single instance ruleset. Additional
sources must explicitly support it. `content[].groups.catalogKind` identifies
source metadata records. Effective content revisions include source choices,
filtered catalogs may be empty, and cursors cannot cross effective revisions.
These fields require an updated host inspector. Services retain their public
v3 envelopes; records and authored campaign data are not converted.

Content sets are immutable package assets with schemas, stable record IDs,
provenance, source-group metadata, and a package revision. The host indexes
them and exposes a revision-pinned query API. Add-ons never mutate installed
content in place; overlays and user choices live in host or add-on data.

### Message catalogs

An add-on's interface texts live in
[`message-catalog.v1`](../../contracts/addons/v3/message-catalog.schema.json)
files, one per language, declared in the manifest's `locales` map by canonical
BCP 47 tag (`en`, `cs`, `pt-BR`). English is required and defines the keys;
another language may leave keys out, which then show in English. The
[authoring guide](AUTHORING.md#translating) shows the format, and
[ADR-0007](../../docs/decisions/0007-interface-languages.md) records the
design.

```json
{
  "contractVersion": "message-catalog.v1",
  "locale": "cs",
  "sections": {
    "manifest": { "manifest.contribution.planner.route.label": "Plánovač" },
    "planner": {
      "planner.title": "Plánovač příběhu",
      "planner.items": { "one": "{n} položka", "few": "{n} položky", "other": "{n} položek" }
    }
  }
}
```

- Sections group keys for the Languages page; a key is unique across sections
  and sits in the same section in every language.
- A message is a string or plural forms by CLDR category (`zero`, `one`, `two`,
  `few`, `many`, `other`; `other` required) with `{name}` placeholders. A
  translation uses exactly the placeholders of its English message, and only
  an English plural may be translated with plural forms.
- The reserved `manifest` section translates manifest strings. The host builds
  its English text from `addon.json`, so English catalogs must not write it.
  Keys: `manifest.name`, `manifest.description`,
  `manifest.contribution.<id>.label`, `manifest.permission.<id>.reason`,
  `manifest.dependency.<addonId>.reason`, `manifest.rules.name` and
  `manifest.content.<setId>.groups.label`.
- At most 2 MiB and 20,000 messages per file, 200 sections, keys of at most 500
  and messages of at most 4,000 characters.

The inspector checks every catalog. A file with the wrong shape or language is
dropped whole and a message that breaks a rule is dropped alone; either way the
package still installs, because every host start re-inspects active packages,
and the DM sees the issue on Settings → Language. `codex-addon-inspect` exits
non-zero on any catalog issue, so run it in your package build. Reviews compare
catalogs by content.

Browsers receive each active add-on's effective catalogs (validated, with the
built manifest section and any folded labels), headless add-ons included. The
browser graph's `catalogs` index names each language's
`GET /api/addons/{addonId}/generations/{generationId}/locales/{locale}/{sha256}`
URL; responses are immutable and cached for good. A language may come from
the package (`source: "package"`), a language pack (`"pack"`) or both
(`"package+pack"`).

### Language packs

A language pack adds one language's translation of your add-on without a new
package. It is a data-only ZIP
([`language-pack.v1`](../../contracts/addons/v3/language-pack.schema.json))
named `<package file name without .zip>.<locale>.langpack.zip` and published
as an asset of a GitHub release of the add-on's repository, beside the
package:

```json
{
  "packFormat": 1,
  "addonId": "story-planner",
  "locale": "de",
  "addonVersions": ">=1.4.0 <2.0.0",
  "builtFrom": "1.4.0",
  "catalog": "messages.json",
  "content": ["content/i18n/de.json"]
}
```

- `pack.json` is the manifest. `locale` is never `en`; `addonVersions` is a
  semantic version range that must include `builtFrom`, the version whose
  English the pack was checked against.
- `catalog` is a `message-catalog.v1` file in the pack's language, with the
  same rules as a package's translation, the `manifest` section included.
- `content` lists `content/**.json` translation overlays, such as the
  Compendium's `kind: "i18n"` records. It is reserved: the host validates and
  stores them but applies none yet.
- The ZIP holds `pack.json` and the declared files only: at most 32 MiB
  compressed, 64 MiB expanded, 256 content files of at most 16 MiB, and the
  catalog limits above.

Hosts download packs only for add-ons linked to a GitHub repository and only
for the languages the site enables, from the repository's 30 newest published
releases; a pack built from the active version is preferred. The package's
own catalog for a language wins key by key; a pack only fills keys the
package's catalog lacks, and its messages are checked against the active
package's English. `codex-addon-inspect -pack <pack.zip> [package.zip]`
inspects a pack, against a package's English when one is given, and fails on
any issue. Building and publishing packs is in the
[authoring guide](AUTHORING.md#language-packs).

### Translating in the browser

Declare capability `ui.i18n` (required or optional) and use `context.i18n`:

```ts
interface I18nApi {
  readonly locale: string; // The reader's language, such as "cs".
  t(key: string, args?: Readonly<Record<string, string | number>>): string;
  plural(key: string, count: number, args?: Readonly<Record<string, string | number>>): string;
  message(text: LocalizedText): string;
  onChange(listener: () => void, options?: { signal?: AbortSignal }): () => void;
}
interface LocalizedText {
  readonly text: string; // English, shown when no catalog translates `key`.
  readonly key?: string;
  readonly args?: Readonly<Record<string, string | number>>;
  readonly addon?: string; // Whose catalog holds `key`; the caller by default.
}
```

The host loads your catalogs for the reader's language and its fallbacks
before `activate` runs, so these calls answer synchronously. A missing key
falls back through base languages (`pt-BR`, `pt`) to English and then to the
key itself. `plural` fills `{n}` with `count` and picks the form with
`Intl.PluralRules`. `message` translates another add-on's text too, such as a
provider's `ServiceError.issueText` or a `LocalizedText` it returns in a
service document; `addon: "codex-core"` names the host's own catalog, which
the host's services (the campaign-bundle import adapter) use. `onChange` fires after the language changes or more catalogs
arrive, and stops with the generation; re-render then. The language itself
follows the site: the DM sets a default and the enabled languages, and each
browser may choose another enabled one.

### Contribution labels

Host-drawn navigation and contribution headings show a contribution's
`manifest.contribution.<id>.label` from the catalog in the reader's language,
then the deprecated `config.labels` entry, then the English `label`. Route,
sidebar, article-section and dashboard slot contributions may still declare
`config.labels` (optional `en` and `cs` strings of at most 200 characters
without control characters); the host folds a `cs` label into the Czech
catalog when that catalog lacks the key. Prefer the catalog for new packages.
Labels change display text only; contribution IDs, route paths, permissions
and mounted view identities stay unchanged.

## Debugging contract

The manager shows package identity/fingerprints, retained generations,
permission/change review, active/runtime state and recent lifecycle errors.
Its diagnostics disclosure renders worker health, start/exit information,
bounded method/outcome/timing records and redacted request/correlation references.
It also renders tab-local browser activation, dependency, refresh, contribution
and disposal failure categories. Rules/source settings expose provider choices.
The browser deliberately does not render every protected worker snapshot field.

Browser diagnostics retain no exception messages, URLs, payloads or stack traces;
their entries disappear with the tab. Full RPC payload tracing and a support
export are unavailable and require a concrete future need. Raw worker stderr
is not a redacted support artifact. Any future export must exclude credentials,
private record bodies and raw imports, with sensitive-field redaction checks.

## First-party target profiles

The first-party packages currently use these profiles:

| Add-on | Browser | Worker | Main contracts exercised |
|---|---|---|---|
| D&D 5.5e Compendium | Integrated TypeScript | None | content sets, locales, nonexclusive `dnd5e.rules-data` v3 provider and consumer of the others; defines `dnd-2024` |
| D&D Rules Engine | None | Native Go | `dnd5e.rules-engine` v6 provider, optional consumer of all compatible rules-data v3 providers |
| D&D Character Sheets | Integrated TypeScript | Native Go | optional engine v5 consumer, character service v3 and worker-only schema-5 extension |
| DM Tools | Integrated TypeScript | Native Go | DM collections, transactions, import-adapter v2 provider/consumer, routes and slots |

All four remain optional. Saved character revisions remain readable, printable
and exportable without an engine; validated mechanical changes require one. The
engine selects sources through contracts, with no hardcoded compendium identity.
The host remains useful without any D&D-specific package.

## Platform test coverage

The host's tests cover these behaviours; keep them covered when changing the
platform, and add the matching failure tests with any new surface:

- archive traversal, collision, size, checksum, and manifest failures;
- permission diff and approval persistence;
- missing, incompatible, exclusive, optional, and stale service bindings;
- activation ordering, cancellation, dispose-once, timeout, crash, restart, and
  rollback behavior;
- malformed framing, oversized payloads, invalid schemas, and late responses;
- transaction conflict, import stale-plan, and recovery;
- UI contribution cleanup and reload without stale handlers;
- first-party add-ons against only public SDK and protocol artifacts.

A feature is not done merely because a first-party add-on can call an internal
host method; it has to work through the public SDK and protocol.
