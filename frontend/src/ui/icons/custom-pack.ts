import { isRecord } from "../../core/boundary.js";
import {
  allMapMarkerIds,
  allUiArtSlots,
  allUiIconNames,
  type ArtDefinition,
  type BuiltInIconStyleID,
  type CustomIconPack,
  type IconDefinition,
  type MarkerDefinition,
  type SpriteIconDefinition,
  type SpriteSheetDefinition,
  type UiArtSlot,
  type UiIconName,
  type VectorIconDefinition,
  type VectorPath,
} from "./types.js";

export const CUSTOM_ICON_PACK_CONTRACT = "codex-icon-pack.v1";
export const MAX_CUSTOM_ICON_PACKS = 8;
export const MAX_PACK_JSON_BYTES = 768 * 1024;
export const MAX_ALL_PACKS_JSON_BYTES = 2_500 * 1024;

const MAX_SHEETS_PER_PACK = 8;
const MAX_SHEET_DATA_URL_CHARS = 520 * 1024;
const MAX_ICON_DATA_URL_CHARS = 132 * 1024;
const MAX_ART_DATA_URL_CHARS = 264 * 1024;
const MAX_VECTOR_PRIMITIVES = 48;
const MAX_PATH_LENGTH = 4096;

const BUILT_IN_IDS = new Set<string>(["medieval", "modern", "scifi"]);
const PACK_ID_RE = /^[a-z0-9][a-z0-9-]{0,47}$/u;
const SHEET_ID_RE = /^[a-z0-9][a-z0-9_-]{0,31}$/u;
const RASTER_DATA_URL_RE = /^data:image\/(?:png|webp|jpeg);base64,[A-Za-z0-9+/=]+$/u;
const SAFE_PATH_RE = /^[0-9eE.,\s+\-MmLlHhVvCcSsQqTtAaZz]+$/u;
const SAFE_POINTS_RE = /^[0-9eE.,\s+-]+$/u;
const SAFE_VIEWBOX_RE = /^-?\d+(?:\.\d+)?\s+-?\d+(?:\.\d+)?\s+\d+(?:\.\d+)?\s+\d+(?:\.\d+)?$/u;
const ICON_NAME_SET = new Set<string>(allUiIconNames);
const ART_SLOT_SET = new Set<string>(allUiArtSlots);
const MAP_MARKER_ID_SET = new Set<string>(allMapMarkerIds);

export class CustomIconPackError extends Error {
  override readonly name = "CustomIconPackError";
}

export function isBuiltInIconStyleID(value: unknown): value is BuiltInIconStyleID {
  return value === "medieval" || value === "modern" || value === "scifi";
}

export function isValidCustomPackID(value: unknown): value is string {
  return typeof value === "string" && PACK_ID_RE.test(value) && !BUILT_IN_IDS.has(value);
}

export function slugifyPackID(name: string): string {
  const slug = name
    .normalize("NFKD")
    .replaceAll(/[\u0300-\u036f]/gu, "")
    .toLowerCase()
    .replaceAll(/[^a-z0-9]+/gu, "-")
    .replaceAll(/^-+|-+$/gu, "")
    .slice(0, 44);
  if (!slug || BUILT_IN_IDS.has(slug)) return `custom-${slug || "pack"}`;
  return slug;
}

export function parseCustomIconPack(raw: unknown): CustomIconPack {
  if (!isRecord(raw)) throw new CustomIconPackError("Icon pack must be a JSON object.");
  if (raw["contractVersion"] !== CUSTOM_ICON_PACK_CONTRACT) {
    throw new CustomIconPackError(
      `Unsupported icon pack version (expected ${CUSTOM_ICON_PACK_CONTRACT}).`,
    );
  }
  const id = raw["id"];
  if (!isValidCustomPackID(id)) {
    throw new CustomIconPackError(
      "Pack ID must be 1–48 lowercase letters, digits, or hyphens and cannot reuse a built-in pack ID.",
    );
  }
  const name = readLine(raw["name"], 1, 80, "Pack name");
  const description = readLine(raw["description"] ?? "", 0, 240, "Pack description");
  const base = raw["extends"] ?? "medieval";
  if (!isBuiltInIconStyleID(base)) {
    throw new CustomIconPackError("Base pack must be medieval, modern, or scifi.");
  }

  const sheets = parseSheets(raw["sheets"] ?? {});
  const icons = parseIcons(raw["icons"] ?? {}, sheets);
  const art = parseArt(raw["art"] ?? {}, sheets);
  const markers = raw["markers"] !== undefined ? parseMarkers(raw["markers"], sheets) : undefined;

  const pack: CustomIconPack = Object.freeze({
    contractVersion: CUSTOM_ICON_PACK_CONTRACT,
    id,
    name,
    description,
    extends: base,
    sheets,
    icons,
    art,
    ...(markers && Object.keys(markers).length > 0 ? { markers } : {}),
  });

  if (JSON.stringify(pack).length > MAX_PACK_JSON_BYTES) {
    throw new CustomIconPackError("Icon pack exceeds the 768 KiB size limit.");
  }
  return pack;
}

/** Parses a stored custom packs array, skipping malformed items so corrupt data cannot break UI startup. */
export function readStoredCustomIconPacks(raw: unknown): readonly CustomIconPack[] {
  const list = isRecord(raw) && Array.isArray(raw["packs"]) ? raw["packs"] : undefined;
  if (!list) return Object.freeze([]);
  const packs: CustomIconPack[] = [];
  const seen = new Set<string>();
  for (const item of list) {
    if (packs.length >= MAX_CUSTOM_ICON_PACKS) break;
    try {
      const parsed = parseCustomIconPack(item);
      if (seen.has(parsed.id)) continue;
      seen.add(parsed.id);
      packs.push(parsed);
    } catch {
      /* Ignore invalid stored pack entries rather than blocking rendering. */
    }
  }
  return Object.freeze(packs);
}

/** Creates a valid starter JSON pack users can download, edit, and re-import. */
export function starterIconPackTemplate(): CustomIconPack {
  return Object.freeze({
    contractVersion: CUSTOM_ICON_PACK_CONTRACT,
    id: "my-custom-pack",
    name: "My Custom Pack",
    description: "Custom vector icons, raster sprites, or sprite-sheet overrides.",
    extends: "medieval",
    sheets: Object.freeze({}),
    icons: Object.freeze({
      overview: Object.freeze({
        kind: "vector" as const,
        paths: Object.freeze([
          { kind: "path" as const, d: "M4 11 12 4l8 7v9H4v-9Z" },
          { kind: "rect" as const, x: 9.5, y: 13.5, width: 5, height: 6.5 },
        ]),
      }),
    }),
    art: Object.freeze({}),
  });
}

/**
 * Matches an uploaded filename (e.g. `overview.svg`, `loading-seal.webp`, `castle.png`,
 * or `marker-fortress.png`) to a UI icon name, illustrated art slot, or map marker ID.
 */
export function matchUploadFilename(
  filename: string,
):
  | { readonly kind: "icon"; readonly name: UiIconName }
  | { readonly kind: "art"; readonly slot: UiArtSlot }
  | { readonly kind: "marker"; readonly id: string }
  | undefined {
  const base = filename
    .trim()
    .replace(/^.*[/\\]/u, "")
    .replace(/\.[^.]+$/u, "")
    .toLowerCase()
    .replaceAll(/[_\s]+/gu, "-");
  if (base.startsWith("marker-") || base.startsWith("pin-")) {
    const markerId = base.replace(/^(?:marker|pin)-/u, "").replaceAll("-", "_");
    if (MAP_MARKER_ID_SET.has(markerId)) return { kind: "marker", id: markerId };
  }
  if (ICON_NAME_SET.has(base)) return { kind: "icon", name: base as UiIconName };
  if (ART_SLOT_SET.has(base)) return { kind: "art", slot: base as UiArtSlot };
  const markerId = base.replaceAll("-", "_");
  if (MAP_MARKER_ID_SET.has(markerId)) return { kind: "marker", id: markerId };
  return undefined;
}

/**
 * Reads an uploaded PNG/WebP/JPEG file into a bounded data URL, downscaling
 * large images cleanly via canvas so custom packs stay fast and compact.
 */
export async function encodeRasterFile(
  file: Blob,
  maxDimension: number,
  maxChars: number,
): Promise<string> {
  if (file.size === 0) throw new CustomIconPackError("Uploaded image file is empty.");
  if (!/^image\/(?:png|webp|jpeg)$/u.test(file.type)) {
    throw new CustomIconPackError("Only PNG, WebP, and JPEG images are supported.");
  }
  const rawUrl = await readBlobAsDataUrl(file);
  if (RASTER_DATA_URL_RE.test(rawUrl) && rawUrl.length <= maxChars && maxDimension <= 0) {
    return rawUrl;
  }
  if (typeof document === "undefined" || typeof Image === "undefined") {
    if (!RASTER_DATA_URL_RE.test(rawUrl) || rawUrl.length > maxChars) {
      throw new CustomIconPackError("Image exceeds maximum allowed size.");
    }
    return rawUrl;
  }
  const img = await loadImage(rawUrl);
  const needsResize =
    maxDimension > 0 && (img.naturalWidth > maxDimension || img.naturalHeight > maxDimension);
  if (!needsResize && RASTER_DATA_URL_RE.test(rawUrl) && rawUrl.length <= maxChars) {
    return rawUrl;
  }
  const scale = needsResize
    ? Math.min(maxDimension / img.naturalWidth, maxDimension / img.naturalHeight)
    : 1;
  const width = Math.max(1, Math.round(img.naturalWidth * scale));
  const height = Math.max(1, Math.round(img.naturalHeight * scale));
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new CustomIconPackError("Could not process uploaded image.");
  ctx.drawImage(img, 0, 0, width, height);
  for (const [mime, quality] of [
    ["image/webp", 0.88],
    ["image/webp", 0.72],
    ["image/png", undefined],
  ] as const) {
    const encoded =
      quality === undefined ? canvas.toDataURL(mime) : canvas.toDataURL(mime, quality);
    if (RASTER_DATA_URL_RE.test(encoded) && encoded.length <= maxChars) return encoded;
  }
  throw new CustomIconPackError("Image is too large even after compression.");
}

function readBlobAsDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () =>
      typeof reader.result === "string"
        ? resolve(reader.result)
        : reject(new CustomIconPackError("Failed to read uploaded file."));
    reader.onerror = () => reject(new CustomIconPackError("Failed to read uploaded file."));
    reader.readAsDataURL(blob);
  });
}

function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new CustomIconPackError("Uploaded file is not a readable image."));
    img.src = src;
  });
}

function readLine(value: unknown, min: number, max: number, label: string): string {
  if (typeof value !== "string") throw new CustomIconPackError(`${label} must be text.`);
  const trimmed = value.trim();
  // oxlint-disable-next-line no-control-regex -- Reject control characters in user-supplied pack metadata.
  if (/[\u0000-\u001f\u007f]/u.test(trimmed)) {
    throw new CustomIconPackError(`${label} contains invalid control characters.`);
  }
  if (trimmed.length < min || trimmed.length > max) {
    throw new CustomIconPackError(`${label} must be between ${min} and ${max} characters.`);
  }
  return trimmed;
}

function parseSheets(raw: unknown): Readonly<Record<string, SpriteSheetDefinition>> {
  if (!isRecord(raw)) throw new CustomIconPackError("Pack sheets must be an object.");
  const entries = Object.entries(raw);
  if (entries.length > MAX_SHEETS_PER_PACK) {
    throw new CustomIconPackError(
      `A pack may include at most ${MAX_SHEETS_PER_PACK} sprite sheets.`,
    );
  }
  const result: Record<string, SpriteSheetDefinition> = {};
  for (const [key, value] of entries) {
    if (!SHEET_ID_RE.test(key) || !isRecord(value)) {
      throw new CustomIconPackError(`Invalid sprite sheet "${key}".`);
    }
    const src = value["src"];
    if (
      typeof src !== "string" ||
      src.length > MAX_SHEET_DATA_URL_CHARS ||
      !RASTER_DATA_URL_RE.test(src)
    ) {
      throw new CustomIconPackError(`Sprite sheet "${key}" must use a valid PNG/WebP/JPEG image.`);
    }
    const columns = value["columns"];
    const rows = value["rows"];
    if (
      !Number.isSafeInteger(columns) ||
      !Number.isSafeInteger(rows) ||
      (columns as number) < 1 ||
      (columns as number) > 32 ||
      (rows as number) < 1 ||
      (rows as number) > 32
    ) {
      throw new CustomIconPackError(
        `Sprite sheet "${key}" grid must be 1–32 columns by 1–32 rows.`,
      );
    }
    const pixelated = value["pixelated"] === true;
    result[key] = Object.freeze({
      id: key,
      src,
      columns: columns as number,
      rows: rows as number,
      ...(pixelated ? { pixelated: true } : {}),
    });
  }
  return Object.freeze(result);
}

function parseIcons(
  raw: unknown,
  sheets: Readonly<Record<string, SpriteSheetDefinition>>,
): Readonly<Partial<Record<UiIconName, IconDefinition>>> {
  if (!isRecord(raw)) throw new CustomIconPackError("Pack icons must be an object.");
  const result: Partial<Record<UiIconName, IconDefinition>> = {};
  for (const [key, value] of Object.entries(raw)) {
    if (!ICON_NAME_SET.has(key)) {
      throw new CustomIconPackError(`Unknown icon name "${key}".`);
    }
    result[key as UiIconName] = parseIconDefinition(value, key, sheets);
  }
  return Object.freeze(result);
}

function parseIconDefinition(
  value: unknown,
  name: string,
  sheets: Readonly<Record<string, SpriteSheetDefinition>>,
): IconDefinition {
  if (!isRecord(value)) throw new CustomIconPackError(`Icon "${name}" must be an object.`);
  if (value["kind"] === "image") {
    const src = value["src"];
    if (
      typeof src !== "string" ||
      src.length > MAX_ICON_DATA_URL_CHARS ||
      !RASTER_DATA_URL_RE.test(src)
    ) {
      throw new CustomIconPackError(`Image icon "${name}" must be a valid PNG/WebP/JPEG data URL.`);
    }
    return Object.freeze({
      kind: "image",
      src,
      ...(value["pixelated"] === true ? { pixelated: true } : {}),
    });
  }
  if (value["kind"] === "sprite") {
    return parseSpriteRef(value, name, sheets);
  }
  return parseVectorDefinition(value, name);
}

function parseVectorDefinition(
  value: Readonly<Record<string, unknown>>,
  name: string,
): VectorIconDefinition {
  const rawPaths = value["paths"];
  if (
    !Array.isArray(rawPaths) ||
    rawPaths.length === 0 ||
    rawPaths.length > MAX_VECTOR_PRIMITIVES
  ) {
    throw new CustomIconPackError(
      `Vector icon "${name}" must have 1–${MAX_VECTOR_PRIMITIVES} shapes.`,
    );
  }
  let viewBox: string | undefined;
  if (value["viewBox"] !== undefined) {
    if (typeof value["viewBox"] !== "string" || !SAFE_VIEWBOX_RE.test(value["viewBox"].trim())) {
      throw new CustomIconPackError(`Vector icon "${name}" has an invalid viewBox.`);
    }
    viewBox = value["viewBox"].trim();
  }
  const paths: VectorPath[] = [];
  for (const item of rawPaths) {
    if (!isRecord(item))
      throw new CustomIconPackError(`Vector icon "${name}" contains an invalid shape.`);
    const fill =
      item["fill"] === "currentColor" || item["fill"] === "none" ? item["fill"] : undefined;
    const opacity =
      typeof item["opacity"] === "string" && /^(?:0(?:\.\d+)?|1(?:\.0+)?)$/u.test(item["opacity"])
        ? item["opacity"]
        : undefined;
    switch (item["kind"]) {
      case "path": {
        const d = item["d"];
        if (
          typeof d !== "string" ||
          d.length === 0 ||
          d.length > MAX_PATH_LENGTH ||
          !SAFE_PATH_RE.test(d)
        ) {
          throw new CustomIconPackError(`Vector icon "${name}" has an invalid path.`);
        }
        paths.push({ kind: "path", d, ...(fill ? { fill } : {}), ...(opacity ? { opacity } : {}) });
        break;
      }
      case "circle": {
        const cx = item["cx"],
          cy = item["cy"],
          r = item["r"];
        if (
          typeof cx !== "number" ||
          typeof cy !== "number" ||
          typeof r !== "number" ||
          !Number.isFinite(cx) ||
          !Number.isFinite(cy) ||
          !Number.isFinite(r) ||
          r <= 0
        ) {
          throw new CustomIconPackError(`Vector icon "${name}" has an invalid circle.`);
        }
        paths.push({
          kind: "circle",
          cx,
          cy,
          r,
          ...(fill ? { fill } : {}),
          ...(opacity ? { opacity } : {}),
        });
        break;
      }
      case "line": {
        const x1 = item["x1"],
          y1 = item["y1"],
          x2 = item["x2"],
          y2 = item["y2"];
        if (
          typeof x1 !== "number" ||
          typeof y1 !== "number" ||
          typeof x2 !== "number" ||
          typeof y2 !== "number" ||
          ![x1, y1, x2, y2].every(Number.isFinite)
        ) {
          throw new CustomIconPackError(`Vector icon "${name}" has an invalid line.`);
        }
        paths.push({ kind: "line", x1, y1, x2, y2, ...(opacity ? { opacity } : {}) });
        break;
      }
      case "rect": {
        const x = item["x"],
          y = item["y"],
          width = item["width"],
          height = item["height"],
          rx = item["rx"];
        if (
          typeof x !== "number" ||
          typeof y !== "number" ||
          typeof width !== "number" ||
          typeof height !== "number" ||
          ![x, y, width, height].every(Number.isFinite) ||
          width <= 0 ||
          height <= 0 ||
          (rx !== undefined && (typeof rx !== "number" || !Number.isFinite(rx) || rx < 0))
        ) {
          throw new CustomIconPackError(`Vector icon "${name}" has an invalid rectangle.`);
        }
        paths.push({
          kind: "rect",
          x,
          y,
          width,
          height,
          ...(rx !== undefined ? { rx } : {}),
          ...(fill ? { fill } : {}),
          ...(opacity ? { opacity } : {}),
        });
        break;
      }
      case "polygon": {
        const points = item["points"];
        if (
          typeof points !== "string" ||
          points.length === 0 ||
          points.length > MAX_PATH_LENGTH ||
          !SAFE_POINTS_RE.test(points)
        ) {
          throw new CustomIconPackError(`Vector icon "${name}" has an invalid polygon.`);
        }
        paths.push({
          kind: "polygon",
          points,
          ...(fill ? { fill } : {}),
          ...(opacity ? { opacity } : {}),
        });
        break;
      }
      default:
        throw new CustomIconPackError(`Vector icon "${name}" uses an unsupported shape kind.`);
    }
  }
  return Object.freeze({
    kind: "vector",
    ...(viewBox ? { viewBox } : {}),
    paths: Object.freeze(paths),
  });
}

function parseArt(
  raw: unknown,
  sheets: Readonly<Record<string, SpriteSheetDefinition>>,
): Readonly<Partial<Record<UiArtSlot, ArtDefinition>>> {
  if (!isRecord(raw)) throw new CustomIconPackError("Pack art must be an object.");
  const result: Partial<Record<UiArtSlot, ArtDefinition>> = {};
  for (const [key, value] of Object.entries(raw)) {
    if (!ART_SLOT_SET.has(key)) {
      throw new CustomIconPackError(`Unknown artwork slot "${key}".`);
    }
    if (typeof value === "string") {
      if (value.length > MAX_ART_DATA_URL_CHARS || !RASTER_DATA_URL_RE.test(value)) {
        throw new CustomIconPackError(`Artwork "${key}" must be a valid PNG/WebP/JPEG data URL.`);
      }
      result[key as UiArtSlot] = value;
    } else if (isRecord(value) && value["kind"] === "sprite") {
      result[key as UiArtSlot] = parseSpriteRef(value, key, sheets);
    } else if (isRecord(value) && Array.isArray(value["paths"])) {
      result[key as UiArtSlot] = parseVectorDefinition(value, key);
    } else {
      throw new CustomIconPackError(
        `Artwork "${key}" must be an image data URL, vector definition, or sprite reference.`,
      );
    }
  }
  return Object.freeze(result);
}

function parseMarkers(
  raw: unknown,
  sheets: Readonly<Record<string, SpriteSheetDefinition>>,
): Readonly<Partial<Record<string, MarkerDefinition>>> {
  if (!isRecord(raw)) throw new CustomIconPackError("Pack markers must be an object.");
  const result: Partial<Record<string, MarkerDefinition>> = {};
  for (const [key, value] of Object.entries(raw)) {
    if (!MAP_MARKER_ID_SET.has(key)) {
      throw new CustomIconPackError(`Unknown map marker "${key}".`);
    }
    if (typeof value === "string") {
      if (value.length > MAX_ICON_DATA_URL_CHARS || !RASTER_DATA_URL_RE.test(value)) {
        throw new CustomIconPackError(
          `Map marker "${key}" must be a valid PNG/WebP/JPEG data URL.`,
        );
      }
      result[key] = value;
    } else if (isRecord(value) && value["kind"] === "sprite") {
      result[key] = parseSpriteRef(value, key, sheets);
    } else if (isRecord(value) && Array.isArray(value["paths"])) {
      result[key] = parseVectorDefinition(value, key);
    } else {
      throw new CustomIconPackError(
        `Map marker "${key}" must be an image data URL, vector definition, or sprite reference.`,
      );
    }
  }
  return Object.freeze(result);
}

function parseSpriteRef(
  value: Readonly<Record<string, unknown>>,
  label: string,
  sheets: Readonly<Record<string, SpriteSheetDefinition>>,
): SpriteIconDefinition {
  const sheetId = value["sheet"];
  const col = value["col"];
  const row = value["row"];
  if (typeof sheetId !== "string" || !Object.hasOwn(sheets, sheetId)) {
    throw new CustomIconPackError(`Sprite "${label}" references an unknown sprite sheet.`);
  }
  const sheet = sheets[sheetId]!;
  if (
    !Number.isSafeInteger(col) ||
    !Number.isSafeInteger(row) ||
    (col as number) < 0 ||
    (col as number) >= sheet.columns ||
    (row as number) < 0 ||
    (row as number) >= sheet.rows
  ) {
    throw new CustomIconPackError(
      `Sprite "${label}" cell (${String(col)}, ${String(row)}) is outside sheet "${sheetId}".`,
    );
  }
  return Object.freeze({
    kind: "sprite",
    sheet: sheetId,
    col: col as number,
    row: row as number,
  });
}
