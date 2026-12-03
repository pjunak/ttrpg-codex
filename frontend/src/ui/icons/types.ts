export type BuiltInIconStyleID = "medieval" | "modern" | "scifi";

export type IconStyleID = BuiltInIconStyleID | (string & {});

export type UiIconName =
  // Navigation & collections
  | "overview"
  | "party"
  | "characters"
  | "locations"
  | "events"
  | "mysteries"
  | "factions"
  | "pantheon"
  | "artifacts"
  | "history"
  | "companions"
  | "world-map"
  | "graph"
  | "addons"
  // Shell & settings categories
  | "search"
  | "dm"
  | "settings"
  | "appearance"
  | "branding"
  | "sidebar"
  | "sessions"
  | "recovery"
  | "menu"
  | "eye"
  // Actions, metadata & status
  | "edit"
  | "delete"
  | "add"
  | "close"
  | "check"
  | "link"
  | "download"
  | "move"
  | "target"
  | "globe"
  | "clock"
  | "candle"
  | "crown"
  | "heart"
  | "flag"
  | "skull"
  | "sparkle"
  | "warning"
  | "split-pane"
  | "chevron-down"
  | "highlight"
  | "list-menu"
  // Heraldic / faction / status emblems
  | "shield"
  | "blades"
  | "dagger"
  | "bow"
  | "fortress"
  | "scales"
  | "flame"
  | "moon"
  | "sun"
  | "star"
  | "dragon"
  | "wolf"
  | "bird"
  | "rose"
  | "tree"
  | "anchor"
  | "gem"
  | "coin"
  | "mask"
  | "anvil"
  | "orb"
  | "chains"
  | "cross"
  | "frost";

export const allUiIconNames: readonly UiIconName[] = Object.freeze([
  "overview",
  "party",
  "characters",
  "locations",
  "events",
  "mysteries",
  "factions",
  "pantheon",
  "artifacts",
  "history",
  "companions",
  "world-map",
  "graph",
  "addons",
  "search",
  "dm",
  "settings",
  "appearance",
  "branding",
  "sidebar",
  "sessions",
  "recovery",
  "menu",
  "eye",
  "edit",
  "delete",
  "add",
  "close",
  "check",
  "link",
  "download",
  "move",
  "target",
  "globe",
  "clock",
  "candle",
  "crown",
  "heart",
  "flag",
  "skull",
  "sparkle",
  "warning",
  "split-pane",
  "chevron-down",
  "highlight",
  "list-menu",
  "shield",
  "blades",
  "dagger",
  "bow",
  "fortress",
  "scales",
  "flame",
  "moon",
  "sun",
  "star",
  "dragon",
  "wolf",
  "bird",
  "rose",
  "tree",
  "anchor",
  "gem",
  "coin",
  "mask",
  "anvil",
  "orb",
  "chains",
  "cross",
  "frost",
]);

export const allMapMarkerIds: readonly string[] = Object.freeze([
  "major_city",
  "city",
  "town",
  "village",
  "fortress",
  "castle",
  "tower",
  "temple",
  "shrine",
  "tavern",
  "market",
  "academy",
  "port",
  "bridge",
  "camp",
  "dungeon",
  "cave",
  "ruin",
  "landmark",
  "graveyard",
  "battlefield",
  "forest",
  "mountain",
  "lake",
  "curiosity",
  "region",
  "enemy",
  "custom",
]);

export type UiArtSlot =
  | "loading-seal"
  | "empty-graph"
  | "empty-archive"
  | "fallback-character"
  | "fallback-party"
  | "fallback-companion";

export const allUiArtSlots: readonly UiArtSlot[] = Object.freeze([
  "loading-seal",
  "empty-graph",
  "empty-archive",
  "fallback-character",
  "fallback-party",
  "fallback-companion",
]);

export interface VectorIconDefinition {
  readonly kind?: "vector";
  /** Optional SVG viewBox (defaults to "0 0 24 24"). */
  readonly viewBox?: string;
  /** SVG inner markup rendered inside a stroke="currentColor" viewBox. */
  readonly paths: readonly VectorPath[];
}

export interface ImageIconDefinition {
  readonly kind: "image";
  readonly src: string;
  readonly pixelated?: boolean;
}

export interface SpriteIconDefinition {
  readonly kind: "sprite";
  readonly sheet: string;
  readonly col: number;
  readonly row: number;
}

export type IconDefinition = VectorIconDefinition | ImageIconDefinition | SpriteIconDefinition;

export type ArtDefinition = string | SpriteIconDefinition;

export interface SpriteSheetDefinition {
  readonly id: string;
  readonly src: string;
  readonly columns: number;
  readonly rows: number;
  readonly pixelated?: boolean;
}

export type VectorPath =
  | {
      readonly kind: "path";
      readonly d: string;
      readonly fill?: "currentColor" | "none";
      readonly opacity?: string;
    }
  | {
      readonly kind: "circle";
      readonly cx: number;
      readonly cy: number;
      readonly r: number;
      readonly fill?: "currentColor" | "none";
      readonly opacity?: string;
    }
  | {
      readonly kind: "line";
      readonly x1: number;
      readonly y1: number;
      readonly x2: number;
      readonly y2: number;
      readonly opacity?: string;
    }
  | {
      readonly kind: "rect";
      readonly x: number;
      readonly y: number;
      readonly width: number;
      readonly height: number;
      readonly rx?: number;
      readonly fill?: "currentColor" | "none";
      readonly opacity?: string;
    }
  | {
      readonly kind: "polygon";
      readonly points: string;
      readonly fill?: "currentColor" | "none";
      readonly opacity?: string;
    };

export interface IconPack {
  readonly id: IconStyleID;
  readonly sheets?: Readonly<Record<string, SpriteSheetDefinition>>;
  readonly icons: Readonly<Record<UiIconName, IconDefinition>>;
  readonly art: Readonly<Record<UiArtSlot, ArtDefinition>>;
  readonly markers?: Readonly<Partial<Record<string, ArtDefinition>>>;
}

export interface CustomIconPack {
  readonly contractVersion: "codex-icon-pack.v1";
  readonly id: string;
  readonly name: string;
  readonly description: string;
  readonly extends: BuiltInIconStyleID;
  readonly sheets: Readonly<Record<string, SpriteSheetDefinition>>;
  readonly icons: Readonly<Partial<Record<UiIconName, IconDefinition>>>;
  readonly art: Readonly<Partial<Record<UiArtSlot, ArtDefinition>>>;
  readonly markers?: Readonly<Partial<Record<string, ArtDefinition>>>;
}
