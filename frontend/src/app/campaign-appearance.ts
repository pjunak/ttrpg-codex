import { isRecord } from "../core/boundary.js";
import {
  campaignCollection,
  type CampaignDataset,
  type CampaignRecord,
} from "../core/campaign-data.js";
import type { CampaignMutation } from "../core/campaign-mutations.js";
import {
  getCustomIconPacks,
  isIconStyleID,
  setActiveIconStyle,
  setCustomIconPacks,
  type IconStyleID,
  type UiIconName,
} from "../ui/icons/index.js";
import { campaignIconPacks } from "./campaign-icon-packs.js";
import type { MessageKey } from "./ui-localization.js";

export type CampaignThemeID = "classic" | "moonlit";
export type CampaignIconStyleID = IconStyleID;

export interface CampaignThemeDefinition {
  readonly id: CampaignThemeID;
  readonly labelKey: MessageKey;
  readonly hintKey: MessageKey;
  readonly browserColor: string;
}

export interface CampaignIconStyleDefinition {
  readonly id: CampaignIconStyleID;
  readonly labelKey: MessageKey;
  readonly hintKey: MessageKey;
  readonly previewIcons: readonly UiIconName[];
}

export interface CampaignAppearanceSaveDetail {
  readonly expectedRevision: number;
  readonly theme?: CampaignThemeID;
  readonly iconStyle?: CampaignIconStyleID;
}

export class CampaignAppearanceEditError extends Error {
  override readonly name = "CampaignAppearanceEditError";

  constructor(
    message: string,
    readonly kind: "invalid" | "stale" = "invalid",
  ) {
    super(message);
  }
}

export const campaignThemes: readonly CampaignThemeDefinition[] = Object.freeze([
  Object.freeze({
    id: "classic",
    labelKey: "settings.appearanceClassic",
    hintKey: "settings.appearanceClassicHint",
    browserColor: "#1c1509",
  }),
  Object.freeze({
    id: "moonlit",
    labelKey: "settings.appearanceMoonlit",
    hintKey: "settings.appearanceMoonlitHint",
    browserColor: "#101c24",
  }),
]);

export const campaignIconStyles: readonly CampaignIconStyleDefinition[] = Object.freeze([
  Object.freeze({
    id: "medieval",
    labelKey: "settings.iconStyleMedieval",
    hintKey: "settings.iconStyleMedievalHint",
    previewIcons: Object.freeze<readonly UiIconName[]>([
      "overview",
      "party",
      "world-map",
      "artifacts",
      "history",
      "mysteries",
    ]),
  }),
  Object.freeze({
    id: "modern",
    labelKey: "settings.iconStyleModern",
    hintKey: "settings.iconStyleModernHint",
    previewIcons: Object.freeze<readonly UiIconName[]>([
      "overview",
      "party",
      "world-map",
      "artifacts",
      "history",
      "mysteries",
    ]),
  }),
  Object.freeze({
    id: "scifi",
    labelKey: "settings.iconStyleScifi",
    hintKey: "settings.iconStyleScifiHint",
    previewIcons: Object.freeze<readonly UiIconName[]>([
      "overview",
      "party",
      "world-map",
      "artifacts",
      "history",
      "mysteries",
    ]),
  }),
]);

/** The cached site default, so startup and the sign-in page avoid a flash. */
const siteStorageKey = "codex_theme";
/** This browser's own theme; absent while it follows the site. */
const personalStorageKey = "codex_personal_theme";
/** The cached site default icon style. */
const siteIconStyleStorageKey = "codex_icon_style";
/** This browser's own icon style; absent while it follows the site. */
const personalIconStyleStorageKey = "codex_personal_icon_style";

const themeChangeTarget = new EventTarget();
let personalThemeValue = readTheme(personalStorageKey);
let siteThemeValue = readTheme(siteStorageKey) ?? "classic";
let activeThemeValue = resolveActiveTheme();

let personalIconStyleValue = readIconStyle(personalIconStyleStorageKey);
let siteIconStyleValue = readIconStyle(siteIconStyleStorageKey) ?? "medieval";
let activeIconStyleValue = resolveActiveIconStyle();

export function campaignAppearanceRecord(campaign: CampaignDataset): CampaignRecord | undefined {
  return campaignCollection(campaign, "settings").records.find(({ key }) => key === "appearance");
}

/** The campaign's site default theme. */
export function campaignTheme(campaign: CampaignDataset): CampaignThemeID {
  const value = campaignAppearanceRecord(campaign)?.value;
  return isRecord(value) && isCampaignThemeID(value["theme"]) ? value["theme"] : "classic";
}

/** The campaign's site default icon style. */
export function campaignIconStyle(campaign: CampaignDataset): CampaignIconStyleID {
  const value = campaignAppearanceRecord(campaign)?.value;
  return isRecord(value) && isCampaignIconStyleID(value["iconStyle"])
    ? value["iconStyle"]
    : "medieval";
}

export function prepareCampaignAppearanceSave(
  campaign: CampaignDataset,
  detail: CampaignAppearanceSaveDetail,
): CampaignMutation {
  const record = campaignAppearanceRecord(campaign);
  const hasTheme = detail.theme !== undefined;
  const hasIconStyle = detail.iconStyle !== undefined;
  if (
    !Number.isSafeInteger(detail.expectedRevision) ||
    (!hasTheme && !hasIconStyle) ||
    (hasTheme && !isCampaignThemeID(detail.theme)) ||
    (hasIconStyle && !isCampaignIconStyleID(detail.iconStyle))
  )
    throw invalidAppearance();
  if (detail.expectedRevision !== (record?.revision ?? 0)) {
    throw new CampaignAppearanceEditError("campaign appearance revision is stale", "stale");
  }
  const current = record === undefined ? {} : record.value;
  if (!isRecord(current)) throw invalidAppearance();
  const next: Record<string, unknown> = { ...current };
  if (hasTheme) next["theme"] = detail.theme;
  if (hasIconStyle) next["iconStyle"] = detail.iconStyle;
  return Object.freeze({
    operation: "put",
    collection: "settings",
    key: "appearance",
    expectedRevision: detail.expectedRevision,
    value: Object.freeze(next),
  });
}

/** Shows this browser's theme and icon style before the campaign loads. */
export function initializeCachedCampaignTheme(): void {
  applyThemeToDocument(activeThemeValue);
  applyIconStyleToDocument(activeIconStyleValue);
}

/** Makes the campaign's defaults and custom icon packs active. */
export function applyCampaignTheme(campaign: CampaignDataset): void {
  const previousCustomSignature = JSON.stringify(getCustomIconPacks());
  const nextPacks = campaignIconPacks(campaign);
  setCustomIconPacks(nextPacks);
  const customPacksChanged = JSON.stringify(nextPacks) !== previousCustomSignature;
  if (personalIconStyleValue !== undefined && !isCampaignIconStyleID(personalIconStyleValue)) {
    personalIconStyleValue = undefined;
    removeStorage(personalIconStyleStorageKey);
  }
  applySiteTheme(campaignTheme(campaign));
  applySiteIconStyle(campaignIconStyle(campaign));
  if (customPacksChanged) updateIconStyle(true);
}

export function applySiteTheme(theme: CampaignThemeID): void {
  if (!isCampaignThemeID(theme)) return;
  const changed = theme !== siteThemeValue;
  siteThemeValue = theme;
  writeStorage(siteStorageKey, theme);
  updateTheme(changed);
}

/** This browser's own theme, or undefined when it follows the site default. */
export function personalTheme(): CampaignThemeID | undefined {
  return personalThemeValue;
}

export function siteTheme(): CampaignThemeID {
  return siteThemeValue;
}

/** The theme this browser shows: its own choice, otherwise the site default. */
export function activeTheme(): CampaignThemeID {
  return activeThemeValue;
}

/** Chooses this browser's theme, or follows the site default when undefined. */
export function setPersonalTheme(theme: CampaignThemeID | undefined): void {
  if (theme !== undefined && !isCampaignThemeID(theme)) return;
  const changed = theme !== personalThemeValue;
  personalThemeValue = theme;
  if (theme === undefined) removeStorage(personalStorageKey);
  else writeStorage(personalStorageKey, theme);
  updateTheme(changed);
}

export function applySiteIconStyle(style: CampaignIconStyleID): void {
  if (!isCampaignIconStyleID(style)) return;
  const changed = style !== siteIconStyleValue;
  siteIconStyleValue = style;
  writeStorage(siteIconStyleStorageKey, style);
  updateIconStyle(changed);
}

/** This browser's own icon style, or undefined when it follows the site default. */
export function personalIconStyle(): CampaignIconStyleID | undefined {
  return personalIconStyleValue;
}

export function siteIconStyle(): CampaignIconStyleID {
  return siteIconStyleValue;
}

/** The icon style this browser shows: its own choice, otherwise the site default. */
export function activeIconStyle(): CampaignIconStyleID {
  return activeIconStyleValue;
}

/** Chooses this browser's icon style, or follows the site default when undefined. */
export function setPersonalIconStyle(style: CampaignIconStyleID | undefined): void {
  if (style !== undefined && !isCampaignIconStyleID(style)) return;
  const changed = style !== personalIconStyleValue;
  personalIconStyleValue = style;
  if (style === undefined) removeStorage(personalIconStyleStorageKey);
  else writeStorage(personalIconStyleStorageKey, style);
  updateIconStyle(changed);
}

/**
 * Notifies `listener` after the personal choice, the site default or the
 * active theme/icon style changes; returns an unsubscribe function.
 */
export function onThemeChange(listener: () => void, signal?: AbortSignal): () => void {
  const handler = (): void => listener();
  themeChangeTarget.addEventListener("change", handler, signal ? { signal } : undefined);
  return () => themeChangeTarget.removeEventListener("change", handler);
}

export function isCampaignThemeID(value: unknown): value is CampaignThemeID {
  return value === "classic" || value === "moonlit";
}

export function isCampaignIconStyleID(value: unknown): value is CampaignIconStyleID {
  return isIconStyleID(value);
}

function resolveActiveTheme(): CampaignThemeID {
  return personalThemeValue ?? siteThemeValue;
}

function resolveActiveIconStyle(): CampaignIconStyleID {
  return personalIconStyleValue ?? siteIconStyleValue;
}

function updateTheme(changed: boolean): void {
  const next = resolveActiveTheme();
  if (next === activeThemeValue && !changed) return;
  activeThemeValue = next;
  applyThemeToDocument(next);
  themeChangeTarget.dispatchEvent(new Event("change"));
}

function updateIconStyle(changed: boolean): void {
  const next = resolveActiveIconStyle();
  if (next === activeIconStyleValue && !changed) return;
  activeIconStyleValue = next;
  applyIconStyleToDocument(next);
  themeChangeTarget.dispatchEvent(new Event("change"));
}

function applyThemeToDocument(theme: CampaignThemeID): void {
  if (typeof document === "undefined") return;
  document.documentElement.dataset["theme"] = theme;
  const definition = campaignThemes.find(({ id }) => id === theme) ?? campaignThemes[0]!;
  const meta = document.querySelector<HTMLMetaElement>('meta[name="theme-color"]');
  meta?.setAttribute("content", definition.browserColor);
}

function applyIconStyleToDocument(style: CampaignIconStyleID): void {
  setActiveIconStyle(style);
  if (typeof document === "undefined") return;
  document.documentElement.dataset["iconStyle"] = style;
}

function invalidAppearance(): CampaignAppearanceEditError {
  return new CampaignAppearanceEditError("campaign appearance edit is invalid");
}

function readTheme(key: string): CampaignThemeID | undefined {
  const stored = readStorage(key);
  return isCampaignThemeID(stored) ? stored : undefined;
}

function readIconStyle(key: string): CampaignIconStyleID | undefined {
  const stored = readStorage(key);
  return isCampaignIconStyleID(stored) ? stored : undefined;
}

function readStorage(key: string): string | null {
  try {
    return typeof window === "undefined" ? null : window.localStorage.getItem(key);
  } catch {
    return null;
  }
}

function writeStorage(key: string, value: string): void {
  try {
    if (typeof window !== "undefined") window.localStorage.setItem(key, value);
  } catch {
    /* A blocked preference store must not break the campaign UI. */
  }
}

function removeStorage(key: string): void {
  try {
    if (typeof window !== "undefined") window.localStorage.removeItem(key);
  } catch {
    /* A blocked preference store must not break the campaign UI. */
  }
}
