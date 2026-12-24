import { LitElement, html, nothing } from "lit";
import type { CampaignDataset } from "../core/campaign-data.js";
import { uiIcon } from "../ui/icons/index.js";
import {
  campaignPreparation,
  campaignPreparationRecord,
  vaultNameLimit,
  type CampaignPreparationSaveDetail,
} from "./campaign-preparation.js";
import { saveCampaign } from "./campaign-writes.js";
import { saveFailure } from "./save-failure.js";
import { UiLocalizationController } from "./ui-localization.js";
import type { VaultSetupChange } from "./codex-vault-setup.js";
import "./codex-vault-setup.js";
import { confirmDiscardUnsavedEdit, reportEditState } from "./unsaved-edit.js";

/** How the DM prepares: what new entries start as and which Obsidian vault holds the notes. */
export class CodexPreparationSettings extends LitElement {
  static override properties = {
    campaign: { attribute: false },
    busy: { type: Boolean },
    draft: { state: true },
    dirty: { state: true },
    saving: { state: true },
    error: { state: true },
  };
  declare campaign: CampaignDataset | undefined;
  /** The app is saving or otherwise busy, so no write may start. */
  declare busy: boolean;
  declare private draft: CampaignPreparationSaveDetail | undefined;
  declare private dirty: boolean;
  declare private saving: boolean;
  declare private error: string;
  readonly #ui = new UiLocalizationController(this);

  constructor() {
    super();
    this.campaign = undefined;
    this.busy = false;
    this.draft = undefined;
    this.dirty = false;
    this.saving = false;
    this.error = "";
  }
  protected override createRenderRoot() {
    return this;
  }
  protected override willUpdate(changed: Map<PropertyKey, unknown>): void {
    if (this.draft === undefined || (changed.has("campaign") && !this.dirty)) this.#reset();
  }
  protected override render() {
    if (this.draft === undefined) return nothing;
    const draft = this.draft;
    const choice = (value: "public" | "dm", label: string) =>
      html`<label><input type="radio" name="newEntries" value=${value} .checked=${draft.newEntries === value}
        ?disabled=${this.#locked} @change=${() => this.#change({ newEntries: value })} />${label}</label>`;
    return html`<section class="settings-ledger settings-preparation-panel" aria-labelledby="settings-preparation-title">
      <header class="settings-ledger-heading"><h2 id="settings-preparation-title">${uiIcon("dm")} ${this.#ui.t("preparation.title")}</h2></header>
      <p class="settings-hint">${this.#ui.t("preparation.intro")}</p>
      <form @submit=${this.#save}>
        <fieldset data-ui="choices" class="record-choices">
          <legend>${this.#ui.t("preparation.newEntries")}</legend>
          ${choice("dm", this.#ui.t("audience.stateHidden"))}
          ${choice("public", this.#ui.t("audience.stateVisible"))}
        </fieldset>
        <p class="settings-hint">${this.#ui.t("preparation.newEntriesHint")}</p>
        <div class="settings-edit-grid">
          <label><span>${this.#ui.t("preparation.vault")}</span><input name="vault" maxlength=${vaultNameLimit}
            .value=${draft.vault} ?disabled=${this.#locked}
            @input=${(event: Event) => this.#change({ vault: (event.currentTarget as HTMLInputElement).value })} /></label>
        </div>
        <p class="settings-hint">${this.#ui.t("preparation.vaultHint")}</p>
        <codex-vault-setup .reading=${draft.reading} .disabled=${this.#locked}
          @vault-setup-change=${this.#vaultChanged}></codex-vault-setup>
        ${saveFailure(this.error)}
        <div class="settings-edit-actions">
          <button data-ui-variant="primary" type="submit" ?disabled=${this.#locked}>${this.#ui.t(this.saving ? "settings.saving" : "dashboard.save")}</button>
          <button type="button" ?disabled=${this.#locked} @click=${this.#cancel}>${this.#ui.t("dashboard.cancel")}</button>
        </div>
      </form>
    </section>`;
  }
  #reset(campaign = this.campaign): void {
    if (campaign === undefined) return;
    this.draft = {
      ...campaignPreparation(campaign),
      expectedRevision: campaignPreparationRecord(campaign)?.revision ?? 0,
    };
    this.error = "";
    this.#setDirty(false);
  }
  get #locked(): boolean {
    return this.busy || this.saving;
  }
  #setDirty(dirty: boolean): void {
    this.dirty = dirty;
    reportEditState(this, { dirty });
  }
  #change(change: Partial<CampaignPreparationSaveDetail>): void {
    if (this.#locked || this.draft === undefined) return;
    this.draft = { ...this.draft, ...change };
    this.error = "";
    this.#setDirty(true);
  }
  readonly #vaultChanged = (event: CustomEvent<VaultSetupChange>): void => {
    const { reading, vault } = event.detail;
    this.#change({
      reading,
      ...(vault !== undefined && this.draft?.vault === "" ? { vault } : {}),
    });
  };
  readonly #cancel = (): void => {
    if (
      !this.#locked &&
      confirmDiscardUnsavedEdit(this.dirty, (message) => window.confirm(message))
    )
      this.#reset();
  };
  readonly #save = async (event: SubmitEvent): Promise<void> => {
    event.preventDefault();
    const draft = this.draft;
    if (this.#locked || draft === undefined) return;
    this.saving = true;
    this.error = "";
    const result = await saveCampaign(this, "preparation", draft);
    this.saving = false;
    if (!this.isConnected || this.draft !== draft) return;
    if (result.ok) this.#reset(result.campaign);
    else this.error = result.message;
  };
}

customElements.define("codex-preparation-settings", CodexPreparationSettings);
