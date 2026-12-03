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
      // Service dog collar tag & paw
      c(12, 13.5, 6.2),
      p("M9.8 7.6V5.5a2.2 2.2 0 0 1 4.4 0v2.1"),
      c(12, 13.5, 2.1, { fill: "currentColor", opacity: "0.25" }),
    ),
    "world-map": icon(
      // Street-grid atlas with route pin
      r(3.5, 4.5, 17, 15, 1.5),
      l(9.2, 4.5, 9.2, 19.5, "0.5"),
      l(14.8, 4.5, 14.8, 19.5, "0.5"),
      l(3.5, 10, 20.5, 10, "0.5"),
      l(3.5, 14.8, 20.5, 14.8, "0.5"),
      p("M6.4 16.8 11.8 12.2l5.8-4.8"),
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
    close: icon(l(6, 6, 18, 18), l(18, 6, 6, 18)),
    check: icon(p("M5 12.5 9.8 17.3 19 6.8")),
    link: icon(
      p("M9.5 14.5 14.5 9.5"),
      p("M11 7.5 13 5.5a3.5 3.5 0 0 1 5 5l-2 2"),
      p("M13 16.5 11 18.5a3.5 3.5 0 0 1-5-5l2-2"),
    ),
    download: icon(l(12, 4, 12, 15), p("M7.5 10.8 12 15.3l4.5-4.5"), l(5, 19.5, 19, 19.5)),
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
    highlight: icon(p("M15.2 4.5 19.5 8.8 10.8 17.5H6.5v-4.3l8.7-8.7Z"), l(4.5, 20, 19.5, 20)),
    "list-menu": icon(
      l(5, 7, 6.5, 7),
      l(5, 12, 6.5, 12),
      l(5, 17, 6.5, 17),
      l(9.5, 7, 19.5, 7),
      l(9.5, 12, 19.5, 12),
      l(9.5, 17, 19.5, 17),
    ),

    // Modern / Art Deco faction & status emblems
    shield: icon(
      p("M12 3.2 5.2 6v5.4c0 4.3 2.8 7.5 6.8 9.4 4-1.9 6.8-5.1 6.8-9.4V6L12 3.2Z"),
      p("M8.5 11.2 12 8.2l3.5 3-3.5 3-3.5-3Z", { fill: "currentColor", opacity: "0.28" }),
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
});
