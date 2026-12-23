import { LitElement, html, nothing } from "lit";
import type { CampaignCollectionName, CampaignRecord } from "../core/campaign-data.js";
import type { CampaignCharacterPatch } from "./campaign-record-editor.js";
import { recordValue, text } from "./campaign-projection.js";
import { saveCampaign } from "./campaign-writes.js";
import type { CodexPortraitEditor } from "./codex-portrait-editor.js";
import { UiLocalizationController, uiText } from "./ui-localization.js";
import { reportEditState } from "./unsaved-edit.js";
import "./codex-portrait-editor.js";

/**
 * A record page's small edit panel for its picture, opened beside it. It saves one in-place patch
 * against the record it opened with; `record-panel-closed` ends it.
 */
export class CodexRecordPanel extends LitElement {
  static override properties = {
    record: { attribute: false },
    collection: { attribute: false },
    saving: { state: true },
    error: { state: true },
  };
  declare record: CampaignRecord;
  declare collection: CampaignCollectionName;
  declare private saving: boolean;
  declare private error: string;
  #dirty = false;

  constructor() {
    super();
    new UiLocalizationController(this);
    this.saving = false;
    this.error = "";
  }
  protected override createRenderRoot() {
    return this;
  }
  /** Whether the panel holds a change not saved yet. */
  get dirty(): boolean {
    return this.#dirty;
  }
  override disconnectedCallback(): void {
    reportEditState(this, { dirty: false });
    super.disconnectedCallback();
  }
  override firstUpdated(): void {
    this.scrollIntoView({ block: "nearest" });
    this.querySelector<HTMLElement>("input")?.focus();
  }
  protected override render() {
    const value = recordValue(this.record);
    return html`<section class="character-section-editor record-panel" @input=${this.#changed} @change=${this.#changed}>
      <fieldset ?disabled=${this.saving}>
        <codex-portrait-editor .noun=${"picture"} .fallback=${text(value["badge"])}
          .portrait=${value["portrait"]} .disabled=${this.saving}></codex-portrait-editor>
        ${this.error ? html`<p role="alert">${this.error}</p>` : nothing}
        <div class="character-local-actions">
          <button class="ui-action" type="button" @click=${this.#close}>${uiText("Cancel")}</button>
          <button class="ui-action" data-ui-variant="primary" type="button" @click=${this.#save}>${uiText(this.saving ? "Saving…" : "Save changes")}</button>
        </div>
      </fieldset>
    </section>`;
  }
  readonly #changed = (): void => {
    if (this.#dirty) return;
    this.#dirty = true;
    reportEditState(this, { dirty: true });
  };
  readonly #close = (): void => {
    if (this.saving) return;
    this.dispatchEvent(new CustomEvent("record-panel-closed", { bubbles: true, composed: true }));
  };
  readonly #save = async (): Promise<void> => {
    if (this.saving) return;
    const portrait =
      this.querySelector<CodexPortraitEditor>("codex-portrait-editor")?.editorValue();
    if (portrait === undefined) return this.#close();
    const patch: CampaignCharacterPatch = {
      collection: this.collection,
      base: this.record,
      fields: {},
      portrait,
    };
    this.saving = true;
    this.error = "";
    reportEditState(this, { dirty: true, saving: true });
    const result = await saveCampaign(this, "record-patch", patch, () => this.isConnected);
    this.saving = false;
    if (!this.isConnected) return;
    if (!result.ok) {
      this.error = result.message;
      reportEditState(this, { dirty: true });
      return;
    }
    this.#dirty = false;
    reportEditState(this, { dirty: false });
    this.#close();
  };
}

if (!customElements.get("codex-record-panel"))
  customElements.define("codex-record-panel", CodexRecordPanel);
