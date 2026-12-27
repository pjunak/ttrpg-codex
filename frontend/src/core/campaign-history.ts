import { HostRequestError } from "./api.js";
import { BoundaryValidationError, isRecord } from "./boundary.js";
import { isCampaignCollectionName, type CampaignCollectionName } from "./campaign-data.js";
import { readJSONResponse } from "./http.js";
import { sessionFetch } from "./player-preview.js";

const boundary = "GET /api/campaign/history";
/** Up to fifty versions, each a whole entry. */
const maximumBytes = 64 * 1024 * 1024;

export type HistoryRole = "" | "dm" | "player";
export type EntryVersionKind = "created" | "updated" | "deleted" | "restored" | "earlier";

export interface EntryVersion {
  readonly revision: number;
  readonly at: string;
  readonly by: HistoryRole;
  readonly kind: EntryVersionKind;
  readonly fields: readonly string[];
  /** The entry after the change; a deletion has none. */
  readonly value?: Readonly<Record<string, unknown>>;
}

export interface DeletedEntry {
  readonly collection: CampaignCollectionName;
  readonly key: string;
  readonly name: string;
  readonly revision: number;
  readonly at: string;
  readonly by: HistoryRole;
}

export type HistoryFetch = (input: string, init: RequestInit) => Promise<Response>;

/** Reads earlier versions of entries; `CampaignMutationClient.restore` puts one back. */
export class CampaignHistoryClient {
  readonly #fetch: HistoryFetch;

  constructor(fetchHistory: HistoryFetch = (input, init) => sessionFetch(input, init)) {
    this.#fetch = fetchHistory;
  }

  /** The versions of one entry, newest first. */
  async entry(
    collection: CampaignCollectionName,
    key: string,
    signal: AbortSignal,
  ): Promise<readonly EntryVersion[]> {
    const value = await this.#read(
      `/api/campaign/history/${encodeURIComponent(collection)}/${encodeURIComponent(key)}`,
      signal,
    );
    if (value["contractVersion"] !== "campaign-history.v1" || !Array.isArray(value["versions"]))
      throw invalid();
    return value["versions"].map(parseVersion);
  }

  /** The entries that can be brought back, newest deletion first. */
  async deleted(signal: AbortSignal): Promise<readonly DeletedEntry[]> {
    const value = await this.#read("/api/campaign/deleted", signal);
    if (value["contractVersion"] !== "campaign-deleted.v1" || !Array.isArray(value["entries"]))
      throw invalid();
    return value["entries"].map(parseDeleted);
  }

  async #read(path: string, signal: AbortSignal): Promise<Record<string, unknown>> {
    const response = await this.#fetch(path, {
      headers: { Accept: "application/json" },
      credentials: "same-origin",
      cache: "no-store",
      signal,
    });
    const value = await readJSONResponse(response, {
      boundary,
      maxBytes: maximumBytes,
      signal,
      httpError: (status) => new HostRequestError(status, boundary),
    });
    if (!isRecord(value)) throw invalid();
    return value;
  }
}

const kinds: readonly unknown[] = ["created", "updated", "deleted", "restored", "earlier"];

function parseVersion(item: unknown): EntryVersion {
  if (
    !isRecord(item) ||
    !stamped(item) ||
    !kinds.includes(item["kind"]) ||
    !Array.isArray(item["fields"]) ||
    !item["fields"].every((field) => typeof field === "string") ||
    (item["value"] !== undefined && !isRecord(item["value"]))
  )
    throw invalid();
  return item as unknown as EntryVersion;
}

function parseDeleted(item: unknown): DeletedEntry {
  if (
    !isRecord(item) ||
    !stamped(item) ||
    !isCampaignCollectionName(item["collection"]) ||
    typeof item["key"] !== "string" ||
    item["key"] === "" ||
    typeof item["name"] !== "string"
  )
    throw invalid();
  return item as unknown as DeletedEntry;
}

function stamped(item: Readonly<Record<string, unknown>>): boolean {
  return (
    typeof item["revision"] === "number" &&
    Number.isSafeInteger(item["revision"]) &&
    item["revision"] > 0 &&
    typeof item["at"] === "string" &&
    Number.isFinite(Date.parse(item["at"])) &&
    (item["by"] === "" || item["by"] === "dm" || item["by"] === "player")
  );
}

function invalid(): BoundaryValidationError {
  return new BoundaryValidationError(boundary, "response is not an entry history");
}
