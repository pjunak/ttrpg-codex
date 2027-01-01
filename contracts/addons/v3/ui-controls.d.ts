/** ui.controls.v1 — reviewed integrated browser contributions only. */
export interface UIControlsHandle {
  /** Reconcile current DOM/properties without replacing original controls or values. */
  refresh(): void;
  /** Idempotently release enhancements; native values remain. */
  dispose(): void;
}
export interface UIControlsAPI {
  /** Requires ui.controls.v1 and a live integrated SDK session. */
  enhance(root: HTMLElement): UIControlsHandle;
}
export interface UIQueryDetail { readonly value: string }
export type UIState = "loading" | "empty" | "unavailable" | "info" | "success" | "error";
export type UIButtonVariant = "primary" | "danger" | "quiet";
/** Semantic icon name rendered on `<span data-ui-icon="...">` inside an enhanced UI root. */
export type UIIconName =
  | "overview" | "party" | "characters" | "locations" | "events" | "mysteries" | "factions"
  | "pantheon" | "artifacts" | "history" | "companions" | "world-map" | "graph" | "addons"
  | "search" | "dm" | "settings" | "appearance" | "branding" | "sidebar" | "sessions"
  | "recovery" | "language" | "menu" | "eye" | "eye-off"
  | "edit" | "delete" | "add" | "minus" | "close" | "check" | "link" | "download" | "upload"
  | "move" | "target" | "globe" | "clock" | "candle" | "crown" | "heart" | "flag" | "skull"
  | "sparkle" | "warning" | "split-pane" | "chevron-down" | "chevron-right"
  | "arrow-left" | "arrow-right" | "arrow-up" | "arrow-down" | "highlight" | "list-menu"
  | "more" | "refresh" | "undo" | "redo" | "external" | "expand" | "info" | "copy"
  | "grip" | "swap" | "filter" | "send" | "backspace" | "route"
  | "cloud-done" | "cloud-sync" | "cloud-off"
  | "class" | "subclass" | "feature" | "species" | "background" | "feat" | "spell"
  | "armor" | "weapon" | "gear" | "tool" | "pack" | "mount" | "poison" | "magic-item"
  | "monster" | "rule" | "library" | "bolt" | "speed" | "abilities" | "concentration" | "senses"
  | "shield" | "shield-filled" | "blades" | "dagger" | "bow" | "fortress" | "scales" | "flame"
  | "moon" | "sun" | "star" | "star-filled" | "dragon" | "wolf" | "bird" | "rose" | "tree"
  | "anchor" | "gem" | "coin" | "mask" | "anvil" | "orb" | "chains" | "cross" | "frost"
  | "axe" | "hammer" | "gauntlet" | "harp" | "feather" | "snake" | "spider" | "horse" | "ship"
  | "mountain" | "wave";
export type UIIconSize = "sm" | "lg";
