import type { VectorIconDefinition, VectorPath } from "../types.js";

export const p = (
  d: string,
  extra?: { readonly fill?: "currentColor" | "none"; readonly opacity?: string },
): VectorPath => ({ kind: "path", d, ...extra });

export const c = (
  cx: number,
  cy: number,
  r: number,
  extra?: { readonly fill?: "currentColor" | "none"; readonly opacity?: string },
): VectorPath => ({ kind: "circle", cx, cy, r, ...extra });

export const l = (x1: number, y1: number, x2: number, y2: number, opacity?: string): VectorPath =>
  opacity === undefined
    ? { kind: "line", x1, y1, x2, y2 }
    : { kind: "line", x1, y1, x2, y2, opacity };

export const r = (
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

export const poly = (
  points: string,
  extra?: { readonly fill?: "currentColor" | "none"; readonly opacity?: string },
): VectorPath => ({ kind: "polygon", points, ...extra });

export const icon = (...paths: readonly VectorPath[]): VectorIconDefinition =>
  Object.freeze({ paths: Object.freeze(paths) });

/**
 * Drawings by what they show. A pack uses one where the meaning needs a clear
 * silhouette more than a style of its own. All are on the 24 px grid and stay
 * readable at 14 px, so they use few strokes and little shading.
 */
export const shapes = Object.freeze({
  /** A group of three people. */
  party: icon(
    c(12, 7, 3),
    p("M6.5 19.5v-1.3c0-3.1 2.4-5.4 5.5-5.4s5.5 2.3 5.5 5.4v1.3"),
    c(4.9, 9.8, 2),
    p("M1.8 18.2c0-2.2.8-3.8 2.5-4.6"),
    c(19.1, 9.8, 2),
    p("M22.2 18.2c0-2.2-.8-3.8-2.5-4.6"),
  ),
  /** A twenty-sided die. */
  d20: icon(
    poly("12,2.5 20.2,7.2 20.2,16.8 12,21.5 3.8,16.8 3.8,7.2"),
    poly("12,7.8 16.6,15.6 7.4,15.6"),
    l(12, 2.5, 12, 7.8),
    l(16.6, 15.6, 20.2, 16.8),
    l(7.4, 15.6, 3.8, 16.8),
  ),
  /** A rubber or seal stamp. */
  stamp: icon(
    p("M9.6 14c.7-2.3-1.2-3.5-1.2-6a3.6 3.6 0 0 1 7.2 0c0 2.5-1.9 3.7-1.2 6"),
    p("M6 14h12a1.5 1.5 0 0 1 1.5 1.5v2.3h-15v-2.3A1.5 1.5 0 0 1 6 14Z"),
    l(4.5, 21.2, 19.5, 21.2),
  ),
  /** One stem that splits in two. */
  fork: icon(
    c(6.5, 5, 2.2),
    c(17.5, 5, 2.2),
    c(12, 19.2, 2.2),
    p("M6.5 7.2v1.3c0 2 1.3 3 3 3h5c1.7 0 3-1 3-3V7.2"),
    l(12, 11.5, 12, 17),
  ),
  /** A columned temple. */
  temple: icon(
    p("M3 9.2 12 3.5l9 5.7H3Z"),
    l(6, 12, 6, 17.5),
    l(12, 12, 12, 17.5),
    l(18, 12, 18, 17.5),
    l(3.5, 20.5, 20.5, 20.5),
  ),
  /** A wand with its spark. */
  wand: icon(
    l(3.5, 20.5, 12.8, 11.2),
    p("M16.5 2.8 17.8 6.2 21.2 7.5 17.8 8.8 16.5 12.2 15.2 8.8 11.8 7.5 15.2 6.2 16.5 2.8Z"),
    l(7, 4, 7, 7),
    l(5.5, 5.5, 8.5, 5.5),
    l(19, 15.5, 19, 18.5),
    l(17.5, 17, 20.5, 17),
  ),
  sword: icon(
    p("M12 2.2 14 5v9.5h-4V5l2-2.8Z"),
    l(7, 14.5, 17, 14.5),
    l(12, 14.5, 12, 19),
    c(12, 20.4, 1.3),
  ),
  axe: icon(
    l(12, 2.5, 12, 21.5),
    p("M12 6c2.6 0 4.8-.9 7-2.8 1.7 3.7 1.7 7.3 0 11-2.2-1.9-4.4-2.8-7-2.8"),
    p("M12 6c-2.6 0-4.8-.9-7-2.8-1.7 3.7-1.7 7.3 0 11 2.2-1.9 4.4-2.8 7-2.8"),
  ),
  /** A war hammer, unlike the tool. */
  hammer: icon(
    r(4, 3.5, 16, 7.5, 1.5),
    l(7.5, 3.5, 7.5, 11),
    l(16.5, 3.5, 16.5, 11),
    l(12, 11, 12, 21.5),
  ),
  bow: icon(
    p("M5.5 3C14.5 3.5 20.5 9.5 21 18.5"),
    l(5.5, 3, 21, 18.5),
    l(3.5, 20.5, 18.5, 5.5),
    p("M13.8 5.2h5v5"),
    l(3.5, 16.8, 3.5, 20.5),
    l(3.5, 20.5, 7.2, 20.5),
  ),
  gauntlet: icon(
    p(
      "M8 15.5 5 11.6a1.5 1.5 0 0 1 2.4-1.8L8.5 11V4.8a1.5 1.5 0 0 1 3 0V3.5a1.5 1.5 0 0 1 3 0v1.3a1.5 1.5 0 0 1 3 0v2a1.5 1.5 0 0 1 2.5 1.1V12l-2 3.5H8Z",
    ),
    l(11.5, 4.8, 11.5, 8.5),
    l(14.5, 4.8, 14.5, 8.5),
    l(17.5, 6.8, 17.5, 8.5),
    p("M8 15.5h10l2.5 6h-15L8 15.5Z"),
    l(7, 18.5, 19, 18.5),
  ),
  /** A closed helmet with a T-shaped visor. */
  helmet: icon(
    p("M5 11a7 7 0 0 1 14 0v6.2L15.2 21H8.8L5 17.2V11Z"),
    p("M8 11.5h8"),
    l(12, 11.5, 12, 17.5),
    l(12, 2, 12, 4),
  ),
  /** A banner hung from a bar. */
  banner: icon(l(3.5, 3.5, 20.5, 3.5), p("M6.5 3.5v17.2L12 17l5.5 3.7V3.5"), c(12, 9.5, 2.2)),
  crown: icon(p("M5 17 3 7l5.2 4L12 4.5 15.8 11 21 7l-2 10H5Z"), l(5, 20.5, 19, 20.5)),
  tower: icon(
    p("M6.5 21V10.5L4.5 8.5v-5h3.3v2.2h2.6V3.5h3.2v2.2h2.6V3.5h3.3v5l-2 2V21h-11Z"),
    p("M10 21v-4.2a2 2 0 0 1 4 0V21"),
  ),
  house: icon(p("M3 11.5 12 3.8l9 7.7"), p("M5.5 9.8V20.5h13V9.8"), p("M10 20.5v-5.8h4v5.8")),
  /** A chain of three links. */
  chain: icon(r(2, 8.7, 8.6, 6.6, 3.3), r(13.4, 8.7, 8.6, 6.6, 3.3), l(8, 12, 16, 12)),
  anvil: icon(
    p(
      "M8 6h12.5v1.8c-3.3.4-5.3 1.9-5.5 4.6.2 1.3 1 2.3 2.5 3V18H7.5v-2.6c1.5-.7 2.3-1.7 2.5-3C6.2 12.3 3.2 10.9 2.5 8H8V6Z",
    ),
    l(5.5, 20.8, 19.5, 20.8),
  ),
  flame: icon(
    p(
      "M12.5 2.5c.6 3.4 5.8 6 5.8 11.4A6.4 6.4 0 0 1 12 20.8a6.4 6.4 0 0 1-6.3-6.5c0-2.6 1.4-4.5 2.8-5.8.2 1.7.8 2.6 1.8 3.1C10 8 10.5 5 12.5 2.5Z",
    ),
  ),
  snowflake: icon(
    l(12, 2.5, 12, 21.5),
    l(3.8, 7.2, 20.2, 16.8),
    l(20.2, 7.2, 3.8, 16.8),
    p("M9.5 4.5 12 7l2.5-2.5"),
    p("M9.5 19.5 12 17l2.5 2.5"),
  ),
  /** A dragon's head in profile. */
  dragon: icon(
    p(
      "M5.5 21c-1.2-4.3-.6-7.7 1.7-10.2L2.8 8.5 8 7.7 7 3l5.3 3.6c2.5-.1 4.5.6 6 2l2.9 2.6-.9 2-5.3.5 4.2 2-.8 1.9-4.6-.3c-2 .7-2.7 2.2-2.2 3.7",
    ),
    c(13, 10, 0.6, { fill: "currentColor" }),
  ),
  snake: icon(
    p("M14 7.5H8.5a2.9 2.9 0 0 0 0 5.8h6.8a3.2 3.2 0 0 1 0 6.4H3.5"),
    p("M14 7.5c0-1.7 1.3-2.7 3.1-2.7s3.1 1.2 3.1 2.7-1.3 2.7-3.1 2.7-3.1-1-3.1-2.7Z"),
    l(20.2, 7.5, 22.3, 7.5),
  ),
  spider: icon(
    c(12, 14.5, 3.7),
    c(12, 8.8, 2),
    p("M8.7 12.8 5 11 3.8 6"),
    p("M8.3 15 3 15.5"),
    p("M9.2 17 6 18.5 5 22"),
    p("M15.3 12.8 19 11l1.2-5"),
    p("M15.7 15l5.3.5"),
    p("M14.8 17l3.2 1.5 1 3.5"),
  ),
  /** A flying bird. */
  bird: icon(
    p(
      "M2.5 5.5c4.3.2 7.2 2 8.7 5.2.9-3.9 3.3-6.7 7.3-8.2.3 3-.1 5.4-1.2 7.3l4.2 2-4.6 1.4c-1.2 3.7-4.2 5.6-8.9 5.6l-4 2.7 1-4.3c1.5-.4 2.6-1.2 3.3-2.3C5 13.3 3 10.2 2.5 5.5Z",
    ),
  ),
  horse: icon(
    p("M7 20.5h11c0-5.5-.5-10.7-3.5-14L14 3.5l-3 2-4.5 5 .7 3 2.3.5 2.5-1.5c-.5 3.5-4.3 4.5-5 8Z"),
    c(12.3, 8.2, 0.6, { fill: "currentColor" }),
  ),
  rose: icon(
    c(12, 7.3, 4.8),
    p("M9.8 7.8c-.2-1.7.8-2.8 2.3-2.8 1.4 0 2.3.9 2.3 2.1 0 1.3-1 2.1-2.3 2.1"),
    l(12, 12.1, 12, 21.5),
    p("M12 17.5c.2-2.7 2-4.2 5.5-4.2-.1 2.9-1.9 4.3-5.5 4.2Z"),
    p("M12 20.3c-.2-2.5-1.9-3.8-5-3.8.1 2.6 1.8 3.9 5 3.8Z"),
  ),
  /** A tree with a round crown. */
  tree: icon(
    p("M12 2.8a5 5 0 0 1 4.9 4.1A4.4 4.4 0 0 1 16 15.6H8a4.4 4.4 0 0 1-.9-8.7A5 5 0 0 1 12 2.8Z"),
    l(12, 10, 12, 21.5),
    l(12, 14, 14.5, 11.5),
  ),
  pine: icon(
    p("M12 2.5 16.5 8.5H14.5L18 13H15.5L19.5 18H4.5L8.5 13H6L9.5 8.5H7.5L12 2.5Z"),
    l(12, 18, 12, 21.5),
  ),
  feather: icon(
    p(
      "M20.5 3.5C13.5 3 8 6.2 6.6 12c-.5 2-.5 3.9 0 5.4 1.9.5 3.8.4 5.5-.2l-.8-2.4 3.4 1c1.3-.8 2.4-1.9 3.3-3.2l-2.2-1.4 3.3-.8c1.1-2.1 1.6-4.4 1.4-6.9Z",
    ),
    l(3.5, 20.5, 13.5, 10.5),
  ),
  harp: icon(
    p("M6.5 21 5 5.5C8 2.8 10.8 6 13.8 5.5c2-.3 3.7-1.3 5.7-3C19.5 11.5 15 18 6.5 21Z"),
    l(8.8, 5, 8.8, 20),
    l(12, 5.5, 12, 18.2),
    l(15.2, 5.2, 15.2, 15),
  ),
  ship: icon(
    p("M2.5 15.5h19L19 20.5H5L2.5 15.5Z"),
    l(12, 2.5, 12, 15.5),
    p("M12 3.5c4.2.6 6.5 3.8 6.8 9H12"),
    p("M12 6c-3.3 1-5.3 3.2-5.8 6.5H12"),
  ),
  mountain: icon(p("M2 19.5 9.3 5.5l4.4 8 2.3-3.5 6 9.5H2Z"), p("M6.7 10.5 9.3 12.5 11.8 10.2")),
  wave: icon(
    p("M2.5 8c1.9 0 2.8-1.8 4.8-1.8S10.1 8 12 8s2.8-1.8 4.7-1.8S19.6 8 21.5 8"),
    p("M2.5 13c1.9 0 2.8-1.8 4.8-1.8S10.1 13 12 13s2.8-1.8 4.7-1.8S19.6 13 21.5 13"),
    p("M2.5 18c1.9 0 2.8-1.8 4.8-1.8S10.1 18 12 18s2.8-1.8 4.7-1.8S19.6 18 21.5 18"),
  ),
  backpack: icon(
    p("M5 11a7 7 0 0 1 14 0v8a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2v-8Z"),
    p("M9 4.7V3.5A1.5 1.5 0 0 1 10.5 2h3A1.5 1.5 0 0 1 15 3.5v1.2"),
    p("M8.5 21v-5.5h7V21"),
    l(8.5, 11, 15.5, 11),
  ),
  /** A hammer for making things. */
  mallet: icon(poly("8.5,7.5 13,3 21,11 16.5,15.5"), l(12.3, 11.7, 3.5, 20.5)),
  /** A hand turned back on a clock. */
  restore: icon(
    p("M3.8 12a8.2 8.2 0 1 0 2.4-5.8L3.8 8.6"),
    p("M3.8 3.8v4.8h4.8"),
    p("M12 7.8V12.3l3.2 1.9"),
  ),
  speech: icon(
    p(
      "M4 3.5h16A1.5 1.5 0 0 1 21.5 5v11a1.5 1.5 0 0 1-1.5 1.5h-7.5L8 21.5v-4H4A1.5 1.5 0 0 1 2.5 16V5A1.5 1.5 0 0 1 4 3.5Z",
    ),
    p("M8.8 14 12 6.8 15.2 14"),
    l(10, 11.6, 14, 11.6),
  ),
  sidebar: icon(
    r(3, 4.5, 18, 15, 1.5),
    l(9.5, 4.5, 9.5, 19.5),
    l(5.7, 8.5, 6.9, 8.5),
    l(5.7, 12, 6.9, 12),
    l(5.7, 15.5, 6.9, 15.5),
  ),
  boot: icon(
    p("M9 3h6.5v8.2c0 1.6 1 2.4 2.8 2.9 2.1.6 3.2 1.7 3.2 3.4v2H9V3Z"),
    l(3.5, 7, 6, 7),
    l(2, 11.5, 6, 11.5),
    l(3.5, 16, 6, 16),
  ),
  crate: icon(
    // Isometric data-holocron / energy cube
    p("M12 3.2 19.5 7.5v9L12 20.8 4.5 16.5v-9L12 3.2Z"),
    l(12, 12, 12, 20.8),
    l(12, 12, 19.5, 7.5),
    l(12, 12, 4.5, 7.5),
    c(12, 12, 1.5, { fill: "currentColor", opacity: "0.4" }),
  ),
  box: icon(r(3, 4, 18, 5, 1), p("M4.8 9v10.5h14.4V9"), l(10, 13, 14, 13)),
  halfMoon: icon(
    c(12, 12, 8.5),
    p("M12 3.5a8.5 8.5 0 0 1 0 17v-17Z", { fill: "currentColor", opacity: "0.4" }),
  ),
});
