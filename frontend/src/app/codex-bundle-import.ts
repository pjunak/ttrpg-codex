import { LitElement, html, nothing } from "lit";
import { UIControlsController } from "../ui/controller.js";
import { isRecord } from "../core/boundary.js";
import {
  bundleFileLimit,
  cancelBundle,
  CampaignBundleHTTPError,
  previewBundle,
  type BundleChange,
  type BundleReview,
} from "../core/campaign-bundles.js";
import {
  campaignCollection,
  isCampaignCollectionName,
  type CampaignCollectionName,
  type CampaignDataset,
} from "../core/campaign-data.js";
import { AdminRequestController } from "./admin-request-controller.js";
import { parseCampaignMarkdown, renderCampaignMarkdown } from "./campaign-markdown.js";
import { relationshipTypeOptionsFor } from "./record-relationships.js";
import { editorFieldsFor, editorOptionsFor } from "./record-fields.js";
import { saveCampaign } from "./campaign-writes.js";
import { recordChoiceLabel } from "./record-name.js";
import { campaignPages } from "./routes.js";
import { uiCollectionLabel, UiLocalizationController, uiText } from "./ui-localization.js";
import { uiRequestError } from "./ui-errors.js";
import { reportEditState } from "./unsaved-edit.js";

/** Creates the entries of a campaign bundle file after showing all of them. */
export class CodexBundleImport extends LitElement {
  static override properties = {
    campaign: { attribute: false },
    csrfToken: { attribute: false },
    addonNames: { attribute: false },
    expanded: { state: true },
    review: { state: true },
    saving: { state: true },
    message: { state: true },
  };
  declare campaign: CampaignDataset;
  declare csrfToken: string;
  /** Add-on names by ID, for drafts that belong to one. */
  declare addonNames: ReadonlyMap<string, string>;
  declare private expanded: boolean;
  declare private review: BundleReview | undefined;
  declare private saving: boolean;
  declare private message: { readonly text: string; readonly failed: boolean } | undefined;
  readonly #ui = new UiLocalizationController(this);
  readonly #requests = new AdminRequestController(this, (cause) =>
    cause instanceof CampaignBundleHTTPError && cause.reason !== ""
      ? this.#ui.t("batch.fileInvalid", { "0": cause.reason })
      : uiRequestError(cause),
  );

  constructor() {
    super();
    new UIControlsController(this);
    this.csrfToken = "";
    this.addonNames = new Map();
    this.expanded = false;
    this.review = undefined;
    this.saving = false;
    this.message = undefined;
  }
  protected override createRenderRoot() {
    return this;
  }
  override disconnectedCallback(): void {
    super.disconnectedCallback();
    this.#forget();
    this.expanded = false;
  }

  protected override render() {
    if (this.campaign === undefined) return nothing;
    const message =
      this.message === undefined
        ? nothing
        : html`<p class="dm-section-hint" role=${this.message.failed ? "alert" : "status"}>${this.message.text}</p>`;
    if (!this.expanded)
      return html`<button class="ui-action" type="button" @click=${() => {
        this.message = undefined;
        this.expanded = true;
      }}>${this.#ui.t("batch.file")}</button>${message}`;
    return html`<section class="vault-picker" aria-label=${this.#ui.t("batch.file")}>
      <header><h3>${this.#ui.t("batch.file")}</h3>
        <button class="ui-action" type="button" ?disabled=${this.saving} @click=${this.#close}>${this.#ui.t("batch.cancel")}</button></header>
      ${this.review === undefined ? this.#chooser() : this.#changes(this.review)}
      ${this.#requests.error === "" ? nothing : html`<p role="alert">${this.#requests.error}</p>`}
      ${message}
    </section>`;
  }

  #chooser() {
    return html`<p>${this.#ui.t("batch.fileHint")}
        <a href="https://github.com/pjunak/ttrpg-codex/blob/main/docs/reference/CAMPAIGN_BUNDLES.md" target="_blank" rel="noreferrer">${this.#ui.t("batch.fileGuide")}</a></p>
      <label data-ui-field><span>${this.#ui.t("batch.fileChoose")}</span>
        <input type="file" accept=".json,application/json" ?disabled=${this.#requests.pending} @change=${this.#choose} /></label>
      ${this.#requests.pending ? html`<p role="status">${this.#ui.t("batch.fileReading")}</p>` : nothing}`;
  }

  #changes({ changes }: BundleReview) {
    const names = new Map(changes.map(({ id, label }) => [id, label]));
    const kinds = [...new Set(changes.map(({ collection }) => collection))];
    return html`<p>${this.#ui.t("batch.fileReview")}</p>
      ${kinds.map(
        (kind) => html`<h4>${this.#kindLabel(kind)}</h4>
          <ul class="vault-batch">${changes
            .filter(({ collection }) => collection === kind)
            .map((change) => this.#change(change, names))}</ul>`,
      )}
      <div class="vault-batch-actions"><button class="ui-action" data-ui-variant="primary" type="button" ?disabled=${this.saving}
        @click=${() => void this.#save()}>${this.#ui.t("batch.fileSave")}</button></div>`;
  }

  #kindLabel(kind: string): string {
    if (kind === "relationships") return uiText("Relationships");
    const page = campaignPages.find(({ collection }) => collection === kind);
    if (page !== undefined) return uiCollectionLabel(page.id, "other");
    const addon = kind.slice(0, kind.indexOf("/"));
    return this.addonNames.get(addon) ?? addon;
  }

  #change(change: BundleChange, names: ReadonlyMap<string, string>) {
    const { collection, value, operation } = change;
    const note = (text: string) => html`<small>${text}</small>`;
    const marks = html`${operation === "update" ? note(this.#ui.t("batch.fileUpdate")) : nothing}
      ${operation === "delete" ? note(this.#ui.t("batch.fileDelete")) : nothing}
      ${collection === "characters" && value["visibility"] !== "dm" ? note(this.#ui.t("batch.fileVisible")) : nothing}`;
    if (collection === "relationships") {
      const name = (field: string) => {
        const key = value[field];
        return typeof key === "string" ? this.#name(key, names) : "";
      };
      const type = relationshipTypeOptionsFor(this.campaign).find(
        ({ value: id }) => id === value["type"],
      );
      const label = [type?.label ?? value["type"], value["label"]]
        .filter((words) => typeof words === "string" && words !== "")
        .join(" · ");
      return html`<li><strong>${name("source")} → ${name("target")}</strong>${label === "" ? nothing : note(label)}${marks}</li>`;
    }
    const text = isCampaignCollectionName(collection)
      ? this.#fields(collection, value, names)
      : nothing;
    return html`<li><strong>${change.label}</strong>${marks}${
      text === nothing
        ? nothing
        : html`<details><summary>${uiText("Details")}</summary>${text}</details>`
    }</li>`;
  }

  #fields(
    collection: CampaignCollectionName,
    value: Readonly<Record<string, unknown>>,
    names: ReadonlyMap<string, string>,
  ) {
    const fields = editorFieldsFor(collection).flatMap((field) => {
      const stored = value[field.key];
      const items = (Array.isArray(stored) ? stored : [stored]).flatMap((item: unknown) => {
        const word = isRecord(item) ? (item["id"] ?? item["locationId"]) : item;
        return (typeof word === "string" && word !== "") || typeof word === "number"
          ? [String(word)]
          : [];
      });
      if (field.key === "name" || items.length === 0) return [];
      if (field.kind === "markdown" || field.kind === "text")
        return [
          html`<section class="vault-piece"><strong>${field.label}</strong>
            ${renderCampaignMarkdown(parseCampaignMarkdown(items[0]!), { dataset: this.campaign, currentCollection: collection })}</section>`,
        ];
      const options = editorOptionsFor(this.campaign, field, "");
      return [
        html`<p>${field.label}: ${items
          .map(
            (item) =>
              names.get(item) ??
              options.find((option) => option.value === item)?.label ??
              this.#name(item, names),
          )
          .join(", ")}</p>`,
      ];
    });
    return fields.length === 0 ? nothing : fields;
  }

  /** A new record's name, or that of an existing one. */
  #name(key: string, names: ReadonlyMap<string, string>): string {
    const named = names.get(key);
    if (named !== undefined) return named;
    for (const collection of ["characters", "locations"] as const) {
      const record = campaignCollection(this.campaign, collection).records.find(
        (item) => item.key === key,
      );
      if (record !== undefined) return recordChoiceLabel(collection, record);
    }
    return key;
  }

  readonly #choose = (event: Event): void => {
    const input = event.currentTarget as HTMLInputElement;
    const file = input.files?.[0];
    if (file === undefined) return;
    this.message = undefined;
    void this.#requests.run(async (signal) => {
      try {
        if (file.size > bundleFileLimit) {
          this.message = { text: this.#ui.t("batch.fileTooLarge"), failed: true };
          return;
        }
        let document: unknown;
        try {
          document = JSON.parse(await file.text());
        } catch (cause: unknown) {
          throw new CampaignBundleHTTPError(400, cause instanceof Error ? cause.message : "JSON");
        }
        const review = await previewBundle(document, this.csrfToken, signal);
        if (signal.aborted) void cancelBundle(review.token, this.csrfToken);
        else this.review = review;
      } finally {
        // The same file can be chosen again once it is corrected.
        input.value = "";
      }
    });
  };

  readonly #close = (): void => {
    this.#requests.reset();
    this.#forget();
    this.message = undefined;
    this.expanded = false;
  };

  #forget(): void {
    if (this.review !== undefined && !this.saving)
      void cancelBundle(this.review.token, this.csrfToken);
    this.review = undefined;
  }

  async #save(): Promise<void> {
    const review = this.review;
    if (review === undefined || this.saving) return;
    this.saving = true;
    this.message = undefined;
    reportEditState(this, { dirty: false, saving: true });
    const result = await saveCampaign(this, "bundle", review.token);
    // Written or refused, a review is good for one attempt.
    this.review = undefined;
    this.saving = false;
    reportEditState(this, { dirty: false });
    if (!this.isConnected) return;
    if (result.ok) this.expanded = false;
    this.message = {
      text: result.ok ? this.#ui.plural("batch.fileSaved", review.changes.length) : result.message,
      failed: !result.ok,
    };
  }
}

if (!customElements.get("codex-bundle-import"))
  customElements.define("codex-bundle-import", CodexBundleImport);
