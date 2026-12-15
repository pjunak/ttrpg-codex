import emptyArchiveUrl from "./medieval/art/empty-archive.webp";
import emptyGraphUrl from "./medieval/art/empty-graph.webp";
import fallbackCharacterUrl from "./medieval/art/fallback-character.webp";
import fallbackCompanionUrl from "./medieval/art/fallback-companion.webp";
import fallbackPartyUrl from "./medieval/art/fallback-party.webp";
import loadingSealUrl from "./medieval/art/loading-seal.webp";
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
  Object.freeze({ paths: Object.freeze(paths) });

/**
 * Medieval illuminated-engraving icon pack.
 * Every SVG is drawn on a 24x24 grid with consistent 1.65 stroke geometry and
 * pointed heraldic/archaic silhouettes that stay crisp from 14px to 24px.
 */
export const medievalIconPack: IconPack = Object.freeze({
  id: "medieval",
  icons: Object.freeze({
    // Navigation & collections
    overview: icon(
      // Medieval keep / hall roof with pointed gable & arched doorway
      p("M3 10.5 12 3.5l9 7"),
      p("M5.5 9v10.5h13V9"),
      p("M9.5 19.5v-5a2.5 2.5 0 0 1 5 0v5"),
      p("M12 3.5v-1.2"),
    ),
    party: icon(
      // Heraldic heater shield with center ridge and diamond boss
      p("M12 3 5 5.6v5.7c0 4.6 3 8 7 9.7 4-1.7 7-5.1 7-9.7V5.6L12 3Z"),
      l(12, 3.5, 12, 20.4, "0.45"),
      p("M12 8.2 14.3 11 12 13.8 9.7 11 12 8.2Z", { fill: "currentColor", opacity: "0.22" }),
    ),
    characters: icon(
      // Cloaked medieval traveler / hooded bust
      p(
        "M12 4.2c-2.6 0-4.4 2.1-4.8 4.8l-.6 3.2c1.4-.6 2.8-.9 5.4-.9s4 .3 5.4.9l-.6-3.2c-.4-2.7-2.2-4.8-4.8-4.8Z",
      ),
      p("M9.6 8.5c0 1.8 1.1 3.1 2.4 3.1s2.4-1.3 2.4-3.1"),
      p("M4.8 19.8c1-3.3 3.7-5.2 7.2-5.2s6.2 1.9 7.2 5.2"),
    ),
    locations: icon(
      // Cartographer's medieval spire pin
      p("M12 21s-6.5-5.5-6.5-11a6.5 6.5 0 1 1 13 0c0 5.5-6.5 11-6.5 11Z"),
      p("M12 7.4 14.4 10 12 12.6 9.6 10 12 7.4Z"),
    ),
    events: icon(
      // Ornate medieval hourglass
      p("M6.5 3.5h11"),
      p("M6.5 20.5h11"),
      p("M8 3.5v2.7c0 2.5 2.1 4.2 4 5.8 1.9-1.6 4-3.3 4-5.8V3.5"),
      p("M8 20.5v-2.7c0-2.5 2.1-4.2 4-5.8 1.9 1.6 4 3.3 4 5.8v2.7"),
      p("M10 18.2h4l-2-2.6-2 2.6Z", { fill: "currentColor", opacity: "0.3" }),
    ),
    mysteries: icon(
      // Veiled crescent / enigmatic key-question sigil
      p("M9.2 8.4a3.1 3.1 0 0 1 5.9 1.2c0 2.2-3.1 2.6-3.1 4.8"),
      c(12, 18.2, 0.9, { fill: "currentColor" }),
      p("M4.5 5.5 6 7M19.5 5.5 18 7M12 2.6v1.4", { opacity: "0.5" }),
    ),
    factions: icon(
      // Heraldic swallowtail guild banner
      l(6.5, 3, 6.5, 21),
      p("M6.5 4.5h11.5l-2.4 4.2 2.4 4.3H6.5"),
      p("M11.2 7.2 12.6 8.7 11.2 10.2 9.8 8.7Z", { fill: "currentColor", opacity: "0.28" }),
    ),
    pantheon: icon(
      // Celestial eight-point radiant star
      p("M12 2.5 14 9.5 21 12l-7 2.5L12 21.5 10 14.5 3 12l7-2.5L12 2.5Z"),
      l(6.4, 6.4, 8.6, 8.6, "0.55"),
      l(17.6, 6.4, 15.4, 8.6, "0.55"),
      l(6.4, 17.6, 8.6, 15.4, "0.55"),
      l(17.6, 17.6, 15.4, 15.4, "0.55"),
    ),
    artifacts: icon(
      // Ornate medieval skeleton key
      c(8.2, 9.2, 4),
      c(8.2, 9.2, 1.3, { opacity: "0.45" }),
      p("M11.2 12.1 20 20.5"),
      p("M16.5 17.2 18.7 15"),
      p("M18.3 19 20.5 16.8"),
    ),
    history: icon(
      // Unrolled wax-sealed parchment scroll
      p("M7 4.5h11.5a2 2 0 0 1 0 4H17v11a2 2 0 0 1-2 2H5.5a2 2 0 0 1 0-4H7v-11a2 2 0 0 1 0-2Z"),
      p("M7 4.5a2 2 0 0 0-2 2v11"),
      l(10, 9.5, 14.5, 9.5, "0.65"),
      l(10, 12.8, 14.5, 12.8, "0.65"),
      l(10, 16, 12.8, 16, "0.65"),
    ),
    companions: icon(
      // Heraldic wolf/hound paw print
      p(
        "M12 13.2c-2.6 0-4.7 2-4.7 4.2 0 1.3 1.1 2.2 2.4 2.2 1 0 1.7-.4 2.3-.4s1.3.4 2.3.4c1.3 0 2.4-.9 2.4-2.2 0-2.2-2.1-4.2-4.7-4.2Z",
      ),
      c(6.2, 10.6, 1.6),
      c(9.8, 7.6, 1.7),
      c(14.2, 7.6, 1.7),
      c(17.8, 10.6, 1.6),
    ),
    "world-map": icon(
      // Folded parchment chart with compass path
      p("M3.5 6.2 9 4l6 2.2 5.5-2.2v13.8L15 20l-6-2.2-5.5 2.2V6.2Z"),
      l(9, 4, 9, 17.8, "0.65"),
      l(15, 6.2, 15, 20, "0.65"),
    ),
    graph: icon(
      // Mind palace / constellation web
      c(12, 6, 2.3),
      c(5.5, 17, 2.3),
      c(18.5, 17, 2.3),
      l(10.7, 8, 6.8, 15),
      l(13.3, 8, 17.2, 15),
      l(7.8, 17, 16.2, 17, "0.6"),
    ),
    addons: icon(
      // Interlocking runic medallion / module puzzle
      p(
        "M10 4.5h4a1.5 1.5 0 0 1 1.5 1.5v1.3a2 2 0 1 1 0 3.4V12a1.5 1.5 0 0 1 1.5 1.5v1.2a2 2 0 1 1 0 3.4V19a1.5 1.5 0 0 1-1.5 1.5H10A1.5 1.5 0 0 1 8.5 19v-1.3a2 2 0 1 1 0-3.4V12A1.5 1.5 0 0 1 7 10.5V9.3a2 2 0 1 1 0-3.4V6A1.5 1.5 0 0 1 8.5 4.5H10Z",
      ),
    ),

    // Shell & settings categories
    search: icon(
      // Brass medieval magnifying loupe
      c(10.5, 10.5, 6.2),
      p("M15.1 15.1 20.5 20.5"),
      p("M8 8.2a3.3 3.3 0 0 1 3.6-.8", { opacity: "0.45" }),
    ),
    dm: icon(
      // Crowned Game Master shield
      p("M12 4.8 5.2 7.2v4.9c0 4.2 2.8 7.3 6.8 8.9 4-1.6 6.8-4.7 6.8-8.9V7.2L12 4.8Z"),
      p("M8.6 13.5 9.4 9.6 12 11.4l2.6-1.8.8 3.9H8.6Z"),
    ),
    settings: icon(
      // Astrolabe / clockwork gear
      c(12, 12, 3.2),
      p(
        "M12 3v2.3M12 18.7V21M3 12h2.3M18.7 12H21M5.6 5.6l1.7 1.7M16.7 16.7l1.7 1.7M18.4 5.6l-1.7 1.7M7.3 16.7l-1.7 1.7",
      ),
      c(12, 12, 6.6, { opacity: "0.45" }),
    ),
    appearance: icon(
      // Sun and crescent moon dial
      c(12, 12, 8.2),
      p("M12 3.8a8.2 8.2 0 0 1 0 16.4V3.8Z", { fill: "currentColor", opacity: "0.24" }),
      l(12, 3.8, 12, 20.2),
    ),
    branding: icon(
      // Heraldic dragon-eye crest / royal sigil
      p("M3.2 12C6 7.4 8.9 5.5 12 5.5S18 7.4 20.8 12C18 16.6 15.1 18.5 12 18.5S6 16.6 3.2 12Z"),
      c(12, 12, 3.2),
      p("M12 9.6c.7 1.5.7 3.3 0 4.8-.7-1.5-.7-3.3 0-4.8Z", { fill: "currentColor" }),
    ),
    sidebar: icon(
      // Cartographer's compass rose
      c(12, 12, 8.5),
      p("M15.8 8.2 13.6 13.6 8.2 15.8l2.2-5.4 5.4-2.2Z"),
      c(12, 12, 0.8, { fill: "currentColor" }),
    ),
    sessions: icon(
      // Illuminated console / ledger screen
      p(
        "M4 5.5h16a1.5 1.5 0 0 1 1.5 1.5v8.5A1.5 1.5 0 0 1 20 17H4a1.5 1.5 0 0 1-1.5-1.5V7A1.5 1.5 0 0 1 4 5.5Z",
      ),
      p("M8.5 20.5h7"),
      l(12, 17, 12, 20.5),
      l(7, 10, 10.5, 10, "0.55"),
      l(7, 13, 14, 13, "0.55"),
    ),
    recovery: icon(
      // Wax-sealed archive chest / coffer
      p("M4 9.5h16v9a1.5 1.5 0 0 1-1.5 1.5h-13A1.5 1.5 0 0 1 4 18.5v-9Z"),
      p("M3.5 9.5C3.5 6.4 6 4.5 12 4.5s8.5 1.9 8.5 5"),
      p("M10 9.5v3.2a2 2 0 0 0 4 0V9.5"),
      l(7.5, 4.9, 7.5, 20, "0.4"),
      l(16.5, 4.9, 16.5, 20, "0.4"),
    ),
    language: icon(
      // Illuminated script tablet with runic A and scroll glyph
      p("M4 18.5 8.2 6h1.6l4.2 12.5"),
      l(5.6, 14.2, 12.4, 14.2),
      p("M14.5 7.5h5.5"),
      p("M17.2 5v2.5c0 4.2-1.8 7.5-4.8 9.8"),
      p("M15.2 11.2c1.2 2.2 2.8 4.2 5 5.6", { opacity: "0.7" }),
    ),
    menu: icon(
      // Three medieval ledger bars with diamond end-cap
      l(4, 6.5, 20, 6.5),
      l(4, 12, 20, 12),
      l(4, 17.5, 20, 17.5),
    ),
    eye: icon(
      // Watcher's eye (player preview)
      p("M2.8 12C5.4 7.7 8.5 6 12 6s6.6 1.7 9.2 6c-2.6 4.3-5.7 6-9.2 6s-6.6-1.7-9.2-6Z"),
      c(12, 12, 2.8),
    ),

    // Actions, metadata & status
    edit: icon(
      // Feather quill pen
      p(
        "M20.2 3.8c-4.5.3-8.6 2.8-11.2 7.2L6.5 15l-.8 4.2 4.2-.8 4-2.5c4.4-2.6 6.9-6.7 7.2-11.2a.8.8 0 0 0-.9-.9Z",
      ),
      p("M5.7 19.2 14.5 10.4", { opacity: "0.55" }),
      l(4, 20.5, 9, 20.5, "0.5"),
    ),
    delete: icon(
      // Medieval iron disposal urn / bin
      l(4.5, 6.5, 19.5, 6.5),
      p("M9 6.5V4.8A1.3 1.3 0 0 1 10.3 3.5h3.4A1.3 1.3 0 0 1 15 4.8v1.7"),
      p("M6.5 6.5l1 12.5a1.5 1.5 0 0 0 1.5 1.5h6a1.5 1.5 0 0 0 1.5-1.5l1-12.5"),
      l(10, 10.2, 10, 16.5, "0.65"),
      l(14, 10.2, 14, 16.5, "0.65"),
    ),
    add: icon(l(12, 4.5, 12, 19.5), l(4.5, 12, 19.5, 12)),
    minus: icon(l(5, 12, 19, 12)),
    close: icon(l(6, 6, 18, 18), l(18, 6, 6, 18)),
    check: icon(p("M4.8 12.8 9.6 17.6 19.2 6.8")),
    link: icon(
      // Forged iron chain links
      p("M10.2 13.8a3.8 3.8 0 0 0 5.4 0l3.1-3.1a3.8 3.8 0 0 0-5.4-5.4l-1.6 1.6"),
      p("M13.8 10.2a3.8 3.8 0 0 0-5.4 0l-3.1 3.1a3.8 3.8 0 0 0 5.4 5.4l1.6-1.6"),
    ),
    download: icon(
      // Archive downward arrow into tray
      l(12, 4, 12, 15),
      p("M7.5 10.8 12 15.3l4.5-4.5"),
      p("M4.5 16.5v2.2A1.3 1.3 0 0 0 5.8 20h12.4a1.3 1.3 0 0 0 1.3-1.3v-2.2"),
    ),
    upload: icon(
      // Rising spearhead arrow from coffer tray
      l(12, 15.5, 12, 4.5),
      p("M7.5 9 12 4.5 16.5 9"),
      p("M4.5 16.5v2.2A1.3 1.3 0 0 0 5.8 20h12.4a1.3 1.3 0 0 0 1.3-1.3v-2.2"),
    ),
    move: icon(
      // Four-way compass arrows
      l(12, 3.5, 12, 20.5),
      l(3.5, 12, 20.5, 12),
      p("M9.2 6.3 12 3.5l2.8 2.8"),
      p("M9.2 17.7 12 20.5l2.8-2.8"),
      p("M6.3 9.2 3.5 12l2.8 2.8"),
      p("M17.7 9.2 20.5 12l-2.8 2.8"),
    ),
    target: icon(
      // Cartographer's crosshair reticle
      c(12, 12, 6.2),
      c(12, 12, 1.5, { fill: "currentColor" }),
      l(12, 2.8, 12, 6.5),
      l(12, 17.5, 12, 21.2),
      l(2.8, 12, 6.5, 12),
      l(17.5, 12, 21.2, 12),
    ),
    globe: icon(
      // Armillary sphere / world globe
      c(12, 12, 8.5),
      p("M12 3.5c2.6 2.3 4 5.3 4 8.5s-1.4 6.2-4 8.5c-2.6-2.3-4-5.3-4-8.5s1.4-6.2 4-8.5Z"),
      l(3.8, 12, 20.2, 12),
      p("M5.5 7.5c2 .9 4.2 1.3 6.5 1.3s4.5-.4 6.5-1.3", { opacity: "0.55" }),
      p("M5.5 16.5c2-.9 4.2-1.3 6.5-1.3s4.5.4 6.5 1.3", { opacity: "0.55" }),
    ),
    clock: icon(
      // Medieval astronomical dial clock
      c(12, 12, 8.5),
      p("M12 7v5.2l3.4 2.1"),
      l(12, 3.5, 12, 5, "0.55"),
      l(12, 19, 12, 20.5, "0.55"),
    ),
    candle: icon(
      // Taper candle & flame for last session
      p("M12 3.2c1.6 1.9 2.3 3.2 2.3 4.4a2.3 2.3 0 0 1-4.6 0c0-1.2.7-2.5 2.3-4.4Z"),
      p("M9 11.2h6v8.5H9v-8.5Z"),
      l(6.5, 19.7, 17.5, 19.7),
      l(12, 9.9, 12, 11.2),
    ),
    crown: icon(
      // Sovereign three-point medieval crown
      p("M3.8 17.5 5.2 8l4.2 3.6L12 6.2l2.6 5.4L18.8 8l1.4 9.5H3.8Z"),
      l(4.5, 20, 19.5, 20, "0.6"),
    ),
    heart: icon(
      // Heraldic pointed heart
      p(
        "M12 19.8S4.2 15 4.2 9.4A4.2 4.2 0 0 1 12 7.2a4.2 4.2 0 0 1 7.8 2.2c0 5.6-7.8 10.4-7.8 10.4Z",
      ),
    ),
    flag: icon(
      // Medieval pennant flag
      l(6.2, 3.5, 6.2, 20.5),
      p("M6.2 4.8h12.2l-3.6 3.7 3.6 3.7H6.2"),
    ),
    skull: icon(
      // Engraved memento mori skull
      p(
        "M12 3.8c-4.2 0-7.2 2.9-7.2 6.8 0 2.3 1.1 4.1 2.7 5.2v2.4a1.2 1.2 0 0 0 1.2 1.2h6.6a1.2 1.2 0 0 0 1.2-1.2v-2.4c1.6-1.1 2.7-2.9 2.7-5.2 0-3.9-3-6.8-7.2-6.8Z",
      ),
      c(9.4, 10.8, 1.3, { fill: "currentColor" }),
      c(14.6, 10.8, 1.3, { fill: "currentColor" }),
      l(10.5, 19.4, 10.5, 17, "0.65"),
      l(13.5, 19.4, 13.5, 17, "0.65"),
    ),
    sparkle: icon(
      // Four-point medieval star seal
      p("M12 3 14.2 9.8 21 12l-6.8 2.2L12 21l-2.2-6.8L3 12l6.8-2.2L12 3Z"),
    ),
    warning: icon(
      // Heraldic warning triangle
      p("M12 3.8 20.5 19H3.5L12 3.8Z"),
      l(12, 9.5, 12, 13.8),
      c(12, 16.5, 0.7, { fill: "currentColor" }),
    ),
    "split-pane": icon(
      // Open split folio / dual pane
      p("M4 5h16a1 1 0 0 1 1 1v12a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V6a1 1 0 0 1 1-1Z"),
      l(12, 5, 12, 19),
    ),
    "chevron-down": icon(p("M6.5 9.2 12 14.8l5.5-5.6")),
    "chevron-right": icon(p("M9.2 6.5 14.8 12l-5.6 5.5")),
    "arrow-left": icon(l(19.5, 12, 5, 12), p("M10.5 6.5 5 12l5.5 5.5")),
    "arrow-right": icon(l(4.5, 12, 19, 12), p("M13.5 6.5 19 12l-5.5 5.5")),
    "arrow-up": icon(l(12, 19.5, 12, 5), p("M6.5 10.5 12 5l5.5 5.5")),
    "arrow-down": icon(l(12, 4.5, 12, 19), p("M6.5 13.5 12 19l5.5-5.5")),
    highlight: icon(
      // Illuminated highlighter nib & bar
      p("M15.2 4.5 19.5 8.8 10.8 17.5H6.5v-4.3l8.7-8.7Z"),
      l(4.5, 20, 19.5, 20),
    ),
    "list-menu": icon(
      // Chronicle bullet lines
      c(5, 7, 1, { fill: "currentColor" }),
      c(5, 12, 1, { fill: "currentColor" }),
      c(5, 17, 1, { fill: "currentColor" }),
      l(9, 7, 19.5, 7),
      l(9, 12, 19.5, 12),
      l(9, 17, 19.5, 17),
    ),
    more: icon(
      // Three heraldic lozenges
      poly("6 10.3 7.7 12 6 13.7 4.3 12", { fill: "currentColor" }),
      poly("12 10.3 13.7 12 12 13.7 10.3 12", { fill: "currentColor" }),
      poly("18 10.3 19.7 12 18 13.7 16.3 12", { fill: "currentColor" }),
    ),
    refresh: icon(p("M19.2 10A7.5 7.5 0 1 0 18 16.2"), p("M19.5 5.5V10H15")),
    undo: icon(p("M5 9.5h8.5a5.5 5.5 0 0 1 0 11H10"), p("M9 5.5 5 9.5l4 4")),
    redo: icon(p("M19 9.5h-8.5a5.5 5.5 0 0 0 0 11H14"), p("M15 5.5 19 9.5l-4 4")),
    external: icon(
      p("M14 4.5h5.5V10"),
      l(10.5, 13.5, 19.5, 4.5),
      p("M18 13.5v4.5a1.5 1.5 0 0 1-1.5 1.5h-11A1.5 1.5 0 0 1 4 18V7a1.5 1.5 0 0 1 1.5-1.5H10"),
    ),
    expand: icon(
      p("M14.5 4.5h5v5"),
      p("M9.5 19.5h-5v-5"),
      l(19.5, 4.5, 13.5, 10.5),
      l(4.5, 19.5, 10.5, 13.5),
    ),
    info: icon(c(12, 12, 8.5), l(12, 11, 12, 16.5), c(12, 7.8, 0.85, { fill: "currentColor" })),
    copy: icon(
      r(8.5, 8.5, 11, 11, 1.5),
      p("M15.5 8.5V6A1.5 1.5 0 0 0 14 4.5H6A1.5 1.5 0 0 0 4.5 6v8A1.5 1.5 0 0 0 6 15.5h2.5"),
    ),
    grip: icon(
      c(9, 6.5, 1.1, { fill: "currentColor" }),
      c(15, 6.5, 1.1, { fill: "currentColor" }),
      c(9, 12, 1.1, { fill: "currentColor" }),
      c(15, 12, 1.1, { fill: "currentColor" }),
      c(9, 17.5, 1.1, { fill: "currentColor" }),
      c(15, 17.5, 1.1, { fill: "currentColor" }),
    ),
    swap: icon(
      l(5, 8.5, 19, 8.5),
      p("M15.5 5 19 8.5 15.5 12"),
      l(19, 15.5, 5, 15.5),
      p("M8.5 12 5 15.5 8.5 19"),
    ),
    filter: icon(p("M4 5.5h16l-6.2 6.8v5.2l-3.6 1.8v-7L4 5.5Z")),
    send: icon(p("M20.5 4.5 11 13.8"), p("M20.5 4.5 14.2 20l-3.2-6.2L4 10.5 20.5 4.5Z")),
    backspace: icon(
      p("M9 6h10a1.5 1.5 0 0 1 1.5 1.5v9A1.5 1.5 0 0 1 19 18H9l-5.5-6L9 6Z"),
      l(12, 9.5, 16.5, 14.5),
      l(16.5, 9.5, 12, 14.5),
    ),
    route: icon(
      c(6.5, 6.5, 2.2),
      c(17.5, 17.5, 2.2),
      p("M8.7 6.5h4.8a2.8 2.8 0 0 1 0 5.6h-3a2.8 2.8 0 0 0 0 5.4h4.8"),
    ),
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

    // TTRPG rules, compendium & character sheet
    class: icon(
      // Hooded cloak and adventurer mantle
      p(
        "M12 3.5c-3.5 0-6 2.8-6 6.5 0 2.1.8 4 1.8 5.2L5 20.5h14l-2.8-5.3c1-1.2 1.8-3.1 1.8-5.2 0-3.7-2.5-6.5-6-6.5Z",
      ),
      c(12, 10.2, 2.3),
      l(12, 14.5, 12, 20.5),
    ),
    subclass: icon(
      // Heraldic compass star
      poly("12 2.5 14.5 9.5 21.5 12 14.5 14.5 12 21.5 9.5 14.5 2.5 12 9.5 9.5"),
      c(12, 12, 1.5, { fill: "currentColor" }),
    ),
    feature: icon(
      // Faceted ability crest
      poly("12 3 20 12 12 21 4 12"),
      poly("12 7.5 15.8 12 12 16.5 8.2 12", { fill: "currentColor", opacity: "0.22" }),
    ),
    species: icon(
      // Elven head in profile with a pointed ear
      p(
        "M14.5 20.5v-3c1.8-1 3-2.9 3-5.2 0-3.6-2.9-6.3-6.4-6.3-3.2 0-5.9 2.3-6.3 5.5L3.5 14h1.7v2.2c0 1 .8 1.8 1.8 1.8H9v2.5",
      ),
      p("M15.6 11.4c1.1-2.1 2.8-3.9 5-5.2-.3 2.6-1.3 4.8-3.1 6.5"),
    ),
    background: icon(
      // Wax-sealed chronicle scroll
      p("M6.5 4.5h11a2 2 0 0 1 2 2v11a2 2 0 0 1-2 2h-11"),
      p("M6.5 4.5a2 2 0 0 0-2 2v11a2 2 0 0 0 2 2 2 2 0 0 0 2-2v-11a2 2 0 0 0-2-2Z"),
      l(11, 9, 16.5, 9, "0.65"),
      l(11, 12.5, 16.5, 12.5, "0.65"),
      l(11, 16, 14.5, 16, "0.65"),
    ),
    feat: icon(
      // Laurel-framed mastery medal
      c(12, 10, 5.5),
      poly("12 6.8 13 9 15.3 9.2 13.6 10.8 14.1 13 12 11.8 9.9 13 10.4 10.8 8.7 9.2 11 9"),
      p("M9 14.8 7.5 21 12 18.8 16.5 21 15 14.8"),
    ),
    spell: icon(
      // Arcane starburst with orbiting motes
      p("M12 3c.9 4.8 4.2 8.1 9 9-4.8.9-8.1 4.2-9 9-.9-4.8-4.2-8.1-9-9 4.8-.9 8.1-4.2 9-9Z"),
      c(18.5, 5.5, 1, { fill: "currentColor" }),
      c(5.5, 18.5, 0.9, { fill: "currentColor" }),
    ),
    armor: icon(
      // Forged medieval cuirass / breastplate
      p(
        "M8.5 4.5c1 .9 2.2 1.4 3.5 1.4s2.5-.5 3.5-1.4l3 1.5c-1 2-1.2 4-.6 6.2L16.5 16l1.4 3.5c-3.9 1.1-7.9 1.1-11.8 0L7.5 16l-1.4-3.8c.6-2.2.4-4.2-.6-6.2l3-1.5Z",
      ),
      p("M8.6 9.2c1 1.2 2.1 1.8 3.4 1.8s2.4-.6 3.4-1.8", { opacity: "0.55" }),
      l(12, 11, 12, 16.6, "0.55"),
      p("M7.5 16c3 .9 6 .9 9 0", { opacity: "0.55" }),
    ),
    weapon: icon(
      // Crossed medieval longswords
      p("M5 5l11 11M19 5 8 16"),
      p("M5 5h3.5M5 5v3.5M19 5h-3.5M19 5v3.5"),
      p("M14 18l4-4M10 18l-4-4M17.5 19.5 16 18M6.5 19.5 8 18"),
    ),
    gear: icon(
      // Buckled adventurer's pack
      p("M7 9a5 5 0 0 1 10 0v9.5a2 2 0 0 1-2 2H9a2 2 0 0 1-2-2V9Z"),
      p("M9.5 5.2V4a2.5 2.5 0 0 1 5 0v1.2"),
      p("M7 11.5h10"),
      r(10.5, 11.5, 3, 3, 0.6),
    ),
    tool: icon(
      // Forge hammer and tongs
      p("M7 4.5h8l2 2.5-2 2.5H7V4.5Z"),
      l(10.5, 9.5, 10.5, 20),
      p("M8.5 20h4"),
      p("M15.5 12.5 19.5 19.5"),
    ),
    pack: icon(
      // Iron-banded supply chest
      r(4, 7, 16, 12.5, 1.5),
      l(4, 11.5, 20, 11.5),
      l(9, 7, 9, 19.5, "0.55"),
      l(15, 7, 15, 19.5, "0.55"),
      r(10.7, 10.3, 2.6, 3, 0.4),
    ),
    mount: icon(
      // Heraldic charger / knight silhouette
      p(
        "M7 20h10.5M8.5 20c0-3.5 1.5-5.5 3.5-7l-3.5-.5-1.5-2.5 3.5-4.5L13 4l2.5 1.5c1.5 1.2 2 3.2 1.5 6-.5 2.5-1.5 5-1.5 8.5",
      ),
      c(12.2, 7.5, 0.7, { fill: "currentColor" }),
    ),
    poison: icon(
      // Stoppered apothecary poison vial
      p("M9.5 4h5M10.5 4v3.8L6.2 15.5a3 3 0 0 0 2.6 4.5h6.4a3 3 0 0 0 2.6-4.5L13.5 7.8V4"),
      p("M7.5 14.5c1.5-1 3 1 4.5 0s3-1 4.5 0", { opacity: "0.65" }),
      c(10.5, 17.2, 0.7, { fill: "currentColor" }),
      c(13.8, 16.8, 0.6, { fill: "currentColor" }),
    ),
    "magic-item": icon(
      // Jeweled signet ring with faceted crown gem
      c(12, 14.5, 5.5),
      poly("12 3.5 15.2 6.8 12 9 8.8 6.8"),
      l(12, 2, 12, 3),
    ),
    monster: icon(
      // Horned heraldic dragon crest
      p("M7.5 8.5 5 4.5l4.2 1.8M16.5 8.5 19 4.5l-4.2 1.8"),
      p("M8 7.5 12 6l4 1.5 2.2 5.2-3 4.3L12 20l-3.2-3-3-4.3L8 7.5Z"),
      c(10, 11.2, 0.8, { fill: "currentColor" }),
      c(14, 11.2, 0.8, { fill: "currentColor" }),
      p("M10.5 15.5 12 16.8l1.5-1.3"),
    ),
    rule: icon(
      // Open leather-bound rulebook
      p("M12 6.5c-2.2-1.5-5-2-8-1.5v13c3-.5 5.8 0 8 1.5 2.2-1.5 5-2 8-1.5V5c-3-.5-5.8 0-8 1.5Z"),
      l(12, 6.5, 12, 19.5),
      l(6.5, 9.5, 9.5, 9.5, "0.65"),
      l(14.5, 9.5, 17.5, 9.5, "0.65"),
    ),
    library: icon(
      // Standing archive tomes
      r(4, 5, 4.5, 14, 0.6),
      r(9.8, 4, 4.5, 15, 0.6),
      p("M15.8 5.5 19.8 6.5 18 19.5 14 18.5Z"),
    ),
    bolt: icon(
      // Heraldic thunderbolt
      poly("13.2 3 5.5 13.2 11.5 13.2 10.2 21 18.5 10.8 12.5 10.8"),
    ),
    speed: icon(
      // Winged swift double chevrons
      p("M5.5 7 11 12l-5.5 5"),
      p("M12.5 7 18 12l-5.5 5"),
      l(3.5, 12, 9.5, 12, "0.55"),
    ),
    abilities: icon(
      // Illuminated three-pillar attribute bars
      r(4.5, 11.5, 3.5, 8, 0.6),
      r(10.2, 5, 3.5, 14.5, 0.6),
      r(16, 8.5, 3.5, 11, 0.6),
    ),
    concentration: icon(
      // Focused mind diamond eye
      poly("12 3.5 20.5 12 12 20.5 3.5 12"),
      c(12, 12, 2.6),
      c(12, 12, 0.9, { fill: "currentColor" }),
    ),
    senses: icon(
      // Crescent night-sight eye
      p("M3 12C5.8 7.8 8.8 6 12 6s6.2 1.8 9 6c-2.8 4.2-5.8 6-9 6s-6.2-1.8-9-6Z"),
      p("M13.2 9.2a3 3 0 1 0 0 5.6 2.4 2.4 0 0 1 0-5.6Z", { fill: "currentColor" }),
    ),

    // Heraldic / faction / status emblems
    shield: icon(
      p("M12 3 5 5.5v5.8c0 4.5 3 7.9 7 9.7 4-1.8 7-5.2 7-9.7V5.5L12 3Z"),
      p("M12 6.5v11", { opacity: "0.55" }),
      p("M7.5 10.5h9", { opacity: "0.55" }),
    ),
    "shield-filled": icon(
      p("M12 3 5 5.5v5.8c0 4.5 3 7.9 7 9.7 4-1.8 7-5.2 7-9.7V5.5L12 3Z", {
        fill: "currentColor",
        opacity: "0.32",
      }),
      p("M12 3 5 5.5v5.8c0 4.5 3 7.9 7 9.7 4-1.8 7-5.2 7-9.7V5.5L12 3Z"),
    ),
    blades: icon(
      // Crossed medieval longswords
      p("M5 5l11 11M19 5 8 16"),
      p("M14 18l4-4M6 14l4 4"),
      p("M17.5 17.5 19.5 19.5M6.5 17.5 4.5 19.5"),
    ),
    dagger: icon(
      p("M18.5 3.5c-2.5 1-6.5 4.8-9 8.5l2.5 2.5c3.7-2.5 7.5-6.5 8.5-9l-2-2Z"),
      p("M8 10.5 13.5 16"),
      p("M9.5 14.5 5 19"),
      c(4.5, 19.5, 1, { fill: "currentColor" }),
    ),
    bow: icon(
      p("M6 18C5 11.5 9.5 5.5 18 5"),
      l(6, 18, 18, 5, "0.5"),
      l(6, 18, 19.5, 4.5),
      p("M15.5 4.5h4v4"),
    ),
    fortress: icon(p("M4 20V8h3v3h3V6h4v5h3V8h3v12H4Z"), p("M10 20v-4.5a2 2 0 0 1 4 0V20")),
    scales: icon(
      l(12, 4, 12, 20),
      l(7.5, 20, 16.5, 20),
      l(5, 7.5, 19, 7.5),
      p("M5 7.5 3 13.5h4L5 7.5Z"),
      p("M19 7.5 17 13.5h4l-2-6Z"),
      p("M3 13.5a2 2 0 0 0 4 0M17 13.5a2 2 0 0 0 4 0"),
    ),
    flame: icon(
      p("M12 3c2.5 3.2 6 5.8 6 10a6 6 0 1 1-12 0c0-2.7 1.4-5 3-7 0 2 1 3 2 3 0-2.5.4-4.2 1-6Z"),
      p("M12 12c1.5 1.5 2.2 2.7 2.2 4a2.2 2.2 0 0 1-4.4 0c0-1.3.7-2.5 2.2-4Z", {
        fill: "currentColor",
        opacity: "0.28",
      }),
    ),
    moon: icon(p("M17.5 15.2A7.5 7.5 0 0 1 8.8 6.5a7.5 7.5 0 1 0 8.7 8.7Z")),
    sun: icon(
      c(12, 12, 4.2),
      l(12, 3, 12, 5.5),
      l(12, 18.5, 12, 21),
      l(3, 12, 5.5, 12),
      l(18.5, 12, 21, 12),
      l(5.6, 5.6, 7.4, 7.4),
      l(16.6, 16.6, 18.4, 18.4),
      l(18.4, 5.6, 16.6, 7.4),
      l(7.4, 16.6, 5.6, 18.4),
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
      // Heraldic wyrm crest
      p("M6 18c1.5-4.5 3-7.5 6-9.5L15 5l3 1-1.5 3 2.5 1.5-3.5 1.5c.8 2.2.2 5-2 7H6Z"),
      p("M11 8.5 8 5.5 9.5 10"),
      c(14.5, 8.2, 0.7, { fill: "currentColor" }),
    ),
    wolf: icon(
      // Heraldic direwolf head
      p("M6 6.5 9.5 9.5h5L18 6.5l-.8 5.5 1.8 3-7 5.5L5 15l1.8-3L6 6.5Z"),
      c(9.6, 12.2, 0.7, { fill: "currentColor" }),
      c(14.4, 12.2, 0.7, { fill: "currentColor" }),
    ),
    bird: icon(
      // Heraldic spreading falcon wings
      p(
        "M12 6c2 0 4 2 8.5 1.5-1.5 3.5-4.5 5-7 5.5L12 19l-1.5-6c-2.5-.5-5.5-2-7-5.5C8 8 10 6 12 6Z",
      ),
    ),
    rose: icon(
      c(12, 10, 4.2),
      p("M12 10c1.2-1.2 1.2-2.6 0-2.6s-2.2 1.2-2.2 2.4c0 1.8 1.5 2.7 3 2.2", { opacity: "0.7" }),
      l(12, 14.2, 12, 20.5),
      p("M12 17.5c-2.5 0-3.5-1.2-4-2.5 2 0 3.2.8 4 2.5Z"),
    ),
    tree: icon(
      p("M12 3.5 6 11h3.2L5.2 16.5h13.6L14.8 11H18L12 3.5Z"),
      l(12, 16.5, 12, 20.5),
      l(9, 20.5, 15, 20.5),
    ),
    anchor: icon(c(12, 6, 2), l(12, 8, 12, 20), l(8, 11, 16, 11), p("M5.5 15a6.5 6.5 0 0 0 13 0")),
    gem: icon(
      p("M7 4.5h10l3.5 5L12 20.5 3.5 9.5 7 4.5Z"),
      l(3.5, 9.5, 20.5, 9.5, "0.6"),
      p("M9 4.5 7.5 9.5 12 20.5 16.5 9.5 15 4.5", { opacity: "0.55" }),
    ),
    coin: icon(
      c(12, 12, 8),
      c(12, 12, 5.2, { opacity: "0.45" }),
      p("M12 8.5 14 12l-2 3.5L10 12l2-3.5Z", { fill: "currentColor", opacity: "0.35" }),
    ),
    mask: icon(
      p(
        "M3.5 9.5C6.5 7.5 9.5 7.5 12 9c2.5-1.5 5.5-1.5 8.5.5-.5 4.5-3.2 7-6 7-1.4 0-2-.8-2.5-1.8-.5 1-1.1 1.8-2.5 1.8-2.8 0-5.5-2.5-6-7Z",
      ),
      c(8.5, 11.5, 1.1, { fill: "currentColor" }),
      c(15.5, 11.5, 1.1, { fill: "currentColor" }),
    ),
    anvil: icon(
      p("M3.5 9.5h16.5l-1.5 4H7.5c-2.2 0-3.5-1.5-4-4Z"),
      p("M9 13.5 7.5 19h9L15 13.5"),
      l(5.5, 19, 18.5, 19),
    ),
    orb: icon(
      c(12, 10.5, 6.2),
      p("M9.5 8.2a3.2 3.2 0 0 1 3.8-.8", { opacity: "0.55" }),
      p("M7.5 19.5h9l-1.5-2.8h-6l-1.5 2.8Z"),
    ),
    chains: icon(
      p("M7 10.5a3 3 0 0 1 3-3h2.5a3 3 0 0 1 0 6H10"),
      p("M17 13.5a3 3 0 0 1-3 3h-2.5a3 3 0 0 1 0-6H14"),
    ),
    cross: icon(p("M10 3.5h4v5.5h5.5v4H14v7.5h-4V13H4.5V9H10V3.5Z")),
    frost: icon(
      l(12, 3.5, 12, 20.5),
      l(4.5, 7.8, 19.5, 16.2),
      l(19.5, 7.8, 4.5, 16.2),
      p("M9.8 5.8 12 7.6l2.2-1.8M9.8 18.2 12 16.4l2.2 1.8", { opacity: "0.65" }),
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
});
