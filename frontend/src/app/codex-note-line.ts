import { LitElement, html, nothing } from "lit";
import type { CampaignWriteResult } from "./campaign-writes.js";
import { noteMaximumLength } from "./campaign-notebook.js";
import { reportEditState } from "./unsaved-edit.js";
import { uiText, UiLocalizationController } from "./ui-localization.js";

/**
 * One line of the notebook: write and press Enter, and it is saved. Shift and
 * Enter starts a new line, Escape gives up. A line that was not saved stays.
 */
export class CodexNoteLine extends LitElement {
  static override properties = {
    label: { attribute: false },
    placeholder: { attribute: false },
    value: { attribute: false },
    optional: { type: Boolean },
    save: { attribute: false },
    cancel: { attribute: false },
    draft: { state: true },
    saving: { state: true },
    error: { state: true },
  };
  declare label: string;
  declare placeholder: string | undefined;
  /** The text it opens with, when it changes an existing note. */
  declare value: string;
  /** Enter may save an empty line. */
  declare optional: boolean;
  declare save: (text: string) => Promise<CampaignWriteResult>;
  /** Closes the line; without it an emptied line just stays. */
  declare cancel: (() => void) | undefined;
  declare private draft: string | undefined;
  declare private saving: boolean;
  declare private error: string;
  #reported = "";

  constructor() {
    super();
    new UiLocalizationController(this);
    this.label = "";
    this.placeholder = undefined;
    this.value = "";
    this.optional = false;
    this.cancel = undefined;
    this.draft = undefined;
    this.saving = false;
    this.error = "";
  }
  protected override createRenderRoot() {
    return this;
  }
  override disconnectedCallback(): void {
    super.disconnectedCallback();
    this.#reported = "";
  }

  override focus(): void {
    const field = this.querySelector("textarea");
    field?.focus();
    field?.setSelectionRange(field.value.length, field.value.length);
  }

  get #dirty(): boolean {
    return this.draft !== undefined && this.draft.trim() !== this.value.trim();
  }

  protected override updated(): void {
    const state = `${this.#dirty}:${this.saving}`;
    if (state === this.#reported || (this.#reported === "" && state === "false:false")) return;
    this.#reported = state;
    reportEditState(this, { dirty: this.#dirty, saving: this.saving });
  }

  protected override render() {
    const text = this.draft ?? this.value;
    const ready = this.optional || text.trim() !== "";
    return html`<form class="note-line" @submit=${this.#submit}>
      <textarea class="ui-control" rows="1" aria-label=${this.label} placeholder=${this.placeholder ?? this.label}
        maxlength=${noteMaximumLength} enterkeyhint="done" .value=${text} ?readonly=${this.saving}
        @input=${(event: Event) => {
          this.draft = (event.target as HTMLTextAreaElement).value;
          this.error = "";
        }} @keydown=${this.#key}></textarea>
      ${ready && (this.#dirty || this.cancel) ? html`<button type="submit" class="ui-action" data-ui-variant="primary" ?disabled=${this.saving}>${uiText(this.saving ? "Saving…" : "notebook.save")}</button>` : nothing}
      ${this.cancel ? html`<button type="button" class="ui-action" data-ui-variant="quiet" ?disabled=${this.saving} @click=${this.cancel}>${uiText("Cancel")}</button>` : nothing}
      ${this.error ? html`<p role="alert">${this.error}</p>` : nothing}
    </form>`;
  }

  readonly #key = (event: KeyboardEvent): void => {
    if (event.isComposing) return;
    if (event.key === "Enter" && !event.shiftKey) {
      event.preventDefault();
      void this.#send();
    } else if (event.key === "Escape" && !this.saving && (this.cancel || this.draft)) {
      event.preventDefault();
      event.stopPropagation();
      this.draft = undefined;
      this.error = "";
      this.cancel?.();
    }
  };

  readonly #submit = (event: Event): void => {
    event.preventDefault();
    void this.#send();
  };

  async #send(): Promise<void> {
    const text = (this.draft ?? this.value).trim();
    if (this.saving || (text === "" && !this.optional)) return;
    if (this.value !== "" && !this.#dirty) {
      this.cancel?.();
      return;
    }
    this.saving = true;
    this.error = "";
    const result = await this.save(text);
    this.saving = false;
    if (result.ok) {
      this.draft = undefined;
      this.cancel?.();
    } else this.error = result.message;
  }
}
if (!customElements.get("codex-note-line")) customElements.define("codex-note-line", CodexNoteLine);
