import {
  campaignCollection,
  type CampaignCollectionName,
  type CampaignDataset,
  type CampaignRecord,
} from "../core/campaign-data.js";
import type { CampaignMutation } from "../core/campaign-mutations.js";
import { recordValue, text } from "./campaign-projection.js";
import { isRecord } from "../core/boundary.js";
import { preparationKey, rememberedNote } from "./vault-links.js";
import { defaultSecretWords, isVaultPage, type VaultReading } from "./vault-notes.js";

const key = preparationKey;
export const vaultNameLimit = 200;
const secretWordLimit = 100;

export interface CampaignPreparation {
  /** The Obsidian vault's name, or empty when the campaign has none. */
  readonly vault: string;
  /** What the DM's new entries start as. */
  readonly newEntries: "public" | "dm";
  /** How the site reads the vault's notes, once the DM has connected it. */
  readonly reading: VaultReading | undefined;
}

export interface CampaignPreparationSaveDetail extends CampaignPreparation {
  readonly expectedRevision: number;
}

export class CampaignPreparationEditError extends Error {
  override readonly name = "CampaignPreparationEditError";
  constructor(readonly kind: "invalid" | "stale") {
    super(`preparation settings are ${kind}`);
  }
}

export function campaignPreparationRecord(campaign: CampaignDataset): CampaignRecord | undefined {
  return campaignCollection(campaign, "settings").records.find((record) => record.key === key);
}

export function campaignPreparation(campaign: CampaignDataset): CampaignPreparation {
  const value = recordValue(campaignPreparationRecord(campaign));
  return Object.freeze({
    vault: text(value["vault"]),
    newEntries: value["newEntries"] === "public" ? "public" : "dm",
    reading: vaultReading(value["vaultReading"]),
  });
}

function vaultReading(value: unknown): VaultReading | undefined {
  if (!isRecord(value) || (value["source"] !== "browser" && value["source"] !== "server"))
    return undefined;
  const kinds = isRecord(value["kinds"]) ? Object.entries(value["kinds"]) : [];
  const secret = value["secret"];
  return Object.freeze({
    source: value["source"],
    by: text(value["by"]),
    kinds: Object.fromEntries(
      kinds.flatMap(([key, page]) => (isVaultPage(page) ? [[key, page] as const] : [])),
    ),
    secret: Array.isArray(secret)
      ? secret.filter((word) => typeof word === "string" && word.trim() !== "")
      : defaultSecretWords,
  });
}

/**
 * What a new entry starts as. Players' entries are always public, and an event
 * records what already happened at the table.
 */
export function newEntryVisibility(
  campaign: CampaignDataset,
  collection: CampaignCollectionName,
  canManageVisibility: boolean,
): "public" | "dm" {
  return canManageVisibility && collection !== "events"
    ? campaignPreparation(campaign).newEntries
    : "public";
}

/**
 * Opens the vault's search for the record's note: the one whose `site`
 * property names the record, wherever it is now, or the one the site remembers,
 * by its file name so that moving it keeps the link working.
 */
export function vaultHref(
  campaign: CampaignDataset,
  collection: CampaignCollectionName,
  recordKey: string,
): string | undefined {
  const { vault } = campaignPreparation(campaign);
  if (vault === "") return undefined;
  const quoted = (words: string) => `"${words.replace(/[\\"]/gu, "\\$&")}"`;
  const note = rememberedNote(campaign, collection, recordKey);
  const query =
    `["site":${quoted(`${collection}/${recordKey}`)}]` +
    (note === undefined ? "" : ` OR file:${quoted(note.slice(note.lastIndexOf("/") + 1))}`);
  return `obsidian://search?vault=${encodeURIComponent(vault)}&query=${encodeURIComponent(query)}`;
}

export function prepareCampaignPreparationSave(
  campaign: CampaignDataset,
  detail: CampaignPreparationSaveDetail,
): CampaignMutation {
  const vault = detail.vault.trim();
  if (vault.length > vaultNameLimit || /[\r\n]/u.test(vault))
    throw new CampaignPreparationEditError("invalid");
  const secret = [
    ...new Set((detail.reading?.secret ?? []).map((word) => word.trim()).filter(Boolean)),
  ];
  if (secret.some((word) => word.length > secretWordLimit))
    throw new CampaignPreparationEditError("invalid");
  const record = campaignPreparationRecord(campaign);
  if (detail.expectedRevision !== (record?.revision ?? 0))
    throw new CampaignPreparationEditError("stale");
  const { vaultReading: _, ...kept } = recordValue(record);
  return Object.freeze({
    operation: "put",
    collection: "settings",
    key,
    expectedRevision: detail.expectedRevision,
    value: Object.freeze({
      ...kept,
      vault,
      newEntries: detail.newEntries,
      ...(detail.reading === undefined ? {} : { vaultReading: { ...detail.reading, secret } }),
    }),
  });
}
