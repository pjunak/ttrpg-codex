import type { VectorIconDefinition, VectorPath } from "./types.js";

const MAX_SVG_BYTES = 64 * 1024;
const MAX_PRIMITIVES = 48;
const MAX_PATH_LENGTH = 4096;
const SAFE_PATH_RE = /^[0-9eE.,\s+\-MmLlHhVvCcSsQqTtAaZz]+$/u;
const SAFE_POINTS_RE = /^[0-9eE.,\s+-]+$/u;
const SAFE_VIEWBOX_RE = /^-?\d+(?:\.\d+)?\s+-?\d+(?:\.\d+)?\s+\d+(?:\.\d+)?\s+\d+(?:\.\d+)?$/u;

export class SvgImportError extends Error {
  override readonly name = "SvgImportError";
}

/**
 * Safely parses an uploaded SVG document into pure geometric `VectorPath` nodes.
 * Rejects scripts, foreignObjects, external references, and oversized input.
 */
export function parseSvgToVectorIcon(svgText: string): VectorIconDefinition {
  if (svgText.length === 0 || svgText.length > MAX_SVG_BYTES) {
    throw new SvgImportError("SVG file must be between 1 byte and 64 KiB.");
  }
  if (/<!DOCTYPE|<!ENTITY|<script|<foreignObject|javascript:|on[a-z]+\s*=/iu.test(svgText)) {
    throw new SvgImportError("SVG contains disallowed declarations or active content.");
  }
  if (typeof DOMParser === "undefined") {
    throw new SvgImportError("SVG parsing is unavailable in this environment.");
  }
  const doc = new DOMParser().parseFromString(svgText, "image/svg+xml");
  const root = doc.documentElement;
  if (!root || root.localName !== "svg" || doc.querySelector("parsererror")) {
    throw new SvgImportError("File is not a valid SVG document.");
  }
  if (root.querySelector("script, foreignObject, image, use, iframe, object, embed")) {
    throw new SvgImportError("SVG contains unsupported or unsafe elements.");
  }

  let viewBox = "0 0 24 24";
  const rawViewBox = root.getAttribute("viewBox")?.trim().replaceAll(/\s+/gu, " ");
  if (rawViewBox && SAFE_VIEWBOX_RE.test(rawViewBox)) {
    const parts = rawViewBox.split(" ").map(Number);
    if (parts.length === 4 && parts[2]! > 0 && parts[3]! > 0) viewBox = rawViewBox;
  }

  const paths: VectorPath[] = [];
  const elements = root.querySelectorAll("path, circle, line, rect, polygon, polyline");
  for (const el of elements) {
    if (paths.length >= MAX_PRIMITIVES) {
      throw new SvgImportError(`SVG has more than ${MAX_PRIMITIVES} shapes.`);
    }
    const opacity = readOpacity(el);
    const fill = readFill(el);
    switch (el.localName) {
      case "path": {
        const d = el.getAttribute("d")?.trim() ?? "";
        if (!d || d.length > MAX_PATH_LENGTH || !SAFE_PATH_RE.test(d)) continue;
        paths.push({
          kind: "path",
          d,
          ...(fill ? { fill } : {}),
          ...(opacity ? { opacity } : {}),
        });
        break;
      }
      case "circle": {
        const cx = readFinite(el, "cx", 0);
        const cy = readFinite(el, "cy", 0);
        const r = readFinite(el, "r", -1);
        if (r <= 0) continue;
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
        const x1 = readFinite(el, "x1", NaN);
        const y1 = readFinite(el, "y1", NaN);
        const x2 = readFinite(el, "x2", NaN);
        const y2 = readFinite(el, "y2", NaN);
        if (![x1, y1, x2, y2].every(Number.isFinite)) continue;
        paths.push({
          kind: "line",
          x1,
          y1,
          x2,
          y2,
          ...(opacity ? { opacity } : {}),
        });
        break;
      }
      case "rect": {
        const x = readFinite(el, "x", 0);
        const y = readFinite(el, "y", 0);
        const width = readFinite(el, "width", -1);
        const height = readFinite(el, "height", -1);
        const rx = readFinite(el, "rx", 0);
        if (width <= 0 || height <= 0) continue;
        paths.push({
          kind: "rect",
          x,
          y,
          width,
          height,
          ...(rx > 0 ? { rx } : {}),
          ...(fill ? { fill } : {}),
          ...(opacity ? { opacity } : {}),
        });
        break;
      }
      case "polygon": {
        const points = el.getAttribute("points")?.trim() ?? "";
        if (!points || points.length > MAX_PATH_LENGTH || !SAFE_POINTS_RE.test(points)) continue;
        paths.push({
          kind: "polygon",
          points,
          ...(fill ? { fill } : {}),
          ...(opacity ? { opacity } : {}),
        });
        break;
      }
      case "polyline": {
        const points = el.getAttribute("points")?.trim() ?? "";
        if (!points || points.length > MAX_PATH_LENGTH || !SAFE_POINTS_RE.test(points)) continue;
        const coords = points.split(/[\s,]+/u).filter(Boolean);
        if (coords.length < 4 || coords.length % 2 !== 0) continue;
        const segments = [`M${coords[0]} ${coords[1]}`];
        for (let i = 2; i < coords.length; i += 2) {
          segments.push(`L${coords[i]} ${coords[i + 1]}`);
        }
        paths.push({
          kind: "path",
          d: segments.join(" "),
          ...(fill ? { fill } : {}),
          ...(opacity ? { opacity } : {}),
        });
        break;
      }
    }
  }

  if (paths.length === 0) {
    throw new SvgImportError("SVG did not contain any supported vector shapes.");
  }
  return Object.freeze({
    kind: "vector",
    ...(viewBox === "0 0 24 24" ? {} : { viewBox }),
    paths: Object.freeze(paths),
  });
}

function readFinite(el: Element, attr: string, fallback: number): number {
  const raw = el.getAttribute(attr);
  if (raw === null || raw.trim() === "") return fallback;
  const parsed = Number(raw);
  return Number.isFinite(parsed) ? parsed : fallback;
}

function readFill(el: Element): "currentColor" | "none" | undefined {
  const raw = el.getAttribute("fill")?.trim().toLowerCase();
  if (!raw) return undefined;
  if (raw === "none" || raw === "transparent") return "none";
  return "currentColor";
}

function readOpacity(el: Element): string | undefined {
  const raw = el.getAttribute("opacity") ?? el.getAttribute("fill-opacity");
  if (!raw) return undefined;
  const parsed = Number(raw);
  if (!Number.isFinite(parsed) || parsed < 0 || parsed > 1) return undefined;
  return String(Math.round(parsed * 100) / 100);
}
