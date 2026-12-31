import { LitElement, html, nothing } from "lit";
import type {
  CampaignCollectionName,
  CampaignDataset,
  CampaignRecord,
} from "../core/campaign-data.js";
import { campaignPreparation } from "./campaign-preparation.js";
import {
  parseCampaignMarkdownDocuments,
  renderCampaignMarkdown,
  type CampaignMarkdownContext,
} from "./campaign-markdown.js";
import { recordValue } from "./campaign-projection.js";
import { saveCampaign } from "./campaign-writes.js";
import { UiLocalizationController, uiText } from "./ui-localization.js";
import { entryNote } from "./vault-links.js";
import { VaultController, vaultErrorKey } from "./vault-controller.js";
import {
  keptText,
  readNoteText,
  sameName,
  type VaultIndex,
  type VaultNote,
} from "./vault-notes.js";

/** The DM's own note about an entry, read from the vault beneath the article. */
export class CodexVaultNote extends LitElement {
  static override properties = {
    campaign: { attribute: false },
    collection: { attribute: false },
    record: { attribute: false },
    text: { state: true },
    error: { state: true },
    copied: { state: true },
    saving: { state: true },
  };
  declare campaign: CampaignDataset;
  declare collection: CampaignCollectionName;
  declare record: CampaignRecord;
  /** The note's text, once read. */
  declare private text: string | undefined;
  declare private error: string;
  declare private copied: boolean;
  declare private saving: boolean;
  #shown = "";
  #open = false;
  /** The path of the note whose text is shown or being read. */
  #read: string | undefined;
  readonly #ui = new UiLocalizationController(this);
  readonly #vault = new VaultController(this, (index) => void this.#readNote(index));

  constructor() {
    super();
    this.saving = false;
    this.#clear();
  }
  protected override createRenderRoot() {
    return this;
  }
  override disconnectedCallback(): void {
    super.disconnectedCallback();
    this.#open = false;
    this.#clear();
  }
  protected override willUpdate(changed: Map<PropertyKey, unknown>): void {
    if (this.#shown === this.#site) {
      // The note may have been linked or unlinked since.
      const index = this.#vault.index;
      if (changed.has("campaign") && index !== undefined && this.#note(index)?.path !== this.#read)
        void this.#readNote(index);
      return;
    }
    this.#shown = this.#site;
    this.#clear();
    this.#open = false;
    this.#vault.close();
  }

  get #site(): string {
    return `${this.collection}/${this.record.key}`;
  }

  protected override render() {
    if (campaignPreparation(this.campaign).reading === undefined) return nothing;
    return html`<details class="vault-note" .open=${this.#open} @toggle=${this.#toggled}>
      <summary>${this.#ui.t("vault.note")}</summary>
      ${this.#vault.gate()}
      ${this.error === "" ? nothing : html`<p role="alert">${this.error}</p>`}
      ${this.#vault.index === undefined ? nothing : this.#body(this.#vault.index)}
    </details>`;
  }

  #body(index: VaultIndex) {
    const note = this.#note(index);
    if (note === undefined) return this.#unlinked(index);
    if (this.text === undefined) return nothing;
    const context: CampaignMarkdownContext = {
      dataset: this.campaign,
      currentCollection: this.collection,
      currentKey: this.record.key,
    };
    return html`<p class="vault-note-path">${note.path}</p>
      ${parseCampaignMarkdownDocuments([this.text]).map((document) => renderCampaignMarkdown(document, context))}
      <div class="vault-gate-actions">${this.#vault.tools(this.saving)}
        ${
          note.sites.includes(this.#site)
            ? nothing
            : html`<button class="ui-action" type="button" ?disabled=${this.saving} @click=${() => void this.#link("")}>${this.#ui.t("vault.unlink")}</button>`
        }</div>`;
  }

  /** The line that ties a note to this entry; the site never writes to the vault. */
  #unlinked(index: VaultIndex) {
    const name = recordValue(this.record)["name"];
    const note = index.notes.find((candidate) => sameName(name, candidate.name));
    const line = `site: ${this.#site}`;
    return html`${
      note === undefined
        ? nothing
        : html`<p>${this.#ui.t("vault.unlinkedNote", { note: note.path })}
            <button class="ui-action" type="button" ?disabled=${this.saving} @click=${() => void this.#link(note.path)}>${this.#ui.t("vault.link")}</button></p>`
    }
      <p>${this.#ui.t(note === undefined ? "vault.unlinked" : "vault.unlinkedOther")}</p>
      <p class="vault-site-line"><code>${line}</code>
        <button class="ui-action" type="button" @click=${() => void this.#copy(line)}>${this.#ui.t(this.copied ? "vault.copied" : "vault.copy")}</button></p>
      ${this.#vault.tools()}`;
  }

  readonly #toggled = (event: Event): void => {
    const open = (event.currentTarget as HTMLDetailsElement).open;
    this.#open = open;
    const reading = campaignPreparation(this.campaign).reading;
    if (open && reading !== undefined && this.#vault.idle)
      void this.#vault.open(reading.source, true);
  };

  #note(index: VaultIndex): VaultNote | undefined {
    return entryNote(this.campaign, index, this.collection, this.record.key);
  }

  /** Remembers the entry's note, or forgets it when the path is empty. */
  async #link(note: string): Promise<void> {
    if (this.saving) return;
    this.saving = true;
    this.error = "";
    const { collection, record } = this;
    const result = await saveCampaign(this, "entry-note", { collection, key: record.key, note });
    this.saving = false;
    if (!result.ok && this.record.key === record.key) this.error = result.message;
  }

  async #readNote(index: VaultIndex): Promise<void> {
    const site = this.#site;
    const note = this.#note(index);
    this.#clear();
    this.#read = note?.path;
    if (note === undefined) return;
    try {
      const source = await (await this.#vault.read(note.path)).text();
      if (!this.isConnected || this.#site !== site || this.#read !== note.path) return;
      const { pieces } = readNoteText(source, note.name, {
        index,
        campaign: this.campaign,
        secret: [],
      });
      this.text = keptText(pieces);
    } catch (cause: unknown) {
      if (this.isConnected && this.#site === site && this.#read === note.path)
        this.error = uiText(vaultErrorKey(cause));
    }
  }

  async #copy(line: string): Promise<void> {
    try {
      await navigator.clipboard.writeText(line);
      this.copied = true;
    } catch {
      this.error = this.#ui.t("vault.copyFailed");
    }
  }

  #clear(): void {
    this.#read = undefined;
    this.text = undefined;
    this.error = "";
    this.copied = false;
  }
}

if (!customElements.get("codex-vault-note"))
  customElements.define("codex-vault-note", CodexVaultNote);
