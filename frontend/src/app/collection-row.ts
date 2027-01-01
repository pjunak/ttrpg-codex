import { html, nothing } from "lit";
import type { CampaignDataset } from "../core/campaign-data.js";
import { renderFactionChip } from "./article-context-view.js";
import { type EntitySummary, cssHexColor } from "./campaign-projection.js";
import { characterMarks } from "./character-marks.js";
import { mysteryBadge } from "./codex-notebook.js";
import { recordArtwork } from "./record-article.js";
import { recordMenuButton } from "./record-menu-button.js";
import type { CampaignPageDefinition } from "./routes.js";
import { uiPlural, uiText } from "./ui-localization.js";

export function recordRow(
  campaign: CampaignDataset,
  entity: EntitySummary,
  page: CampaignPageDefinition,
  canEdit: boolean,
  memberCount?: number,
) {
  const character = page.collection === "characters";
  const compact = !character && entity.portrait === undefined;
  const factionColor =
    page.collection === "factions" ? cssHexColor(entity.raw["color"]) : undefined;
  return html`<div class="record-row-shell ui-card">
    <a class=${`record-row${entity.portrait ? "" : " no-artwork"}${compact ? " is-compact" : ""}${character && entity.status === "dead" ? " is-dead" : ""}`} href=${entity.route}
      style=${factionColor ? `--entity-color: ${factionColor}` : nothing}>
      ${recordArtwork(entity, page.icon, "record-row-mark", "lazy", page.collection === "locations" ? campaign : undefined)}
      <span class="record-row-copy">
        ${entity.titleFirst ? html`<span class="record-kicker">${entity.title}</span>` : nothing}
        <strong>${entity.name}</strong>
        ${entity.title === "" || entity.titleFirst ? nothing : html`<span>${entity.title}</span>`}
        ${page.collection === "mysteries" ? html`<span class="record-row-meta">${mysteryBadge(entity.raw)}</span>` : nothing}
        ${entity.faction && !entity.partyIdentity ? renderFactionChip(entity.faction, false) : nothing}
        ${memberCount === undefined ? nothing : html`<span class="record-row-meta">${uiPlural("browse.memberCount", memberCount)}</span>`}
        ${entity.excerpt === "" || character ? nothing : html`<small>${entity.excerpt}</small>`}
      </span>
      ${character ? characterMarks(campaign, entity) : entity.visibility === "dm" ? html`<span class="dm-badge">${uiText("DM")}</span>` : nothing}
    </a>${canEdit ? recordMenuButton(entity.route, entity.name) : nothing}
  </div>`;
}
