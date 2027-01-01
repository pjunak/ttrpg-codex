# Add-on Platform v3 contracts

This directory contains the machine-readable foundation for the add-on
platform described in [`examples/addons/API_V3.md`](../../../examples/addons/API_V3.md).
The Go host validates package and worker contracts; feature-owned browser
boundaries validate browser models.

## Files

- `browser-sdk.d.ts` types the browser entry module: `activate(context)`, the
  data, content, service and UI handles, and the context of mounted
  contribution elements. The host implementation is checked against it in
  `frontend/test/public-sdk-types.test.ts`; add-ons copy it unchanged.
- `ui-controls.d.ts` is the public integrated DOM UI handle and query-event type contract; see [shared UI](../../../docs/reference/UI_FOUNDATIONS.md) for markers and tokens.
- `design-tokens.json` lists the CSS custom properties (colours, type, space,
  radii, shadows, motion and stacking layers) the host defines for every theme.
  The host's style check keeps it equal to `frontend/src/styles/tokens.css`
  and the public control tokens.
- `style-check.mts` applies the shared style rules to an add-on's sources:
  host tokens by name only (no redefinition, no fallback), colours named once
  as the add-on's own properties, and the host's type, layer and motion
  scales. Copy it unchanged beside `design-tokens.json` and run
  `node style-check.mts <source directory>`.
- `manifest.schema.json` validates the declarative package manifest.
- `checksums.schema.json` validates the complete SHA-256 file inventory.
- `protocol.schema.json` validates individual JSON-RPC worker messages after
  frame decoding.
- `service-document.schema.json` validates the method catalog referenced by a
  provided service declaration.
- `graph-model.schema.json` describes Mind Palace provider responses. The
  browser also checks total bytes, unique IDs, references, and active routes.
- `wiki-links.schema.json` describes reference resolution, library search and preview cards. The browser also checks response bytes, request-relative
  indices and same-generation, role-visible route targets.
- `contribution-edits.d.ts` defines mounted edit guards and the optional
  in-memory handoff for integrated record article sections.
- `message-catalog.schema.json` validates one language's interface texts
  (`message-catalog.v1`). The Go inspector and
  `frontend/src/core/message-catalog.ts` add the translation rules (keys from
  English, same section, same placeholders, the reserved `manifest` section)
  and both run the cases in `examples/catalogs/`.
- `language-pack.schema.json` validates `pack.json`, the manifest of a
  language pack (`language-pack.v1`): one add-on's translation into one
  language for a range of its versions. The Go inspector adds the archive
  rules (the catalog and nothing else, in the pack's language, within its
  size) and checks the catalog against the package's English when it
  merges it; see [language packs](../../../examples/addons/API_V3.md#language-packs).
- `examples/reference-addon.json` exercises the main manifest features.
- `examples/language-pack.json` is a language pack manifest.
- `examples/import-adapter.service.json` shows a package-owned service
  document.

UI entry modules (`.js` or `.mjs`) and styles (`.css`) are restricted to the
package `web/` subtree. This matches the host's browser asset boundary and
keeps worker, contract, content, locale, and metadata files outside browser
delivery. Modules may use additional immutable files from the same
generation's `web/` subtree.

All schemas use JSON Schema Draft 2020-12. They are source artifacts, not
generated copies. Runtime validation and public schema changes must stay
synchronized; a schema alone does not enforce ownership or authorization.

## Validation layers

JSON Schema validation is necessary but not sufficient. Package inspection
must also enforce constraints that depend on the archive, installed host, or
other packages:

1. archive path normalization, collision, symlink, and size limits;
2. file existence, hashes, executable target, and offline compilation of every
   declared content, collection, extension, service document, and service
   method schema;
3. host/Add-on API/protocol semantic-version compatibility;
4. unique stable IDs across contributions, collections, content, and services;
5. capability availability and structured permission definitions;
6. dependency and service graph resolution, including cycles and exclusivity;
7. operator approval of authority and binding changes.

No package code runs during these checks.

`services.provides[].schema` names a service document, not a payload JSON
Schema. The document repeats the contract ID and exact version, declares
whether exclusivity is permitted, and owns the complete method registry. Each
method points to package-relative request and response schemas and declares a
maximum deadline, idempotency-key policy, and stable application error kinds.
The host rejects external schema references; references resolve only among the
package's inspected `contracts/**/*.json` resources.

`checksums.json` lists every regular package file except itself. Directory
entries are not listed. Paths use the exact normalized archive spelling, and
every digest is lowercase SHA-256. An omitted, additional, or mismatched file
rejects the whole package.

## Versioning

Package format, Add-on API, worker protocol, service contracts, and collection
schemas have independent versions. Changing this manifest schema in a way that
invalidates an otherwise valid manifest requires a package-format or Add-on API
major-version decision. Adding an optional field does not. One exception was
accepted while every published package already complied: `locales` now
requires `en` and canonical language tags
([ADR-0007](../../../docs/decisions/0007-interface-languages.md)).

Protocol framing is outside `protocol.schema.json`. A message is accepted only
after its `Content-Length` frame, UTF-8 bytes, JSON syntax, envelope, negotiated
method, metadata, and method-specific params/result schema all validate.
The shared Go framing and envelope implementation lives in
[`sdk/go/workerrpc`](../../../sdk/go/workerrpc); host supervisor policy remains
internal to the host.

## Extension rule

Schemas are strict by default. Experimental metadata belongs under the
top-level `extensions` object using a reverse-domain or similarly collision-
resistant key. An extension cannot grant authority, weaken validation, or
silently become a required core behavior.
