import { html, nothing } from "lit";
import type { CampaignDataset } from "../core/campaign-data.js";
import {
  parseCampaignMarkdown,
  renderCampaignMarkdown,
  type CampaignMarkdownContext,
} from "./campaign-markdown.js";
import { uiText } from "./ui-localization.js";
import {
  vaultCollectionName,
  type NotePiece,
  type ProposedField,
  type VaultPage,
} from "./vault-notes.js";

/** What the DM decides about one note: which fields (by key) and pieces (by number) players may know. */
export interface NoteChoice {
  readonly campaign: CampaignDataset;
  readonly page: VaultPage;
  readonly disabled: boolean;
  kept(part: string | number): boolean;
  keep(parts: readonly (string | number)[], keep: boolean): void;
}

export function noteFieldChoices(fields: readonly ProposedField[], choice: NoteChoice) {
  if (fields.length === 0) return nothing;
  return html`<ul class="vault-fields">${fields.map(
    ({ key, label, shown, value }) => html`<li><label>
      <input type="checkbox" .checked=${value !== undefined && choice.kept(key)} ?disabled=${choice.disabled || value === undefined}
        @change=${() => choice.keep([key], !choice.kept(key))} />
      <span>${label}: ${shown}</span></label>${
        value === undefined ? html`<small>${uiText("vault.noMatch")}</small>` : nothing
      }</li>`,
  )}</ul>`;
}

export function notePieceChoices(pieces: readonly NotePiece[], choice: NoteChoice) {
  const context: CampaignMarkdownContext = {
    dataset: choice.campaign,
    currentCollection: vaultCollectionName(choice.page),
  };
  /** A heading brings along what is under it, except the parts marked secret. */
  const toggle = (piece: NotePiece): void => {
    const keep = !choice.kept(piece.id);
    const under = pieces.filter(
      ({ within, secret }) => within.includes(piece.id) && (!keep || !secret || piece.secret),
    );
    choice.keep([piece.id, ...under.map(({ id }) => id)], keep);
  };
  return html`<div class="vault-pieces">${pieces.map((piece) => {
    const title =
      piece.heading ||
      uiText(piece.within.length > 0 || piece.secret ? "vault.callout" : "vault.beginning");
    return html`<section class="vault-piece" data-secret=${piece.secret ? "" : nothing}>
      <label><input type="checkbox" .checked=${choice.kept(piece.id)} ?disabled=${choice.disabled}
        @change=${() => toggle(piece)} /><strong>${title}</strong>
        ${piece.secret ? html`<small>${uiText("vault.secret")}</small>` : nothing}</label>
      ${piece.body === "" ? nothing : renderCampaignMarkdown(parseCampaignMarkdown(piece.body), context)}
    </section>`;
  })}</div>`;
}
