import {
  campaignCollection,
  type CampaignCollectionName,
  type CampaignDataset,
  type CampaignRecord,
} from "../core/campaign-data.js";
import { isRecord } from "../core/boundary.js";
import type { CampaignMutation } from "../core/campaign-mutations.js";
import { campaignPages, type CampaignPageDefinition } from "./routes.js";
import type { VaultIndex, VaultNote } from "./vault-notes.js";

/** The settings record holding how the DM prepares; players never receive it. */
export const preparationKey = "preparation";
/** Its field with the note each entry came from: `<collection>/<key>` to the note's path. */
const notesField = "vaultNotes";

export interface EntryNote {
  readonly collection: CampaignCollectionName;
  readonly key: string;
  /** The note's path in the vault, or empty to forget it. */
  readonly note: string;
}

export interface SiteEntry {
  readonly page: CampaignPageDefinition;
  readonly record: CampaignRecord;
}

interface VaultLinks {
  readonly entries: ReadonlyMap<string, readonly string[]>;
  readonly notes: ReadonlyMap<string, VaultNote>;
}

const known = new WeakMap<CampaignDataset, WeakMap<VaultIndex, VaultLinks>>();

function preparation(campaign: CampaignDataset): CampaignRecord | undefined {
  return campaignCollection(campaign, "settings").records.find(({ key }) => key === preparationKey);
}

/** The path of the note an entry came from, as the site remembers it. */
export function rememberedNote(
  campaign: CampaignDataset,
  collection: CampaignCollectionName,
  key: string,
): string | undefined {
  const path = rememberedNotes(preparation(campaign)?.value)[`${collection}/${key}`];
  return typeof path === "string" && path !== "" ? path : undefined;
}

function rememberedNotes(value: unknown): Readonly<Record<string, unknown>> {
  const notes = isRecord(value) ? value[notesField] : undefined;
  return isRecord(notes) ? notes : {};
}

/** The preparation settings' value once these entries' notes are remembered. */
export function withEntryNotes(
  value: unknown,
  links: readonly EntryNote[],
): Readonly<Record<string, unknown>> {
  const notes: Record<string, unknown> = { ...rememberedNotes(value) };
  for (const { collection, key, note } of links)
    if (note === "") delete notes[`${collection}/${key}`];
    else notes[`${collection}/${key}`] = note;
  return { ...(isRecord(value) ? value : {}), [notesField]: notes };
}

export function prepareEntryNotes(
  campaign: CampaignDataset,
  links: readonly EntryNote[],
): CampaignMutation {
  const record = preparation(campaign);
  return {
    operation: "put",
    collection: "settings",
    key: preparationKey,
    expectedRevision: record?.revision ?? 0,
    value: withEntryNotes(record?.value, links),
  };
}

/**
 * Which note describes which entry. A note's own `site` property decides; for
 * other entries the site remembers the note, and finds a moved one by its name.
 */
function vaultLinks(campaign: CampaignDataset, index: VaultIndex): VaultLinks {
  const cached = known.get(campaign)?.get(index);
  if (cached !== undefined) return cached;
  const entries = new Map<string, string[]>();
  const notes = new Map<string, VaultNote>();
  const link = (note: VaultNote, site: string) => {
    entries.set(note.path, [...(entries.get(note.path) ?? []), site]);
    if (!notes.has(site)) notes.set(site, note);
  };
  for (const note of index.notes) for (const site of note.sites) link(note, site);
  const named = new Set(notes.keys());
  for (const [site, path] of Object.entries(rememberedNotes(preparation(campaign)?.value))) {
    if (typeof path !== "string" || named.has(site)) continue;
    const note = index.at(path) ?? index.note(path.slice(path.lastIndexOf("/") + 1));
    if (note !== undefined) link(note, site);
  }
  const links = { entries, notes };
  const byIndex = known.get(campaign) ?? new WeakMap<VaultIndex, VaultLinks>();
  known.set(campaign, byIndex.set(index, links));
  return links;
}

/** The note that describes an entry. */
export function entryNote(
  campaign: CampaignDataset,
  index: VaultIndex,
  collection: CampaignCollectionName,
  key: string,
): VaultNote | undefined {
  return vaultLinks(campaign, index).notes.get(`${collection}/${key}`);
}

/** The entries a note describes, where the campaign still has them. */
export function siteEntries(
  campaign: CampaignDataset,
  index: VaultIndex,
  note: VaultNote,
): readonly SiteEntry[] {
  return (vaultLinks(campaign, index).entries.get(note.path) ?? []).flatMap((site) => {
    const slash = site.indexOf("/");
    const page = campaignPages.find(({ collection }) => collection === site.slice(0, slash));
    const record =
      page === undefined
        ? undefined
        : campaignCollection(campaign, page.collection).records.find(
            ({ key }) => key === site.slice(slash + 1),
          );
    return page === undefined || record === undefined ? [] : [{ page, record }];
  });
}
