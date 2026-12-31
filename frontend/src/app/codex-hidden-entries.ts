import { LitElement, html, nothing } from "lit";
import { repeat } from "lit/directives/repeat.js";
import type { CampaignDataset } from "../core/campaign-data.js";
import { saveCampaign } from "./campaign-writes.js";
import {
  hiddenEntries,
  revealLimit,
  type HiddenEntries,
  type HiddenEntryKey,
} from "./hidden-entries.js";
import { recordHref } from "./routes.js";
import { UiLocalizationController, uiCollectionLabel } from "./ui-localization.js";

const entryId = ({ collection, key }: HiddenEntryKey): string => `${collection}/${key}`;

/** What players cannot see yet, where the DM ticks entries and reveals them together. */
export class CodexHiddenEntries extends LitElement {
  static override properties = {
    campaign: { attribute: false },
    chosen: { state: true },
    saving: { state: true },
    message: { state: true },
  };
  declare campaign: CampaignDataset;
  declare private chosen: ReadonlySet<string>;
  declare private saving: boolean;
  declare private message: string;
  #failed = false;
  readonly #ui = new UiLocalizationController(this);
  constructor() {
    super();
    this.chosen = new Set();
    this.saving = false;
    this.message = "";
  }
  protected override createRenderRoot() {
    return this;
  }
  protected override render() {
    if (this.campaign === undefined) return nothing;
    const groups = hiddenEntries(this.campaign, this.#ui.locale),
      total = groups.reduce((sum, { entries }) => sum + entries.length, 0),
      // An entry revealed or deleted elsewhere is no longer in the list.
      chosen = this.#chosen(groups).length;
    return html`<p class="dm-section-hint">${total === 0 ? this.#ui.t("dm.hiddenEmpty") : this.#ui.plural("dm.hiddenCount", total)}</p>
      ${repeat(
        groups,
        ({ page }) => page.id,
        (group) => this.#group(group),
      )}
      ${
        total === 0
          ? nothing
          : html`<div class="dm-reveal"><button type="button" class="ui-action" data-ui-variant="primary"
          ?disabled=${this.saving || chosen === 0 || chosen > revealLimit} @click=${this.#reveal}>${
            chosen === 0 ? this.#ui.t("audience.reveal") : this.#ui.plural("dm.reveal", chosen)
          }</button></div>`
      }
      ${this.message ? html`<p class="dm-section-hint" role=${this.#failed ? "alert" : "status"}>${this.message}</p>` : nothing}`;
  }
  #group({ page, entries }: HiddenEntries) {
    return html`<details class="dm-hidden-group" data-dm-collection=${page.id}>
      <summary>${uiCollectionLabel(page.id, "other")} <strong>${new Intl.NumberFormat(this.#ui.locale).format(entries.length)}</strong></summary>
      <ul>${repeat(
        entries,
        ({ key }) => key,
        ({ key, name }) => {
          const id = entryId({ collection: page.collection, key });
          return html`<li><label><input type="checkbox" .checked=${this.chosen.has(id)} ?disabled=${this.saving}
            @change=${(event: Event) => this.#choose(id, (event.target as HTMLInputElement).checked)} /><span>${name}</span></label>
            <a href=${recordHref(page, key)} aria-label=${this.#ui.t("dm.openEntry", { name })}>${this.#ui.t("dm.open")}</a></li>`;
        },
      )}</ul>
    </details>`;
  }
  #chosen(groups: readonly HiddenEntries[]): readonly HiddenEntryKey[] {
    return groups.flatMap(({ page, entries }) =>
      entries
        .map(({ key }) => ({ collection: page.collection, key }))
        .filter((entry) => this.chosen.has(entryId(entry))),
    );
  }
  #choose(id: string, on: boolean): void {
    const chosen = new Set(this.chosen);
    if (on) chosen.add(id);
    else chosen.delete(id);
    this.chosen = chosen;
    this.message = "";
  }
  readonly #reveal = async (): Promise<void> => {
    const entries = this.#chosen(hiddenEntries(this.campaign, this.#ui.locale));
    if (this.saving || entries.length === 0) return;
    this.saving = true;
    this.message = "";
    const result = await saveCampaign(this, "reveal", entries);
    this.saving = false;
    this.#failed = !result.ok;
    if (result.ok) this.chosen = new Set();
    this.message = result.ok ? this.#ui.plural("dm.revealed", entries.length) : result.message;
  };
}
customElements.define("codex-hidden-entries", CodexHiddenEntries);
