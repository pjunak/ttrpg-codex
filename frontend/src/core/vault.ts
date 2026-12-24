import { readJSONResponse } from "./http.js";
import { BoundaryValidationError, hasOnlyKeys, isRecord } from "./boundary.js";
import { sessionFetch } from "./player-preview.js";
import { waitForSignal } from "./abort-signal.js";

/** A note or picture of an Obsidian vault, by its path inside the vault. */
export interface VaultFile {
  readonly path: string;
  /** A note's YAML properties without their fences; empty for a picture. */
  readonly properties: string;
}

/** Reads a vault, wherever it is kept. Nothing writes to one. */
export interface VaultSource {
  list(signal: AbortSignal): Promise<readonly VaultFile[]>;
  read(path: string, signal: AbortSignal): Promise<Blob>;
}

export type VaultFailure = "not-configured" | "missing" | "too-large" | "unavailable";
export class VaultError extends Error {
  override readonly name = "VaultError";
  constructor(readonly kind: VaultFailure) {
    super(`vault is ${kind}`);
  }
}

export const vaultFileLimit = 20_000;
const listingBoundary = "GET /api/vault";
const maximumListingBytes = 32 * 1024 * 1024;
const fileKeys: ReadonlySet<string> = new Set(["path", "size", "properties"]);

export function parseVaultListing(value: unknown): readonly VaultFile[] {
  if (
    !isRecord(value) ||
    !hasOnlyKeys(value, new Set(["contractVersion", "files"])) ||
    value["contractVersion"] !== "vault-listing.v1" ||
    !Array.isArray(value["files"]) ||
    value["files"].length > vaultFileLimit
  )
    throw new BoundaryValidationError(listingBoundary, "invalid listing");
  return value["files"].map((file: unknown) => {
    if (
      !isRecord(file) ||
      !hasOnlyKeys(file, fileKeys) ||
      typeof file["path"] !== "string" ||
      file["path"] === "" ||
      (file["properties"] !== undefined && typeof file["properties"] !== "string")
    )
      throw new BoundaryValidationError(listingBoundary, "invalid file");
    return { path: file["path"], properties: file["properties"] ?? "" };
  });
}

function vaultHTTPError(status: number, body: unknown): Error {
  const error = isRecord(body) ? body["error"] : undefined;
  if (isRecord(error) && error["kind"] === "VAULT_NOT_CONFIGURED")
    return new VaultError("not-configured");
  if (status === 404) return new VaultError("missing");
  return new VaultError(status === 413 ? "too-large" : "unavailable");
}

/** The vault folder the host was started with. */
export class ServerVault implements VaultSource {
  constructor(private readonly request: typeof fetch = sessionFetch) {}

  async list(signal: AbortSignal): Promise<readonly VaultFile[]> {
    const response = await waitForSignal(this.request("/api/vault", { signal }), signal);
    return parseVaultListing(
      await readJSONResponse(response, {
        boundary: listingBoundary,
        maxBytes: maximumListingBytes,
        signal,
        httpError: vaultHTTPError,
      }),
    );
  }

  async read(path: string, signal: AbortSignal): Promise<Blob> {
    const response = await waitForSignal(
      this.request(`/api/vault/file?path=${encodeURIComponent(path)}`, { signal }),
      signal,
    );
    if (!response.ok) throw vaultHTTPError(response.status, undefined);
    return waitForSignal(response.blob(), signal);
  }
}
