import { LitElement, html, nothing } from "lit";
import { repeat } from "lit/directives/repeat.js";
import { UIControlsController } from "../ui/controller.js";
import type { CampaignDataset } from "../core/campaign-data.js";
import { uiIcon } from "../ui/icons/index.js";
import "./codex-collection-browser.js";
import { campaignPreparation } from "./campaign-preparation.js";
import { createCampaignRecordKey } from "./campaign-record-editor.js";
import { saveCampaign } from "./campaign-writes.js";
import { queryCollection, type CollectionItem, type CollectionModel } from "./collection-model.js";
import {
  defaultCollectionView,
  readCollectionView,
  rememberCollectionView,
  type CollectionView,
} from "./collection-view.js";
import { recordHref } from "./routes.js";
import { currentUiLocale, uiCollectionLabel, UiLocalizationController } from "./ui-localization.js";
import { confirmDiscardUnsavedEdit, reportEditState } from "./unsaved-edit.js";
import {
  batchLimit,
  draftNotes,
  nameTaken,
  type ChosenNote,
  type NoteDraft,
} from "./vault-batch.js";
import { vaultCollection, type VaultListItem } from "./vault-collection.js";
import { VaultController, vaultErrorKey } from "./vault-controller.js";
import { siteEntries } from "./vault-links.js";
import { noteFieldChoices, notePieceChoices, type NoteChoice } from "./vault-note-review.js";
import {
  keptEntry,
  notePage,
  suggestedParts,
  vaultCollectionName,
  type VaultIndex,
  type VaultNote,
} from "./vault-notes.js";

const viewKey = "vault-notes";
const parallelReads = 8;

/**
 * Makes several entries at once from the DM's notes: tick the notes, check
 * what each would tell the players, and create them all hidden.
 */
export class CodexVaultBatch extends LitElement {
  static override properties = {
    campaign: { attribute: false },
    step: { state: true },
    view: { state: true },
    ticked: { state: true },
    chosen: { state: true },
    left: { state: true },
    parts: { state: true },
    message: { state: true },
  };
  declare campaign: CampaignDataset;
  declare private step: "closed" | "pick" | "reading" | "review" | "saving";
  declare private view: CollectionView;
  /** The paths of the notes ticked in the list. */
  declare private ticked: ReadonlySet<string>;
  declare private chosen: readonly ChosenNote[];
  /** The DM's own ticks on whole notes in the review, by path. */
  declare private left: ReadonlyMap<string, boolean>;
  /** The DM's own ticks on parts of notes, by path and part. */
  declare private parts: ReadonlyMap<string, ReadonlyMap<string | number, boolean>>;
  declare private message: { readonly text: string; readonly failed: boolean } | undefined;
  #dirty = false;
  #list:
    | { readonly from: readonly unknown[]; readonly model: CollectionModel<VaultListItem> }
    | undefined;
  #drafts: { readonly from: readonly unknown[]; readonly drafts: readonly NoteDraft[] } | undefined;
  readonly #ui = new UiLocalizationController(this);
  readonly #vault = new VaultController(this);

  constructor() {
    super();
    new UIControlsController(this);
    this.view = defaultCollectionView;
    this.message = undefined;
    this.#reset();
  }
  protected override createRenderRoot() {
    return this;
  }
  override disconnectedCallback(): void {
    super.disconnectedCallback();
    this.#reset();
  }
  protected override updated(): void {
    const dirty = this.ticked.size > 0 && this.step !== "closed";
    const saving = this.step === "saving";
    if (dirty === this.#dirty && !saving) return;
    this.#dirty = dirty;
    reportEditState(this, { dirty: dirty && !saving, saving });
  }

  #reset(): void {
    this.step = "closed";
    this.ticked = new Set();
    this.chosen = [];
    this.left = new Map();
    this.parts = new Map();
    this.#list = undefined;
    this.#drafts = undefined;
  }

  protected override render() {
    if (this.campaign === undefined || campaignPreparation(this.campaign).reading === undefined)
      return nothing;
    const message =
      this.message === undefined
        ? nothing
        : html`<p class="dm-section-hint" role=${this.message.failed ? "alert" : "status"}>${this.message.text}</p>`;
    if (this.step === "closed")
      return html`<button class="ui-action" type="button" @click=${this.#open}>${this.#ui.t("batch.notes")}</button>${message}`;
    const index = this.#vault.index;
    return html`<section class="vault-picker" aria-label=${this.#ui.t("batch.notes")}>
      <header><h3>${this.#ui.t("batch.notes")}</h3>
        <button class="ui-action" type="button" ?disabled=${this.step === "saving"} @click=${this.#cancel}>${this.#ui.t("batch.cancel")}</button></header>
      ${this.#vault.gate()}
      ${index === undefined ? nothing : this.step === "review" || this.step === "saving" ? this.#review(index) : this.#pick(index)}
      ${message}
    </section>`;
  }

  #pick(index: VaultIndex) {
    const model = this.#model(index);
    if (model.entries.length === 0)
      return html`<p>${this.#ui.t("batch.noNotes")} <a href="/settings/preparation">${this.#ui.t("vault.openSetup")}</a></p>`;
    const listed = queryCollection(model, this.view)
      .groups.flatMap(({ entries }) => entries)
      .map(({ note }) => note)
      .filter((note) => !this.#onSite(index, note));
    const open = [...new Set(listed.map(({ path }) => path))].filter(
      (path) => !this.ticked.has(path),
    );
    const count = this.ticked.size;
    const reading = this.step === "reading";
    return html`<p>${this.#ui.t("batch.pick")}</p>
      <div class="vault-list"><codex-collection-browser tree .model=${model} .view=${this.view} .quickFacet=${"kind"}
        .renderEntry=${this.#row(index)} @collection-view-change=${this.#changeView}></codex-collection-browser></div>
      <div class="vault-batch-actions">
        ${
          open.length === 0
            ? nothing
            : html`<button class="ui-action" type="button" ?disabled=${reading} @click=${() => {
                this.ticked = new Set([...this.ticked, ...open]);
              }}>${this.#ui.plural("batch.tickListed", open.length)}</button>`
        }
        ${
          count === 0
            ? nothing
            : html`<button class="ui-action" type="button" ?disabled=${reading} @click=${() => {
                this.ticked = new Set();
              }}>${this.#ui.t("batch.untick")}</button>`
        }
        <button class="ui-action" data-ui-variant="primary" type="button" ?disabled=${reading || count === 0 || count > batchLimit}
          @click=${() => void this.#read(index)}>${count === 0 ? this.#ui.t("batch.check") : this.#ui.plural("batch.checkCount", count)}</button>
      </div>
      ${count > batchLimit ? html`<p role="alert">${this.#ui.t("batch.tooMany", { limit: batchLimit })}</p>` : nothing}
      ${reading ? html`<p class="settings-hint" role="status">${this.#ui.t("vault.loading")}</p>` : nothing}`;
  }

  #model(index: VaultIndex): CollectionModel<VaultListItem> {
    const reading = campaignPreparation(this.campaign).reading!;
    const from = [index, this.campaign, currentUiLocale()] as const;
    if (this.#list === undefined || from.some((part, at) => part !== this.#list!.from[at]))
      this.#list = { from, model: vaultCollection(this.campaign, index, reading, "recognised") };
    return this.#list.model;
  }

  #onSite(index: VaultIndex, note: VaultNote): boolean {
    return siteEntries(this.campaign, index, note).length > 0;
  }

  #row = (index: VaultIndex) => (item: CollectionItem) => {
    const { note, cue, links } = item as VaultListItem;
    const [entry] = siteEntries(this.campaign, index, note);
    return html`<label class="vault-batch-pick" title=${note.path}><input type="checkbox" .checked=${this.ticked.has(note.path)}
        ?disabled=${entry !== undefined || this.step === "reading"} @change=${(event: Event) => {
          const ticked = new Set(this.ticked);
          if ((event.currentTarget as HTMLInputElement).checked) ticked.add(note.path);
          else ticked.delete(note.path);
          this.ticked = ticked;
        }} /><span>${note.name}</span>${cue === "" ? nothing : html`<small>${cue}</small>`}</label>
      ${links === 0 ? nothing : html`<small title=${this.#ui.t("vault.links")}>${uiIcon("link")} ${links}</small>`}
      ${entry === undefined ? nothing : html`<a href=${recordHref(entry.page, entry.record.key)}>${this.#ui.t("vault.onSite")}</a>`}`;
  };

  readonly #changeView = (event: CustomEvent<CollectionView>): void => {
    event.stopPropagation();
    this.view = event.detail;
    rememberCollectionView(viewKey, "dm", { ...event.detail, query: "", filters: [] });
  };

  #review(index: VaultIndex) {
    const drafts = this.#noteDrafts(index);
    const count = drafts.filter(({ chosen }) => this.#included(chosen)).length;
    const saving = this.step === "saving";
    return html`<p>${this.#ui.t("batch.review")}</p>
      <ul class="vault-batch">${repeat(
        drafts,
        ({ chosen }) => chosen.key,
        (draft) => this.#draft(draft, saving),
      )}</ul>
      <div class="vault-batch-actions">
        <button class="ui-action" type="button" ?disabled=${saving} @click=${() => {
          this.step = "pick";
          this.message = undefined;
        }}>${this.#ui.t("vault.back")}</button>
        <button class="ui-action" data-ui-variant="primary" type="button" ?disabled=${saving || count === 0} @click=${() => void this.#create(index)}>${
          count === 0 ? this.#ui.t("batch.create") : this.#ui.plural("batch.createCount", count)
        }</button>
      </div>`;
  }

  #draft(draft: NoteDraft, disabled: boolean) {
    const { chosen, fields, pieces } = draft;
    const { path, name } = chosen.note;
    const choice = this.#choice(draft, disabled);
    const kept = this.#kept(draft);
    const parts = [
      ...fields.filter(({ value }) => value !== undefined).map(({ key }) => key),
      ...pieces.map(({ id }) => id),
    ];
    const secret = pieces.filter(({ id, secret }) => secret && kept(id)).length;
    return html`<li>
      <label class="vault-batch-pick"><input type="checkbox" .checked=${this.#included(chosen)} ?disabled=${disabled} @change=${(
        event: Event,
      ) => {
        this.left = new Map(this.left).set(path, (event.currentTarget as HTMLInputElement).checked);
      }} /><strong>${name}</strong><small>${uiCollectionLabel(chosen.page, "one")}</small></label>
      ${nameTaken(this.campaign, chosen) ? html`<small>${this.#ui.t("batch.named")}</small>` : nothing}
      ${secret === 0 ? nothing : html`<small>${this.#ui.t("batch.secret")}</small>`}
      <details><summary>${this.#ui.t("batch.parts", { kept: parts.filter(kept).length, total: parts.length })}</summary>
        ${noteFieldChoices(fields, choice)}
        ${notePieceChoices(pieces, choice)}
      </details></li>`;
  }

  /** Recomputed when the set of new entries changes, since notes may refer to each other's. */
  #noteDrafts(index: VaultIndex): readonly NoteDraft[] {
    const from = [index, this.campaign, this.chosen, this.left] as const;
    if (this.#drafts === undefined || from.some((part, at) => part !== this.#drafts!.from[at])) {
      const reading = campaignPreparation(this.campaign).reading!;
      const included = this.chosen.filter((item) => this.#included(item));
      // One left out can still be read, but nothing refers to it.
      this.#drafts = {
        from,
        drafts: draftNotes(this.campaign, index, reading, this.chosen, included),
      };
    }
    return this.#drafts.drafts;
  }

  /** An entry of the same name may be the same person, so such a note starts left out. */
  #included(chosen: ChosenNote): boolean {
    return this.left.get(chosen.note.path) ?? !nameTaken(this.campaign, chosen);
  }

  #kept({ chosen, fields, pieces }: NoteDraft): (part: string | number) => boolean {
    const own = this.parts.get(chosen.note.path);
    const suggested = suggestedParts(fields, pieces);
    return (part) => own?.get(part) ?? suggested.has(part);
  }

  #choice(draft: NoteDraft, disabled: boolean): NoteChoice {
    const { note, page } = draft.chosen;
    return {
      campaign: this.campaign,
      page,
      disabled,
      kept: this.#kept(draft),
      keep: (parts, keep) => {
        const own = new Map(this.parts.get(note.path));
        for (const part of parts) own.set(part, keep);
        this.parts = new Map(this.parts).set(note.path, own);
      },
    };
  }

  readonly #open = (): void => {
    const reading = campaignPreparation(this.campaign).reading;
    if (reading === undefined) return;
    this.message = undefined;
    this.step = "pick";
    this.view = {
      ...readCollectionView(viewKey, "dm"),
      filters: [{ field: "entry", value: "no" }],
    };
    void this.#vault.open(reading.source, true);
  };

  readonly #cancel = (): void => {
    if (!confirmDiscardUnsavedEdit(this.ticked.size > 0, (message) => window.confirm(message)))
      return;
    this.message = undefined;
    this.#reset();
    this.#vault.close();
  };

  async #read(index: VaultIndex): Promise<void> {
    const reading = campaignPreparation(this.campaign).reading;
    if (reading === undefined || this.step !== "pick") return;
    const wanted = index.notes.flatMap((note) => {
      const page = notePage(note, reading);
      return page !== undefined && this.ticked.has(note.path) && !this.#onSite(index, note)
        ? [{ note, page }]
        : [];
    });
    this.step = "reading";
    this.message = undefined;
    const current = () =>
      this.isConnected && this.step === "reading" && this.#vault.index === index;
    try {
      const read: ChosenNote[] = [];
      for (let start = 0; start < wanted.length; start += parallelReads) {
        read.push(
          ...(await Promise.all(
            wanted.slice(start, start + parallelReads).map(async ({ note, page }) => ({
              note,
              page,
              key:
                this.chosen.find((item) => item.note.path === note.path)?.key ??
                createCampaignRecordKey(note.name),
              source: await (await this.#vault.read(note.path)).text(),
            })),
          )),
        );
        if (!current()) return;
      }
      this.chosen = read;
      this.step = read.length === 0 ? "pick" : "review";
    } catch (cause: unknown) {
      if (!current()) return;
      this.step = "pick";
      this.message = { text: this.#ui.t(vaultErrorKey(cause)), failed: true };
    }
  }

  async #create(index: VaultIndex): Promise<void> {
    const entries = this.#noteDrafts(index)
      .filter(({ chosen }) => this.#included(chosen))
      .map((draft) => {
        const { note, page, key } = draft.chosen;
        return {
          collection: vaultCollectionName(page),
          key,
          note: note.path,
          value: keptEntry(note, page, draft.fields, draft.pieces, this.#kept(draft)),
        };
      });
    if (this.step !== "review" || entries.length === 0) return;
    this.step = "saving";
    this.message = undefined;
    const result = await saveCampaign(this, "notes", entries);
    if (!this.isConnected) return;
    if (result.ok) {
      this.#reset();
      this.#vault.close();
      this.message = { text: this.#ui.plural("batch.created", entries.length), failed: false };
    } else {
      this.step = "review";
      this.message = { text: result.message, failed: true };
    }
  }
}

if (!customElements.get("codex-vault-batch"))
  customElements.define("codex-vault-batch", CodexVaultBatch);
