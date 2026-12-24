import { LitElement, html, nothing } from "lit";
import { UiLocalizationController } from "./ui-localization.js";
import { VaultController } from "./vault-controller.js";
import { campaignPages } from "./routes.js";
import {
  defaultSecretWords,
  isVaultPage,
  kindProperties,
  notePage,
  suggestReading,
  vaultGroups,
  vaultPages,
  type VaultIndex,
  type VaultPage,
  type VaultReading,
} from "./vault-notes.js";

export interface VaultSetupChange {
  readonly reading: VaultReading | undefined;
  /** The folder's name, which Obsidian uses as the vault's name. */
  readonly vault?: string;
}

/** Connects the DM's vault and says how its notes become entries. */
export class CodexVaultSetup extends LitElement {
  static override properties = {
    reading: { attribute: false },
    disabled: { type: Boolean },
  };
  declare reading: VaultReading | undefined;
  declare disabled: boolean;
  /** The source the vault was opened for, so a change of source reopens it. */
  #opened: VaultReading["source"] | undefined;
  readonly #ui = new UiLocalizationController(this);
  readonly #vault = new VaultController(this, (index, name) => this.#connected(index, name));

  constructor() {
    super();
    this.reading = undefined;
    this.disabled = false;
  }
  protected override createRenderRoot() {
    return this;
  }
  override disconnectedCallback(): void {
    super.disconnectedCallback();
    this.#opened = undefined;
  }
  protected override updated(): void {
    const source = this.reading?.source;
    if (source === this.#opened) return;
    this.#opened = source;
    if (source === undefined) this.#vault.close();
    else void this.#vault.open(source);
  }

  protected override render() {
    const reading = this.reading;
    const choice = (value: VaultReading["source"] | "", label: string) =>
      html`<label><input type="radio" name="vaultSource" value=${value} .checked=${(reading?.source ?? "") === value}
        ?disabled=${this.disabled} @change=${() => this.#chooseSource(value)} />${label}</label>`;
    return html`<fieldset data-ui="choices" class="record-choices">
        <legend>${this.#ui.t("vault.source")}</legend>
        ${choice("", this.#ui.t("vault.sourceNone"))}
        ${choice("browser", this.#ui.t("vault.sourceBrowser"))}
        ${choice("server", this.#ui.t("vault.sourceServer"))}
      </fieldset>
      <p class="settings-hint">${this.#ui.t(
        reading === undefined
          ? "vault.noneHint"
          : reading.source === "browser"
            ? "vault.browserHint"
            : "vault.serverHint",
      )}</p>
      ${reading === undefined ? nothing : html`${this.#vault.gate()}${this.#matching(reading)}`}`;
  }

  #matching(reading: VaultReading) {
    const index = this.#vault.index;
    return html`${index === undefined ? nothing : this.#kinds(reading, index)}
      <label class="vault-secret-words"><span>${this.#ui.t("vault.secretWords")}</span>
        <textarea rows="6" ?disabled=${this.disabled} .value=${reading.secret.join("\n")}
          @change=${(event: Event) =>
            this.#change({
              ...reading,
              secret: (event.currentTarget as HTMLTextAreaElement).value
                .split("\n")
                .map((word) => word.trim())
                .filter(Boolean),
            })}></textarea></label>
      <p class="settings-hint">${this.#ui.t("vault.secretWordsHint")}</p>`;
  }

  #kinds(reading: VaultReading, index: VaultIndex) {
    const properties = kindProperties(index);
    const groups = vaultGroups(index, reading.by);
    const counts = new Map<VaultPage, number>();
    for (const note of index.notes) {
      const page = notePage(note, reading);
      if (page !== undefined) counts.set(page, (counts.get(page) ?? 0) + 1);
    }
    return html`<p role="status">${this.#ui.t("vault.found", { count: index.notes.length })}
        ${vaultPages
          .filter((page) => counts.has(page))
          .map((page) => `${pageName(page)}: ${counts.get(page)}`)
          .join(" · ")}</p>
      ${this.#vault.tools(this.disabled)}
      <label class="vault-by"><span>${this.#ui.t("vault.by")}</span>
        <select ?disabled=${this.disabled} @change=${(event: Event) => {
          const by = (event.currentTarget as HTMLSelectElement).value;
          this.#change({ ...reading, by, kinds: {} });
        }}>
          <option value="" ?selected=${reading.by === ""}>${this.#ui.t("vault.byFolder")}</option>
          ${[...new Set([...properties, ...(reading.by === "" ? [] : [reading.by])])].map(
            (property) =>
              html`<option value=${property} ?selected=${reading.by === property}>${this.#ui.t("vault.byProperty", { property })}</option>`,
          )}
        </select></label>
      <div class="vault-kinds">
        ${groups.map(
          ({ key, label, count }) => html`<label><span>${label} <small>${count}</small></span>
            <select ?disabled=${this.disabled} @change=${(event: Event) => {
              const page = (event.currentTarget as HTMLSelectElement).value;
              const { [key]: _, ...kinds } = reading.kinds;
              this.#change({
                ...reading,
                kinds: isVaultPage(page) ? { ...kinds, [key]: page } : kinds,
              });
            }}>
              <option value="" ?selected=${reading.kinds[key] === undefined}>${this.#ui.t("vault.notUsed")}</option>
              ${vaultPages.map(
                (page) =>
                  html`<option value=${page} ?selected=${reading.kinds[key] === page}>${pageName(page)}</option>`,
              )}
            </select></label>`,
        )}
      </div>
      <p class="settings-hint">${this.#ui.t("vault.byHint")}</p>`;
  }

  #chooseSource(source: VaultReading["source"] | ""): void {
    this.#change(
      source === ""
        ? undefined
        : { by: "", kinds: {}, secret: defaultSecretWords, ...this.reading, source },
    );
  }

  /** A vault the present matching does not fit starts from the site's own guess. */
  #connected(index: VaultIndex, name: string | undefined): void {
    const reading = this.reading;
    if (
      reading === undefined ||
      this.disabled ||
      index.notes.some((note) => notePage(note, reading) !== undefined)
    )
      return;
    const suggestion = suggestReading(index);
    if (Object.keys(suggestion.kinds).length === 0 && name === undefined) return;
    this.#change({ ...reading, ...suggestion }, name);
  }

  #change(reading: VaultReading | undefined, vault?: string): void {
    this.dispatchEvent(
      new CustomEvent<VaultSetupChange>("vault-setup-change", {
        detail: { reading, ...(vault === undefined ? {} : { vault }) },
      }),
    );
  }
}

function pageName(page: VaultPage): string {
  return campaignPages.find(({ id }) => id === page)!.plural;
}

if (!customElements.get("codex-vault-setup"))
  customElements.define("codex-vault-setup", CodexVaultSetup);
