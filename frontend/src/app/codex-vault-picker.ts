import { LitElement, html, nothing } from "lit";
import { UIControlsController } from "../ui/controller.js";
import type { CampaignDataset } from "../core/campaign-data.js";
import { uiIcon } from "../ui/icons/index.js";
import "./codex-collection-browser.js";
import type { CollectionItem, CollectionModel } from "./collection-model.js";
import {
  defaultCollectionView,
  readCollectionView,
  rememberCollectionView,
  type CollectionView,
} from "./collection-view.js";
import { campaignPreparation } from "./campaign-preparation.js";
import {
  parseCampaignMarkdown,
  renderCampaignMarkdown,
  type CampaignMarkdownContext,
} from "./campaign-markdown.js";
import type { RecordFormPrefill } from "./codex-record-form.js";
import { recordPictureKinds, validPortraitFile } from "./record-picture.js";
import { recordHref } from "./routes.js";
import {
  currentUiLocale,
  uiCollectionLabel,
  UiLocalizationController,
  uiText,
} from "./ui-localization.js";
import { vaultCollection, type VaultListItem } from "./vault-collection.js";
import { VaultController, vaultErrorKey } from "./vault-controller.js";
import {
  keptText,
  knownFacts,
  proposedFields,
  readNoteText,
  siteEntries,
  vaultCollectionName,
  type NotePiece,
  type ProposedField,
  type VaultNote,
  type VaultPage,
} from "./vault-notes.js";

export interface VaultFillDetail extends RecordFormPrefill {
  readonly note: string;
}

interface OpenNote {
  readonly note: VaultNote;
  readonly fields: readonly ProposedField[];
  readonly pieces: readonly NotePiece[];
  readonly pictures: readonly { readonly file: File; readonly url: string }[];
}

/**
 * Starts a new entry from one of the DM's notes: pick the note, tick what
 * players may read, and the form opens with that. Nothing else of the note
 * leaves the vault.
 */
export class CodexVaultPicker extends LitElement {
  static override properties = {
    campaign: { attribute: false },
    page: { attribute: false },
    disabled: { type: Boolean },
    expanded: { state: true },
    view: { state: true },
    everything: { state: true },
    opened: { state: true },
    kept: { state: true },
    picture: { state: true },
    error: { state: true },
  };
  declare campaign: CampaignDataset;
  declare page: VaultPage;
  declare disabled: boolean;
  declare private expanded: boolean;
  declare private view: CollectionView;
  /** Also lists notes the setup does not match to this page. */
  declare private everything: boolean;
  declare private opened: OpenNote | undefined;
  /** The chosen fields (by key) and pieces (by number). */
  declare private kept: ReadonlySet<string | number>;
  declare private picture: File | undefined;
  declare private error: string;
  readonly #ui = new UiLocalizationController(this);
  readonly #vault = new VaultController(this);
  #built:
    | { readonly from: readonly unknown[]; readonly model: CollectionModel<VaultListItem> }
    | undefined;

  constructor() {
    super();
    new UIControlsController(this);
    this.disabled = false;
    this.expanded = false;
    this.view = defaultCollectionView;
    this.everything = false;
    this.opened = undefined;
    this.kept = new Set();
    this.picture = undefined;
    this.error = "";
  }
  protected override createRenderRoot() {
    return this;
  }
  override disconnectedCallback(): void {
    super.disconnectedCallback();
    this.expanded = false;
    this.#closeNote();
  }

  protected override render() {
    if (campaignPreparation(this.campaign).reading === undefined) return nothing;
    if (!this.expanded)
      return html`<button class="ui-action vault-picker-open" type="button" ?disabled=${this.disabled}
        @click=${this.#expand}>${this.#ui.t("vault.fill")}</button>`;
    return html`<section class="vault-picker" aria-label=${this.#ui.t("vault.fill")}>
      <header><h3>${this.opened === undefined ? this.#ui.t("vault.fill") : this.opened.note.name}</h3>
        <button class="ui-action" type="button" @click=${this.#collapse}>${uiText("Cancel")}</button></header>
      ${this.#vault.gate()}
      ${this.error === "" ? nothing : html`<p role="alert">${this.error}</p>`}
      <div class="vault-list" ?hidden=${this.opened !== undefined}>${this.#list()}</div>
      ${this.opened === undefined ? nothing : this.#review(this.opened)}
    </section>`;
  }

  #list() {
    const model = this.#model();
    const reading = campaignPreparation(this.campaign).reading;
    if (model === undefined || reading === undefined) return nothing;
    const all = html`<label class="vault-everything"><input type="checkbox" .checked=${this.everything} @change=${(
      event: Event,
    ) => {
      this.everything = (event.currentTarget as HTMLInputElement).checked;
    }} /> ${this.#ui.t("vault.showAll")}</label>`;
    if (model.entries.length === 0)
      return html`<p>${this.#ui.t("vault.noNotes", { page: this.#pageName() })}
          <a href="/settings/preparation">${this.#ui.t("vault.openSetup")}</a></p>${all}`;
    return html`${all}<codex-collection-browser tree .model=${model} .view=${this.view} .quickFacet=${"entry"}
        .renderEntry=${this.#row} @collection-view-change=${(
          event: CustomEvent<CollectionView>,
        ) => {
          event.stopPropagation();
          this.view = event.detail;
          // The arrangement is worth keeping; a search belongs to one visit.
          rememberCollectionView(this.#viewKey(), "dm", {
            ...event.detail,
            query: "",
            filters: [],
          });
        }}></codex-collection-browser>`;
  }

  /** Built once for a vault, campaign and page, since typing in the search asks for it again. */
  #model(): CollectionModel<VaultListItem> | undefined {
    const index = this.#vault.index;
    const reading = campaignPreparation(this.campaign).reading;
    if (index === undefined || reading === undefined) return undefined;
    const from = [index, this.campaign, this.page, this.everything, currentUiLocale()] as const;
    if (this.#built === undefined || from.some((part, at) => part !== this.#built!.from[at]))
      this.#built = {
        from,
        model: vaultCollection(
          this.campaign,
          index,
          reading,
          this.everything ? undefined : this.page,
        ),
      };
    return this.#built.model;
  }

  readonly #row = (item: CollectionItem) => {
    const { note, cue, links } = item as VaultListItem;
    const [entry] = siteEntries(this.campaign, note);
    return html`<button class="ui-action" data-ui-variant="quiet" type="button" title=${note.path}
        @click=${() => void this.#open(note)}><span>${note.name}</span>${cue === "" ? nothing : html`<small>${cue}</small>`}</button>
      ${links === 0 ? nothing : html`<small title=${this.#ui.t("vault.links")}>${uiIcon("link")} ${links}</small>`}
      ${
        entry === undefined
          ? nothing
          : html`<a href=${recordHref(entry.page, entry.record.key)}>${this.#ui.t("vault.onSite")}</a>`
      }`;
  };

  #viewKey(): string {
    return `vault-${this.page}`;
  }

  #pageName(): string {
    return uiCollectionLabel(this.page, "other");
  }

  #review({ fields, pieces, pictures }: OpenNote) {
    const context: CampaignMarkdownContext = {
      dataset: this.campaign,
      currentCollection: vaultCollectionName(this.page),
    };
    return html`<p>${this.#ui.t("vault.review")}</p>
      ${
        fields.length === 0
          ? nothing
          : html`<ul class="vault-fields">${fields.map(
              ({ key, label, shown, value }) => html`<li><label>
                <input type="checkbox" .checked=${this.kept.has(key)} ?disabled=${value === undefined}
                  @change=${() => this.#toggle([key], !this.kept.has(key))} />
                <span>${label}: ${shown}</span></label>${
                  value === undefined
                    ? html`<small>${this.#ui.t("vault.noMatch")}</small>`
                    : nothing
                }</li>`,
            )}</ul>`
      }
      ${
        pictures.length === 0
          ? nothing
          : html`<fieldset data-ui="choices" class="record-choices vault-pictures"><legend>${uiText("form.picture")}</legend>
              <label><input type="radio" name="vaultPicture" .checked=${this.picture === undefined} @change=${() => {
                this.picture = undefined;
              }} />${this.#ui.t("vault.noPicture")}</label>
              ${pictures.map(
                ({
                  file,
                  url,
                }) => html`<label><input type="radio" name="vaultPicture" .checked=${this.picture === file}
                  @change=${() => {
                    this.picture = file;
                  }} /><img src=${url} alt=${file.name} /></label>`,
              )}</fieldset>`
      }
      <div class="vault-pieces">${pieces.map((piece) => {
        const title =
          piece.heading ||
          this.#ui.t(piece.within.length > 0 || piece.secret ? "vault.callout" : "vault.beginning");
        return html`<section class="vault-piece" data-secret=${piece.secret ? "" : nothing}>
          <label><input type="checkbox" .checked=${this.kept.has(piece.id)}
            @change=${() => this.#togglePiece(piece, pieces)} /><strong>${title}</strong>
            ${piece.secret ? html`<small>${this.#ui.t("vault.secret")}</small>` : nothing}
            ${this.page === "characters" && knownFacts(piece) !== undefined ? html`<small>${this.#ui.t("vault.toKnown")}</small>` : nothing}</label>
          ${piece.body === "" ? nothing : renderCampaignMarkdown(parseCampaignMarkdown(piece.body), context)}
        </section>`;
      })}</div>
      <div class="vault-gate-actions">
        <button class="ui-action" type="button" @click=${this.#closeNote}>${this.#ui.t("vault.back")}</button>
        <button class="ui-action" data-ui-variant="primary" type="button" ?disabled=${this.disabled} @click=${this.#fill}>${this.#ui.t("vault.use")}</button>
      </div>`;
  }

  readonly #expand = (): void => {
    const reading = campaignPreparation(this.campaign).reading;
    if (reading === undefined) return;
    this.expanded = true;
    this.view = readCollectionView(this.#viewKey(), "dm");
    void this.#vault.open(reading.source, true);
  };

  readonly #collapse = (): void => {
    this.expanded = false;
    this.#closeNote();
    this.#vault.close();
  };

  readonly #closeNote = (): void => {
    this.opened?.pictures.forEach(({ url }) => URL.revokeObjectURL(url));
    this.opened = undefined;
    this.picture = undefined;
    this.error = "";
  };

  async #open(note: VaultNote): Promise<void> {
    const index = this.#vault.index;
    const reading = campaignPreparation(this.campaign).reading;
    if (index === undefined || reading === undefined) return;
    this.error = "";
    try {
      const source = await (await this.#vault.read(note.path)).text();
      const { pieces, pictures } = readNoteText(source, note.name, {
        index,
        campaign: this.campaign,
        secret: reading.secret,
      });
      const files =
        recordPictureKinds[vaultCollectionName(this.page)] === undefined
          ? []
          : await this.#pictures(pictures);
      // Another note, or none, may have been asked for while this one loaded.
      if (!this.isConnected || !this.expanded || this.opened !== undefined) return;
      const fields = proposedFields(this.campaign, index, note, this.page, reading);
      this.kept = new Set<string | number>([
        ...fields.filter(({ suggested }) => suggested).map(({ key }) => key),
        ...pieces.filter(({ secret }) => !secret).map(({ id }) => id),
      ]);
      this.opened = {
        note,
        fields,
        pieces,
        pictures: files.map((file) => ({ file, url: URL.createObjectURL(file) })),
      };
    } catch (cause: unknown) {
      if (this.isConnected && this.expanded) this.error = uiText(vaultErrorKey(cause));
    }
  }

  async #pictures(paths: readonly string[]): Promise<readonly File[]> {
    const files = await Promise.all(
      paths.slice(0, 12).map(async (path) => {
        const blob = await this.#vault.read(path);
        return new File([blob], path.slice(path.lastIndexOf("/") + 1), { type: pictureType(path) });
      }),
    );
    return files.filter(validPortraitFile);
  }

  #toggle(keys: readonly (string | number)[], keep: boolean): void {
    const kept = new Set(this.kept);
    for (const key of keys)
      if (keep) kept.add(key);
      else kept.delete(key);
    this.kept = kept;
  }

  /** A heading brings along what is under it, except the parts marked secret. */
  #togglePiece(piece: NotePiece, pieces: readonly NotePiece[]): void {
    const keep = !this.kept.has(piece.id);
    const under = pieces.filter(
      ({ within, secret }) => within.includes(piece.id) && (!keep || !secret || piece.secret),
    );
    this.#toggle([piece.id, ...under.map(({ id }) => id)], keep);
  }

  readonly #fill = (): void => {
    const opened = this.opened;
    if (opened === undefined || this.disabled) return;
    const { description, known } = keptText(
      opened.pieces.filter(({ id }) => this.kept.has(id)),
      this.page,
    );
    const fields = opened.fields.filter(
      ({ key, value }) => value !== undefined && this.kept.has(key),
    );
    this.dispatchEvent(
      new CustomEvent<VaultFillDetail>("vault-fill", {
        detail: {
          note: opened.note.path,
          value: {
            name: opened.note.name,
            ...Object.fromEntries(fields.map(({ key, value }) => [key, value])),
            // The article of a historical event is a field of its own.
            [this.page === "history" ? "body" : "description"]: description,
            ...(known.length === 0 ? {} : { known }),
            // Whatever new entries usually do, a note's text is checked before players see it.
            visibility: "dm",
          },
          ...(this.picture === undefined ? {} : { portrait: this.picture }),
        },
      }),
    );
  };
}

function pictureType(path: string): string {
  const extension = path.slice(path.lastIndexOf(".") + 1).toLowerCase();
  return `image/${extension === "jpg" ? "jpeg" : extension === "svg" ? "svg+xml" : extension}`;
}

if (!customElements.get("codex-vault-picker"))
  customElements.define("codex-vault-picker", CodexVaultPicker);
