import { campaignCollection, type CampaignDataset } from "../core/campaign-data.js";
import type { ContextMenuItem } from "../ui/context-menu.js";
import type { EntryIdentity } from "./campaign-notebook.js";
import { recordChoiceLabel } from "./record-name.js";
import { campaignPages } from "./routes.js";
import { currentUiLocale, uiText } from "./ui-localization.js";

export interface EntryChoiceOptions {
  readonly current?: EntryIdentity | undefined;
  /** Offers to clear the choice. */
  readonly clearable?: boolean;
  /** An entry that cannot be chosen. */
  readonly except?: EntryIdentity;
  readonly choose: (entry: EntryIdentity | undefined) => void;
}

/** Any entry of the campaign: its kind first, then the entry. */
export function entryChoices(
  campaign: CampaignDataset,
  { current, clearable, except, choose }: EntryChoiceOptions,
): readonly ContextMenuItem[] {
  const collator = new Intl.Collator(currentUiLocale(), { numeric: true, sensitivity: "base" });
  return [
    ...(clearable
      ? [{ label: uiText("None"), checked: current === undefined, run: () => choose(undefined) }]
      : []),
    ...campaignPages.flatMap((page) => {
      const { collection } = page;
      const entries = campaignCollection(campaign, collection)
        .records.filter((record) => except?.collection !== collection || except.key !== record.key)
        .map((record) => ({ key: record.key, label: recordChoiceLabel(collection, record) }))
        .sort((a, b) => collator.compare(a.label, b.label));
      return entries.length === 0
        ? []
        : [
            {
              label: page.plural,
              icon: page.icon,
              searchable: entries.length > 8,
              children: () =>
                entries.map(({ key, label }) => ({
                  label,
                  checked: current?.collection === collection && current.key === key,
                  run: () => choose({ collection, key }),
                })),
            },
          ];
    }),
  ];
}
