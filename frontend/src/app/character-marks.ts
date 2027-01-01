import { html, nothing } from "lit";
import type { CampaignDataset } from "../core/campaign-data.js";
import { renderStoredIcon } from "../ui/icons/index.js";
import type { EntitySummary } from "./campaign-projection.js";
import { campaignEnumColor, campaignEnumIcon, defaultStatusIcon } from "./campaign-settings.js";
import { uiText } from "./ui-localization.js";

/**
 * The small emblems on a character card's portrait: hidden from players, the
 * party, and any status except the ordinary "alive".
 */
export function characterMarks(campaign: CampaignDataset, entity: EntitySummary) {
  const party = entity.partyIdentity;
  const status = entity.status !== "" && entity.status !== "alive";
  if (entity.visibility !== "dm" && party === undefined && !status) return nothing;
  return html`<span class="character-marks">
    ${entity.visibility === "dm" ? html`<span class="dm-badge">${uiText("DM")}</span>` : nothing}
    ${party === undefined ? nothing : mark(party.name, party.color, renderStoredIcon(party.badge, { plain: true }))}
    ${
      status
        ? mark(
            entity.statusLabel,
            campaignEnumColor(campaign, "characterStatuses", entity.status),
            renderStoredIcon(campaignEnumIcon(campaign, "characterStatuses", entity.status), {
              fallback: defaultStatusIcon,
              plain: true,
            }),
          )
        : nothing
    }
  </span>`;
}

function mark(label: string, color: string | undefined, symbol: unknown) {
  return html`<span class="character-mark" role="img" aria-label=${label} title=${label}
    style=${color ? `--mark-color: ${color}` : nothing}>${symbol}</span>`;
}
