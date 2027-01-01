# Writing a TTRPG Codex add-on

An add-on is an optional, prebuilt package that a DM installs on their site
through **Settings → Add-ons**: upload or download, review the requested
permissions, approve, activate. The host never builds add-on source. Add-ons can
contribute pages, record sections, settings, graph views and services, store
their own data, and run backend logic in a native Go worker.

This guide is the starting point. [API_V3.md](API_V3.md) is the full reference
and [`contracts/addons/v3`](../../contracts/addons/v3) holds the exact schemas.
If prose and a schema disagree, the schema and the host's inspector win; please
report the mismatch.

## Your first package

An add-on lives in its own repository. The first-party add-ons are complete
examples: [D&D Homebrew](https://github.com/pjunak/addon-dnd-homebrew) (UI, data, Go
worker), [D&D Engine](https://github.com/pjunak/addon-dnd-engine) (worker-only
service) and [Character Sheets](https://github.com/pjunak/addon-dnd-character-sheets)
(record extension, optional service consumer).

A built package is a ZIP with this layout:

```text
addon.json       manifest (start from contracts/addons/v3/examples/reference-addon.json)
checksums.json   SHA-256 of every other regular file
contracts/       closed JSON Schemas referenced by the manifest
web/             compiled browser code, if the add-on has UI
worker/          one executable per supported target, if it has a worker
locales/         message catalogs, one per language (see Translating)
data/            immutable content, if declared
```

Paths are forward-slash and normalized. Symbolic links, duplicate or
case-colliding paths, unlisted files, external schema references and undeclared
entrypoints are rejected before anything is extracted.

Build one with the host's packer; pick the host version you target. In the
add-on's directory, after building its browser code, name what goes in beside
`addon.json`:

```text
go run github.com/pjunak/ttrpg-codex/cmd/codex-addon-pack@<host-version> contracts locales web
```

It compiles `./cmd/worker` for every entrypoint in the manifest, writes
`checksums.json` and `dist/<id>-<version>.zip`, and fails when the host would
refuse the package. The same sources always give the same ZIP. To see what the
host reads from a package, built this way or not:

```text
go run github.com/pjunak/ttrpg-codex/cmd/codex-addon-inspect@<host-version> dist/my-addon-1.0.0.zip
```

To try it, run a local host (see the host [README](../../README.md#run-locally)),
sign in as DM and upload the ZIP in **Settings → Add-ons → Add add-on**.

## Manifest essentials

The manifest declares a stable identity, host compatibility, capabilities,
permissions, runtime entrypoints, contributions, dependencies, services, data
contracts, content sets and locales. Request only what the package uses.

These IDs are permanent once released: add-on, contribution, collection, record
extension, content set and service contract (per major version). They become
saved-data and integration namespaces. Display names may change.

| Capability | Gives you |
| --- | --- |
| `ui.contributions` | Browser modules (`runtime.ui.mode` is always `integrated`) |
| `ui.controls.v1` | The host's shared fields, searchable choices, tabs and dialogs |
| `ui.menu.v1` | The app's right-click, long-press and keyboard menu for an add-on's own entries |
| `ui.markdown`, `ui.rule-details` | Shared Markdown rendering and rule-detail popovers |
| `ui.markdown-editor` | The host's Markdown writer, with links to add-on references |
| `ui.i18n` | `context.i18n`, translations from message catalogs in the reader's language |
| `worker.native` | A native Go worker per target platform |
| `data.transactions` | Multi-document transactions on your collections |
| `services.own` | `context.services.own(contract)` to call your own worker from your UI |

See [what is available](API_V3.md#what-is-available) before relying on a
surface. Package-owned collections, record extensions, schema-validated
services and immutable content sets are all supported.

## Browser code

Write browser code in strict TypeScript and ship only the compiled `web/`
output. The entry module exports `activate(context)`. Bind only contributions
declared in the manifest and use only the SDK handles you receive.

Type your code against the host's public browser types: copy
`contracts/addons/v3/browser-sdk.d.ts`, `contribution-edits.d.ts` and
`ui-controls.d.ts` unchanged from the host version you build against, and
check in CI that they still match it (the first-party add-ons keep them in
`src/codex/` and compare them with `npm run check:source`). Do not hand-write
your own subset; it drifts from what the host actually provides.

- Modules run in the app page as trusted, reviewed code. They must not import
  host modules, read host DOM or assume file layout.
- Treat all data as untrusted. Build DOM with `textContent`; never insert raw
  HTML from packages, translations, services or records.
- For forms and controls, declare `ui.controls.v1` and call
  `context.ui.enhance(ownRoot)`; the [shared UI contract](../../docs/reference/UI_FOUNDATIONS.md)
  covers markers, skin tokens and cleanup. Keep domain behaviour in your add-on.
- Style with the host's [design tokens](API_V3.md#package-format) so your pages
  follow the active theme: colours, type sizes (never below `--text-xs`),
  spacing, radii, motion and stacking layers. Keep copies of
  `contracts/addons/v3/design-tokens.json` and `style-check.mts` with your
  tools and run the check on your sources in CI.
- Render loading, empty, unavailable, retry and error states.
- Everything you create (listeners, timers, subscriptions, requests, caches)
  belongs to one activation generation. Dispose it on abort, and make disposal
  safe to repeat.
- Put options in a `settings` contribution; it appears on your add-on's card in
  Settings → Add-ons ([details](API_V3.md#add-on-settings)).
- Reference libraries can add campaign wiki links and search results through a
  `wiki-kind` provider ([details](API_V3.md#wiki-references-and-library-search)).
- Record sections can carry pending input across a host restart with the
  [pending edit handoff](API_V3.md#pending-record-edits-during-generation-replacement).

## Worker code

A native worker is a Go program using the host's public SDK:

```text
go get github.com/pjunak/ttrpg-codex@<host-commit-or-version>
```

```go
import "github.com/pjunak/ttrpg-codex/sdk/go/workerrpc"
```

- Stdout carries only framed protocol messages; write diagnostics to stderr.
- The host supplies the generation, grants, service bindings, deadlines and the
  acting user. Never trust actor fields from a request or invent handles.
- Implement only declared methods; honour cancellation and shutdown; keep
  requests bounded; make the health check meaningful.
- Keep `main` as wiring and put domain logic in its own packages.
- Return serializable, schema-valid values only.
- Build every target the manifest declares (Linux amd64/arm64 and Windows amd64
  for the first-party add-ons). A worker is crash isolation, not a security
  sandbox.

The [initialization protocol](API_V3.md#initialization) and
[required methods](API_V3.md#required-protocol-methods) are in the reference. To
develop against an unreleased host change, use an uncommitted `go.work`
(`go work init . ../ttrpg-codex`).

## Translating

Every text a person reads can be translated; English is the source and the
fallback. Keep your texts in `message-catalog.v1` files, one per language, and
declare them in the manifest:

```json
"locales": { "en": "locales/en.json", "cs": "locales/cs.json" }
```

```json
{
  "contractVersion": "message-catalog.v1",
  "locale": "en",
  "sections": {
    "planner": {
      "planner.title": "Story planner",
      "planner.items": { "one": "{n} item", "other": "{n} items" }
    }
  }
}
```

- English is required and lists every key. Another language may leave keys
  out; they show in English, and the DM sees what is missing on Settings →
  Language, where they can also export the missing texts as a file to
  translate.
- Sections only group keys for that page. Keys may be IDs (`planner.title`) or
  the English sentence; each key is unique across sections and stays in the
  same section in every language.
- Translate manifest strings in a `manifest` section of the non-English
  catalogs: `manifest.name`, `manifest.description`,
  `manifest.contribution.<id>.label`, `manifest.permission.<id>.reason` and so
  on ([full list](API_V3.md#message-catalogs)). The host writes the English
  ones from `addon.json`.
- In the browser, declare `ui.i18n` and use `context.i18n.t(key, args)`,
  `plural(key, count)` and `message(localizedText)`; re-render in
  `onChange` ([API](API_V3.md#translating-in-the-browser)).
- Workers write English. For a user-facing problem, return
  `workerrpc.IssueDetails(workerrpc.Localized(key, english, args))` so callers
  can show it in the reader's language; put the key in your catalog.
- `codex-addon-inspect` fails on any catalog problem (wrong shape, unknown key,
  changed placeholders), so run it in CI. The host installs such a package but
  drops the broken messages.

## Data, services and content

- **Collections and record extensions** need closed JSON Schemas and explicit
  visibility. Change them only through the host data client so validation,
  revisions, events and transactions apply. `workerOnly: true` limits writes to
  your worker.
- **Services** are namespaced contracts with semantic versions and JSON Schema
  request/response documents. Consumers ask for a contract and version range,
  never a provider add-on ID, and stay useful when no provider is installed.
  Include the provider's generation in cache keys. Signed-in clients such as
  the Android companion can call worker services too, so check the actor in
  every method that needs a role.
- **Content sets** are immutable package files with stable `(kind, id)`
  identity and provenance. Store user choices in data, not in package files.
- **Rules packages** declare `rules.supports`; a package that defines a complete
  ruleset also declares `rules.defines`. See [rules and sources](../../docs/reference/RULES_SOURCES.md).
- **Imports** are two steps: a stored, read-only preview, then a commit of exactly
  that preview ([imports](API_V3.md#imports-and-campaign-bundles)).

## Before you release

1. Your repository's build, tests, type checks and `go vet` pass.
2. Packaging is deterministic (same source, same ZIP).
3. The host inspector accepts the ZIP, including its message catalogs.
4. The add-on works with its optional providers absent.
5. Install, update, reload and disable work on a local host, including any
   providers or consumers you integrate with.

## Publishing

The first-party add-ons publish each tested `main` commit as a GitHub release
tagged `build-<commit>` with the ZIP attached, using the host's
[publish action](../../.github/actions/publish-addon/action.yml) and the job's
own `GITHUB_TOKEN`. DMs then pick **Latest published package** when adding or
updating the add-on; publishing never installs anything. Private repositories
work too: the DM saves a token with Contents read access in the host. See
[add-on installation](../../docs/SELF_HOSTING.md#add-on-installation).

### Language packs

Language packs let a site download a translation of your add-on that the
package does not ship, or complete one it does, for the languages its DM
enables ([contract](API_V3.md#language-packs)). They are optional; publishing
works unchanged without them.

1. Keep each language's sources in `packs/<locale>/`: `messages.json`, a
   `message-catalog.v1` catalog, and later `content/**.json` overlays.
2. In the test job, after inspecting the package, build and check the packs:

   ```text
   go tool -modfile=go.tools.mod codex-addon-inspect -build-packs packs -out dist/packs dist/story-planner-1.4.0.zip
   ```

   It writes `story-planner-1.4.0.<locale>.langpack.zip` per language,
   applying to `>=1.4.0 <2.0.0` unless `-pack-versions` names another range,
   and fails if a message is not a valid translation of the package's English.
3. Upload `dist/packs` as a second artifact and pass its name to the publish
   action as `packs-artifact`; the action uploads every pack beside the
   package in the same release.

```yaml
      - uses: actions/upload-artifact@v7
        with:
          name: reviewed-language-packs
          path: dist/packs/*.langpack.zip
  publish:
    steps:
      - uses: pjunak/ttrpg-codex/.github/actions/publish-addon@<commit>
        with:
          packs-artifact: reviewed-language-packs
```

The package's own catalog wins over a pack key by key, so a pack never
replaces a translation the package ships.

If something you need is missing from the public API, ask for a public
contract rather than reaching into host internals.
