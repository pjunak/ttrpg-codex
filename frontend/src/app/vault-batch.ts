import {
  campaignCollection,
  type CampaignCollectionName,
  type CampaignDataset,
} from "../core/campaign-data.js";
import { isRecord } from "../core/boundary.js";
import type { CampaignMutation } from "../core/campaign-mutations.js";
import { blankRecordFields, prepareCampaignRecordSave } from "./campaign-record-editor.js";
import { CampaignRecordEditError } from "./record-fields.js";
import { preparationKey, prepareEntryNotes, withEntryNotes } from "./vault-links.js";
import {
  proposedFields,
  readNoteText,
  sameName,
  vaultCollectionName,
  type NotePiece,
  type ProposedField,
  type VaultIndex,
  type VaultNote,
  type VaultPage,
  type VaultReading,
} from "./vault-notes.js";

/** Entries made at once; the server takes 500 changes in one save, their side effects included. */
export const batchLimit = 200;

/** A note chosen to become an entry, with the key that entry will have. */
export interface ChosenNote {
  readonly note: VaultNote;
  readonly page: VaultPage;
  readonly key: string;
  readonly source: string;
}

export interface NoteDraft {
  readonly chosen: ChosenNote;
  readonly fields: readonly ProposedField[];
  readonly pieces: readonly NotePiece[];
}

/** One new entry of a batch and the note it comes from. */
export interface BatchEntry {
  readonly collection: CampaignCollectionName;
  readonly key: string;
  readonly note: string;
  readonly value: Readonly<Record<string, unknown>>;
}

/** The entry that cannot be made from its note as it is. */
export class VaultBatchError extends Error {
  override readonly name = "VaultBatchError";
  constructor(
    readonly entry: string,
    readonly reason: CampaignRecordEditError,
  ) {
    super(`${entry}: ${reason.message}`);
  }
}

/** The campaign as if these entries existed, so that notes can refer to each other's. */
function withPlannedEntries(
  campaign: CampaignDataset,
  entries: readonly Pick<BatchEntry, "collection" | "key" | "note" | "value">[],
): CampaignDataset {
  const settings = campaignCollection(campaign, "settings").records;
  const preparation = settings.find(({ key }) => key === preparationKey);
  return {
    ...campaign,
    collections: campaign.collections.map((collection) => ({
      ...collection,
      records:
        collection.name === "settings"
          ? [
              ...settings.filter(({ key }) => key !== preparationKey),
              {
                key: preparationKey,
                revision: preparation?.revision ?? 0,
                value: withEntryNotes(preparation?.value, entries),
              },
            ]
          : [
              ...collection.records,
              ...entries
                .filter((entry) => entry.collection === collection.name)
                .map(({ key, value }) => ({ key, revision: 0, value })),
            ],
    })),
  };
}

/** Whether an entry of the same kind already has the note's name. */
export function nameTaken(campaign: CampaignDataset, { note, page }: ChosenNote): boolean {
  return campaignCollection(campaign, vaultCollectionName(page)).records.some(
    ({ value }) => isRecord(value) && sameName(value["name"], note.name),
  );
}

/** What each chosen note offers once the included ones are entries, which notes may refer to. */
export function draftNotes(
  campaign: CampaignDataset,
  index: VaultIndex,
  reading: VaultReading,
  chosen: readonly ChosenNote[],
  included: readonly ChosenNote[] = chosen,
): readonly NoteDraft[] {
  const planned = withPlannedEntries(
    campaign,
    included.map(({ note, page, key }) => ({
      collection: vaultCollectionName(page),
      key,
      note: note.path,
      value: { id: key, name: note.name, visibility: "dm" },
    })),
  );
  return chosen.map((item) => ({
    chosen: item,
    fields: proposedFields(planned, index, item.note, item.page, reading).map((field) =>
      // A place cannot be a part of itself.
      field.value === item.key ? { ...field, value: undefined, suggested: false } : field,
    ),
    pieces: readNoteText(item.source, item.note.name, {
      index,
      campaign: planned,
      secret: reading.secret,
    }).pieces,
  }));
}

/** Creates every entry hidden and remembers their notes, in one save. */
export function prepareBatch(
  campaign: CampaignDataset,
  entries: readonly BatchEntry[],
): readonly CampaignMutation[] {
  if (entries.length === 0 || entries.length > batchLimit)
    throw new Error("the batch has too many or no entries");
  const created = entries.flatMap(({ collection, key, value }) => {
    const planned = withPlannedEntries(
      campaign,
      entries.filter((other) => other.key !== key),
    );
    const { visibility: _, ...fields } = value;
    try {
      return prepareCampaignRecordSave(
        planned,
        {
          collection,
          key,
          expectedRevision: 0,
          creating: true,
          fields: { ...blankRecordFields(collection), ...fields },
          visibility: "dm",
        },
        true,
      ).mutations;
    } catch (cause: unknown) {
      if (cause instanceof CampaignRecordEditError)
        throw new VaultBatchError(String(value["name"]), cause);
      throw cause;
    }
  });
  return [...created, prepareEntryNotes(campaign, entries)];
}
