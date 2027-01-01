/** The built-in icons, or the ID of one of the campaign's custom packs. */
export type IconStyleID = "standard" | (string & {});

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
  | "language"
  | "menu"
  | "eye"
  | "eye-off"
  // Actions, controls, metadata & status
  | "edit"
  | "delete"
  | "add"
  | "minus"
  | "close"
  | "check"
  | "link"
  | "download"
  | "upload"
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
  | "chevron-right"
  | "arrow-left"
  | "arrow-right"
  | "arrow-up"
  | "arrow-down"
  | "highlight"
  | "list-menu"
  | "more"
  | "refresh"
  | "undo"
  | "redo"
  | "external"
  | "expand"
  | "info"
  | "copy"
  | "grip"
  | "swap"
  | "filter"
  | "send"
  | "backspace"
  | "route"
  | "cloud-done"
  | "cloud-sync"
  | "cloud-off"
  // TTRPG rules, compendium & character sheet
  | "class"
  | "subclass"
  | "feature"
  | "species"
  | "background"
  | "feat"
  | "spell"
  | "armor"
  | "weapon"
  | "gear"
  | "tool"
  | "pack"
  | "mount"
  | "poison"
  | "magic-item"
  | "monster"
  | "rule"
  | "library"
  | "bolt"
  | "speed"
  | "abilities"
  | "concentration"
  | "senses"
  // Heraldic / faction / status emblems
  | "shield"
  | "shield-filled"
  | "blades"
  | "dagger"
  | "bow"
  | "fortress"
  | "scales"
  | "flame"
  | "moon"
  | "sun"
  | "star"
  | "star-filled"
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
  | "frost"
  | "axe"
  | "hammer"
  | "gauntlet"
  | "harp"
  | "feather"
  | "snake"
  | "spider"
  | "horse"
  | "ship"
  | "mountain"
  | "wave";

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
  "language",
  "menu",
  "eye",
  "eye-off",
  "edit",
  "delete",
  "add",
  "minus",
  "close",
  "check",
  "link",
  "download",
  "upload",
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
  "chevron-right",
  "arrow-left",
  "arrow-right",
  "arrow-up",
  "arrow-down",
  "highlight",
  "list-menu",
  "more",
  "refresh",
  "undo",
  "redo",
  "external",
  "expand",
  "info",
  "copy",
  "grip",
  "swap",
  "filter",
  "send",
  "backspace",
  "route",
  "cloud-done",
  "cloud-sync",
  "cloud-off",
  "class",
  "subclass",
  "feature",
  "species",
  "background",
  "feat",
  "spell",
  "armor",
  "weapon",
  "gear",
  "tool",
  "pack",
  "mount",
  "poison",
  "magic-item",
  "monster",
  "rule",
  "library",
  "bolt",
  "speed",
  "abilities",
  "concentration",
  "senses",
  "shield",
  "shield-filled",
  "blades",
  "dagger",
  "bow",
  "fortress",
  "scales",
  "flame",
  "moon",
  "sun",
  "star",
  "star-filled",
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
  "axe",
  "hammer",
  "gauntlet",
  "harp",
  "feather",
  "snake",
  "spider",
  "horse",
  "ship",
  "mountain",
  "wave",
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

/** What a subject's icon stands for; each tone is a colour in tokens.css. */
export type IconTone =
  "people" | "earth" | "nature" | "gold" | "magic" | "danger" | "water" | "lore" | "steel" | "fire";

export interface VectorIconDefinition {
  readonly kind?: "vector";
  /** Optional SVG viewBox (defaults to "0 0 24 24"). */
  readonly viewBox?: string;
  /** The shapes are filled silhouettes instead of strokes. */
  readonly solid?: boolean;
  /** The colour a subject's icon takes where nothing else colours it. */
  readonly tone?: IconTone;
  /** The shapes, drawn in the surrounding text colour. */
  readonly paths: readonly VectorPath[];
}

interface ImageIconDefinition {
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

export type ArtDefinition = string | SpriteIconDefinition | VectorIconDefinition;

export type MarkerDefinition = string | SpriteIconDefinition | VectorIconDefinition;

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
  readonly markers?: Readonly<Partial<Record<string, MarkerDefinition>>>;
}

export interface CustomIconPack {
  readonly contractVersion: "codex-icon-pack.v1";
  readonly id: string;
  readonly name: string;
  readonly description: string;
  readonly sheets: Readonly<Record<string, SpriteSheetDefinition>>;
  readonly icons: Readonly<Partial<Record<UiIconName, IconDefinition>>>;
  readonly art: Readonly<Partial<Record<UiArtSlot, ArtDefinition>>>;
  readonly markers?: Readonly<Partial<Record<string, MarkerDefinition>>>;
}
