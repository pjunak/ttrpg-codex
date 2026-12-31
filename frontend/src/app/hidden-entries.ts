import {
  campaignCollection,
  type CampaignCollectionName,
  type CampaignDataset,
} from "../core/campaign-data.js";
import type { CampaignMutation } from "../core/campaign-mutations.js";
import { recordValue } from "./campaign-projection.js";
import { collectionManagesVisibility } from "./campaign-record-editor.js";
import { recordChoiceLabel } from "./record-name.js";
import { campaignPages, type CampaignPageDefinition } from "./routes.js";

/** The server accepts this many changes in one save. */
export const revealLimit = 500;

export interface HiddenEntryKey {
  readonly collection: CampaignCollectionName;
  readonly key: string;
}
export interface HiddenEntries {
  readonly page: CampaignPageDefinition;
  readonly entries: readonly { readonly key: string; readonly name: string }[];
}

/** The entries players cannot see, by page and name; pages without any are left out. */
export function hiddenEntries(campaign: CampaignDataset, locale: string): readonly HiddenEntries[] {
  return campaignPages
    .filter(({ collection }) => collectionManagesVisibility(collection))
    .map((page) => ({
      page,
      entries: campaignCollection(campaign, page.collection)
        .records.filter((record) => recordValue(record)["visibility"] === "dm")
        .map((record) => ({
          key: record.key,
          name: recordChoiceLabel(page.collection, record),
        }))
        .sort((left, right) => left.name.localeCompare(right.name, locale)),
    }))
    .filter(({ entries }) => entries.length > 0);
}

/** Shows the chosen entries to players as they are stored now; one already visible or deleted needs nothing. */
export function prepareReveal(
  campaign: CampaignDataset,
  chosen: readonly HiddenEntryKey[],
): readonly CampaignMutation[] {
  return chosen.flatMap(({ collection, key }) => {
    const record = campaignCollection(campaign, collection).records.find(
      (item) => item.key === key,
    );
    const value = recordValue(record);
    return record === undefined || value["visibility"] !== "dm"
      ? []
      : [
          {
            operation: "put",
            collection,
            key,
            expectedRevision: record.revision,
            value: { ...value, visibility: "public" },
          },
        ];
  });
}
