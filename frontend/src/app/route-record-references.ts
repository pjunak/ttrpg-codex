import type { ActiveBrowserContribution } from "../addons/browser-sdk.js";
import type { CampaignDataset } from "../core/campaign-data.js";
import { recordName } from "./record-name.js";
import { campaignPages, recordHref } from "./routes.js";

/** Labels and routes from the role-projected dataset, limited to approved grants. */
export function routeRecordReferences(
  campaign: CampaignDataset | undefined,
  active: ActiveBrowserContribution,
) {
  const resources = new Set(
    active.permissions
      ?.filter((grant) => grant.id === "core.data.read")
      .flatMap((grant) => grant.resources),
  );
  const pages = campaignPages.filter((page) => resources.has(page.collection));
  if (!pages.length) return undefined;
  const records: { collection: string; id: string; label: string; href: string }[] = [];
  const encoder = new TextEncoder();
  let bytes = 0,
    truncated = false;
  for (const page of pages)
    for (const record of campaign?.collections.find(
      (collection) => collection.name === page.collection,
    )?.records ?? []) {
      const reference = {
        collection: page.collection,
        id: record.key,
        label: recordName(record).slice(0, 200),
        href: recordHref(page, record.key),
      };
      const size = encoder.encode(JSON.stringify(reference)).length;
      // Keep the catalog small; route context is copied into every contribution.
      if (records.length >= 1000 || bytes + size > 48_000) {
        truncated = true;
        continue;
      }
      bytes += size;
      records.push(reference);
    }
  return { records, truncated, ready: campaign !== undefined };
}
