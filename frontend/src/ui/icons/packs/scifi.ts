import emptyArchiveUrl from "./scifi/art/empty-archive.webp";
import emptyGraphUrl from "./scifi/art/empty-graph.webp";
import fallbackCharacterUrl from "./scifi/art/fallback-character.webp";
import fallbackCompanionUrl from "./scifi/art/fallback-companion.webp";
import fallbackPartyUrl from "./scifi/art/fallback-party.webp";
import loadingSealUrl from "./scifi/art/loading-seal.webp";
import type { IconPack, VectorIconDefinition, VectorPath } from "../types.js";

const p = (
  d: string,
  extra?: { readonly fill?: "currentColor" | "none"; readonly opacity?: string },
): VectorPath => ({ kind: "path", d, ...extra });

const c = (
  cx: number,
  cy: number,
  r: number,
  extra?: { readonly fill?: "currentColor" | "none"; readonly opacity?: string },
): VectorPath => ({ kind: "circle", cx, cy, r, ...extra });

const l = (x1: number, y1: number, x2: number, y2: number, opacity?: string): VectorPath =>
  opacity === undefined
    ? { kind: "line", x1, y1, x2, y2 }
    : { kind: "line", x1, y1, x2, y2, opacity };

const r = (
  x: number,
  y: number,
  width: number,
  height: number,
  rx?: number,
  extra?: { readonly fill?: "currentColor" | "none"; readonly opacity?: string },
): VectorPath => ({
  kind: "rect",
  x,
  y,
  width,
  height,
  ...(rx !== undefined ? { rx } : {}),
  ...extra,
});

const poly = (
  points: string,
  extra?: { readonly fill?: "currentColor" | "none"; readonly opacity?: string },
): VectorPath => ({ kind: "polygon", points, ...extra });

const icon = (...paths: readonly VectorPath[]): VectorIconDefinition =>
  Object.freeze({ kind: "vector", paths: Object.freeze(paths) });

/**
 * Sci-Fi Frontier icon pack.
 * Chamfered orbital telemetry geometry, hexagonal shields, and starship HUD motifs.
 */
export const scifiIconPack: IconPack = Object.freeze({
  id: "scifi",
  icons: Object.freeze({
    // Navigation & collections
    overview: icon(
      // Starship delta / command bridge
      p("M12 3 19 19l-7-3.5L5 19l7-16Z"),
      l(12, 8.5, 12, 15.5, "0.55"),
    ),
    party: icon(
      // Hexagonal energy shield with delta core
      p("M12 2.8 19.5 7v10L12 21.2 4.5 17V7L12 2.8Z"),
      p("M12 7.5 15.6 15.5 12 13.8 8.4 15.5 12 7.5Z", { fill: "currentColor", opacity: "0.28" }),
    ),
    characters: icon(
      // Space-suit helmet visor bust
      p("M7.5 9.2a4.5 4.5 0 0 1 9 0v1.6a4.5 4.5 0 0 1-9 0V9.2Z"),
      p("M8.8 9.4h6.4a1.4 1.4 0 0 1 0 2.8H8.8a1.4 1.4 0 0 1 0-2.8Z", {
        fill: "currentColor",
        opacity: "0.25",
      }),
      p("M4.8 19.8 7 16h10l2.2 3.8"),
    ),
    locations: icon(
      // Faceted beacon pin
      p("M12 21 6.5 13.5V8L9.5 4h5l3 4v5.5L12 21Z"),
      poly("12 7 14 9.5 12 12 10 9.5", { fill: "currentColor", opacity: "0.4" }),
    ),
    events: icon(
      // Quantum chronometer / cycle ring
      p("M12 4a8 8 0 1 1-7.2 4.5"),
      p("M4.5 4.8v4h4"),
      p("M12 8.2V12l3 2"),
    ),
    mysteries: icon(
      // Anomaly scanner hex with question core
      p("M12 3 19.2 7.2v9.6L12 21l-7.2-4.2V7.2L12 3Z"),
      p("M10 9.6a2.1 2.1 0 0 1 4 .8c0 1.5-2 1.8-2 3.1"),
      c(12, 16.4, 0.8, { fill: "currentColor" }),
    ),
    factions: icon(
      // Syndicate split-chevron insignia
      p("M12 3.2 20 8.5v7L12 20.8 4 15.5v-7l8-5.3Z"),
      p("M8 10.2 12 7.8l4 2.4v3.6L12 16.2 8 13.8v-3.6Z", { fill: "currentColor", opacity: "0.22" }),
    ),
    pantheon: icon(
      // Pulsar / twin-orbit nebula star
      c(12, 12, 2.2, { fill: "currentColor" }),
      p("M4.5 12c0-2.8 3.4-5 7.5-5s7.5 2.2 7.5 5-3.4 5-7.5 5-7.5-2.2-7.5-5Z"),
      p("M12 4.5c2.8 0 5 3.4 5 7.5s-2.2 7.5-5 7.5-5-3.4-5-7.5 2.2-7.5 5-7.5Z", { opacity: "0.6" }),
    ),
    artifacts: icon(
      // Isometric data-holocron / energy cube
      p("M12 3.2 19.5 7.5v9L12 20.8 4.5 16.5v-9L12 3.2Z"),
      l(12, 12, 12, 20.8),
      l(12, 12, 19.5, 7.5),
      l(12, 12, 4.5, 7.5),
      c(12, 12, 1.5, { fill: "currentColor", opacity: "0.4" }),
    ),
    history: icon(
      // Holo-datapad log
      p("M6 3.5h9.5l3 3V20.5H6V3.5Z"),
      p("M15.5 3.5v3h3"),
      l(9, 10, 15.5, 10, "0.65"),
      l(9, 13.2, 15.5, 13.2, "0.65"),
      l(9, 16.4, 13, 16.4, "0.65"),
    ),
    companions: icon(
      // Autonomous scout drone
      c(12, 12, 4.2),
      c(12, 12, 1.4, { fill: "currentColor" }),
      p("M4 8.5 8 10.5M20 8.5 16 10.5M4 15.5 8 13.5M20 15.5 16 13.5"),
    ),
    "world-map": icon(
      // Folded sector chart with a waypoint
      p("M3.5 6.5 9 4l6 2.5L20.5 4v13.5L15 20l-6-2.5L3.5 20V6.5Z"),
      l(9, 4, 9, 8, "0.5"),
      l(9, 15, 9, 17.5, "0.5"),
      l(15, 6.5, 15, 8.5, "0.5"),
      l(15, 15.5, 15, 20, "0.5"),
      poly("12 8.5 14.5 11.8 12 15 9.5 11.8"),
    ),
    graph: icon(
      // Neural circuit constellation mesh
      c(12, 5.5, 2),
      c(5.5, 12, 2),
      c(18.5, 12, 2),
      c(12, 18.5, 2),
      l(10.5, 7, 7, 10.5),
      l(13.5, 7, 17, 10.5),
      l(7, 13.5, 10.5, 17),
      l(17, 13.5, 13.5, 17),
      l(7.5, 12, 16.5, 12, "0.45"),
    ),
    addons: icon(
      // Core microchip module
      p("M7.5 7.5h9v9h-9Z"),
      p("M10 10h4v4h-4Z", { fill: "currentColor", opacity: "0.28" }),
      l(9.5, 4, 9.5, 7.5),
      l(14.5, 4, 14.5, 7.5),
      l(9.5, 16.5, 9.5, 20),
      l(14.5, 16.5, 14.5, 20),
      l(4, 9.5, 7.5, 9.5),
      l(4, 14.5, 7.5, 14.5),
      l(16.5, 9.5, 20, 9.5),
      l(16.5, 14.5, 20, 14.5),
    ),

    // Shell & settings categories
    search: icon(
      // Optic scanner reticle
      p("M4 8.5V5.5A1.5 1.5 0 0 1 5.5 4h3"),
      p("M15.5 4h3A1.5 1.5 0 0 1 20 5.5v3"),
      p("M20 15.5v3a1.5 1.5 0 0 1-1.5 1.5h-3"),
      p("M8.5 20h-3A1.5 1.5 0 0 1 4 18.5v-3"),
      c(12, 12, 3.6),
      l(14.6, 14.6, 17.2, 17.2),
    ),
    dm: icon(
      // Command deck overseer crest
      p("M12 3 20 7.5v9L12 21 4 16.5v-9L12 3Z"),
      p("M8.5 13.5 12 8.2l3.5 5.3H8.5Z"),
      l(9.5, 16, 14.5, 16, "0.6"),
    ),
    settings: icon(
      // Hex-nut technical cog
      p("M12 3.2 19.6 7.6v8.8L12 20.8 4.4 16.4V7.6L12 3.2Z"),
      c(12, 12, 3.2),
      l(12, 3.2, 12, 6, "0.45"),
      l(12, 18, 12, 20.8, "0.45"),
    ),
    appearance: icon(
      // Spectral prism / phase ring
      c(12, 12, 8.2),
      p("M12 4.5 18.5 16H5.5L12 4.5Z", { fill: "currentColor", opacity: "0.22" }),
    ),
    branding: icon(
      // Orbital emblem insignia
      p("M12 3 19.5 12 12 21 4.5 12 12 3Z"),
      c(12, 12, 2.8),
      l(3, 12, 6.5, 12, "0.55"),
      l(17.5, 12, 21, 12, "0.55"),
    ),
    sidebar: icon(
      // HUD dock layout
      p("M4 5.5 5.5 4h13L20 5.5v13L18.5 20h-13L4 18.5v-13Z"),
      l(9.5, 4, 9.5, 20),
      l(6, 9, 7.6, 9),
      l(6, 12.5, 7.6, 12.5),
      l(6, 16, 7.6, 16),
    ),
    sessions: icon(
      // Command console display
      p("M4 5.5h16l1 1v10l-1 1H4l-1-1v-10l1-1Z"),
      l(8, 20.5, 16, 20.5),
      l(12, 17.5, 12, 20.5),
      p("M7 10.5 9.5 12 7 13.5"),
      l(11.5, 13.5, 16, 13.5, "0.65"),
    ),
    recovery: icon(
      // Quantum backup core / drive array
      p("M5 5h14l1 1v4l-1 1H5l-1-1V6l1-1Z"),
      p("M5 13h14l1 1v4l-1 1H5l-1-1v-4l1-1Z"),
      c(8, 8, 0.9, { fill: "currentColor" }),
      c(8, 16, 0.9, { fill: "currentColor" }),
      l(12, 8, 16.5, 8, "0.6"),
      l(12, 16, 16.5, 16, "0.6"),
    ),
    language: icon(
      // Universal translator waveform & hex glyph
      poly("12 3.5 19.5 7.8 19.5 16.2 12 20.5 4.5 16.2 4.5 7.8"),
      l(8, 12, 8, 12),
      l(10.5, 9, 10.5, 15),
      l(13.5, 7.5, 13.5, 16.5),
      l(16, 10.5, 16, 13.5),
    ),
    menu: icon(l(4, 6.5, 20, 6.5), l(6.5, 12, 17.5, 12), l(4, 17.5, 20, 17.5)),
    eye: icon(
      // Cybernetic optic sensor
      p("M3 12 7.5 6.8h9L21 12l-4.5 5.2h-9L3 12Z"),
      c(12, 12, 2.8),
      c(12, 12, 0.9, { fill: "currentColor" }),
    ),

    // Actions, metadata & status
    edit: icon(
      // Laser stylus pen
      p("M16.5 3.8 20.2 7.5 9.2 18.5 4.2 19.8 5.5 14.8 16.5 3.8Z"),
      l(14, 6.3, 17.7, 10, "0.6"),
    ),
    delete: icon(
      l(4.5, 6.5, 19.5, 6.5),
      p("M9 6.5 10 4h4l1 2.5"),
      p("M6.5 6.5 7.8 20h8.4l1.3-13.5"),
      l(10, 10.5, 14, 16, "0.65"),
      l(14, 10.5, 10, 16, "0.65"),
    ),
    add: icon(l(12, 4.5, 12, 19.5), l(4.5, 12, 19.5, 12)),
    minus: icon(l(5, 12, 19, 12)),
    close: icon(l(6, 6, 18, 18), l(18, 6, 6, 18)),
    check: icon(p("M4.8 12.5 9.6 17.3 19.2 6.8")),
    link: icon(
      p("M10 14 14 10"),
      p("M11.2 7.2 13.8 4.6 19.4 10.2 16.8 12.8"),
      p("M12.8 16.8 10.2 19.4 4.6 13.8 7.2 11.2"),
    ),
    download: icon(
      l(12, 4, 12, 15),
      p("M7.5 10.8 12 15.3l4.5-4.5"),
      p("M4.5 16.5 6 19.5h12l1.5-3"),
    ),
    upload: icon(l(12, 15.5, 12, 4.5), p("M7.5 9 12 4.5 16.5 9"), p("M4.5 16.5 6 19.5h12l1.5-3")),
    move: icon(
      l(12, 3.5, 12, 20.5),
      l(3.5, 12, 20.5, 12),
      p("M9.5 6 12 3.5 14.5 6"),
      p("M9.5 18 12 20.5 14.5 18"),
      p("M6 9.5 3.5 12 6 14.5"),
      p("M18 9.5 20.5 12 18 14.5"),
    ),
    target: icon(
      // Orbital lock-on brackets
      p("M4.5 8.5V5.5h3M16.5 5.5h3v3M19.5 15.5v3h-3M7.5 18.5h-3v-3"),
      c(12, 12, 3.2),
      c(12, 12, 0.9, { fill: "currentColor" }),
    ),
    globe: icon(
      c(12, 12, 8.2),
      l(3.8, 12, 20.2, 12),
      p("M12 3.8v16.4", { opacity: "0.55" }),
      c(12, 12, 4.4, { opacity: "0.55" }),
    ),
    clock: icon(p("M12 3.5 19.4 7.8v8.4L12 20.5 4.6 16.2V7.8L12 3.5Z"), p("M12 7.8V12l3.2 2")),
    candle: icon(
      // Signal beacon tower for Last Session
      l(12, 8.5, 12, 20),
      l(8.5, 20, 15.5, 20),
      c(12, 7.2, 1.8, { fill: "currentColor" }),
      p("M7.5 4.5a6.2 6.2 0 0 0 0 6.5M16.5 4.5a6.2 6.2 0 0 1 0 6.5", { opacity: "0.65" }),
    ),
    crown: icon(
      // Fleet rank pips / star bar
      p("M4 16.5 12 6l8 10.5H4Z"),
      l(7.5, 19.5, 16.5, 19.5),
    ),
    heart: icon(
      // Chamfered geometric bio-heart
      p("M12 19.5 4.5 11.8V7.6L7.6 5h2.8L12 6.8 13.6 5h2.8l3.1 2.6v4.2L12 19.5Z"),
    ),
    flag: icon(l(6, 3.5, 6, 20.5), p("M6 5h12l-2.8 4L18 13H6")),
    skull: icon(
      p("M7 6.5 9.5 4h5L17 6.5v6.5l-2 2.2V19H9v-3.8L7 13V6.5Z"),
      l(9.2, 9.5, 10.8, 9.5),
      l(13.2, 9.5, 14.8, 9.5),
    ),
    sparkle: icon(p("M12 3 13.8 10.2 21 12l-7.2 1.8L12 21l-1.8-7.2L3 12l7.2-1.8L12 3Z")),
    warning: icon(
      p("M12 3.8 20.5 19H3.5L12 3.8Z"),
      l(12, 9.5, 12, 13.8),
      c(12, 16.5, 0.7, { fill: "currentColor" }),
    ),
    "split-pane": icon(p("M4.5 5h15l1 1v12l-1 1h-15l-1-1V6l1-1Z"), l(12, 5, 12, 19)),
    "chevron-down": icon(p("M6.5 9.2 12 14.8l5.5-5.6")),
    "chevron-right": icon(p("M9.2 6.5 14.8 12l-5.6 5.5")),
    "arrow-left": icon(l(19.5, 12, 5, 12), p("M10.5 6.5 5 12l5.5 5.5")),
    "arrow-right": icon(l(4.5, 12, 19, 12), p("M13.5 6.5 19 12l-5.5 5.5")),
    "arrow-up": icon(l(12, 19.5, 12, 5), p("M6.5 10.5 12 5l5.5 5.5")),
    "arrow-down": icon(l(12, 4.5, 12, 19), p("M6.5 13.5 12 19l5.5-5.5")),
    highlight: icon(p("M15.2 4.5 19.5 8.8 10.8 17.5H6.5v-4.3l8.7-8.7Z"), l(4.5, 20, 19.5, 20)),
    "list-menu": icon(
      l(4.5, 7, 6.5, 7),
      l(4.5, 12, 6.5, 12),
      l(4.5, 17, 6.5, 17),
      l(9.5, 7, 19.5, 7),
      l(9.5, 12, 19.5, 12),
      l(9.5, 17, 19.5, 17),
    ),
    more: icon(
      poly("6 10.2 7.8 12 6 13.8 4.2 12", { fill: "currentColor" }),
      poly("12 10.2 13.8 12 12 13.8 10.2 12", { fill: "currentColor" }),
      poly("18 10.2 19.8 12 18 13.8 16.2 12", { fill: "currentColor" }),
    ),
    refresh: icon(
      p("M5 9.5 8.5 5h7L19 9.5"),
      p("M19 14.5 15.5 19h-7L5 14.5"),
      p("M16.5 9.5H19V7M7.5 14.5H5V17"),
    ),
    undo: icon(p("M5 9.5h10l3.5 3.5v3L15 19.5H9.5"), p("M8.8 5.8 5 9.5l3.8 3.7")),
    redo: icon(p("M19 9.5H9L5.5 13v3L9 19.5h5.5"), p("M15.2 5.8 19 9.5l-3.8 3.7")),
    external: icon(
      p("M14 4.5h5.5V10"),
      l(10.5, 13.5, 19.5, 4.5),
      p("M18.5 13.5v4l-1.5 1.5h-11L4.5 17.5v-11L6 5h4.5"),
    ),
    expand: icon(p("M14.5 4.5h5v5M9.5 4.5h-5v5M19.5 14.5v5h-5M4.5 14.5v5h5")),
    info: icon(
      poly("12 3.2 19.5 7.5 19.5 16.5 12 20.8 4.5 16.5 4.5 7.5"),
      l(12, 11, 12, 16.5),
      c(12, 7.8, 0.85, { fill: "currentColor" }),
    ),
    copy: icon(
      p("M9 8.5h9l1.5 1.5v8.5L18 20H9l-1.5-1.5V10L9 8.5Z"),
      p("M15.5 8.5V5.5L14 4H6L4.5 5.5v9L6 16h1.5"),
    ),
    grip: icon(
      l(8, 6.5, 10, 6.5),
      l(14, 6.5, 16, 6.5),
      l(8, 12, 10, 12),
      l(14, 12, 16, 12),
      l(8, 17.5, 10, 17.5),
      l(14, 17.5, 16, 17.5),
    ),
    swap: icon(
      l(5, 8.5, 19, 8.5),
      p("M15.5 5 19 8.5 15.5 12"),
      l(19, 15.5, 5, 15.5),
      p("M8.5 12 5 15.5 8.5 19"),
    ),
    filter: icon(p("M4 5.5h16l-5.8 6.5v6.5L9.8 17v-5L4 5.5Z")),
    send: icon(poly("4 5 20.5 12 4 19 8 12"), l(8, 12, 15.5, 12)),
    backspace: icon(
      p("M9 6h9.5L20 7.5v9L18.5 18H9l-5-6 5-6Z"),
      l(12, 9.8, 16.2, 14.2),
      l(16.2, 9.8, 12, 14.2),
    ),
    route: icon(
      poly("6.5 4.2 8.8 6.5 6.5 8.8 4.2 6.5"),
      poly("17.5 15.2 19.8 17.5 17.5 19.8 15.2 17.5"),
      p("M8.8 6.5H14l2 2v4l-8 2v3h7.2"),
    ),
    "cloud-done": icon(
      p("M5 17.5 3.5 15v-4L6 8.5h2.5L10.5 6h4.5l2.5 2.5H19l1.5 2.5v4L19 17.5H5Z"),
      p("M9.5 13 11.4 14.9 15 11.2"),
    ),
    "cloud-sync": icon(
      p("M5 17.5 3.5 15v-4L6 8.5h2.5L10.5 6h4.5l2.5 2.5H19l1.5 2.5v4L19 17.5H5Z"),
      p("M10 15.6v-4.4M8.3 12.8 10 11.1l1.7 1.7"),
      p("M14 11.2v4.4M12.3 14 14 15.7l1.7-1.7"),
    ),
    "cloud-off": icon(
      p("M8.5 8.5 10.5 6h4.5l2.5 2.5H19l1.5 2.5v4L19 17.5M5 10 3.5 11.5v4L5 17.5h9.5"),
      l(4, 4, 20, 20),
    ),

    // TTRPG rules, compendium & character sheet (Sci-Fi Frontier)
    class: icon(
      // Crew specialist hex insignia
      poly("12 3 19.5 7.5 19.5 16.5 12 21 4.5 16.5 4.5 7.5"),
      p("M8.5 15.5 12 8.5l3.5 7"),
      l(9.8, 13.5, 14.2, 13.5),
    ),
    subclass: icon(
      // Orbital specialization sub-node
      poly("12 3.5 19.5 12 12 20.5 4.5 12"),
      poly("12 8 15.5 12 12 16 8.5 12", { fill: "currentColor", opacity: "0.28" }),
      l(3, 12, 4.5, 12),
      l(19.5, 12, 21, 12),
    ),
    feature: icon(
      // Augment module core
      p("M7 4.5h10l2.5 2.5v10L17 19.5H7L4.5 17V7L7 4.5Z"),
      poly("12 8 16 12 12 16 8 12"),
    ),
    species: icon(
      // Genomic bio-helix telemetry
      p("M7.5 4 16.5 10v4L7.5 20"),
      p("M16.5 4 7.5 10v4l9 6"),
      l(9, 6.5, 15, 6.5, "0.55"),
      l(9, 17.5, 15, 17.5, "0.55"),
    ),
    background: icon(
      // Origin memory chip / log slate
      p("M6 4h9.5L19 7.5V20H6V4Z"),
      p("M15.5 4v3.5H19"),
      c(9.5, 11, 1.2, { fill: "currentColor" }),
      l(12.5, 11, 16, 11),
      l(8.5, 15, 16, 15, "0.65"),
    ),
    feat: icon(
      // Cybernetic mastery star-hex
      poly("12 3 18.5 6.8 18.5 14.2 12 18 5.5 14.2 5.5 6.8"),
      poly(
        "12 7 13.4 9.8 16.5 10.2 14.2 12.2 14.8 15.2 12 13.7 9.2 15.2 9.8 12.2 7.5 10.2 10.6 9.8",
      ),
      l(9, 20.5, 15, 20.5),
    ),
    spell: icon(
      // Psionic / quantum nova burst
      poly("12 2.8 14 10 21.2 12 14 14 12 21.2 10 14 2.8 12 10 10"),
      c(12, 12, 4.5, { opacity: "0.5" }),
    ),
    armor: icon(
      // Angular exo-suit breastplate with a reactor core
      p("M8.5 4.5 12 6l3.5-1.5 4 2-1.5 4.5.5 4.5-1.5 4.5h-10L5.5 15.5 6 11 4.5 6.5l4-2Z"),
      poly("12 9 14 11 12 13 10 11", { fill: "currentColor", opacity: "0.35" }),
      l(7.5, 16, 16.5, 16, "0.55"),
    ),
    weapon: icon(
      // Plasma blaster
      p("M4 8.5 6 6.5h10l1.5 1.5h3v3h-3L16 12.5h-4.5l-1.5 6.5H6l1.5-6.5H6l-2-2v-2Z"),
      r(8, 8.5, 5, 1.8, undefined, { fill: "currentColor", opacity: "0.28" }),
    ),
    gear: icon(
      // Chamfered field hardcase pack
      p("M7.5 7.5h9l2 2v8.5l-2 2h-9l-2-2V9.5l2-2Z"),
      p("M9.5 7.5V5L11 4h2l1.5 1v2.5"),
      l(5.5, 12.5, 18.5, 12.5),
      r(10.5, 11, 3, 3),
    ),
    tool: icon(
      // Multi-beam calibrator omni-tool
      p("M8 4.5h8l2.5 3-2.5 3H8l-2.5-3 2.5-3Z"),
      l(12, 10.5, 12, 20),
      l(9, 15.5, 15, 15.5),
      l(9.5, 20, 14.5, 20),
    ),
    pack: icon(
      // Pressurized cargo pod
      p("M5.5 7h13l2 2v8.5l-2 2h-13l-2-2V9l2-2Z"),
      l(3.5, 12, 20.5, 12),
      poly("12 9.8 14.2 12 12 14.2 9.8 12", { fill: "currentColor", opacity: "0.3" }),
    ),
    mount: icon(
      // Orbital shuttle / hover-craft silhouette
      poly("12 3.5 19.5 16.5 15.5 15.5 12 19.5 8.5 15.5 4.5 16.5"),
      l(12, 8, 12, 14, "0.6"),
    ),
    poison: icon(
      // Cryo / bio-toxin containment cylinder
      p("M9 4h6M8 6.5h8l1.5 2v9l-1.5 2H8l-1.5-2v-9l1.5-2Z"),
      l(6.5, 11, 17.5, 11, "0.6"),
      poly("12 13 14 15 12 17 10 15", { fill: "currentColor" }),
    ),
    "magic-item": icon(
      // Precursor energy relic
      poly("12 3 18 9 12 21 6 9"),
      c(12, 10.5, 2, { fill: "currentColor" }),
      l(4, 9, 20, 9, "0.55"),
    ),
    monster: icon(
      // Xeno-threat bio-visor crest
      p("M6 5 10 8h4l4-3 1.5 6.5L16 17l-4 3-4-3-3.5-5.5L6 5Z"),
      l(8.5, 11.5, 11, 12.5),
      l(15.5, 11.5, 13, 12.5),
      l(10.5, 16, 13.5, 16),
    ),
    rule: icon(
      // Dual-screen holo-codex slate
      p("M4 6 12 7.5 20 6v12l-8 1.5L4 18V6Z"),
      l(12, 7.5, 12, 19.5),
      l(6.5, 10.5, 9.5, 11, "0.65"),
      l(17.5, 10.5, 14.5, 11, "0.65"),
    ),
    library: icon(
      // Stacked server / data-core blades
      p("M4.5 5h15v3.8h-15V5Z"),
      p("M4.5 10.1h15v3.8h-15v-3.8Z"),
      p("M4.5 15.2h15V19h-15v-3.8Z"),
      c(7.2, 6.9, 0.7, { fill: "currentColor" }),
      c(7.2, 12, 0.7, { fill: "currentColor" }),
      c(7.2, 17.1, 0.7, { fill: "currentColor" }),
    ),
    bolt: icon(poly("13.5 3 6 12.8 12 12.8 10.5 21 18 11.2 12 11.2")),
    speed: icon(
      p("M4.5 7 10 12l-5.5 5"),
      p("M10.5 7 16 12l-5.5 5"),
      p("M16.5 9.5 19.5 12l-3 2.5", { opacity: "0.65" }),
    ),
    abilities: icon(
      p("M4.5 19.5V12l1.8-1.5h1.7v9H4.5Z"),
      p("M10.2 19.5V6l1.8-1.5h1.8v15h-3.6Z"),
      p("M16 19.5V9.5L17.8 8h1.7v11.5H16Z"),
    ),
    concentration: icon(
      poly("12 3.2 19.6 7.6 19.6 16.4 12 20.8 4.4 16.4 4.4 7.6"),
      c(12, 12, 3.2),
      c(12, 12, 1, { fill: "currentColor" }),
    ),
    senses: icon(
      p("M3 12 7.5 6.8h9L21 12l-4.5 5.2h-9L3 12Z"),
      c(12, 12, 2.8),
      l(12, 3.5, 12, 5.2, "0.6"),
      l(12, 18.8, 12, 20.5, "0.6"),
    ),

    // Sci-Fi syndicate & status emblems
    shield: icon(
      p("M12 3 19.5 7.2v9.6L12 21l-7.5-4.2V7.2L12 3Z"),
      p("M12 7.5 16 10v4l-4 2.5L8 14v-4l4-2.5Z", { fill: "currentColor", opacity: "0.25" }),
    ),
    "shield-filled": icon(
      p("M12 3 19.5 7.2v9.6L12 21l-7.5-4.2V7.2L12 3Z", {
        fill: "currentColor",
        opacity: "0.32",
      }),
      p("M12 3 19.5 7.2v9.6L12 21l-7.5-4.2V7.2L12 3Z"),
    ),
    blades: icon(
      // Crossed plasma sabers
      l(5, 5, 16, 16),
      l(19, 5, 8, 16),
      l(15.5, 15.5, 19.5, 19.5),
      l(8.5, 15.5, 4.5, 19.5),
      l(14, 17.5, 17.5, 14),
      l(6.5, 14, 10, 17.5),
    ),
    dagger: icon(p("M19 4 10 13l2 2 7-11Z"), l(9.5, 12.5, 5, 19), l(8, 11, 13, 16)),
    bow: icon(
      // Railgun / targeting vector
      p("M4.5 12h15"),
      p("M14.5 7.5 19.5 12l-5 4.5"),
      p("M8 8.5 5 12l3 3.5", { opacity: "0.55" }),
    ),
    fortress: icon(
      // Orbital defense station
      p("M12 3.5 18 7v10l-6 3.5L6 17V7l6-3.5Z"),
      l(3, 12, 6, 12),
      l(18, 12, 21, 12),
      c(12, 12, 2.5),
    ),
    scales: icon(
      // Equilibrium telemetry bars
      l(12, 4, 12, 20),
      l(4.5, 9, 19.5, 9),
      p("M4.5 9 3.5 14h4L6.5 9M17.5 9l-1 5h4l-1-5"),
      l(8, 20, 16, 20),
    ),
    flame: icon(
      // Fusion plasma core
      p("M12 3.2 17.5 11.5 12 20.5 6.5 11.5 12 3.2Z"),
      c(12, 12, 2.2, { fill: "currentColor", opacity: "0.35" }),
    ),
    moon: icon(
      // Orbital crescent
      p("M17.5 15.2A7.5 7.5 0 0 1 8.8 6.5a7.5 7.5 0 1 0 8.7 8.7Z"),
      c(16, 7.5, 1, { fill: "currentColor" }),
    ),
    sun: icon(
      // Stellar corona
      c(12, 12, 4.2),
      p(
        "M12 2.8v3M12 18.2v3M2.8 12h3M18.2 12h3M5.5 5.5l2.2 2.2M16.3 16.3l2.2 2.2M18.5 5.5l-2.2 2.2M7.7 16.3l-2.2 2.2",
      ),
    ),
    star: icon(p("M12 2.8 14.4 9l6.4.4-5 4 1.6 6.2L12 16.2l-5.4 3.4 1.6-6.2-5-4L9.6 9 12 2.8Z")),
    "star-filled": icon(
      p("M12 2.8 14.4 9l6.4.4-5 4 1.6 6.2L12 16.2l-5.4 3.4 1.6-6.2-5-4L9.6 9 12 2.8Z", {
        fill: "currentColor",
      }),
    ),
    dragon: icon(
      // Void leviathan / cyber-wyrm chevron
      p("M5 17.5 9.5 8.5 15 5l4.5 2.5-3 3.5 2.5 2.5-5 1.5-2.5 4.5H5Z"),
      c(14.5, 8.2, 0.8, { fill: "currentColor" }),
    ),
    wolf: icon(
      // Cybernetic scout hound crest
      p("M6 5.5 9.8 9h4.4L18 5.5l-.6 6.2L19 15l-7 5-7-5 1.6-3.3L6 5.5Z"),
      l(9, 12, 11, 12),
      l(13, 12, 15, 12),
    ),
    bird: icon(
      // Star-hawk delta wings
      p("M12 5 20.5 9.5 16.5 14 12 11.5 7.5 14 3.5 9.5 12 5Z"),
      p("M12 11.5 14.5 19 12 17 9.5 19 12 11.5Z"),
    ),
    rose: icon(
      // Bio-bloom hex flower
      p("M12 5 16.5 7.6v5.2L12 15.4 7.5 12.8V7.6L12 5Z"),
      l(12, 15.4, 12, 20.5),
      l(12, 18, 16, 16.5),
    ),
    tree: icon(
      // Biodome habitat
      p("M4.5 16.5a7.5 7.5 0 0 1 15 0H4.5Z"),
      l(12, 11.5, 12, 16.5),
      l(9.5, 13.5, 12, 11.5),
      l(14.5, 13.5, 12, 11.5),
      l(3.5, 19.5, 20.5, 19.5),
    ),
    anchor: icon(
      // Orbital docking clamp
      c(12, 6, 2),
      l(12, 8, 12, 19.5),
      l(7.5, 11, 16.5, 11),
      p("M5.5 14.5 8 19.5h8l2.5-5"),
    ),
    gem: icon(
      // Energy crystal shard
      p("M12 3 18.5 9.5 12 21 5.5 9.5 12 3Z"),
      l(12, 3, 12, 21, "0.5"),
    ),
    coin: icon(
      // Hex credit token
      p("M12 3.5 19.4 7.8v8.4L12 20.5 4.6 16.2V7.8L12 3.5Z"),
      l(9.5, 9, 14.5, 9),
      l(9.5, 15, 14.5, 15),
      l(12, 7.5, 12, 16.5),
    ),
    mask: icon(
      // Holographic visor
      p("M3.5 9.5 6.5 7.5h11l3 2-1.5 5.5-5 1.5L12 14.5 10 16.5 5 15 3.5 9.5Z"),
      l(7, 11.5, 10, 11.5),
      l(14, 11.5, 17, 11.5),
    ),
    anvil: icon(
      // Quantum fabricator node
      p("M4 8.5h16l-2 5.5H6L4 8.5Z"),
      l(9, 14, 7.5, 19.5),
      l(15, 14, 16.5, 19.5),
      l(5.5, 19.5, 18.5, 19.5),
    ),
    orb: icon(
      // Quantum core sphere
      c(12, 12, 6.2),
      c(12, 12, 2.2, { fill: "currentColor", opacity: "0.35" }),
      p("M4 12h16", { opacity: "0.45" }),
    ),
    chains: icon(
      // Containment lock field
      p("M5 9.5 8 6.5h4l2 2-3 3-2-2"),
      p("M19 14.5 16 17.5h-4l-2-2 3-3 2 2"),
    ),
    cross: icon(p("M9.5 4.5h5v5h5v5h-5v5h-5v-5h-5v-5h5v-5Z")),
    frost: icon(
      // Stasis cryo shard
      p("M12 3.2 15.5 9 12 20.8 8.5 9 12 3.2Z"),
      l(5.5, 9, 18.5, 9, "0.65"),
    ),
  }),
  art: Object.freeze({
    "loading-seal": loadingSealUrl,
    "empty-graph": emptyGraphUrl,
    "empty-archive": emptyArchiveUrl,
    "fallback-character": fallbackCharacterUrl,
    "fallback-party": fallbackPartyUrl,
    "fallback-companion": fallbackCompanionUrl,
  }),
  markers: Object.freeze({
    major_city: icon(poly("12 3 20 8 20 19.5 4 19.5 4 8"), l(12, 3, 12, 19.5), l(4, 13, 20, 13)),
    city: icon(p("M4 19.5h16M6.5 19.5V8L12 5l5.5 3v11.5"), c(12, 11.5, 1.8)),
    town: icon(p("M4.5 18.5a7.5 7.5 0 0 1 15 0H4.5Z"), l(12, 7.5, 12, 11)),
    village: icon(p("M4 18.5a4.5 4.5 0 0 1 9 0H4Z"), p("M13 18.5a3.5 3.5 0 0 1 7 0h-7Z")),
    fortress: icon(poly("12 3.5 18.5 7.2 18.5 16.8 12 20.5 5.5 16.8 5.5 7.2"), c(12, 12, 2.5)),
    castle: icon(
      poly("12 3 19.5 7.5 19.5 16.5 12 21 4.5 16.5 4.5 7.5"),
      poly("12 7.5 16 10 16 14 12 16.5 8 14 8 10"),
    ),
    tower: icon(
      poly("12 3 15.5 19.5 8.5 19.5"),
      c(12, 7.5, 1.4, { fill: "currentColor" }),
      l(5.5, 19.5, 18.5, 19.5),
    ),
    temple: icon(poly("12 3.5 19.5 12 12 20.5 4.5 12"), c(12, 12, 3)),
    shrine: icon(poly("12 4 16.5 12 12 20 7.5 12"), l(4.5, 12, 19.5, 12, "0.6")),
    tavern: icon(p("M6.5 6h11l-3.5 6v6.5h-4V12L6.5 6Z"), l(8, 19.5, 16, 19.5)),
    market: icon(poly("7 5 17 5 20 10 17 19 7 19 4 10"), l(4, 10, 20, 10)),
    academy: icon(
      c(12, 12, 3),
      p("M4.5 12c0-2.8 3.4-5 7.5-5s7.5 2.2 7.5 5-3.4 5-7.5 5-7.5-2.2-7.5-5Z"),
      p("M12 4.5c2.8 0 5 3.4 5 7.5s-2.2 7.5-5 7.5-5-3.4-5-7.5 2.2-7.5 5-7.5Z", { opacity: "0.6" }),
    ),
    port: icon(poly("12 3.5 19 16.5 15 15.5 12 19.5 9 15.5 5 16.5"), l(4, 20.5, 20, 20.5)),
    bridge: icon(
      l(3, 10.5, 21, 10.5),
      l(3, 14.5, 21, 14.5),
      l(7.5, 10.5, 7.5, 14.5),
      l(12, 10.5, 12, 14.5),
      l(16.5, 10.5, 16.5, 14.5),
    ),
    camp: icon(poly("12 5 19.5 18.5 4.5 18.5"), c(12, 14, 1.5)),
    dungeon: icon(p("M5 5h14v14H5V5Z"), poly("12 8 16 12 12 16 8 12")),
    cave: icon(p("M4 19.5 6.5 7 12 4.5 17.5 7 20 19.5h-4.5L14 13h-4l-1.5 6.5H4Z")),
    ruin: icon(p("M5 19.5 6.5 8l4 3 2-5.5 2.5 7 3.5-2v9"), l(3.5, 19.5, 20.5, 19.5)),
    landmark: icon(
      l(12, 7.5, 12, 20),
      l(8, 20, 16, 20),
      c(12, 6, 2, { fill: "currentColor" }),
      p("M7.5 4a6 6 0 0 0 0 5M16.5 4a6 6 0 0 1 0 5"),
    ),
    graveyard: icon(
      poly("12 4.5 16.5 9 16.5 19.5 7.5 19.5 7.5 9"),
      l(5, 19.5, 19, 19.5),
      l(10, 12, 14, 12),
    ),
    battlefield: icon(
      p("M4.5 8.5V5.5h3M16.5 5.5h3v3M19.5 15.5v3h-3M7.5 18.5h-3v-3"),
      l(8, 8, 16, 16),
      l(16, 8, 8, 16),
    ),
    forest: icon(
      p("M4.5 17a7.5 7.5 0 0 1 15 0H4.5Z"),
      l(12, 11.5, 12, 17),
      l(9.5, 13.5, 12, 11.5),
      l(14.5, 13.5, 12, 11.5),
    ),
    mountain: icon(poly("3.5 19 9.5 7 14.5 15 17.5 10 21 19")),
    lake: icon(poly("12 4.5 18.5 13.5 12 19.5 5.5 13.5"), l(8, 13.5, 16, 13.5)),
    curiosity: icon(
      poly("12 3 19.2 7.2 19.2 16.8 12 21 4.8 16.8 4.8 7.2"),
      p("M10 9.6a2.1 2.1 0 0 1 4 .8c0 1.5-2 1.8-2 3.1"),
      c(12, 16.4, 0.8, { fill: "currentColor" }),
    ),
    region: icon(poly("6.5 4 17.5 4 21 12 17.5 20 6.5 20 3 12"), l(3, 12, 21, 12, "0.5")),
    enemy: icon(
      poly("12 3.5 20.5 18.5 3.5 18.5"),
      l(12, 9.5, 12, 13.5),
      c(12, 16.2, 0.8, { fill: "currentColor" }),
    ),
    custom: icon(c(12, 11, 4.5), l(12, 15.5, 12, 20.5), l(9, 20.5, 15, 20.5)),
  }),
});
