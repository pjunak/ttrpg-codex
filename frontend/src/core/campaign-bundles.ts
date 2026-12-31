import { HostRequestError } from "./api.js";
import { BoundaryValidationError, isRecord } from "./boundary.js";
import { readJSONResponse } from "./http.js";
import { sessionFetch } from "./player-preview.js";
import { waitForSignal } from "./abort-signal.js";

const boundary = "POST /api/campaign/bundles";
const maximumReviewBytes = 9 * 1024 * 1024;
export const bundleFileLimit = 2 * 1024 * 1024;

export interface BundleChange {
  /** A core collection, or `<add-on>/<collection>` for an add-on's draft. */
  readonly collection: string;
  readonly id: string;
  readonly operation: "create" | "update" | "delete";
  readonly label: string;
  readonly value: Readonly<Record<string, unknown>>;
}

/** The exact changes a bundle makes, kept on the server for fifteen minutes. */
export interface BundleReview {
  readonly token: string;
  readonly changes: readonly BundleChange[];
}

export class CampaignBundleHTTPError extends HostRequestError {
  override readonly name = "CampaignBundleHTTPError";
  constructor(
    status: number,
    /** What the DM has to correct in the file, or empty. */
    readonly reason: string,
  ) {
    super(status, boundary);
  }
}

async function post(
  action: "preview" | "commit" | "cancel",
  body: Readonly<Record<string, unknown>>,
  csrfToken: string,
  signal: AbortSignal,
): Promise<Response> {
  return waitForSignal(
    sessionFetch(`/api/campaign/bundles/${action}`, {
      method: "POST",
      headers: {
        Accept: "application/json",
        "Content-Type": "application/json",
        "X-Codex-CSRF": csrfToken,
      },
      credentials: "same-origin",
      cache: "no-store",
      body: JSON.stringify({ contractVersion: `campaign-bundle-${action}.v1`, ...body }),
      signal,
    }),
    signal,
  );
}

function httpError(status: number, body: unknown): CampaignBundleHTTPError {
  const error = isRecord(body) && isRecord(body["error"]) ? body["error"] : {};
  return new CampaignBundleHTTPError(
    status,
    error["kind"] === "INVALID_BUNDLE" && typeof error["message"] === "string"
      ? error["message"]
      : "",
  );
}

/** Checks a bundle and returns what it would create; nothing is written yet. */
export async function previewBundle(
  document: unknown,
  csrfToken: string,
  signal: AbortSignal,
): Promise<BundleReview> {
  return parseBundleReview(
    await readJSONResponse(await post("preview", { document }, csrfToken, signal), {
      boundary,
      maxBytes: maximumReviewBytes,
      signal,
      httpError,
    }),
  );
}

/** Writes a reviewed bundle and returns how many entries it wrote. */
export async function commitBundle(
  token: string,
  csrfToken: string,
  signal: AbortSignal,
): Promise<number> {
  const value = await readJSONResponse(await post("commit", { token }, csrfToken, signal), {
    boundary,
    maxBytes: 64 * 1024,
    signal,
    httpError,
  });
  if (
    !isRecord(value) ||
    value["contractVersion"] !== "campaign-bundle-receipt.v1" ||
    typeof value["writes"] !== "number"
  )
    throw new BoundaryValidationError(boundary, "invalid receipt");
  return value["writes"];
}

/** Forgets a review; one nobody cancels expires by itself. */
export async function cancelBundle(token: string, csrfToken: string): Promise<void> {
  await post("cancel", { token }, csrfToken, AbortSignal.timeout(10_000)).catch(() => undefined);
}

export function parseBundleReview(value: unknown): BundleReview {
  if (
    !isRecord(value) ||
    value["contractVersion"] !== "campaign-bundle-review.v1" ||
    typeof value["token"] !== "string" ||
    !Array.isArray(value["changes"])
  )
    throw new BoundaryValidationError(boundary, "invalid review");
  return {
    token: value["token"],
    changes: value["changes"].map((change: unknown): BundleChange => {
      const operation = isRecord(change) ? change["operation"] : undefined;
      if (
        !isRecord(change) ||
        typeof change["collection"] !== "string" ||
        typeof change["id"] !== "string" ||
        typeof change["label"] !== "string" ||
        (operation !== "create" && operation !== "update" && operation !== "delete")
      )
        throw new BoundaryValidationError(boundary, "invalid change");
      return {
        collection: change["collection"],
        id: change["id"],
        operation,
        label: change["label"],
        value: isRecord(change["value"]) ? change["value"] : {},
      };
    }),
  };
}
