import { requestModel } from "./model-request.js";
import { isRecord } from "../core/boundary.js";
import { browserAddonRouteHref, parseBrowserAddonLocation } from "./navigation.js";
import type { ActiveBrowserContribution, BrowserContributionRegistry } from "./browser-sdk.js";
import type { BrowserRole } from "./generation-manager.js";

export type WikiReference = { readonly label: string; readonly hint: string };
export type WikiRequest =
  | {
      readonly contractVersion: "wiki-links.v1";
      readonly operation: "resolve";
      readonly references: readonly WikiReference[];
    }
  | {
      readonly contractVersion: "wiki-links.v1";
      readonly operation: "search";
      readonly query: string;
      readonly limit: number;
    }
  | {
      readonly contractVersion: "wiki-links.v1";
      readonly operation: "preview";
      readonly reference: WikiReference;
    };
export type WikiPreviewTone = "neutral" | "accent" | "positive" | "info" | "special" | "danger";
export interface WikiPreviewFact {
  readonly label: string;
  readonly value: string;
  readonly note?: string;
}
/** A provider's compact card for one resolved reference; the host renders it. */
export interface WikiPreview {
  readonly title: string;
  readonly kind?: string;
  readonly subtitle?: string;
  readonly badges: readonly { readonly label: string; readonly tone: WikiPreviewTone }[];
  readonly tiles: readonly WikiPreviewFact[];
  readonly scores: readonly WikiPreviewFact[];
  readonly pairs: readonly WikiPreviewFact[];
  readonly steps: readonly WikiPreviewFact[];
  /** Markdown, rendered by the host's safe renderer. */
  readonly body: string;
  readonly more: boolean;
  readonly footnote?: string;
}
export interface WikiPreviewResult {
  readonly preview: WikiPreview | undefined;
  readonly failed: boolean;
}
export interface WikiMatch {
  readonly index: number;
  readonly href: string;
  readonly label: string;
  readonly description: string;
  /** Search only: the provider's `kind:id` reference, so a writer can link custom text to it. */
  readonly hint: string;
}
export interface WikiResult {
  readonly active: ActiveBrowserContribution;
  readonly matches: readonly WikiMatch[];
  readonly failed: boolean;
}

export function wikiProviders(
  registry: BrowserContributionRegistry | undefined,
  role: BrowserRole | undefined,
): readonly ActiveBrowserContribution[] {
  return role
    ? (registry
        ?.list("wiki-kind", role)
        .filter(
          (active) =>
            active.binding.kind === "model-provider" &&
            active.descriptor.config["contractVersion"] === 1,
        ) ?? [])
    : [];
}

export function acceptsWikiReference(
  active: ActiveBrowserContribution,
  reference: WikiReference,
): boolean {
  return (
    !reference.hint ||
    strings(active.descriptor.config["kinds"]).includes(reference.hint.split(":", 1)[0]!)
  );
}

/** Providers declaring `preview: true` answer the `preview` operation. */
export function previewsWiki(active: ActiveBrowserContribution): boolean {
  return active.descriptor.config["preview"] === true;
}

const tones: readonly WikiPreviewTone[] = [
  "neutral",
  "accent",
  "positive",
  "info",
  "special",
  "danger",
];
const previewKeys = [
  "title",
  "kind",
  "subtitle",
  "badges",
  "tiles",
  "scores",
  "pairs",
  "steps",
  "body",
  "more",
  "footnote",
];

/** Returns the provider's card, or undefined when it has none for the reference. */
export function parseWikiPreview(value: unknown): WikiPreview | undefined {
  const model = object(bounded(value), ["contractVersion", "preview"]);
  if (model["contractVersion"] !== "wiki-links.v1") throw new TypeError("Invalid wiki response");
  if (model["preview"] === undefined) return undefined;
  const preview = object(model["preview"], previewKeys);
  const optional = (key: string, max: number): string | undefined =>
    preview[key] === undefined ? undefined : text(preview[key], max, true);
  const facts = (key: string, max: number, valueMax = 1000): readonly WikiPreviewFact[] =>
    list(preview[key], max).map((raw) => {
      const fact = object(raw, ["label", "value", "note"]);
      return {
        label: text(fact["label"], 60, true),
        value: text(fact["value"], valueMax, true),
        ...(fact["note"] === undefined ? {} : { note: text(fact["note"], 120, true) }),
      };
    });
  const body = preview["body"] ?? "";
  if (
    typeof body !== "string" ||
    body.length > 12_000 ||
    /[^\P{Cc}\n\r\t]/u.test(body) ||
    (preview["more"] !== undefined && typeof preview["more"] !== "boolean")
  )
    throw new TypeError("Invalid wiki preview");
  const kind = optional("kind", 80),
    subtitle = optional("subtitle", 300),
    footnote = optional("footnote", 120);
  return {
    title: text(preview["title"], 200, true),
    ...(kind === undefined ? {} : { kind }),
    ...(subtitle === undefined ? {} : { subtitle }),
    badges: list(preview["badges"], 8).map((raw) => {
      const badge = object(raw, ["label", "tone"]),
        tone = badge["tone"] ?? "neutral";
      if (!tones.includes(tone as WikiPreviewTone)) throw new TypeError("Invalid wiki badge");
      return { label: text(badge["label"], 60, true), tone: tone as WikiPreviewTone };
    }),
    tiles: facts("tiles", 12),
    scores: facts("scores", 12),
    pairs: facts("pairs", 16),
    steps: facts("steps", 40),
    body,
    more: preview["more"] === true,
    ...(footnote === undefined ? {} : { footnote }),
  };
}

/** Only the requested label/hint crosses this boundary, never the article. */
export async function requestWikiPreview(
  active: ActiveBrowserContribution,
  reference: WikiReference,
  signal: AbortSignal,
  timeoutMs = 10_000,
): Promise<WikiPreviewResult> {
  try {
    const value = await requestModel(
      active,
      { contractVersion: "wiki-links.v1", operation: "preview", reference },
      signal,
      timeoutMs,
    );
    return { preview: parseWikiPreview(value), failed: false };
  } catch {
    return { preview: undefined, failed: true };
  }
}

export function parseWikiMatches(
  value: unknown,
  active: ActiveBrowserContribution,
  routes: readonly ActiveBrowserContribution[],
  request: WikiRequest,
): readonly WikiMatch[] {
  if (request.operation === "preview") throw new TypeError("A preview has no matches");
  const model = object(bounded(value), ["contractVersion", "matches"]);
  const limit = request.operation === "resolve" ? request.references.length : request.limit;
  if (
    model["contractVersion"] !== "wiki-links.v1" ||
    !Array.isArray(model["matches"]) ||
    model["matches"].length > limit
  )
    throw new TypeError("Invalid wiki response");
  const indices = new Set<number>();
  return model["matches"].map((raw) => {
    const match = object(raw, ["index", "target", "label", "description", "hint"]),
      index = match["index"];
    if (
      typeof index !== "number" ||
      !Number.isInteger(index) ||
      index < 0 ||
      index >= limit ||
      indices.has(index)
    )
      throw new TypeError("Invalid wiki match index");
    indices.add(index);
    const target = object(match["target"], ["route", "query"]);
    const route = routes.find(
      (item) =>
        item.addonId === active.addonId &&
        item.generationId === active.generationId &&
        !item.signal.aborted &&
        item.descriptor.id === target["route"] &&
        item.binding.kind === "element",
    );
    if (!route || !Array.isArray(target["query"]) || target["query"].length > 32)
      throw new TypeError("Wiki target needs an active route in its generation");
    const query = new URLSearchParams();
    for (const pair of target["query"]) {
      if (!Array.isArray(pair) || pair.length !== 2)
        throw new TypeError("Invalid wiki target query");
      query.append(text(pair[0], 64, true), text(pair[1], 1024));
    }
    const href = browserAddonRouteHref(route) + (query.size ? `?${query}` : "");
    if (!parseBrowserAddonLocation(href)) throw new TypeError("Invalid wiki target route");
    return {
      index,
      href,
      label:
        match["label"] === undefined && request.operation === "resolve"
          ? ""
          : text(match["label"], 200, true),
      description: match["description"] === undefined ? "" : text(match["description"], 500),
      hint: matchHint(match["hint"], active, request),
    };
  });
}

/** Only requested labels/hints or a search term cross this boundary, never article bodies. */
export async function requestWikiProvider(
  active: ActiveBrowserContribution,
  request: WikiRequest,
  routes: readonly ActiveBrowserContribution[],
  signal: AbortSignal,
  timeoutMs = 10_000,
): Promise<WikiResult> {
  try {
    const value = await requestModel(active, request, signal, timeoutMs);
    return { active, matches: parseWikiMatches(value, active, routes, request), failed: false };
  } catch {
    return { active, matches: [], failed: true };
  }
}

function matchHint(
  value: unknown,
  active: ActiveBrowserContribution,
  request: WikiRequest,
): string {
  if (value === undefined) return "";
  const hint = text(value, 300, true);
  if (
    request.operation !== "search" ||
    !/^[^[\]|]+:[^[\]|]+$/u.test(hint) ||
    !acceptsWikiReference(active, { label: "", hint })
  )
    throw new TypeError("Wiki hint must be one of the provider's kind:id references");
  return hint;
}
function bounded(value: unknown): unknown {
  const json = JSON.stringify(value);
  if (!json || new TextEncoder().encode(json).length > 48_000)
    throw new TypeError("Wiki response exceeds 48000 bytes");
  return JSON.parse(json);
}
function list(value: unknown, max: number): readonly unknown[] {
  if (value === undefined) return [];
  if (!Array.isArray(value) || value.length > max) throw new TypeError("Invalid wiki preview list");
  return value;
}
function strings(value: unknown): readonly string[] {
  return Array.isArray(value)
    ? value.filter((item): item is string => typeof item === "string")
    : [];
}
function object(value: unknown, keys: readonly string[]): Record<string, unknown> {
  if (!isRecord(value) || Object.keys(value).some((key) => !keys.includes(key)))
    throw new TypeError("Unexpected wiki response fields");
  return value;
}
function text(value: unknown, max: number, required = false): string {
  if (
    typeof value !== "string" ||
    value.length > max ||
    (required && !value.trim()) ||
    /\p{Cc}/u.test(value)
  )
    throw new TypeError("Invalid wiki text");
  return value;
}
