import emptyArchiveUrl from "./modern/art/empty-archive.webp";
import emptyGraphUrl from "./modern/art/empty-graph.webp";
import fallbackCharacterUrl from "./modern/art/fallback-character.webp";
import fallbackCompanionUrl from "./modern/art/fallback-companion.webp";
import fallbackPartyUrl from "./modern/art/fallback-party.webp";
import loadingSealUrl from "./modern/art/loading-seal.webp";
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
 * Modern Noir / Art Deco icon pack.
 * Clean architectural geometry, stepped silhouettes, and investigative motifs.
 */
export const modernIconPack: IconPack = Object.freeze({
  id: "modern",
  icons: Object.freeze({
    // Navigation & collections
    overview: icon(
      // Art Deco stepped skyline / headquarters
      p("M4 20h16"),
      p("M6 20V9h4v11"),
      p("M10 20V5h4v15"),
      p("M14 20v-8h4v8"),
      l(12, 2.8, 12, 5),
      l(12, 9, 12, 11.5, "0.55"),
      l(12, 14, 12, 16.5, "0.55"),
    ),
    party: icon(
      // Tactical agency badge with inner star
      p("M12 3 5.5 5.8v5.5c0 4.3 2.7 7.6 6.5 9.7 3.8-2.1 6.5-5.4 6.5-9.7V5.8L12 3Z"),
      p(
        "M12 7.5 13.1 10.2 16 10.5 13.8 12.4 14.5 15.2 12 13.7 9.5 15.2 10.2 12.4 8 10.5 10.9 10.2 12 7.5Z",
        {
          fill: "currentColor",
          opacity: "0.28",
        },
      ),
    ),
    characters: icon(
      // Noir investigator bust with hat brim & lapel
      p("M5.5 9.2h13"),
      p("M8 9.2 9.2 5.2h5.6l1.2 4"),
      p("M9.3 9.2v1.6a2.7 2.7 0 0 0 5.4 0V9.2"),
      p("M4.8 19.8c1.1-3.1 3.7-4.8 7.2-4.8s6.1 1.7 7.2 4.8"),
      p("M10 15.2 12 18.2l2-3", { opacity: "0.55" }),
    ),
    locations: icon(
      // Precision GPS pin with concentric ring
      p("M12 21s-6-5.2-6-10.5a6 6 0 1 1 12 0C18 15.8 12 21 12 21Z"),
      c(12, 10.5, 2.2),
    ),
    events: icon(
      // Mechanical stopwatch
      c(12, 13, 7.2),
      l(10, 3.2, 14, 3.2),
      l(12, 3.2, 12, 5.8),
      l(16.8, 7.6, 18.3, 6.1),
      p("M12 9.2V13l2.6 1.8"),
    ),
    mysteries: icon(
      // Evidence folder with question mark
      r(4, 4, 16, 16, 2),
      p("M9.8 9.6a2.3 2.3 0 0 1 4.4.9c0 1.6-2.2 2-2.2 3.4"),
      c(12, 16.8, 0.85, { fill: "currentColor" }),
    ),
    factions: icon(
      // Stepped Art Deco agency emblem / monogram plate
      p("M7.5 3.5h9L20.5 7.5v9l-4 4h-9l-4-4v-9l4-4Z"),
      p("M9.5 8.5h5v7h-5Z", { opacity: "0.45" }),
      l(12, 8.5, 12, 15.5),
    ),
    pantheon: icon(
      // Art Deco sunburst / beacon
      c(12, 12, 3.4),
      l(12, 3, 12, 6),
      l(12, 18, 12, 21),
      l(3, 12, 6, 12),
      l(18, 12, 21, 12),
      l(5.6, 5.6, 7.8, 7.8, "0.65"),
      l(18.4, 5.6, 16.2, 7.8, "0.65"),
      l(5.6, 18.4, 7.8, 16.2, "0.65"),
      l(18.4, 18.4, 16.2, 16.2, "0.65"),
    ),
    artifacts: icon(
      // Classified lockbox / briefcase
      r(3.5, 7.5, 17, 12, 1.8),
      p("M8.5 7.5V5.6A1.6 1.6 0 0 1 10.1 4h3.8a1.6 1.6 0 0 1 1.6 1.6v1.9"),
      l(3.5, 12.5, 20.5, 12.5, "0.55"),
      r(10.5, 11.2, 3, 2.6, 0.5, { fill: "currentColor", opacity: "0.35" }),
    ),
    history: icon(
      // Archival case dossier folder
      p(
        "M3.5 6.5A1.5 1.5 0 0 1 5 5h4.2l1.8 2H19a1.5 1.5 0 0 1 1.5 1.5v9.5A1.5 1.5 0 0 1 19 19.5H5A1.5 1.5 0 0 1 3.5 18V6.5Z",
      ),
      l(7.5, 12, 16.5, 12, "0.6"),
      l(7.5, 15.2, 13.5, 15.2, "0.6"),
    ),
    companions: icon(
      // Paw print with solid toe pads
      p(
        "M12 12.6c-2.5 0-4.6 2.4-4.6 4.6 0 1.4 1 2.3 2.3 2.3.9 0 1.5-.5 2.3-.5s1.4.5 2.3.5c1.3 0 2.3-.9 2.3-2.3 0-2.2-2.1-4.6-4.6-4.6Z",
      ),
      c(6.4, 10.4, 1.5, { fill: "currentColor" }),
      c(9.7, 6.9, 1.5, { fill: "currentColor" }),
      c(14.3, 6.9, 1.5, { fill: "currentColor" }),
      c(17.6, 10.4, 1.5, { fill: "currentColor" }),
    ),
    "world-map": icon(
      // Folded street map with a location pin
      p("M3.5 6.2 9 4l6 2.2 5.5-2.2v13.8L15 20l-6-2.2-5.5 2.2V6.2Z"),
      l(9, 4, 9, 7.5, "0.5"),
      l(9, 15.5, 9, 17.8, "0.5"),
      l(15, 6.2, 15, 8, "0.5"),
      l(15, 16, 15, 20, "0.5"),
      p("M12 16s-2.6-2.4-2.6-4.6a2.6 2.6 0 0 1 5.2 0C14.6 13.6 12 16 12 16Z"),
    ),
    graph: icon(
      // Detective evidence pinboard web
      r(4.2, 4.2, 4.2, 4.2, 0.8),
      r(15.6, 4.2, 4.2, 4.2, 0.8),
      r(9.9, 15.6, 4.2, 4.2, 0.8),
      l(8.4, 6.3, 15.6, 6.3),
      l(7.2, 8.4, 11.2, 15.6),
      l(16.8, 8.4, 12.8, 15.6),
    ),
    addons: icon(
      // Modular plug-in blocks
      r(4, 4, 7, 7, 1.2),
      r(13, 4, 7, 7, 1.2, { opacity: "0.6" }),
      r(4, 13, 7, 7, 1.2, { opacity: "0.6" }),
      r(13, 13, 7, 7, 1.2),
    ),

    // Shell & settings categories
    search: icon(
      // Detective magnifying glass
      c(10.5, 10.5, 6),
      p("M15.2 15.2 20.2 20.2"),
      l(8.5, 10.5, 12.5, 10.5, "0.45"),
      l(10.5, 8.5, 10.5, 12.5, "0.45"),
    ),
    dm: icon(
      // Director's tactical badge with double chevron
      p("M12 3.5 5 6.5v5.4c0 4.2 2.9 7.3 7 9.1 4.1-1.8 7-4.9 7-9.1V6.5L12 3.5Z"),
      p("M8.8 10.2 12 8.2l3.2 2"),
      p("M8.8 13.6 12 11.6l3.2 2"),
    ),
    settings: icon(
      // Precision control sliders
      l(4, 7, 20, 7),
      l(4, 12, 20, 12),
      l(4, 17, 20, 17),
      c(9, 7, 2, { fill: "currentColor" }),
      c(15.5, 12, 2, { fill: "currentColor" }),
      c(10.5, 17, 2, { fill: "currentColor" }),
    ),
    appearance: icon(
      // Split Art Deco swatch
      r(4, 4, 16, 16, 2),
      p("M12 4h6a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2h-6V4Z", { fill: "currentColor", opacity: "0.24" }),
      l(12, 4, 12, 20),
    ),
    branding: icon(
      // Embossed studio stamp / monogram diamond
      p("M12 3.5 20.5 12 12 20.5 3.5 12 12 3.5Z"),
      p("M12 7.5 16.5 12 12 16.5 7.5 12 12 7.5Z", { fill: "currentColor", opacity: "0.25" }),
    ),
    sidebar: icon(
      // Split layout sidebar panel
      r(3.5, 4.5, 17, 15, 1.8),
      l(9.5, 4.5, 9.5, 19.5),
      l(5.8, 8.5, 7.5, 8.5, "0.65"),
      l(5.8, 12, 7.5, 12, "0.65"),
      l(5.8, 15.5, 7.5, 15.5, "0.65"),
    ),
    sessions: icon(
      // Security keycard / access terminal
      r(3.5, 5.5, 17, 13, 1.8),
      c(8.5, 11.5, 2),
      l(13, 10, 17.5, 10),
      l(13, 13.2, 16.5, 13.2, "0.6"),
    ),
    recovery: icon(
      // Steel safe / archive vault
      r(4, 4.5, 16, 15, 2),
      c(12, 12, 3.6),
      l(12, 8.4, 12, 10.2),
      l(12, 13.8, 12, 15.6),
      l(8.4, 12, 10.2, 12),
      l(13.8, 12, 15.6, 12),
    ),
    language: icon(
      // Art Deco dual speech/translation cards
      r(3.5, 4.5, 10.5, 9.5, 1.5),
      p("M6.5 11.5 8.8 6.8l2.3 4.7"),
      l(7.2, 10.2, 10.4, 10.2),
      p("M14 10h4.5a1.5 1.5 0 0 1 1.5 1.5v6.5a1.5 1.5 0 0 1-1.5 1.5H10.5A1.5 1.5 0 0 1 9 18v-4"),
      l(13.5, 13.5, 17.5, 13.5, "0.7"),
      l(15.5, 12, 15.5, 17, "0.7"),
    ),
    menu: icon(l(4, 6.5, 20, 6.5), l(4, 12, 17, 12), l(4, 17.5, 20, 17.5)),
    eye: icon(
      // Surveillance lens eye
      p("M2.8 12C5.4 7.8 8.5 6 12 6s6.6 1.8 9.2 6c-2.6 4.2-5.7 6-9.2 6s-6.6-1.8-9.2-6Z"),
      c(12, 12, 2.8),
      c(12, 12, 0.8, { fill: "currentColor" }),
    ),

    // Actions, metadata & status
    edit: icon(
      // Sleek architectural fountain pen
      p("M15.8 4.2 19.8 8.2 8.8 19.2 4.5 20 5.3 15.7 15.8 4.2Z"),
      l(13.5, 6.5, 17.5, 10.5, "0.6"),
    ),
    delete: icon(
      l(4.5, 6.5, 19.5, 6.5),
      p("M9 6.5V4.5h6v2"),
      r(6.5, 6.5, 11, 13.5, 1.2),
      l(10, 10, 10, 16.5, "0.65"),
      l(14, 10, 14, 16.5, "0.65"),
    ),
    add: icon(l(12, 4.5, 12, 19.5), l(4.5, 12, 19.5, 12)),
    minus: icon(l(5, 12, 19, 12)),
    close: icon(l(6, 6, 18, 18), l(18, 6, 6, 18)),
    check: icon(p("M5 12.5 9.8 17.3 19 6.8")),
    link: icon(
      p("M9.5 14.5 14.5 9.5"),
      p("M11 7.5 13 5.5a3.5 3.5 0 0 1 5 5l-2 2"),
      p("M13 16.5 11 18.5a3.5 3.5 0 0 1-5-5l2-2"),
    ),
    download: icon(l(12, 4, 12, 15), p("M7.5 10.8 12 15.3l4.5-4.5"), l(5, 19.5, 19, 19.5)),
    upload: icon(l(12, 15.5, 12, 4.5), p("M7.5 9 12 4.5 16.5 9"), l(5, 19.5, 19, 19.5)),
    move: icon(
      l(12, 3.5, 12, 20.5),
      l(3.5, 12, 20.5, 12),
      p("M9.5 6 12 3.5 14.5 6"),
      p("M9.5 18 12 20.5 14.5 18"),
      p("M6 9.5 3.5 12 6 14.5"),
      p("M18 9.5 20.5 12 18 14.5"),
    ),
    target: icon(
      c(12, 12, 7),
      c(12, 12, 2.2),
      l(12, 2.5, 12, 6),
      l(12, 18, 12, 21.5),
      l(2.5, 12, 6, 12),
      l(18, 12, 21.5, 12),
    ),
    globe: icon(
      c(12, 12, 8.5),
      l(3.8, 12, 20.2, 12),
      p(
        "M12 3.5c2.8 2.4 4.2 5.3 4.2 8.5s-1.4 6.1-4.2 8.5c-2.8-2.4-4.2-5.3-4.2-8.5s1.4-6.1 4.2-8.5Z",
      ),
    ),
    clock: icon(c(12, 12, 8.5), p("M12 6.8V12l3.8 2.2")),
    candle: icon(
      // Noir desk lamp for Last Session
      p("M7 9.5 12 4.5l5 5H7Z"),
      l(12, 9.5, 12, 19),
      l(7.5, 19, 16.5, 19),
      l(9.5, 12.2, 8.3, 14.2, "0.5"),
      l(14.5, 12.2, 15.7, 14.2, "0.5"),
    ),
    crown: icon(
      // Rank chevron insignia
      p("M5 10.5 12 5.5l7 5"),
      p("M5 15 12 10l7 5"),
      p("M5 19.5 12 14.5l7 5"),
    ),
    heart: icon(
      p(
        "M12 19.5S4.2 14.8 4.2 9.4A4.2 4.2 0 0 1 12 7.2a4.2 4.2 0 0 1 7.8 2.2c0 5.4-7.8 10.1-7.8 10.1Z",
      ),
    ),
    flag: icon(l(6, 3.5, 6, 20.5), p("M6 5h12.5v7.5H6")),
    skull: icon(
      c(12, 10.5, 6.2),
      p("M9 16v3.5h6V16"),
      c(9.8, 10.5, 1.1, { fill: "currentColor" }),
      c(14.2, 10.5, 1.1, { fill: "currentColor" }),
    ),
    sparkle: icon(p("M12 3.5 14 10l6.5 2-6.5 2-2 6.5L10 14l-6.5-2L10 10l2-6.5Z")),
    warning: icon(
      p("M12 4 20.5 19H3.5L12 4Z"),
      l(12, 9.5, 12, 13.8),
      c(12, 16.5, 0.7, { fill: "currentColor" }),
    ),
    "split-pane": icon(r(3.5, 5, 17, 14, 1.5), l(12, 5, 12, 19)),
    "chevron-down": icon(p("M6.5 9.2 12 14.8l5.5-5.6")),
    "chevron-right": icon(p("M9.2 6.5 14.8 12l-5.6 5.5")),
    "arrow-left": icon(l(19.5, 12, 5, 12), p("M10.5 6.5 5 12l5.5 5.5")),
    "arrow-right": icon(l(4.5, 12, 19, 12), p("M13.5 6.5 19 12l-5.5 5.5")),
    "arrow-up": icon(l(12, 19.5, 12, 5), p("M6.5 10.5 12 5l5.5 5.5")),
    "arrow-down": icon(l(12, 4.5, 12, 19), p("M6.5 13.5 12 19l5.5-5.5")),
    highlight: icon(p("M15.2 4.5 19.5 8.8 10.8 17.5H6.5v-4.3l8.7-8.7Z"), l(4.5, 20, 19.5, 20)),
    "list-menu": icon(
      l(5, 7, 6.5, 7),
      l(5, 12, 6.5, 12),
      l(5, 17, 6.5, 17),
      l(9.5, 7, 19.5, 7),
      l(9.5, 12, 19.5, 12),
      l(9.5, 17, 19.5, 17),
    ),
    more: icon(
      r(4.8, 10.8, 2.4, 2.4, 0.5, { fill: "currentColor" }),
      r(10.8, 10.8, 2.4, 2.4, 0.5, { fill: "currentColor" }),
      r(16.8, 10.8, 2.4, 2.4, 0.5, { fill: "currentColor" }),
    ),
    refresh: icon(p("M19 10A7.2 7.2 0 1 0 18 16"), p("M19.5 5.5V10H15")),
    undo: icon(p("M5 9.5h9a5 5 0 0 1 0 10H9.5"), p("M8.8 5.8 5 9.5l3.8 3.7")),
    redo: icon(p("M19 9.5h-9a5 5 0 0 0 0 10h4.5"), p("M15.2 5.8 19 9.5l-3.8 3.7")),
    external: icon(p("M14 4.5h5.5V10"), l(10.5, 13.5, 19.5, 4.5), p("M18.5 13.5V19H5V5.5h5.5")),
    expand: icon(
      p("M15 4.5h4.5V9"),
      p("M9 19.5H4.5V15"),
      l(19.5, 4.5, 13.5, 10.5),
      l(4.5, 19.5, 10.5, 13.5),
    ),
    info: icon(
      r(4, 4, 16, 16, 2.5),
      l(12, 11, 12, 16.5),
      c(12, 7.8, 0.85, { fill: "currentColor" }),
    ),
    copy: icon(r(8.5, 8.5, 11, 11, 1.5), p("M15.5 8.5v-3H5v10.5h3.5")),
    grip: icon(
      r(8, 5.5, 2, 2, 0.3, { fill: "currentColor" }),
      r(14, 5.5, 2, 2, 0.3, { fill: "currentColor" }),
      r(8, 11, 2, 2, 0.3, { fill: "currentColor" }),
      r(14, 11, 2, 2, 0.3, { fill: "currentColor" }),
      r(8, 16.5, 2, 2, 0.3, { fill: "currentColor" }),
      r(14, 16.5, 2, 2, 0.3, { fill: "currentColor" }),
    ),
    swap: icon(
      l(5, 8.5, 19, 8.5),
      p("M15.5 5 19 8.5 15.5 12"),
      l(19, 15.5, 5, 15.5),
      p("M8.5 12 5 15.5 8.5 19"),
    ),
    filter: icon(l(4, 6.5, 20, 6.5), l(7, 12, 17, 12), l(10, 17.5, 14, 17.5)),
    send: icon(p("M4 5.5 20 12 4 18.5 7.2 12 4 5.5Z"), l(7.2, 12, 14.5, 12)),
    backspace: icon(
      p("M8.8 6H19.5v12H8.8L4 12l4.8-6Z"),
      l(12, 9.8, 16.2, 14.2),
      l(16.2, 9.8, 12, 14.2),
    ),
    route: icon(r(4.5, 4.5, 4, 4, 0.8), r(15.5, 15.5, 4, 4, 0.8), p("M8.5 6.5H15v11h.5")),
    "cloud-done": icon(
      p("M6.5 18.5h11a4 4 0 0 0 .6-7.9A5.5 5.5 0 0 0 7.3 9.2 4.6 4.6 0 0 0 6.5 18.5Z"),
      p("M9.5 14 11.4 15.9 15 12.2"),
    ),
    "cloud-sync": icon(
      p("M6.5 18.5h11a4 4 0 0 0 .6-7.9A5.5 5.5 0 0 0 7.3 9.2 4.6 4.6 0 0 0 6.5 18.5Z"),
      p("M10 16.6v-4.4M8.3 13.8 10 12.1l1.7 1.7"),
      p("M14 12.2v4.4M12.3 15 14 16.7l1.7-1.7"),
    ),
    "cloud-off": icon(
      p("M8.2 7.5a5.5 5.5 0 0 1 9.9 3.1 4 4 0 0 1 1.4 6.8M5 10.4A4.5 4.5 0 0 0 6.5 18.5h9.5"),
      l(4, 4, 20, 20),
    ),

    // TTRPG rules, compendium & character sheet (Modern / Noir)
    class: icon(
      // Agency credential badge
      r(5, 4, 14, 16, 1.8),
      c(12, 10, 2.3),
      p("M8.5 16.8c.9-1.8 2.1-2.6 3.5-2.6s2.6.8 3.5 2.6"),
      l(9.5, 4, 14.5, 4),
    ),
    subclass: icon(
      // Art Deco specialization chevron diamond
      poly("12 3 19.5 12 12 21 4.5 12"),
      p("M8.8 11 12 8.5 15.2 11"),
      p("M8.8 14.5 12 12 15.2 14.5"),
    ),
    feature: icon(
      // Stepped architectural facet
      r(5, 5, 14, 14, 1.5),
      poly("12 7.5 16.5 12 12 16.5 7.5 12", { fill: "currentColor", opacity: "0.24" }),
    ),
    species: icon(
      // Lineage double-helix strand
      p("M7.5 4c0 4 9 4 9 8s-9 4-9 8"),
      p("M16.5 4c0 4-9 4-9 8s9 4 9 8"),
      l(8.8, 7, 15.2, 7, "0.55"),
      l(8.8, 17, 15.2, 17, "0.55"),
    ),
    background: icon(
      // Personnel dossier folder
      p(
        "M4 6.5A1.5 1.5 0 0 1 5.5 5h4l1.8 2H18.5A1.5 1.5 0 0 1 20 8.5v9.5a1.5 1.5 0 0 1-1.5 1.5h-13A1.5 1.5 0 0 1 4 18V6.5Z",
      ),
      l(8, 11.5, 16, 11.5),
      l(8, 15, 13.5, 15, "0.65"),
    ),
    feat: icon(
      // Service commendation ribbon & star
      r(6.5, 4, 11, 7.5, 1),
      l(10, 4, 10, 11.5, "0.55"),
      l(14, 4, 14, 11.5, "0.55"),
      poly(
        "12 13 13.3 15.8 16.4 16.2 14.1 18.3 14.7 21.2 12 19.7 9.3 21.2 9.9 18.3 7.6 16.2 10.7 15.8",
      ),
    ),
    spell: icon(
      // Occult noir ritual octagram
      c(12, 12, 7.5),
      poly("12 4.5 14.2 9.8 19.5 12 14.2 14.2 12 19.5 9.8 14.2 4.5 12 9.8 9.8"),
    ),
    armor: icon(
      // Tactical plate carrier with pouches
      p("M7.5 4H10l2 3 2-3h2.5v4c0 1.5 1 2.5 2 2.5v9h-13v-9c1 0 2-1 2-2.5V4Z"),
      l(5.5, 13, 18.5, 13, "0.6"),
      r(8, 15, 3, 2.5, 0.5, { opacity: "0.6" }),
      r(13, 15, 3, 2.5, 0.5, { opacity: "0.6" }),
    ),
    weapon: icon(
      // Service pistol
      p("M3.5 7h17v3.8H11l-1.4 7.7H5.4l1.4-7.7H3.5V7Z"),
      p("M11 10.8v1.6c0 1.1.8 1.9 1.9 1.9h1.6v-3.5"),
      l(13, 8.9, 18.5, 8.9, "0.5"),
    ),
    gear: icon(
      // Field investigator rucksack
      r(6, 7.5, 12, 12.5, 2),
      p("M9.5 7.5V5.5a2.5 2.5 0 0 1 5 0v2"),
      l(6, 12, 18, 12),
      l(9.5, 10.5, 9.5, 13.5),
      l(14.5, 10.5, 14.5, 13.5),
    ),
    tool: icon(
      // Crossed wrench & precision driver
      p(
        "M14.8 5.2a3.8 3.8 0 0 0-3.4 5.4l-5.8 5.8a1.4 1.4 0 0 0 2 2l5.8-5.8a3.8 3.8 0 0 0 5.2-5.2l-2 2-2-2 2-2a3.8 3.8 0 0 0-1.8-.2Z",
      ),
      l(5.5, 5.5, 9.5, 9.5, "0.65"),
    ),
    pack: icon(
      // Strapped field equipment case
      r(3.5, 7, 17, 12.5, 1.5),
      p("M9.5 7V5a1.5 1.5 0 0 1 1.5-1.5h2A1.5 1.5 0 0 1 14.5 5v2"),
      l(8, 7, 8, 19.5, "0.6"),
      l(16, 7, 16, 19.5, "0.6"),
    ),
    mount: icon(
      // Sleek vintage coupe / field car profile
      p("M3.5 14.5 6 10h8.5l3.5 4.5h2.5v3h-17v-3Z"),
      c(7.5, 17.5, 2),
      c(16.5, 17.5, 2),
    ),
    poison: icon(
      // Sealed lab specimen vial
      r(8.5, 3.5, 7, 2.5, 0.5),
      p("M9.5 6v11a2.5 2.5 0 0 0 5 0V6"),
      l(9.5, 12, 14.5, 12),
      c(12, 15.2, 0.8, { fill: "currentColor" }),
    ),
    "magic-item": icon(
      // Art Deco talisman / anomalous locket
      poly("12 4.5 18.5 12 12 19.5 5.5 12"),
      c(12, 12, 2.5),
      l(12, 2.5, 12, 4.5),
    ),
    monster: icon(
      // Cryptid shadow silhouette with glowing eyes
      p("M5 19.5c.8-4.5 2.8-7 4-8.5L7.5 6l4.5 2.5L16.5 6 15 11c1.2 1.5 3.2 4 4 8.5H5Z"),
      c(10, 12, 0.85, { fill: "currentColor" }),
      c(14, 12, 0.85, { fill: "currentColor" }),
    ),
    rule: icon(
      // Hardbound agency code manual
      r(5, 4, 14, 16, 1.5),
      l(8.5, 4, 8.5, 20),
      l(11.5, 8.5, 16, 8.5),
      l(11.5, 12, 16, 12, "0.65"),
    ),
    library: icon(
      // Archival reference shelf binders
      r(4, 4.5, 4.5, 15, 0.8),
      r(9.8, 4.5, 4.5, 15, 0.8),
      r(15.5, 4.5, 4.5, 15, 0.8),
      l(6.2, 8, 6.2, 11, "0.6"),
      l(12, 8, 12, 11, "0.6"),
      l(17.8, 8, 17.8, 11, "0.6"),
    ),
    bolt: icon(poly("13.5 3 6 13 11.8 13 10.5 21 18 11 12.2 11")),
    speed: icon(p("M5 7 10.5 12 5 17"), p("M12 7 17.5 12 12 17")),
    abilities: icon(
      r(4.5, 12, 3.5, 7.5, 0.5),
      r(10.2, 5, 3.5, 14.5, 0.5),
      r(16, 8.5, 3.5, 11, 0.5),
    ),
    concentration: icon(
      c(12, 12, 8),
      c(12, 12, 4.2, { opacity: "0.65" }),
      c(12, 12, 1.4, { fill: "currentColor" }),
    ),
    senses: icon(
      p("M3 12C5.8 7.8 8.8 6 12 6s6.2 1.8 9 6c-2.8 4.2-5.8 6-9 6s-6.2-1.8-9-6Z"),
      c(12, 12, 3.2),
      l(12, 4, 12, 6, "0.6"),
      l(12, 18, 12, 20, "0.6"),
    ),

    // Modern / Art Deco faction & status emblems
    shield: icon(
      p("M12 3.2 5.2 6v5.4c0 4.3 2.8 7.5 6.8 9.4 4-1.9 6.8-5.1 6.8-9.4V6L12 3.2Z"),
      p("M8.5 11.2 12 8.2l3.5 3-3.5 3-3.5-3Z", { fill: "currentColor", opacity: "0.28" }),
    ),
    "shield-filled": icon(
      p("M12 3.2 5.2 6v5.4c0 4.3 2.8 7.5 6.8 9.4 4-1.9 6.8-5.1 6.8-9.4V6L12 3.2Z", {
        fill: "currentColor",
        opacity: "0.32",
      }),
      p("M12 3.2 5.2 6v5.4c0 4.3 2.8 7.5 6.8 9.4 4-1.9 6.8-5.1 6.8-9.4V6L12 3.2Z"),
    ),
    blades: icon(
      // Crossed tactical batons / blades
      l(5.5, 5.5, 18.5, 18.5),
      l(18.5, 5.5, 5.5, 18.5),
      l(14.5, 17.5, 17.5, 14.5),
      l(6.5, 14.5, 9.5, 17.5),
    ),
    dagger: icon(
      p("M19 5 9.5 14.5 7 12 16.5 4.5 19 5Z"),
      l(7.5, 11.5, 12.5, 16.5),
      l(9.5, 14.5, 5, 19),
    ),
    bow: icon(
      // Precision scope reticle
      c(12, 12, 7),
      l(12, 3, 12, 8),
      l(12, 16, 12, 21),
      l(3, 12, 8, 12),
      l(16, 12, 21, 12),
    ),
    fortress: icon(
      // Art Deco skyscraper tower
      p("M5 20V11h3.5V7h7v4H19v9H5Z"),
      l(12, 3.5, 12, 7),
      l(10.5, 10.5, 13.5, 10.5, "0.6"),
      l(10.5, 14, 13.5, 14, "0.6"),
    ),
    scales: icon(
      l(12, 4, 12, 19.5),
      l(7, 19.5, 17, 19.5),
      l(5, 7.5, 19, 7.5),
      p("M5 7.5 3.2 13h3.6L5 7.5ZM19 7.5 17.2 13h3.6L19 7.5Z"),
    ),
    flame: icon(
      p("M12 3.5c3 3.2 5.5 6 5.5 9.5a5.5 5.5 0 1 1-11 0c0-3.5 2.5-6.3 5.5-9.5Z"),
      l(12, 11, 12, 16, "0.6"),
    ),
    moon: icon(p("M17.5 15.2A7.5 7.5 0 0 1 8.8 6.5a7.5 7.5 0 1 0 8.7 8.7Z")),
    sun: icon(
      c(12, 12, 4),
      l(12, 3.2, 12, 6),
      l(12, 18, 12, 20.8),
      l(3.2, 12, 6, 12),
      l(18, 12, 20.8, 12),
      l(5.8, 5.8, 7.8, 7.8),
      l(16.2, 16.2, 18.2, 18.2),
      l(18.2, 5.8, 16.2, 7.8),
      l(7.8, 16.2, 5.8, 18.2),
    ),
    star: icon(
      p("M12 3.2 14.5 9l6.2.5-4.7 4 1.4 6.1L12 16.4l-5.4 3.2 1.4-6.1-4.7-4L9.5 9 12 3.2Z"),
    ),
    "star-filled": icon(
      p("M12 3.2 14.5 9l6.2.5-4.7 4 1.4 6.1L12 16.4l-5.4 3.2 1.4-6.1-4.7-4L9.5 9 12 3.2Z", {
        fill: "currentColor",
      }),
    ),
    dragon: icon(
      // Stylized noir serpent crest
      p("M16.5 6.5c-2.5-2-6.5-1.5-7.5 1.5-1 2.8 4.5 3.5 4.5 6.5 0 2.8-2.8 4.5-6 4"),
      c(16.8, 6.8, 1, { fill: "currentColor" }),
      l(18.5, 5.5, 20, 4.5),
    ),
    wolf: icon(
      p("M6.5 6 10 9.5h4L17.5 6 17 12l1.5 3L12 20 5.5 15 7 12 6.5 6Z"),
      l(10, 12.5, 14, 12.5, "0.55"),
    ),
    bird: icon(
      // Art Deco geometric winged emblem
      p("M3.5 8.5h17l-2.5 3.5h-12L3.5 8.5Z"),
      p("M6.5 12h11l-2.2 3.2H8.7L6.5 12Z", { opacity: "0.7" }),
      p("M12 15.2 14 19h-4l2-3.8Z"),
    ),
    rose: icon(c(12, 10, 4.2), l(12, 14.2, 12, 20.2), p("M12 17.5h4l-1.5-2")),
    tree: icon(c(12, 9.5, 5.5), l(12, 15, 12, 20.5), l(8.5, 20.5, 15.5, 20.5)),
    anchor: icon(c(12, 6, 2), l(12, 8, 12, 20), l(8, 11, 16, 11), p("M5.5 15a6.5 6.5 0 0 0 13 0")),
    gem: icon(p("M12 3.5 19.5 12 12 20.5 4.5 12 12 3.5Z"), l(4.5, 12, 19.5, 12, "0.55")),
    coin: icon(
      c(12, 12, 8),
      l(12, 7.5, 12, 16.5),
      p("M14.2 9.5h-3a1.5 1.5 0 0 0 0 3h1.6a1.5 1.5 0 0 1 0 3H9.5"),
    ),
    mask: icon(
      // Noir domino mask
      r(3.5, 8.5, 17, 7, 3.5),
      c(8.5, 12, 1.4, { fill: "currentColor" }),
      c(15.5, 12, 1.4, { fill: "currentColor" }),
    ),
    anvil: icon(
      // Industrial wrench
      p(
        "M15.5 4.5a4.2 4.2 0 0 0-3.8 6l-6.4 6.4a1.5 1.5 0 0 0 2.1 2.1l6.4-6.4a4.2 4.2 0 0 0 5.7-5.7l-2.4 2.4-2.4-2.4 2.4-2.4a4.2 4.2 0 0 0-1.6 0Z",
      ),
    ),
    orb: icon(
      // Radar dome / signal dish
      c(12, 11, 6.2),
      p("M12 11 16.2 7.5"),
      c(12, 11, 2.5, { opacity: "0.45" }),
      l(8, 19.8, 16, 19.8),
    ),
    chains: icon(
      // Handcuffs / linked rings
      c(8.2, 14, 3.8),
      c(15.8, 14, 3.8),
      p("M9.5 10.4 12 8l2.5 2.4"),
    ),
    cross: icon(
      // Medical / tactical cross
      p("M9.5 4.5h5v5h5v5h-5v5h-5v-5h-5v-5h5v-5Z"),
    ),
    frost: icon(l(12, 4, 12, 20), l(5, 8, 19, 16), l(19, 8, 5, 16)),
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
    major_city: icon(p("M4 20h16M6 20V8h4v12M10 20V4h4v16M14 20v-9h4v9"), l(12, 2, 12, 4)),
    city: icon(p("M4 20h16M6 20V7h5v13M13 20v-9h5v9"), l(8.5, 10, 8.5, 16, "0.6")),
    town: icon(r(5, 9, 6, 11), r(13, 12, 6, 8), p("M4.5 9 8 5.5 11.5 9")),
    village: icon(p("M4 13 9 8l5 5v7H4v-7Z"), p("M14 14.5 17.5 11l3.5 3.5V20h-7")),
    fortress: icon(p("M5 20V10h3.5V6h7v4H19v10H5Z"), l(12, 3, 12, 6)),
    castle: icon(r(5, 7, 14, 13, 1), p("M8 7V4.5h8V7"), l(9.5, 12, 14.5, 12)),
    tower: icon(r(8.5, 6, 7, 14), l(12, 2.5, 12, 6), l(10.5, 10, 13.5, 10)),
    temple: icon(
      p("M4 9.5 12 4l8 5.5H4Z"),
      l(6.5, 9.5, 6.5, 18.5),
      l(12, 9.5, 12, 18.5),
      l(17.5, 9.5, 17.5, 18.5),
      l(4, 19, 20, 19),
    ),
    shrine: icon(poly("12 4 18 12 12 20 6 12"), c(12, 12, 2, { fill: "currentColor" })),
    tavern: icon(p("M6 6h12l-5 6.5V19M9 19h6"), l(8.5, 9, 15.5, 9, "0.6")),
    market: icon(p("M4 9.5 6 5h12l2 4.5H4Z"), p("M5.5 9.5V19.5h13V9.5"), r(10, 13.5, 4, 6)),
    academy: icon(poly("12 4.5 21 9 12 13.5 3 9"), p("M6.5 11.2v5.3c2 1.5 9 1.5 11 0v-5.3")),
    port: icon(c(12, 6, 2), l(12, 8, 12, 20), l(8, 11, 16, 11), p("M5.5 15a6.5 6.5 0 0 0 13 0")),
    bridge: icon(
      l(3, 15, 21, 15),
      p("M4 15c2.5-5 5.5-5 8 0 2.5-5 5.5-5 8 0"),
      l(4, 18.5, 20, 18.5, "0.6"),
    ),
    camp: icon(poly("12 5 20 19 4 19"), l(12, 12, 12, 19)),
    dungeon: icon(r(5, 5, 14, 15, 1.5), l(9.5, 5, 9.5, 20), l(14.5, 5, 14.5, 20), l(5, 12, 19, 12)),
    cave: icon(p("M3.5 19.5 7 7.5 12 5l5 2.5 3.5 12H16v-5a4 4 0 0 0-8 0v5H3.5Z")),
    ruin: icon(p("M5 19.5V8l3.5 2V6.5l4 3.5V19.5M15.5 19.5v-7l3.5-2v9"), l(3.5, 19.5, 20.5, 19.5)),
    landmark: icon(poly("12 3.5 15 19.5 9 19.5"), l(6.5, 19.5, 17.5, 19.5)),
    graveyard: icon(
      p("M7.5 19.5v-8a4.5 4.5 0 0 1 9 0v8"),
      l(5, 19.5, 19, 19.5),
      l(12, 9.5, 12, 14.5),
      l(10, 11.5, 14, 11.5),
    ),
    battlefield: icon(c(12, 12, 7), l(12, 3, 12, 21), l(3, 12, 21, 12)),
    forest: icon(
      c(9.5, 10.5, 4.2),
      c(15, 11.5, 3.6),
      l(9.5, 14.7, 9.5, 19.5),
      l(15, 15.1, 15, 19.5),
      l(5.5, 19.5, 19, 19.5),
    ),
    mountain: icon(poly("3.5 19 10.5 6 15.5 14.5 18 10.5 21 19")),
    lake: icon(p("M4 10c2.5-2 5 2 8 0s5.5-2 8 0"), p("M4 15c2.5-2 5 2 8 0s5.5-2 8 0")),
    curiosity: icon(
      r(4.5, 4.5, 15, 15, 2),
      p("M9.8 9.5a2.2 2.2 0 0 1 4.4.8c0 1.6-2.2 2-2.2 3.4"),
      c(12, 16.5, 0.8, { fill: "currentColor" }),
    ),
    region: icon(r(4, 5, 16, 14, 1.5), l(10, 5, 10, 19, "0.6"), l(4, 12, 20, 12, "0.6")),
    enemy: icon(
      poly("12 3.8 20.5 19 3.5 19"),
      l(12, 9.5, 12, 13.8),
      c(12, 16.5, 0.8, { fill: "currentColor" }),
    ),
    custom: icon(p("M12 21s-6-5.2-6-10.5a6 6 0 1 1 12 0C18 15.8 12 21 12 21Z"), c(12, 10.5, 2.2)),
  }),
});
