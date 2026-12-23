import { html, nothing } from "lit";
import type { CampaignDataset } from "../core/campaign-data.js";
import { renderStoredIcon, storedIconName, uiIcon } from "../ui/icons/index.js";
import type { EntitySummary } from "./campaign-projection.js";
import { campaignEnumColor, campaignEnumIcon } from "./campaign-settings.js";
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
    ${
      party === undefined
        ? nothing
        : mark(party.name, party.color, renderStoredIcon(party.badge, { fallback: "party" }))
    }
    ${
      status
        ? mark(
            entity.statusLabel,
            campaignEnumColor(campaign, "characterStatuses", entity.status),
            statusSymbol(
              entity.status,
              campaignEnumIcon(campaign, "characterStatuses", entity.status),
            ),
          )
        : nothing
    }
  </span>`;
}

function mark(label: string, color: string | undefined, symbol: unknown) {
  return html`<span class="character-mark" role="img" aria-label=${label} title=${label}
    style=${color ? `--mark-color: ${color}` : nothing}>${symbol}</span>`;
}

/** The starter symbols for dead (✝) and unknown (·) are too faint for a portrait's corner. */
function statusSymbol(status: string, icon: string) {
  if (status === "dead" && (icon === "" || storedIconName(icon) === "cross"))
    return uiIcon("skull");
  return icon === "" || icon === "·" ? "?" : renderStoredIcon(icon);
}
