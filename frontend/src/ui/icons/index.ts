import { html, nothing, svg, type SVGTemplateResult, type TemplateResult } from "lit";
import { medievalIconPack } from "./packs/medieval.js";
import { modernIconPack } from "./packs/modern.js";
import { scifiIconPack } from "./packs/scifi.js";
import type {
  ArtDefinition,
  BuiltInIconStyleID,
  CustomIconPack,
  IconDefinition,
  IconPack,
  IconStyleID,
  MarkerDefinition,
  SpriteIconDefinition,
  SpriteSheetDefinition,
  UiArtSlot,
  UiIconName,
  VectorIconDefinition,
  VectorPath,
} from "./types.js";

export {
  allMapMarkerIds,
  allUiArtSlots,
  allUiIconNames,
  type ArtDefinition,
  type BuiltInIconStyleID,
  type CustomIconPack,
  type IconDefinition,
  type IconPack,
  type IconStyleID,
  type ImageIconDefinition,
  type MarkerDefinition,
  type SpriteIconDefinition,
  type SpriteSheetDefinition,
  type UiArtSlot,
  type UiIconName,
  type VectorIconDefinition,
  type VectorPath,
} from "./types.js";

export {
  CUSTOM_ICON_PACK_CONTRACT,
  CustomIconPackError,
  MAX_ALL_PACKS_JSON_BYTES,
  MAX_CUSTOM_ICON_PACKS,
  MAX_PACK_JSON_BYTES,
  encodeRasterFile,
  isBuiltInIconStyleID,
  isValidCustomPackID,
  matchUploadFilename,
  parseCustomIconPack,
  readStoredCustomIconPacks,
  slugifyPackID,
  starterIconPackTemplate,
} from "./custom-pack.js";

export { parseSvgToVectorIcon, SvgImportError } from "./svg-import.js";

const SVG_NS = "http://www.w3.org/2000/svg";

const builtInPacks: Readonly<Record<BuiltInIconStyleID, IconPack>> = Object.freeze({
  medieval: medievalIconPack,
  modern: modernIconPack,
  scifi: scifiIconPack,
});

export const iconStyleIds: readonly BuiltInIconStyleID[] = Object.freeze([
  "medieval",
  "modern",
  "scifi",
]);

const iconStyleChangeTarget = new EventTarget();
let customPacksList: readonly CustomIconPack[] = Object.freeze([]);
const resolvedCustomPacks = new Map<string, IconPack>();
let currentIconStyle: IconStyleID = "medieval";
let iconRegistryRevision = 0;

/** Monotonic counter incremented whenever the active style or custom pack list changes. */
export function getIconRegistryRevision(): number {
  return iconRegistryRevision;
}

/** Notifies listeners whenever the active icon style or custom pack registry changes. */
export function onIconStyleChange(listener: () => void, signal?: AbortSignal): () => void {
  const handler = (): void => listener();
  iconStyleChangeTarget.addEventListener("change", handler, signal ? { signal } : undefined);
  return () => iconStyleChangeTarget.removeEventListener("change", handler);
}

/** Replaces the active set of campaign-defined custom icon packs. */
export function setCustomIconPacks(packs: readonly CustomIconPack[]): void {
  customPacksList = Object.freeze([...packs]);
  resolvedCustomPacks.clear();
  for (const custom of packs) {
    const base = builtInPacks[custom.extends] ?? medievalIconPack;
    const markers =
      base.markers !== undefined || custom.markers !== undefined
        ? Object.freeze({ ...base.markers, ...custom.markers })
        : undefined;
    resolvedCustomPacks.set(
      custom.id,
      Object.freeze({
        id: custom.id,
        sheets: custom.sheets,
        icons: Object.freeze({ ...base.icons, ...custom.icons }),
        art: Object.freeze({ ...base.art, ...custom.art }),
        ...(markers ? { markers } : {}),
      }),
    );
  }
  if (!isIconStyleID(currentIconStyle)) currentIconStyle = "medieval";
  iconRegistryRevision++;
  iconStyleChangeTarget.dispatchEvent(new Event("change"));
}

export function getCustomIconPacks(): readonly CustomIconPack[] {
  return customPacksList;
}

export function isIconStyleID(value: unknown): value is IconStyleID {
  return (
    typeof value === "string" &&
    (Object.hasOwn(builtInPacks, value) || resolvedCustomPacks.has(value))
  );
}

export function getActiveIconStyle(): IconStyleID {
  return currentIconStyle;
}

export function setActiveIconStyle(style: IconStyleID): void {
  if (!isIconStyleID(style) || style === currentIconStyle) return;
  currentIconStyle = style;
  iconRegistryRevision++;
  iconStyleChangeTarget.dispatchEvent(new Event("change"));
}

export function iconPack(style: IconStyleID = currentIconStyle): IconPack {
  if (Object.hasOwn(builtInPacks, style)) return builtInPacks[style as BuiltInIconStyleID];
  return resolvedCustomPacks.get(style) ?? medievalIconPack;
}

export function isUiIconName(value: unknown): value is UiIconName {
  return typeof value === "string" && Object.hasOwn(medievalIconPack.icons, value);
}

const STORED_ICON_PREFIX = "icon:";
const LEGACY_DEFAULT_ICON_MAP: Readonly<Record<string, UiIconName>> = Object.freeze({
  "🛡": "party",
  "🛡️": "party",
  "⚑": "flag",
  "✝": "cross",
  "✝️": "cross",
  "🐾": "companions",
  "📍": "locations",
});

/** Encodes a semantic icon name for persistence in badge/icon text fields. */
export function storedIconToken(name: UiIconName): string {
  return `${STORED_ICON_PREFIX}${name}`;
}

/**
 * Resolves a stored badge/icon value (`icon:<name>` or a built-in default glyph)
 * to a styled UI icon name, leaving user-authored text and custom emojis untouched.
 */
export function storedIconName(value: string | undefined): UiIconName | undefined {
  if (!value) return undefined;
  const trimmed = value.trim();
  if (trimmed.startsWith(STORED_ICON_PREFIX)) {
    const candidate = trimmed.slice(STORED_ICON_PREFIX.length);
    return isUiIconName(candidate) ? candidate : undefined;
  }
  return LEGACY_DEFAULT_ICON_MAP[trimmed];
}

/** Returns plain text for native `<option>` labels without exposing raw `icon:` tokens. */
export function storedIconPlainText(value: string | undefined): string {
  if (!value) return "";
  const trimmed = value.trim();
  if (
    trimmed.startsWith(STORED_ICON_PREFIX) &&
    isUiIconName(trimmed.slice(STORED_ICON_PREFIX.length))
  ) {
    return "";
  }
  return trimmed;
}

/** Renders a stored icon token or default glyph via the active pack, or literal text otherwise. */
export function renderStoredIcon(
  value: string | undefined,
  options: UiIconOptions & { readonly fallback?: UiIconName } = {},
): TemplateResult | string | typeof nothing {
  const resolved = storedIconName(value);
  if (resolved) return uiIcon(resolved, options);
  const trimmed = value?.trim() ?? "";
  if (trimmed) return trimmed;
  if (options.fallback) return uiIcon(options.fallback, options);
  return nothing;
}

export type ResolvedMarkerIcon =
  | { readonly kind: "image"; readonly src: string }
  | {
      readonly kind: "sprite";
      readonly sheet: SpriteSheetDefinition;
      readonly sprite: SpriteIconDefinition;
    };

/** Encodes a validated VectorIconDefinition into a self-contained SVG data URI. */
export function vectorIconDataUrl(definition: VectorIconDefinition, color = "#ffffff"): string {
  const viewBox = definition.viewBox ?? "0 0 24 24";
  const body = definition.paths
    .map((node) => {
      const fill = node.kind !== "line" && node.fill === "currentColor" ? color : "none";
      const opacity = node.opacity ? ` opacity='${node.opacity}'` : "";
      switch (node.kind) {
        case "path":
          return `<path d='${node.d}' fill='${fill}'${opacity}/>`;
        case "circle":
          return `<circle cx='${node.cx}' cy='${node.cy}' r='${node.r}' fill='${fill}'${opacity}/>`;
        case "line":
          return `<line x1='${node.x1}' y1='${node.y1}' x2='${node.x2}' y2='${node.y2}'${opacity}/>`;
        case "rect":
          return `<rect x='${node.x}' y='${node.y}' width='${node.width}' height='${node.height}'${node.rx !== undefined ? ` rx='${node.rx}'` : ""} fill='${fill}'${opacity}/>`;
        case "polygon":
          return `<polygon points='${node.points}' fill='${fill}'${opacity}/>`;
      }
    })
    .join("");
  const markup = `<svg xmlns='http://www.w3.org/2000/svg' viewBox='${viewBox}' fill='none' stroke='${color}' stroke-width='1.75' stroke-linecap='round' stroke-linejoin='round'>${body}</svg>`;
  return `data:image/svg+xml,${encodeURIComponent(markup)}`;
}

/** Returns a built-in or custom pack's override for a bundled map marker ID, if any. */
export function uiMarker(
  markerId: string,
  style: IconStyleID = currentIconStyle,
): ResolvedMarkerIcon | undefined {
  const pack = iconPack(style);
  const definition: MarkerDefinition | undefined = pack.markers?.[markerId];
  if (!definition) return undefined;
  if (typeof definition === "string") return { kind: "image", src: definition };
  if (definition.kind === "sprite") {
    const sheet = pack.sheets?.[definition.sheet];
    if (!sheet) return undefined;
    return { kind: "sprite", sheet, sprite: definition };
  }
  return { kind: "image", src: vectorIconDataUrl(definition, "#ffffff") };
}

export interface UiIconOptions {
  readonly className?: string;
  readonly style?: IconStyleID;
  readonly label?: string;
}

export interface UiArtOptions {
  readonly className?: string;
  readonly style?: IconStyleID;
  readonly label?: string;
}

export function spriteStyleVars(
  sheet: SpriteSheetDefinition,
  sprite: SpriteIconDefinition,
): string {
  const x = sheet.columns <= 1 ? 0 : (sprite.col / (sheet.columns - 1)) * 100;
  const y = sheet.rows <= 1 ? 0 : (sprite.row / (sheet.rows - 1)) * 100;
  return `--ui-sprite-src: url("${sheet.src}"); --ui-sprite-size: ${sheet.columns * 100}% ${sheet.rows * 100}%; --ui-sprite-pos: ${x}% ${y}%`;
}

function renderSvgNode(node: VectorPath): SVGTemplateResult {
  switch (node.kind) {
    case "path":
      return svg`<path d=${node.d} fill=${node.fill ?? nothing} opacity=${node.opacity ?? nothing} />`;
    case "circle":
      return svg`<circle cx=${node.cx} cy=${node.cy} r=${node.r} fill=${node.fill ?? nothing} opacity=${node.opacity ?? nothing} />`;
    case "line":
      return svg`<line x1=${node.x1} y1=${node.y1} x2=${node.x2} y2=${node.y2} opacity=${node.opacity ?? nothing} />`;
    case "rect":
      return svg`<rect x=${node.x} y=${node.y} width=${node.width} height=${node.height} rx=${node.rx ?? nothing} fill=${node.fill ?? nothing} opacity=${node.opacity ?? nothing} />`;
    case "polygon":
      return svg`<polygon points=${node.points} fill=${node.fill ?? nothing} opacity=${node.opacity ?? nothing} />`;
  }
}

function renderVectorTemplate(
  name: UiIconName,
  definition: VectorIconDefinition,
  options: UiIconOptions,
): TemplateResult {
  const classes = options.className ? `ui-icon ${options.className}` : "ui-icon";
  const label = options.label;
  return html`<svg
    class=${classes}
    data-ui-icon=${name}
    viewBox=${definition.viewBox ?? "0 0 24 24"}
    role=${label === undefined ? nothing : "img"}
    aria-label=${label ?? nothing}
    aria-hidden=${label === undefined ? "true" : nothing}
    focusable="false"
  >${definition.paths.map(renderSvgNode)}</svg>`;
}

/** Renders a styled vector, raster, or sprite-sheet icon from the active icon pack. */
export function uiIcon(name: UiIconName, options: UiIconOptions = {}): TemplateResult {
  const pack = iconPack(options.style);
  const definition: IconDefinition = pack.icons[name];
  const label = options.label;
  if (definition.kind === "image") {
    const classes = `ui-icon ui-icon-raster${definition.pixelated ? " is-pixelated" : ""}${options.className ? ` ${options.className}` : ""}`;
    return html`<span
      class=${classes}
      data-ui-icon=${name}
      style=${`--ui-icon-src: url("${definition.src}")`}
      role=${label === undefined ? nothing : "img"}
      aria-label=${label ?? nothing}
      aria-hidden=${label === undefined ? "true" : nothing}
    ></span>`;
  }
  if (definition.kind === "sprite") {
    const sheet = pack.sheets?.[definition.sheet];
    if (sheet) {
      const classes = `ui-icon ui-icon-sprite${sheet.pixelated ? " is-pixelated" : ""}${options.className ? ` ${options.className}` : ""}`;
      return html`<span
        class=${classes}
        data-ui-icon=${name}
        style=${spriteStyleVars(sheet, definition)}
        role=${label === undefined ? nothing : "img"}
        aria-label=${label ?? nothing}
        aria-hidden=${label === undefined ? "true" : nothing}
      ></span>`;
    }
    return renderVectorTemplate(
      name,
      medievalIconPack.icons[name] as VectorIconDefinition,
      options,
    );
  }
  return renderVectorTemplate(name, definition, options);
}

/** Creates a DOM icon node for imperative callers (menus, Leaflet controls, ProseMirror). */
export function createUiIcon(
  doc: Document,
  name: UiIconName,
  options: UiIconOptions = {},
): Element {
  const pack = iconPack(options.style);
  const definition = pack.icons[name];
  if (definition.kind === "image") {
    const span = doc.createElement("span");
    span.className = `ui-icon ui-icon-raster${definition.pixelated ? " is-pixelated" : ""}${options.className ? ` ${options.className}` : ""}`;
    span.setAttribute("data-ui-icon", name);
    span.setAttribute("style", `--ui-icon-src: url("${definition.src}")`);
    applyAccessibility(span, options.label);
    return span;
  }
  if (definition.kind === "sprite") {
    const sheet = pack.sheets?.[definition.sheet];
    if (sheet) {
      const span = doc.createElement("span");
      span.className = `ui-icon ui-icon-sprite${sheet.pixelated ? " is-pixelated" : ""}${options.className ? ` ${options.className}` : ""}`;
      span.setAttribute("data-ui-icon", name);
      span.setAttribute("style", spriteStyleVars(sheet, definition));
      applyAccessibility(span, options.label);
      return span;
    }
  }
  const vectorDef =
    definition.kind === "sprite"
      ? (medievalIconPack.icons[name] as VectorIconDefinition)
      : definition;
  const root = doc.createElementNS(SVG_NS, "svg");
  root.setAttribute("class", options.className ? `ui-icon ${options.className}` : "ui-icon");
  root.setAttribute("data-ui-icon", name);
  root.setAttribute("viewBox", vectorDef.viewBox ?? "0 0 24 24");
  root.setAttribute("focusable", "false");
  applyAccessibility(root, options.label);
  for (const node of vectorDef.paths) {
    const element = doc.createElementNS(SVG_NS, node.kind);
    switch (node.kind) {
      case "path":
        element.setAttribute("d", node.d);
        if (node.fill) element.setAttribute("fill", node.fill);
        break;
      case "circle":
        element.setAttribute("cx", String(node.cx));
        element.setAttribute("cy", String(node.cy));
        element.setAttribute("r", String(node.r));
        if (node.fill) element.setAttribute("fill", node.fill);
        break;
      case "line":
        element.setAttribute("x1", String(node.x1));
        element.setAttribute("y1", String(node.y1));
        element.setAttribute("x2", String(node.x2));
        element.setAttribute("y2", String(node.y2));
        break;
      case "rect":
        element.setAttribute("x", String(node.x));
        element.setAttribute("y", String(node.y));
        element.setAttribute("width", String(node.width));
        element.setAttribute("height", String(node.height));
        if (node.rx !== undefined) element.setAttribute("rx", String(node.rx));
        if (node.fill) element.setAttribute("fill", node.fill);
        break;
      case "polygon":
        element.setAttribute("points", node.points);
        if (node.fill) element.setAttribute("fill", node.fill);
        break;
    }
    if (node.opacity) element.setAttribute("opacity", node.opacity);
    root.append(element);
  }
  return root;
}

/** Renders an illustrated medallion/emblem (or sprite-sheet slice) from the active icon pack. */
export function uiArt(slot: UiArtSlot, options: UiArtOptions = {}): TemplateResult {
  const pack = iconPack(options.style);
  const definition: ArtDefinition = pack.art[slot];
  const label = options.label;
  if (typeof definition !== "string") {
    if (definition.kind === "sprite") {
      const sheet = pack.sheets?.[definition.sheet];
      if (sheet) {
        const classes = `ui-art ui-art-sprite${sheet.pixelated ? " is-pixelated" : ""}${options.className ? ` ${options.className}` : ""}`;
        return html`<span
          class=${classes}
          data-ui-art=${slot}
          style=${spriteStyleVars(sheet, definition)}
          role=${label === undefined ? nothing : "img"}
          aria-label=${label ?? nothing}
          aria-hidden=${label === undefined ? "true" : nothing}
        ></span>`;
      }
    } else {
      const classes = `ui-art ui-art-vector${options.className ? ` ${options.className}` : ""}`;
      return html`<svg
        class=${classes}
        data-ui-art=${slot}
        viewBox=${definition.viewBox ?? "0 0 24 24"}
        role=${label === undefined ? nothing : "img"}
        aria-label=${label ?? nothing}
        aria-hidden=${label === undefined ? "true" : nothing}
        focusable="false"
      >${definition.paths.map(renderSvgNode)}</svg>`;
    }
  }
  const src = typeof definition === "string" ? definition : (medievalIconPack.art[slot] as string);
  const classes = options.className ? `ui-art ${options.className}` : "ui-art";
  return html`<span
    class=${classes}
    data-ui-art=${slot}
    style=${`--ui-art-src: url("${src}")`}
    role=${label === undefined ? nothing : "img"}
    aria-label=${label ?? nothing}
    aria-hidden=${label === undefined ? "true" : nothing}
  ></span>`;
}

function applyAccessibility(el: Element, label: string | undefined): void {
  if (label === undefined) {
    el.setAttribute("aria-hidden", "true");
  } else {
    el.setAttribute("role", "img");
    el.setAttribute("aria-label", label);
  }
}
