# Service broker and request lineage

This milestone adds the host-owned service selection layer above worker and
immutable-content transports. It keeps three kinds of state separate because
they have different recovery and trust rules:

| State | Owner | Durable |
|---|---|---|
| Installed provider declarations | SQLite provider catalog | Yes |
| Operator selections and binding revisions | SQLite binding store | Yes |
| Callable add-on generation and request contexts | In-memory runtime registries | No |

A host restart therefore remembers what is installed and what the operator
selected, but does not claim that an old process is still callable. A
generation becomes available only after the lifecycle manager publishes the
new live runtime.

## Provider catalog

`Store.ReplaceProviders` atomically replaces every service declaration for one
installed add-on. Each provider records the add-on and contract versions,
transport, schema path, exclusivity, catalog revision, and update time. It
never stores a live process handle.

Contract versions and consumer ranges use npm/Cargo-style semantic-version
constraints, including caret and tilde ranges. Provider versions are parsed as
strict semantic versions. If either an existing or incoming provider is
exclusive, another add-on cannot provide the same contract major. The check
includes installed providers regardless of whether they currently have a live
generation.

Replacing a package increments one monotonic catalog epoch for that add-on;
every provider row carries that epoch. Uninstall retains a small catalog
tombstone and increments it, so reinstall cannot reset to an epoch that an old
runtime once used. Runtime activation snapshots the current epoch. This closes
the handoff window where a new declaration is durable but the previous process
has not stopped yet: the old runtime snapshot no longer matches and the
provider remains unavailable until the replacement generation is explicitly
activated.

## Bindings and resolution

DM controls and revision-guarded admin endpoints expose these bindings through
[instance rules, sources and services](RULES_SOURCES.md). Source and binding
changes reuse consumer-first shutdown and provider-first recovery, with
accepted selections and recovery failures reported separately. In-flight calls
also recheck their provider catalog epoch after execution.

An operator binding is keyed by consumer add-on, contract, and scope. Its
targets are stored separately so `many` consumers can select a stable subset.
Every update uses an expected revision:

- revision `0` creates only when no binding exists;
- a positive revision updates only that exact version;
- successful creates start at `1`; successful updates increment once;
- stale concurrent updates fail with `ErrBindingConflict`.

Bindings deliberately do not foreign-key targets to provider rows. Uninstalling
or replacing a selected provider must leave the operator's choice visible as a
stale binding instead of deleting history or silently choosing another add-on.

Resolution is deterministic:

| Requirement | No explicit binding |
|---|---|
| `one` with no live compatible provider | unavailable |
| `one` with exactly one live compatible provider | automatic handle, binding revision `0` |
| `one` with several live compatible providers | ambiguous until operator selection |
| `many` + `all-compatible` | all live compatible providers, sorted by add-on ID |
| `many` + `operator` | unbound until the operator stores a target set |

An explicit binding always wins over automatic resolution. If any selected
target is missing, inactive, or incompatible, the resolution is `stale` and
reports the exact target IDs. It never falls through to another provider.

## Generation-safe handles and calls

The authenticated browser service connection accepts an explicit `includeOwn`
boolean. After validating the active consumer declaration, the package manager
adds a compatible worker service from that same active generation. These handles
are created by `ConnectOwnBrowserService` and marked privately in memory; the
marker cannot arrive through serialized worker handles. They never enter worker
initialization, operator bindings, or dependency ordering. Ordinary resolution
still excludes the consumer itself. External selections remain unchanged, and a
single-provider connection with two candidates fails as ambiguous.

An `own` connection (`context.services.own`) skips the consumer declaration: the
manager only requires that the active manifest provides the contract with a
worker transport, and returns that own handle or none.

Signed-in clients that are not add-ons (the Android companion) connect through
`ConnectClient` ([client API](CLIENT_API.md#add-on-services)). It returns a
handle for every live worker provider of the contract within the requested
range, sorted by add-on ID. Client handles have no consumer, so operator
bindings, worker initialization and dependency ordering never see them; they
are marked privately in memory like own handles. Validation requires the same
provider, contract version and generation to be live, and a call for an exact
version rebuilds the handle from current state instead of trusting the client.

Own handles use the same call pipeline, compiled schemas and actor leases as
external handles. Validation checks the current catalog/runtime both before
execution and after the response. The manager also checks the exact active UI
generation for every browser call, and that the manifest provides the contract
from its worker. Neither flag grants authority beyond those reviewed
declarations.

A worker keeps the handles it was started with, so providers start before the
workers that use them. An add-on without a worker has nothing to bind at
startup: each connection from its page resolves the providers active at that
moment. Two add-ons may therefore each read the other's service.

A resolved handle captures the consumer, contract and range, cardinality,
selection policy, scope, provider, exact contract version, transport,
generation, and binding revision. Every call re-resolves and compares all of
those facts. A changed binding, catalog, version, provider set, or generation
returns `ErrStaleBinding` before routing.

Calls validate and prepare under a broker read lease, then execute the provider
without holding the broker lock. This lets a worker provider call one of its own
bound services without recursively entering a writer-preferring read lock.
After response validation, the broker takes a final read lease and revalidates
the exact handle and runtime before accepting the result. A catalog, binding,
or runtime change can therefore proceed during provider work, but invalidates
that in-flight result with `ErrStaleBinding`. Response validation and final
catalog queries retain the effective call context, including the shorter
method deadline. A provider returning successful JSON after cancellation or
expiry cannot turn it into an accepted result. Completed validation is checked
again before acceptance; cancellation takes precedence over its schema error.
The request lease closes on every return. Synchronous provider/validator work
must still cooperate with cancellation; this does not forcibly stop it or replay
an operation whose write outcome is unknown.

Each runtime publication has a distinct host-private immutable registration,
even when the package generation, catalog revisions and caller object are
unchanged. A prepared call retains that registration; accepting its response
requires the same registration to remain current. Replacing or reactivating the
runtime therefore rejects the old in-flight result with `ErrStaleBinding`.
Previously issued consumer handles remain valid for new calls after same-package
Reload, and resolve to the current runtime. This identity is not a wire field or
a durable package revision.

`Broker.ActivateRuntime` publishes a generation against an exact snapshot of
the installed catalog and an immutable compiled service registry. Every
registry contract must match the catalog's ID, exact version, document path,
and exclusivity rule. Replacing a generation invalidates host-issued request
contexts for the old generation. `Broker.DeactivateRuntime` removes and
invalidates only an exact generation, so delayed teardown cannot affect its
replacement.

Worker service calls use `service/<contract>/<method>`. The broker requires
the method to exist in the generation's host-compiled registry, accepts only
JSON objects or arrays as params, validates both payload directions, enforces
the declared idempotency-key policy, and clamps the call to the method's
maximum deadline. A caller cannot inject or bypass validators. Package schema
references resolve only from inspected `contracts/**/*.json` resources; the
compiler has no filesystem or network fallback. The native supervisor exposes
the active peer as a generation-checked caller but does not select contracts
or validate domain schemas itself.

Immutable-content providers use a host-owned adapter instead of a worker. The
adapter exposes only `catalog`, `get`, and `query`, reads the already inspected
generation index, and applies the same bounded ordering and cursor rules as the
browser API. Package-owned service schemas still validate both payload
directions through the broker. Consumers therefore resolve a contract and
never read a provider's package files or depend on its add-on ID.

## Host-issued request contexts

The bounded `requestcontext.Registry` creates random request IDs and stores the
authoritative actor, correlation ID, deadline, idempotency key, and trace
context for one target add-on generation. A worker callback may present that
lineage while the lease is active. Resolution requires the immutable wire
fields to match exactly and returns the stored actor; a forged wire `actor`
field is ignored.

Leases are removed on call completion, expiry, explicit close, or generation
replacement. The registry has a fixed active-context limit and no payload
storage. Its snapshot exposes only active, issued, resolved, rejected, expired,
and invalidated counts.

## Lifecycle and transport integration

The package manager owns catalog publication and exact runtime activation
for initial activation, updates, rollback, reviewed cold-graph rebinding, and
restart recovery. Its ordering and failure contract is in
[`PACKAGE_LIFECYCLE.md`](PACKAGE_LIFECYCLE.md).

Protected HTTP endpoints expose activation diagnostics and binding revisions;
the browser SDK and native worker dispatcher route service calls through the
same broker. The worker host currently implements schema-checked package data
and service calls needed by the first-party packages. Additional event, blob,
network, progress, or migration transports are added only with a real package
requirement and must reuse this broker and authoritative request contexts
rather than holding provider objects, choosing official add-on IDs, or
reconstructing actor authority from wire metadata.

## Built-in campaign importer and read-only preview lineage

The authenticated browser transport lends the reserved `codex-core` import
adapter to compatible cardinality-many consumers. It is host-owned and does not
create an installed package or widen worker core-write permissions. Its exact
contract is [ADR-0001](../decisions/0001-campaign-bundle-imports.md).

Contribution preview leases additionally retain a host-private `ReadOnly` flag.
It cannot be set or cleared by wire metadata. Nested service calls propagate it,
and the worker dispatcher permits only explicitly read-safe host methods while
still enforcing ordinary permission, actor and generation checks.
