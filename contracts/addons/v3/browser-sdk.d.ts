/**
 * Public types for browser add-on modules: the `activate(context)` entry, its
 * SDK handles and the context given to mounted contribution elements.
 *
 * Add-ons copy this file together with contribution-edits.d.ts and
 * ui-controls.d.ts from the host version they build against. The host's own
 * implementation is type-checked against it. See examples/addons/API_V3.md.
 */
import type { BrowserContributionEditHandle } from "./contribution-edits.js";
import type { UIControlsHandle, UIIconName } from "./ui-controls.js";

export type AddonRole = "dm" | "player";

export type ContributionSurface =
  | "route"
  | "sidebar"
  | "settings"
  | "article-action"
  | "article-section"
  | "editor-panel"
  | "slot"
  | "wiki-kind"
  | "graph-view"
  | "graph-contributor";

export interface ContributionDeclaration {
  readonly id: string;
  readonly surface: ContributionSurface;
  readonly label: string;
  readonly roles: readonly AddonRole[];
  readonly order: number;
  readonly requires: readonly string[];
  readonly config: Readonly<Record<string, unknown>>;
}

// --- Saved add-on data -----------------------------------------------------

export type DataKind = "collection" | "record-extension";

export interface AddonDocument<T> {
  readonly key: string;
  readonly revision: number;
  readonly value: T;
}

export interface QueryCondition {
  readonly path: string;
  readonly equals: unknown;
}

export interface QueryOptions {
  readonly includeDataRevision?: boolean;
  readonly expectedDataRevision?: number;
  readonly cursor?: string;
  readonly limit?: number;
  readonly where?: readonly QueryCondition[];
  readonly signal?: AbortSignal;
}

export interface QueryResult<T> {
  readonly dataRevision?: number;
  readonly documents: readonly AddonDocument<T>[];
  readonly nextCursor?: string;
}

export type DataMutation<T = unknown> =
  | {
      readonly operation: "put";
      readonly kind: DataKind;
      readonly dataId: string;
      readonly key: string;
      readonly expectedRevision: number;
      readonly value: T;
    }
  | {
      readonly operation: "delete";
      readonly kind: DataKind;
      readonly dataId: string;
      readonly key: string;
      readonly expectedRevision: number;
    };

export interface MutationResult {
  readonly kind: DataKind;
  readonly dataId: string;
  readonly key: string;
  readonly beforeRevision: number;
  readonly afterRevision: number;
  readonly deleted: boolean;
}

export interface DataSetRevision {
  readonly kind: DataKind;
  readonly dataId: string;
  readonly revision: number;
}

export interface CommitReceipt {
  readonly contractVersion: "addon-data-commit.v1";
  readonly commitId: number;
  readonly occurredAt: string;
  readonly results: readonly MutationResult[];
  readonly dataSets: readonly DataSetRevision[];
}

export interface DataHandle<T> {
  get(key: string, options?: { readonly signal?: AbortSignal }): Promise<AddonDocument<T>>;
  query(options?: QueryOptions): Promise<QueryResult<T>>;
  put(
    key: string,
    value: T,
    expectedRevision: number,
    options?: { readonly signal?: AbortSignal },
  ): Promise<CommitReceipt>;
  delete(
    key: string,
    expectedRevision: number,
    options?: { readonly signal?: AbortSignal },
  ): Promise<CommitReceipt>;
}

/** Invalidations carry no records or revisions; read again to see changes. */
export type DataChange =
  | { readonly reason: "changed"; readonly kind: DataKind; readonly dataId: string }
  | { readonly reason: "reset" };

export interface DataAPI {
  /** Absent where the host has no live event stream. */
  readonly subscribe?: (
    listener: (change: DataChange) => void,
    options?: { readonly signal?: AbortSignal },
  ) => () => void;
  collection<T>(id: string): DataHandle<T>;
  recordExtension<T>(target: string, id: string): DataHandle<T>;
  transact(
    mutations: readonly DataMutation[],
    options?: {
      readonly signal?: AbortSignal;
      readonly expectedDataSets?: readonly DataSetRevision[];
    },
  ): Promise<CommitReceipt>;
}

// --- Immutable package content ----------------------------------------------

export interface ContentSetDescription {
  readonly id: string;
  readonly revision: string;
  readonly groups?: {
    readonly field: string;
    readonly additionalField?: string;
    readonly label: string;
  };
  readonly schemaSha256: string;
  readonly recordCount: number;
  readonly kinds: Readonly<Record<string, number>>;
}

export interface ContentCatalog {
  readonly sets: readonly ContentSetDescription[];
}

export interface ContentRecord<T> {
  readonly kind: string;
  readonly id: string;
  readonly value: T;
}

export interface ContentQueryResult<T> {
  readonly revision: string;
  readonly records: readonly ContentRecord<T>[];
  readonly nextCursor?: string;
}

export interface ContentSet<T> {
  get(
    kind: string,
    id: string,
    options?: { readonly signal?: AbortSignal },
  ): Promise<ContentRecord<T>>;
  query(options?: {
    readonly kind?: string;
    readonly cursor?: string;
    readonly limit?: number;
    readonly signal?: AbortSignal;
  }): Promise<ContentQueryResult<T>>;
}

export interface ContentAPI {
  catalog(options?: { readonly signal?: AbortSignal }): Promise<ContentCatalog>;
  set<T>(id: string): ContentSet<T>;
}

// --- Services --------------------------------------------------------------

export interface ServiceProvider {
  readonly addonId: string;
  readonly contractVersion: string;
  readonly generation: string;
  readonly bindingRevision: number;
}

export interface ServiceCallOptions {
  /** Required for a "many" connection; one of the handle's providers. */
  readonly providerAddonId?: string;
  readonly deadlineMs?: number;
  readonly idempotencyKey?: string;
  readonly signal?: AbortSignal;
}

/**
 * How `connect`, `own` and `call` reject when the host answers with an error
 * status. Branch on `code`: INVALID_REQUEST, CONFLICT, NOT_FOUND, FORBIDDEN,
 * STALE_BINDING, STALE_GENERATION, METHOD_NOT_FOUND, RATE_LIMITED, CANCELLED,
 * DEADLINE_EXCEEDED, SERVICE_UNAVAILABLE, INTERNAL, or HTTP_ERROR when the
 * response was not a host error. Aborts and invalid arguments reject with
 * ordinary errors instead.
 */
export interface ServiceError extends Error {
  readonly name: "AddonServiceHTTPError";
  readonly status: number;
  readonly code: string;
  /**
   * The provider's own explanation of an INVALID_REQUEST, from its worker's
   * `details.issue`: one line of at most 300 characters in the provider's
   * language. Show it as text only (`textContent`), never as HTML or Markdown.
   */
  readonly issue?: string;
  /**
   * `issue` with the catalog key the provider attached, if any, and `addon`
   * naming the provider; `i18n.message(issueText)` shows it in the reader's
   * language and falls back to `issue`.
   */
  readonly issueText?: LocalizedText;
}

export interface ServiceHandle {
  readonly contract: string;
  readonly range: string;
  readonly cardinality: "one" | "many";
  readonly providers: readonly ServiceProvider[];
  readonly available: boolean;
  /** Rejects with a {@link ServiceError} when the host answers with an error status. */
  call<TResponse = unknown>(
    method: string,
    params: unknown,
    options?: ServiceCallOptions,
  ): Promise<TResponse>;
}

export interface ServiceAPI {
  /** Repeats a consumer requirement declared in the manifest. */
  connect(
    contract: string,
    options: {
      readonly range: string;
      readonly cardinality: "one" | "many";
      readonly includeOwn?: boolean;
      readonly signal?: AbortSignal;
    },
  ): Promise<ServiceHandle>;
  /** Requires services.own: this package's own worker provider of `contract`. */
  own(contract: string, options?: { readonly signal?: AbortSignal }): Promise<ServiceHandle>;
}

// --- UI --------------------------------------------------------------------

export interface InvocationContext {
  readonly signal: AbortSignal;
}

export type ContributionBinding =
  | { readonly kind: "element"; readonly tag: string }
  | {
      readonly kind: "action";
      readonly run: (request: unknown, context: InvocationContext) => unknown;
    }
  | {
      readonly kind: "model-provider";
      readonly provide: (request: unknown, context: InvocationContext) => unknown;
    };

export interface ContributionHandle {
  readonly descriptor: ContributionDeclaration;
  dispose(): void;
}

export interface RuleReference {
  readonly kind: string;
  readonly id: string;
}

/** Contextual rule explanation; see docs/reference/RULE_DETAILS.md. */
export interface RuleDetails {
  readonly label: string;
  readonly reference?: RuleReference;
  readonly wiki?: { readonly label: string; readonly hint: string };
  readonly summary?: string;
  readonly savedSources?: readonly {
    readonly reference: RuleReference;
    readonly name: string;
    readonly summary: string;
    readonly hash: string;
  }[];
  readonly explanation?: {
    readonly label: string;
    readonly formula: string;
    readonly value: unknown;
    readonly unit?: string;
    readonly minimum?: number;
    readonly maximum?: number;
    readonly terms: readonly {
      readonly label: string;
      readonly value: unknown;
      readonly source?: RuleReference;
      readonly status?: string;
      readonly grantId?: string;
    }[];
    readonly sources: readonly RuleReference[];
  };
}

export interface WikiPreviewFact {
  readonly label: string;
  /** Plain text; a `[[Label|kind:id]]` reference in it opens its own card. */
  readonly value: string;
  readonly note?: string;
}

/**
 * The card a `wiki-kind` provider declaring `preview: true` returns for the
 * `preview` operation; see wiki-links.schema.json for the limits.
 */
export interface WikiPreview {
  readonly title: string;
  readonly kind?: string;
  readonly subtitle?: string;
  readonly badges?: readonly {
    readonly label: string;
    readonly tone?: "neutral" | "accent" | "positive" | "info" | "special" | "danger";
  }[];
  /** Main facts as a strip of label/value cells. */
  readonly tiles?: readonly WikiPreviewFact[];
  /** Small equal cells, such as ability scores. */
  readonly scores?: readonly WikiPreviewFact[];
  /** Label and value lines for longer facts. */
  readonly pairs?: readonly WikiPreviewFact[];
  /** A dense two-column list, such as features by level. */
  readonly steps?: readonly WikiPreviewFact[];
  /** Markdown rendered by the host's safe renderer; `[[Label|kind:id]]` links work. */
  readonly body?: string;
  /** The full entry has more than the card shows. */
  readonly more?: boolean;
  /** A minor fact shown small in the card's bottom corner, such as an item's price. */
  readonly footnote?: string;
}

/** One row of a menu; see {@link UIAPI.provideMenu}. */
export interface MenuItem {
  readonly label: string;
  readonly icon?: UIIconName;
  /** Small text at the end of the row, such as the current value. */
  readonly detail?: string;
  /** True, or the reason, shown as the row's tooltip. */
  readonly disabled?: boolean | string;
  /** Makes the row a toggle with a check mark. */
  readonly checked?: boolean;
  readonly danger?: boolean;
  /** Draws a divider above the row. */
  readonly separator?: boolean;
  readonly run?: () => void;
  readonly children?: readonly MenuItem[];
  /** Gives the menu of `children` a filter field. */
  readonly searchable?: boolean;
}

export interface Menu {
  readonly title: string;
  readonly items: readonly MenuItem[];
}

export interface UIAPI {
  /** Requires ui.controls.v1. */
  enhance(root: HTMLElement): UIControlsHandle;
  /** Requires ui.rule-details. Settles when the panel closes. */
  showRuleDetails(details: RuleDetails): Promise<void>;
  /**
   * Requires ui.menu.v1. Gives elements inside `root` the app's menu: a right
   * click, a long press or the keyboard's menu key asks `find` for the menu of
   * the element under it. Return undefined where there is none. It stops with
   * this generation or `options.signal`.
   */
  provideMenu(
    root: HTMLElement,
    find: (target: Element) => Menu | undefined,
    options?: { readonly signal?: AbortSignal },
  ): void;
  /**
   * Opens an app page such as `/addons/<addon-id>/<path>?item=x`, asking about
   * unsaved edits first. With `replace`, only the query of the page that is
   * showing changes, without reopening it. Returns false when the host refused.
   * Host 2.1.0 and later.
   */
  navigate(href: string, options?: { readonly replace?: boolean }): boolean;
  declarations(): readonly ContributionDeclaration[];
  bind(contributionId: string, binding: ContributionBinding): ContributionHandle;
}

// --- Languages ---------------------------------------------------------------

/**
 * English text with an optional key into an add-on's message catalog. Workers
 * send these for user-facing messages; `message` shows the translation when
 * the reader's language has one and `text` otherwise.
 */
export interface LocalizedText {
  readonly text: string;
  readonly key?: string;
  /** Fills the catalog message's `{name}` placeholders; `text` is already filled. */
  readonly args?: Readonly<Record<string, string | number>>;
  /** The add-on whose catalog holds `key`; the calling add-on by default. */
  readonly addon?: string;
}

/**
 * Requires ui.i18n. The reader's interface language and the message catalogs
 * of the active add-ons. Catalogs are loaded before `activate` runs, so these
 * calls answer synchronously.
 */
export interface I18nAPI {
  /** The reader's interface language, a canonical BCP 47 tag such as "cs". */
  readonly locale: string;
  /**
   * This add-on's message `key` in the reader's language, falling back through
   * base languages to English; the key itself when no catalog has it.
   */
  t(key: string, args?: Readonly<Record<string, string | number>>): string;
  /** A plural message for `count`, which also fills `{n}`. */
  plural(key: string, count: number, args?: Readonly<Record<string, string | number>>): string;
  /** `text` translated through its add-on's catalog, or its English `text`. */
  message(text: LocalizedText): string;
  /**
   * Calls `listener` after the language changes or more catalogs load. It
   * stops with this generation or `options.signal`; the result stops it too.
   */
  onChange(listener: () => void, options?: { readonly signal?: AbortSignal }): () => void;
}

// --- Activation ------------------------------------------------------------

export interface AddonContext {
  readonly addon: {
    readonly id: string;
    readonly version: string;
    readonly generation: string;
  };
  /** Aborts when this generation is replaced, disabled or signed out. */
  readonly signal: AbortSignal;
  readonly capabilities: {
    has(capability: string): boolean;
    require(capability: string): void;
  };
  readonly permissions: {
    has(permission: string, resource?: string): boolean;
    resources(permission: string): readonly string[];
    require(permission: string, resource?: string): void;
  };
  readonly data: DataAPI;
  readonly content: ContentAPI;
  readonly services: ServiceAPI;
  readonly ui: UIAPI;
  /** Requires ui.i18n. */
  readonly i18n: I18nAPI;
}

export interface Disposable {
  dispose(): void | Promise<void>;
}

/** The entry module's export. */
export type Activate = (context: AddonContext) => void | Disposable | Promise<void | Disposable>;

/**
 * Set as `codexContribution` on every mounted contribution element. `host` is
 * the surface's own context (route, record, timeline, settings, ...); narrow
 * it with that surface's documented shape.
 */
export interface ContributionElementContext<THost = unknown> {
  readonly edits: BrowserContributionEditHandle;
  readonly addon: {
    readonly id: string;
    readonly generation: string;
  };
  readonly contribution: ContributionDeclaration;
  readonly signal: AbortSignal;
  readonly host: THost;
}
