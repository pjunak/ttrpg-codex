import { HostRequestError } from "./api.js";
import { sessionFetch } from "./player-preview.js";
import { waitForSignal } from "./abort-signal.js";
import { readJSONResponse } from "./http.js";
import { BoundaryValidationError, hasOnlyKeys, isRecord } from "./boundary.js";
import { isCampaignCollectionName, type CampaignCollectionName } from "./campaign-data.js";

const boundary = "POST /api/campaign/transactions";
const enumBoundary = "POST /api/campaign/enums/delete";
const restoreBoundary = "POST /api/campaign/history/restore";
const maximumReceiptBytes = 1024 * 1024;
const receiptKeys = new Set([
  "contractVersion",
  "commitId",
  "occurredAt",
  "results",
  "collectionRevisions",
]);
const resultKeys = new Set(["collection", "key", "beforeRevision", "afterRevision", "deleted"]);
const enumResultKeys = new Set([
  "contractVersion",
  "usageCount",
  "commitId",
  "occurredAt",
  "results",
  "collectionRevisions",
]);

export type CampaignMutation =
  | {
      readonly operation: "put";
      readonly collection: CampaignCollectionName;
      readonly key: string;
      readonly expectedRevision: number;
      readonly value: unknown;
    }
  | {
      readonly operation: "delete";
      readonly collection: CampaignCollectionName;
      readonly key: string;
      readonly expectedRevision: number;
    };

/** A version to put back; for a deleted entry both revisions are its deletion. */
export interface CampaignRestore {
  readonly collection: CampaignCollectionName;
  readonly key: string;
  readonly revision: number;
  readonly expectedRevision: number;
}

export interface CampaignMutationResult {
  readonly collection: CampaignCollectionName;
  readonly key: string;
  readonly beforeRevision: number;
  readonly afterRevision: number;
  readonly deleted: boolean;
}

export interface CampaignCommitReceipt {
  readonly contractVersion: "campaign-commit.v1";
  readonly commitId: number;
  readonly occurredAt: string;
  readonly results: readonly CampaignMutationResult[];
  readonly collectionRevisions: Readonly<Partial<Record<CampaignCollectionName, number>>>;
}

export type CampaignEnumCategory =
  | "relationshipTypes"
  | "genders"
  | "pinTypes"
  | "characterStatuses"
  | "eventPriorities"
  | "attitudes";

export type CampaignEnumDeleteMutation =
  | {
      readonly category: CampaignEnumCategory;
      readonly itemId: string;
      readonly expectedRevision: number;
      readonly mode: "reject-if-used" | "clear";
    }
  | {
      readonly category: CampaignEnumCategory;
      readonly itemId: string;
      readonly expectedRevision: number;
      readonly mode: "replace";
      readonly replacementId: string;
    };

export interface CampaignEnumDeleteResult extends Omit<CampaignCommitReceipt, "contractVersion"> {
  readonly contractVersion: "campaign-enum-delete-result.v1";
  readonly usageCount: number;
}

export type CampaignMutationFetch = (input: string, init: RequestInit) => Promise<Response>;

export class CampaignMutationHTTPError extends HostRequestError {
  override readonly name = "CampaignMutationHTTPError";

  constructor(
    status: number,
    readonly endpoint = boundary,
  ) {
    super(status, endpoint);
  }
}

/** Orders live writes; cancelling a sent request does not roll back its write. */
export class CampaignMutationClient {
  readonly #fetchMutation: CampaignMutationFetch;
  #tail: Promise<void> = Promise.resolve();

  constructor(fetchMutation: CampaignMutationFetch = (input, init) => sessionFetch(input, init)) {
    this.#fetchMutation = fetchMutation;
  }

  commit(
    mutations: readonly CampaignMutation[],
    csrfToken: string,
    signal: AbortSignal,
  ): Promise<CampaignCommitReceipt> {
    return this.#enqueue(signal, () => this.#commit(mutations, csrfToken, signal));
  }

  deleteEnumItem(
    mutation: CampaignEnumDeleteMutation,
    csrfToken: string,
    signal: AbortSignal,
  ): Promise<CampaignEnumDeleteResult> {
    return this.#enqueue(signal, () => this.#deleteEnumItem(mutation, csrfToken, signal));
  }

  restore(
    restore: CampaignRestore,
    csrfToken: string,
    signal: AbortSignal,
  ): Promise<CampaignCommitReceipt> {
    return this.#enqueue(signal, async () =>
      parseCampaignCommitReceipt(
        await this.#post(
          "/api/campaign/history/restore",
          restoreBoundary,
          { contractVersion: "campaign-restore.v1", ...restore },
          csrfToken,
          signal,
        ),
      ),
    );
  }

  #enqueue<T>(signal: AbortSignal, action: () => Promise<T>): Promise<T> {
    const execution = this.#tail.then(() => {
      signal.throwIfAborted();
      return waitForSignal(action(), signal);
    });
    // A cancelled queued caller can stop waiting immediately, but its queue
    // position must still await any live predecessor. Only the active cancelled
    // request releases that predecessor without waiting for its transport.
    this.#tail = execution.then(
      () => undefined,
      () => undefined,
    );
    return waitForSignal(execution, signal);
  }

  async #commit(
    mutations: readonly CampaignMutation[],
    csrfToken: string,
    signal: AbortSignal,
  ): Promise<CampaignCommitReceipt> {
    signal.throwIfAborted();
    if (mutations.length === 0 || mutations.length > 500 || csrfToken.length < 32) {
      throw new BoundaryValidationError(boundary, "mutation request is invalid");
    }
    return parseCampaignCommitReceipt(
      await this.#post(
        "/api/campaign/transactions",
        boundary,
        { contractVersion: "campaign-mutation.v1", mutations },
        csrfToken,
        signal,
      ),
    );
  }

  async #deleteEnumItem(
    mutation: CampaignEnumDeleteMutation,
    csrfToken: string,
    signal: AbortSignal,
  ): Promise<CampaignEnumDeleteResult> {
    signal.throwIfAborted();
    if (
      csrfToken.length < 32 ||
      mutation.itemId === "" ||
      !positiveInteger(mutation.expectedRevision) ||
      (mutation.mode === "replace" &&
        (mutation.replacementId === "" || mutation.replacementId === mutation.itemId))
    ) {
      throw new BoundaryValidationError(enumBoundary, "enum deletion request is invalid");
    }
    return parseCampaignEnumDeleteResult(
      await this.#post(
        "/api/campaign/enums/delete",
        enumBoundary,
        { contractVersion: "campaign-enum-delete.v1", ...mutation },
        csrfToken,
        signal,
      ),
    );
  }

  async #post(
    path: string,
    endpoint: string,
    body: unknown,
    csrfToken: string,
    signal: AbortSignal,
  ): Promise<unknown> {
    const response = await this.#fetchMutation(path, {
      method: "POST",
      headers: {
        Accept: "application/json",
        "Content-Type": "application/json",
        "X-Codex-CSRF": csrfToken,
      },
      credentials: "same-origin",
      cache: "no-store",
      body: JSON.stringify(body),
      signal,
    });
    return readJSONResponse(response, {
      boundary: endpoint,
      maxBytes: maximumReceiptBytes,
      signal,
      httpError: (status) => new CampaignMutationHTTPError(status, endpoint),
    });
  }
}

export function parseCampaignCommitReceipt(value: unknown): CampaignCommitReceipt {
  if (
    !isRecord(value) ||
    !hasOnlyKeys(value, receiptKeys) ||
    value["contractVersion"] !== "campaign-commit.v1" ||
    !positiveInteger(value["commitId"]) ||
    typeof value["occurredAt"] !== "string" ||
    !validTimestamp(value["occurredAt"]) ||
    !Array.isArray(value["results"]) ||
    value["results"].length === 0 ||
    !isRecord(value["collectionRevisions"])
  ) {
    throw new BoundaryValidationError(boundary, "response must be an exact commit receipt");
  }
  const results = value["results"].map((candidate, index) => parseResult(candidate, index));
  const collectionRevisions: Partial<Record<CampaignCollectionName, number>> = {};
  for (const [name, revision] of Object.entries(value["collectionRevisions"])) {
    if (!isCampaignCollectionName(name) || !positiveInteger(revision)) {
      throw new BoundaryValidationError(boundary, "collection revisions are invalid");
    }
    collectionRevisions[name] = revision;
  }
  if (Object.keys(collectionRevisions).length === 0) {
    throw new BoundaryValidationError(boundary, "collection revisions must not be empty");
  }
  return {
    contractVersion: "campaign-commit.v1",
    commitId: value["commitId"],
    occurredAt: value["occurredAt"],
    results,
    collectionRevisions,
  };
}

export function parseCampaignEnumDeleteResult(value: unknown): CampaignEnumDeleteResult {
  if (
    !isRecord(value) ||
    !hasOnlyKeys(value, enumResultKeys) ||
    value["contractVersion"] !== "campaign-enum-delete-result.v1" ||
    !nonNegativeInteger(value["usageCount"])
  ) {
    throw new BoundaryValidationError(enumBoundary, "response must be an exact enum result");
  }
  const commit = parseCampaignCommitReceipt({
    contractVersion: "campaign-commit.v1",
    commitId: value["commitId"],
    occurredAt: value["occurredAt"],
    results: value["results"],
    collectionRevisions: value["collectionRevisions"],
  });
  return {
    contractVersion: "campaign-enum-delete-result.v1",
    usageCount: value["usageCount"],
    commitId: commit.commitId,
    occurredAt: commit.occurredAt,
    results: commit.results,
    collectionRevisions: commit.collectionRevisions,
  };
}

function parseResult(value: unknown, index: number): CampaignMutationResult {
  if (
    !isRecord(value) ||
    !hasOnlyKeys(value, resultKeys) ||
    !isCampaignCollectionName(value["collection"]) ||
    typeof value["key"] !== "string" ||
    value["key"].length === 0 ||
    !nonNegativeInteger(value["beforeRevision"]) ||
    !positiveInteger(value["afterRevision"]) ||
    value["afterRevision"] <= value["beforeRevision"] ||
    typeof value["deleted"] !== "boolean"
  ) {
    throw new BoundaryValidationError(boundary, `results[${index}] is invalid`);
  }
  return {
    collection: value["collection"],
    key: value["key"],
    beforeRevision: value["beforeRevision"],
    afterRevision: value["afterRevision"],
    deleted: value["deleted"],
  };
}

function positiveInteger(value: unknown): value is number {
  return typeof value === "number" && Number.isSafeInteger(value) && value > 0;
}

function nonNegativeInteger(value: unknown): value is number {
  return typeof value === "number" && Number.isSafeInteger(value) && value >= 0;
}

function validTimestamp(value: string): boolean {
  return /^\d{4}-\d{2}-\d{2}T/.test(value) && Number.isFinite(Date.parse(value));
}
