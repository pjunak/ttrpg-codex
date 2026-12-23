import { html, nothing } from "lit";
import type { CampaignCollectionName, CampaignDataset } from "../core/campaign-data.js";
import { uiIcon } from "../ui/icons/index.js";
import { vaultHref } from "./campaign-preparation.js";
import { uiText } from "./ui-localization.js";

/** The toolbar link to a record's note, for a DM whose campaign has a vault. */
export function vaultLink(
  campaign: CampaignDataset,
  collection: CampaignCollectionName,
  recordKey: string,
) {
  const href = vaultHref(campaign, collection, recordKey);
  return href === undefined
    ? nothing
    : html`<a class="ui-action record-toolbar-button record-vault-link" href=${href}
        title=${uiText("preparation.openVault")}>${uiIcon("external")}<span class="record-toolbar-label">Obsidian</span></a>`;
}
