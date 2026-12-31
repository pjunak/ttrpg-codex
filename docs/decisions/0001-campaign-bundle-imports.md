# ADR-0001: Host-owned campaign bundle imports

**Status:** Accepted

**Date:** 2026-07-28

**Decider:** Project maintainer

## Ownership and scope

The host owns the campaign-bundle importer and its page, a part of the DM page
that uses `POST /api/campaign/bundles/{preview,commit,cancel}`. A bundle created
there starts hidden, whatever visibility it states: the DM reveals entries when
the party learns of them ([ADR-0010](0010-one-record-revealed-whole.md)). Party
members, which cannot be hidden, are the exception. Add-ons cannot acquire
arbitrary core mutation authority; they only add their own part to a bundle.

The input [schema](../../internal/application/campaignimport/campaign-bundle.schema.json)
uses format `ttrpg-codex-campaign-bundle`, schemaVersion 1 and generatedAt.
The [bundle guide](../reference/CAMPAIGN_BUNDLES.md) explains how to write one.
It permits at most 2 MiB, 128 logical core records and 256 total materialized
writes. Core operations create characters, locations and relationships with
explicit public/DM visibility. Core updates, deletes, settings, credentials,
media, backups, twins and unrelated record types are outside this format.
Ordinary interactive editors retain their existing authority.

Each operation has a unique local `ref`. Declared reference fields accept
`{"$ref":"local-name"}` or
`{"$id":{"collection":"locations","id":"existing-id"}}`.
The host verifies collection identity and existing targets, reserves final IDs
during preview and derives relationship keys using the canonical core identity.

## Review and atomic commit

Preview uses the ordinary core mutation planner. It lists direct and derived
changes with their final IDs and complete resulting values.

The host retains the exact plan for 15 minutes, bound to the session. Limits
are 128 pending plans, an 8 MiB review and 32 MiB of aggregate retained review
size. Preview does not write campaign records. Cancellation discards a known
token; abandoned requests expire.

Commit consumes the token before attempting publication. It checks the current
contributor generations, all reviewed core collection revisions and contributor
dataset/document revisions. A conflict requires a new preview. It never
reparses source, allocates IDs again or reruns contributor code.

Core and add-on stores join one host-owned SQLite transaction. Records, audit
and normal role-scoped events commit together. Notifications are published only
after the transaction commits. A failure in any participant rolls everything
back; ordinary pre-write recovery-point capture remains active.

Pending plans expire on restart. There is no automatic retry and no stored
receipt: if the reply is lost, the DM looks at the hidden entries, which are
written either all or not at all.

## Scoped add-on contributions

Up to eight `addonImports` entries may name an installed add-on, its
`contributorId`, and an owner-defined `document`; only one entry per namespace
is allowed. Exact `{"$ref":"local-name"}` objects in that document resolve to
the reserved core ID. Other document semantics belong to the contributor.

A contributor provides nonexclusive `codex.campaign-bundle-contributor` v1,
worker method `preview` (15 seconds). Its closed request is
`{contractVersion:"campaign-contribution.v1", contributorId, document}`.
Its closed result is `campaign-contribution-plan.v1`, with:

- `expectedDataSets`: collection kind, dataId and exact revision;
- `mutations`: put/delete, collection, key, expectedRevision and optional value.

The host resolves that exact active provider and schema, permits only its own
declared collections, validates document schemas, rejects duplicate targets and
requires dataset guards. It supplies namespace, schema identity, visibility and
actor itself. A contributor cannot return core writes or extension writes.

Preview request authority is read-only and propagates through nested service
calls. The worker dispatcher defaults to denying host callbacks unless their
method explicitly permits reads. It still applies normal actor, permission and
generation checks. This is an RPC authority boundary, not an OS sandbox.

A contribution may delete its add-on's own documents, for example when its
format declares a complete replacement. The review lists every delete; the host
never infers one from an omission, a schema mismatch or an empty input.

## Alternatives and validation

Granting core writes to an add-on or accepting arbitrary collection paths was
rejected: either creates a second core authority.

Backend tests cover closed schemas, typed references, exact IDs and values,
session ownership, expiry, cancellation, stale data and generations, concurrent
double commit and injected add-on failures. Browser tests cover the DM page, and
the installed Homebrew test a bundle with an add-on's part.
Full backups remain a separate offline maintenance workflow.
