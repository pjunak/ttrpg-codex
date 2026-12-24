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
import { UiLocalizationController, uiText } from "./ui-localization.js";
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
    filledFrom: { attribute: false },
    text: { state: true },
    error: { state: true },
    copied: { state: true },
  };
  declare campaign: CampaignDataset;
  declare collection: CampaignCollectionName;
  declare record: CampaignRecord;
  /** The note this entry was just made from; its panel opens by itself. */
  declare filledFrom: string | undefined;
  /** The note's text, once read. */
  declare private text: string | undefined;
  declare private error: string;
  declare private copied: boolean;
  #shown = "";
  #open = false;
  readonly #ui = new UiLocalizationController(this);
  readonly #vault = new VaultController(this, (index) => void this.#read(index));

  constructor() {
    super();
    this.filledFrom = undefined;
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
  protected override willUpdate(): void {
    if (this.#shown === this.#site) return;
    this.#shown = this.#site;
    this.#clear();
    this.#open = this.filledFrom !== undefined;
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
    const note = index.noteFor(this.collection, this.record.key);
    if (note === undefined) return this.#unlinked(index);
    if (this.text === undefined) return nothing;
    const context: CampaignMarkdownContext = {
      dataset: this.campaign,
      currentCollection: this.collection,
      currentKey: this.record.key,
    };
    return html`<p class="vault-note-path">${note.path}</p>
      ${parseCampaignMarkdownDocuments([this.text]).map((document) => renderCampaignMarkdown(document, context))}
      ${this.#vault.tools()}`;
  }

  /** The line that ties a note to this entry; the site never writes to the vault. */
  #unlinked(index: VaultIndex) {
    const name = recordValue(this.record)["name"];
    const note =
      index.notes.find(({ path }) => path === this.filledFrom) ??
      index.notes.find((candidate) => sameName(name, candidate.name));
    const line = `site: ${this.#site}`;
    return html`<p>${
      note === undefined
        ? this.#ui.t("vault.unlinked")
        : this.#ui.t(note.sites.length > 0 ? "vault.unlinkedMore" : "vault.unlinkedNote", {
            note: note.path,
          })
    }</p>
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

  async #read(index: VaultIndex): Promise<void> {
    const site = this.#site;
    const note: VaultNote | undefined = index.noteFor(this.collection, this.record.key);
    this.#clear();
    if (note === undefined) return;
    try {
      const source = await (await this.#vault.read(note.path)).text();
      if (!this.isConnected || this.#site !== site) return;
      const { pieces } = readNoteText(source, note.name, {
        index,
        campaign: this.campaign,
        secret: [],
      });
      this.text = keptText(pieces, "locations").description;
    } catch (cause: unknown) {
      if (this.isConnected && this.#site === site) this.error = uiText(vaultErrorKey(cause));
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
    this.text = undefined;
    this.error = "";
    this.copied = false;
  }
}

if (!customElements.get("codex-vault-note"))
  customElements.define("codex-vault-note", CodexVaultNote);
