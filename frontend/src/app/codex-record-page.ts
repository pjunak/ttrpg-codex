import { requestNavigation } from "./address.js";
import { UIControlsController } from "../ui/controller.js";
import { requestHistory } from "./codex-entry-history.js";
import { mysteryBadge } from "./codex-notebook.js";
import "./codex-open-questions.js";
import { creationSource, creationBackHref } from "./context-creation.js";
import { articleContext } from "./article-context.js";
import { renderArticleContext, renderRecordBadges } from "./article-context-view.js";
import { uiText } from "./ui-localization.js";
import { uiIcon } from "../ui/icons/index.js";
import "./codex-record-audience.js";
import { vaultLink } from "./record-vault-link.js";
import { recordPageBar } from "./record-chrome.js";
import "./codex-record-form.js";
import "./codex-record-panel.js";
import { pencilIcon } from "./edit-icon.js";
import { recordName } from "./record-name.js";
import { recordPictureKinds } from "./record-picture.js";
import { CodexCharacterProfile } from "./codex-character-profile.js";
import { LitElement, html, nothing } from "lit";
import { keyed } from "lit/directives/keyed.js";
import { repeat } from "lit/directives/repeat.js";
import {
  campaignCollection,
  type CampaignDataset,
  type CampaignRecord,
} from "../core/campaign-data.js";
import { editorFieldsFor, type CampaignEditorField } from "./record-fields.js";
import {
  campaignMarkdownOutline,
  parseCampaignMarkdownDocuments,
  renderCampaignMarkdown,
  type CampaignMarkdownContext,
} from "./campaign-markdown.js";
import { projectEntity, recordValue, type EntitySummary } from "./campaign-projection.js";
import { recordHref, collectionHref } from "./routes.js";
import { UiLocalizationController } from "./ui-localization.js";
import { confirmDiscardUnsavedEdit, reportEditState, type EditState } from "./unsaved-edit.js";
import { InlineDraftController } from "./inline-draft.js";
import { inlineFieldKinds, recordInlineField } from "./record-inline-field.js";
import type {
  CodexRecordForm,
  RecordFormClosedDetail,
  RecordFormPrefill,
  RecordFormSavedDetail,
} from "./codex-record-form.js";
import { isVaultPage } from "./vault-notes.js";
import type { BrowserContributionRegistry } from "../addons/browser-sdk.js";
import type { BrowserRole } from "../addons/generation-manager.js";
import { AddonLinksController } from "./addon-links-controller.js";
import { bindRuleDetails } from "./codex-addon-rule-details.js";
import "./codex-collection-browser.js";
import "./codex-local-drafts.js";
import "./codex-record-contributions.js";
import "./codex-vault-note.js";
import "./codex-vault-picker.js";
import { collectionModel, factionMemberCounts } from "./collection-model.js";
import {
  defaultCollectionView,
  parseCollectionView,
  quickFacetFor,
  readCollectionView,
  rememberCollectionView,
  serializeCollectionView,
  type CollectionView,
} from "./collection-view.js";
import {
  type RecordRoute,
  articleFacts,
  articleSections,
  recordCrumbs,
  recordArtwork,
  mastheadActions,
  contextCreationLinks,
} from "./record-article.js";
import { recordRow } from "./collection-row.js";

/** Sent after a confirmed full-form save, before the page returns to `destination`. */
export interface CampaignRecordSavedDetail {
  readonly destination: string;
  /** Replaces the usual confirmation when part of the save failed. */
  readonly notice?: string;
}

export class CodexRecordPage extends LitElement {
  static override properties = {
    campaign: { attribute: false },
    registry: { attribute: false },
    actorRole: { attribute: false },
    route: { attribute: false },
    canEdit: { type: Boolean, attribute: "can-edit" },
    canManageVisibility: { type: Boolean, attribute: "can-manage-visibility" },
    busy: { type: Boolean },
    collectionView: { state: true },
    viewStorageUnavailable: { state: true },
    editor: { state: true },
    coreSaved: { state: true },
    panel: { state: true },
  };

  declare campaign: CampaignDataset | undefined;
  declare registry: BrowserContributionRegistry | undefined;
  declare actorRole: BrowserRole | undefined;
  readonly #links = new AddonLinksController(this, () => ({
    registry: this.registry,
    role: this.actorRole,
  }));
  declare route: RecordRoute | undefined;
  declare canEdit: boolean;
  declare canManageVisibility: boolean;
  /** The app is saving or otherwise busy, so no write may start. */
  declare busy: boolean;
  declare private collectionView: CollectionView;
  declare private viewStorageUnavailable: boolean;
  declare private editor: "closed" | "create" | "edit";
  /** The core entry saved while add-on sections of the open form still have edits. */
  declare private coreSaved: boolean;
  /** Whether the picture panel is open under the masthead. */
  declare private panel: boolean;
  /** One per opened form, so each form starts from its own snapshot. */
  #session = 0;
  /** The note the open creation form was filled from. */
  #fill: RecordFormPrefill | undefined;
  /** The creation's source entry was already gone when the form would have opened. */
  #sourceMissing = false;
  readonly #inline = new InlineDraftController(this);
  #inlineDirty = false;
  readonly #ui = new UiLocalizationController(this);
  #pendingViewHref: string | undefined;
  #disposeRuleDetails: (() => void) | undefined;

  constructor() {
    super();
    new UIControlsController(this);
    this.campaign = undefined;
    this.route = undefined;
    this.canEdit = false;
    this.canManageVisibility = false;
    this.busy = false;
    this.coreSaved = false;
    this.collectionView = defaultCollectionView;
    this.viewStorageUnavailable = false;
    this.editor = "closed";
    this.panel = false;
  }

  override connectedCallback(): void {
    super.connectedCallback();
    this.#disposeRuleDetails = bindRuleDetails(this, this.#links, { presentSDK: false });
  }

  override disconnectedCallback(): void {
    this.#disposeRuleDetails?.();
    this.#disposeRuleDetails = undefined;
    super.disconnectedCallback();
  }

  protected override createRenderRoot(): HTMLElement | DocumentFragment {
    return this;
  }

  protected override willUpdate(changed: Map<PropertyKey, unknown>): void {
    if (changed.has("actorRole") || (changed.has("canEdit") && !this.canEdit)) {
      this.#closeEditor();
      this.#inline.discardAll();
    }
    if (changed.has("route")) {
      this.#links.retry();
      const previous = changed.get("route") as RecordRoute | undefined;
      const sameCollection =
        previous?.kind === "collection" &&
        this.route?.kind === "collection" &&
        previous.page.id === this.route.page.id;
      if (!sameCollection) this.#closeEditor();
      const sameRecord =
        previous?.kind === "record" &&
        this.route?.kind === "record" &&
        previous.page.id === this.route.page.id &&
        previous.key === this.route.key;
      if (!sameRecord) {
        this.#inline.discardAll();
        this.panel = false;
      }
    }
    if ((changed.has("route") || changed.has("actorRole")) && this.route?.kind === "collection") {
      const roleChanged = changed.has("actorRole") && changed.get("actorRole") !== undefined;
      this.collectionView =
        this.route.view !== undefined && !roleChanged
          ? parseCollectionView(this.route.view)
          : readCollectionView(this.route.page.id, this.actorRole ?? "public");
      this.viewStorageUnavailable =
        this.route.view !== undefined &&
        !roleChanged &&
        !rememberCollectionView(
          this.route.page.id,
          this.actorRole ?? "public",
          this.collectionView,
        );
      if (roleChanged)
        this.#pendingViewHref = `${collectionHref(this.route.page)}?${serializeCollectionView(this.collectionView)}`;
    }
    if (
      this.route?.kind === "create" &&
      this.canEdit &&
      this.campaign !== undefined &&
      this.editor === "closed"
    )
      this.#openEditor("create");
    if (
      (changed.has("route") || changed.has("canEdit")) &&
      this.route?.kind === "record" &&
      this.route.editing &&
      this.canEdit
    )
      this.#openEditor("edit");
  }

  protected override render() {
    if (this.campaign === undefined || this.route === undefined) return nothing;
    if (this.route.kind === "create") {
      const source = creationSource(this.route, this.campaign);
      return html`<article class="record-article editor-article" aria-labelledby="record-editor-title">
        <a href=${creationBackHref(this.route, this.campaign)} class="breadcrumb-link">${source ? uiText("creation.back", { "0": source.record ? recordName(source.record) : source.page.plural }) : this.route.preset === "party" ? uiText("Back to party") : this.route.preset === "event" ? this.#ui.t("timeline.back") : this.route.page.plural}</a>
        ${source?.record ? html`<p class="creation-context">${uiText("creation.from")} <a class="article-reference" href=${creationBackHref(this.route, this.campaign)}>${recordName(source.record)}</a></p>` : nothing}
        ${source && !source.record ? html`<p role="alert">${uiText("creation.unavailable")}</p>` : nothing}
        ${
          this.#sourceMissing
            ? html`<h1 id="record-editor-title">${uiText("Add {0}", { "0": this.route.page.singular.toLocaleLowerCase() })}</h1>`
            : this.canEdit && this.editor === "create"
              ? this.#creation(this.route)
              : html`
          <h1 id="record-editor-title">${this.route.preset === "party" ? uiText("Add party member") : uiText("Add {0}", { "0": this.route.page.singular.toLocaleLowerCase() })}</h1>
          <button type="button" @click=${() => this.dispatchEvent(new CustomEvent("campaign-sign-in", { bubbles: true, composed: true }))}>${uiText("Sign in")}</button>
        `
        }
      </article>`;
    }
    return this.route.kind === "collection"
      ? this.#collection(this.route)
      : this.#record(this.campaign, this.route);
  }

  protected override updated(): void {
    if (this.#inline.dirty !== this.#inlineDirty) {
      this.#inlineDirty = this.#inline.dirty;
      reportEditState(this, { dirty: this.#inlineDirty });
    }
    if (this.#pendingViewHref) {
      const href = this.#pendingViewHref;
      this.#pendingViewHref = undefined;
      this.dispatchEvent(
        new CustomEvent("campaign-collection-view", {
          detail: { href },
          bubbles: true,
          composed: true,
        }),
      );
    }
  }

  #openEditor(editor: "create" | "edit"): void {
    this.#fill = undefined;
    this.#session++;
    this.coreSaved = false;
    this.editor = editor;
    this.#sourceMissing =
      editor === "create" &&
      this.route?.kind === "create" &&
      this.campaign !== undefined &&
      creationSource(this.route, this.campaign)?.record === undefined &&
      this.route.context !== undefined;
  }

  #closeEditor(): void {
    this.editor = "closed";
    this.coreSaved = false;
  }

  /** The form for a new entry, which the DM may start from a note in the vault. */
  #creation(route: RecordRoute) {
    const page = route.page.id;
    return html`${
      this.actorRole === "dm" && isVaultPage(page)
        ? keyed(
            this.#session,
            html`<codex-vault-picker .campaign=${this.campaign} .page=${page} .disabled=${this.busy}
              @vault-fill=${this.#fillForm}></codex-vault-picker>`,
          )
        : nothing
    }${this.#form(route, undefined)}`;
  }

  readonly #fillForm = (event: CustomEvent<RecordFormPrefill>): void => {
    const form = this.querySelector<CodexRecordForm>("codex-record-form");
    if (
      !confirmDiscardUnsavedEdit(
        form?.dirty === true || this.registry?.edits.state().dirty === true,
        (message) => window.confirm(message),
      )
    )
      return;
    this.#fill = event.detail;
    // A new session opens the form again, now on the note's text.
    this.#session++;
    this.requestUpdate();
  };

  /** The full form for a new entry (`recordKey` undefined) or an existing one. */
  #form(route: RecordRoute, recordKey: string | undefined) {
    return keyed(
      this.#session,
      html`<codex-record-form .campaign=${this.campaign} .page=${route.page} .recordKey=${recordKey}
        .prefill=${recordKey === undefined ? this.#fill : undefined}
        .route=${route} .canManageVisibility=${this.canManageVisibility} .actorRole=${this.actorRole}
        .registry=${this.registry} .wiki=${this.#links.wiki} .busy=${this.busy}
        @campaign-edit-dirty=${(event: CustomEvent<EditState>) => {
          if (event.detail.dirty) this.coreSaved = false;
        }}
        @record-form-saved=${this.#formSaved} @record-form-closed=${this.#formClosed}></codex-record-form>`,
    );
  }

  readonly #formSaved = (event: CustomEvent<RecordFormSavedDetail>): void => {
    event.stopPropagation();
    const { destination, notice } = event.detail;
    const edits = this.registry?.edits.state();
    this.dispatchEvent(
      new CustomEvent<CampaignRecordSavedDetail>("campaign-record-saved", {
        detail: { destination, ...(notice === undefined ? {} : { notice }) },
        bubbles: true,
        composed: true,
      }),
    );
    // Add-on sections save separately; the form stays open on the saved entry for them.
    if (edits?.dirty || edits?.saving) {
      this.coreSaved = true;
      return;
    }
    this.#closeEditor();
    requestNavigation(destination, { confirmed: true });
  };

  // The form already settled its edits: saved, deleted, or discarded after asking.
  // Leaving must not ask again, nor wait for the write that is finishing.
  readonly #formClosed = (event: CustomEvent<RecordFormClosedDetail>): void => {
    event.stopPropagation();
    const route = this.route;
    this.#closeEditor();
    if (route === undefined || this.campaign === undefined) return;
    const leave = (href: string) => requestNavigation(href, { confirmed: true });
    if (event.detail.reason === "deleted")
      leave(route.page.collection === "events" ? "/timeline" : collectionHref(route.page));
    else if (route.kind === "create") leave(creationBackHref(route, this.campaign));
    else if (route.kind === "record" && route.editing)
      leave(
        route.returnTo ??
          (route.page.collection === "events" ? "/timeline" : recordHref(route.page, route.key)),
      );
  };

  #collection(route: Extract<RecordRoute, { kind: "collection" }>) {
    const members =
      route.page.collection === "factions" ? factionMemberCounts(this.campaign!) : undefined;
    return html`
      <article class="collection-page" data-collection=${route.page.collection} aria-labelledby="collection-title">
        <header class="page-heading collection-heading">
          <div>
            <h1 id="collection-title">${route.page.plural}</h1>
          </div>
          ${
            this.canEdit
              ? html`
            <button class="ui-action" data-ui-variant="primary" type="button" @click=${this.#startCreate} ?disabled=${this.busy || this.editor !== "closed"}>
              <span aria-hidden="true">+</span>${uiText("Add {0}", { "0": route.page.singular.toLocaleLowerCase() })}
            </button>
          `
              : nothing
          }
        </header>
        ${this.editor === "create" ? this.#creation(route) : nothing}
        ${
          route.page.collection === "mysteries"
            ? html`<p class="collection-links"><a class="ui-action" data-ui-variant="quiet" href="/graph/mysteries">${uiIcon("graph")} ${uiText("graph.title")}</a></p>`
            : nothing
        }
        <codex-collection-browser .model=${collectionModel(this.campaign!, route.page)} .view=${this.collectionView} .quickFacet=${quickFacetFor(route.page.id)}
          .renderEntry=${(entity: EntitySummary) => recordRow(this.campaign!, entity, route.page, this.canEdit, members?.get(entity.key))} .storageUnavailable=${this.viewStorageUnavailable}
          @collection-view-change=${this.#changeCollectionView}></codex-collection-browser>
        ${route.page.collection === "mysteries" ? html`<codex-open-questions .campaign=${this.campaign} .canEdit=${this.canEdit} .context=${{ dataset: this.campaign!, addonWiki: this.#links.wiki }}></codex-open-questions>` : nothing}
        ${
          this.canEdit
            ? html`<codex-local-drafts .campaign=${this.campaign} .page=${route.page} .actorRole=${this.actorRole}></codex-local-drafts>
          <p class="collection-links"><button type="button" class="ui-action" data-ui-variant="quiet" @click=${() => requestHistory(this)}>${uiIcon("delete")} ${uiText("history.deletedEntries")}</button></p>`
            : nothing
        }
      </article>
    `;
  }

  #record(dataset: CampaignDataset, route: Extract<RecordRoute, { kind: "record" }>) {
    // The open form keeps its own snapshot, so it stays when the entry is removed elsewhere.
    if (this.editor === "edit")
      return html`
        <article class="record-article editor-article" aria-labelledby="record-editor-title">
          <a href=${route.returnTo ?? (route.page.collection === "events" ? "/timeline" : collectionHref(route.page))} class="breadcrumb-link">${route.returnTo ? uiText("creation.backPage") : route.page.collection === "events" ? this.#ui.t("timeline.back") : route.page.plural}</a>
          ${this.#form(route, route.key)}
          ${this.coreSaved ? html`<p role="status">${this.#ui.t("recordAddons.coreSaved")}</p>` : nothing}
          <codex-record-contributions .registry=${this.registry} .actorRole=${this.actorRole}
            .record=${campaignCollection(dataset, route.page.collection).records.find((item) => item.key === route.key)}
            .collection=${route.page.collection} .mode=${"editor"} ?inert=${this.busy}></codex-record-contributions>
        </article>
      `;
    const collection = campaignCollection(dataset, route.page.collection);
    const profile = this.querySelector<CodexCharacterProfile>("codex-character-profile");
    const retained =
      this.canEdit &&
      route.page.collection === "characters" &&
      profile?.actorRole === this.actorRole &&
      profile?.record.key === route.key &&
      profile.hasDraft
        ? profile
        : undefined;
    const record = collection.records.find(({ key }) => key === route.key) ?? retained?.record;
    if (record === undefined) {
      return html`
        <article class="record-article missing-record">
          <a href=${route.page.collection === "events" ? "/timeline" : collectionHref(route.page)} class="breadcrumb-link">${route.page.collection === "events" ? this.#ui.t("timeline.back") : uiText("Back to {0}", { "0": route.page.plural })}</a>
          <h1>${uiText("Entry not found")}</h1>
          <p>${uiText("This entry is not available in the current campaign view.")}</p>
        </article>
      `;
    }
    const entity = projectEntity(dataset, record, route.page);
    if (entity === undefined) return nothing;
    const value = recordValue(record);
    if (route.editing && !this.canEdit)
      return html`<article class="record-article editor-article">
      <a class="breadcrumb-link" href=${route.returnTo ?? recordHref(route.page, route.key)}>${route.page.plural}</a>
      <h1>${uiText("Edit {0}", { "0": entity.name })}</h1>
      <button type="button" @click=${() => this.dispatchEvent(new CustomEvent("campaign-sign-in", { bubbles: true, composed: true }))}>${uiText("Sign in")}</button>
    </article>`;
    const audience =
      this.canManageVisibility && this.actorRole === "dm"
        ? html`${vaultLink(dataset, route.page.collection, record.key)}<codex-record-audience
      .record=${record} .collection=${route.page.collection} .disabled=${this.busy}></codex-record-audience>`
        : nothing;
    const facts = articleFacts(dataset, route.page.collection, value);
    const editable = this.canEdit
      ? editorFieldsFor(route.page.collection).filter(
          // Colours and icons need their pickers, which the full form has.
          (field) =>
            inlineFieldKinds.has(field.kind) && field.key !== "name" && field.control === undefined,
        )
      : [];
    const extraFields = editable.filter((field) => !facts.some((fact) => fact[2] === field.key));
    const sections = articleSections(value);
    const contextSections = articleContext(dataset, route.page.collection, route.key);
    const documents = parseCampaignMarkdownDocuments(sections.map(({ body }) => body));
    const outline = campaignMarkdownOutline(documents);
    const markdownContext: CampaignMarkdownContext = {
      dataset,
      currentCollection: route.page.collection,
      currentKey: route.key,
      addonWiki: this.#links.wiki,
    };
    if (route.page.collection === "characters")
      return html`${this.#linkFailure()}<codex-character-profile
      .campaign=${dataset} .record=${record} .entity=${entity} .context=${markdownContext} .headerExtras=${audience}
      .crumbs=${recordCrumbs(dataset, route, entity.name)}
      .actorRole=${this.actorRole}
      .extraSections=${articleSections({ ...value, description: undefined })}
      .canEdit=${this.canEdit} .canManageVisibility=${this.canManageVisibility}></codex-character-profile>${this.#vaultNote(dataset, record, route)}`;
    return html`
      <article class=${`record-article${entity.portrait ? "" : " no-artwork"}`} aria-labelledby="record-title">
        ${this.#linkFailure()}
        ${recordPageBar(recordCrumbs(dataset, route, entity.name), {
          audience,
          edit: this.canEdit
            ? { label: uiText("Edit"), disabled: this.busy, run: this.#startEdit }
            : undefined,
          entry: { href: recordHref(route.page, route.key), name: entity.name },
        })}
        <div class="record-reading-layout">
          <aside class="record-side">
            <header class="record-masthead">
              <div class="record-masthead-copy">
                <span class="record-kind">${route.page.singular}</span>
                <h1 id="record-title" aria-label=${entity.name}>${
                  this.canEdit
                    ? this.#inlineField(
                        record,
                        route,
                        editorFieldsFor(route.page.collection).find(
                          (field) => field.key === "name",
                        )!,
                      )
                    : entity.name
                }</h1>
                ${entity.title === "" ? nothing : html`<p>${entity.title}</p>`}
              </div>
              <div class="record-masthead-art">${recordArtwork(entity, route.page.icon, `record-portrait${entity.portrait ? "" : " record-portrait-placeholder"}`, "eager", route.page.collection === "locations" ? dataset : undefined)}${
                this.canEdit && recordPictureKinds[route.page.collection] !== undefined
                  ? html`<button type="button" class="inline-edit-button record-portrait-edit" aria-label=${uiText("form.changePicture")}
                  title=${uiText("form.changePicture")} ?disabled=${this.busy} @click=${() => this.#openPanel()}>${pencilIcon()}</button>`
                  : nothing
              }</div>
              ${route.page.collection === "mysteries" ? mysteryBadge(value) : nothing}
              ${renderRecordBadges(entity, { status: true, tags: true })}
              ${mastheadActions(route, record, value, this.canEdit)}
            </header>
            ${
              this.panel && this.canEdit
                ? keyed(
                    this.panel,
                    html`<codex-record-panel .record=${record} .collection=${route.page.collection}
                  @record-panel-closed=${() => {
                    this.panel = false;
                  }}></codex-record-panel>`,
                  )
                : nothing
            }
            ${
              facts.length === 0
                ? nothing
                : html`
              <dl class="record-facts">
                ${repeat(
                  facts,
                  ([label, , key]) => key ?? label,
                  ([label, fact, key]) => {
                    const field = editable.find((field) => field.key === key);
                    return html`<div><dt>${label}</dt><dd>${field ? this.#inlineField(record, route, field, label) : fact}</dd></div>`;
                  },
                )}
              </dl>
            `
            }
            ${
              extraFields.length
                ? html`<details class="character-empty-details record-more-details"><summary>${uiText("details.add")}</summary>
              <dl class="record-facts">${repeat(
                extraFields,
                (field) => field.key,
                (field) =>
                  html`<div><dt>${field.label}</dt><dd>${this.#inlineField(record, route, field)}</dd></div>`,
              )}</dl>
            </details>`
                : nothing
            }
            ${
              outline.length === 0
                ? nothing
                : html`
              <aside class="record-outline" aria-label=${uiText("Article contents")}>
                <p>${uiText("In this entry")}</p>
                <ol>
                  ${outline.map(
                    (item) => html`
                    <li class=${`outline-depth-${item.depth}`}>
                      <button type="button" data-heading=${item.id} @click=${this.#scrollToHeading}>${item.text}</button>
                    </li>
                  `,
                  )}
                </ol>
              </aside>
            `
            }
          </aside>
          <div class="record-reading">
            ${
              sections.length === 0 && contextSections.length === 0
                ? html`${route.page.collection === "mysteries" ? nothing : html`<p class="empty-state">${uiText("This entry does not have article text yet.")}</p>`}${contextCreationLinks(route)}`
                : html`<div class="record-prose">
                  ${renderArticleContext(contextSections)}
                  ${contextCreationLinks(route)}
                  ${sections.map(
                    (section, index) => html`
                    <section>
                      <h2 class="record-section-title">${section.heading}</h2>
                      ${
                        documents[index] === undefined
                          ? nothing
                          : renderCampaignMarkdown(documents[index], markdownContext)
                      }
                    </section>
                  `,
                  )}
                </div>`
            }
            <codex-notebook .campaign=${dataset} .record=${record} .entry=${{ collection: route.page.collection, key: route.key }}
              .context=${markdownContext} .canEdit=${this.canEdit}></codex-notebook>
          </div>
        </div>
        ${this.#vaultNote(dataset, record, route)}
      </article>
    `;
  }

  #vaultNote(
    dataset: CampaignDataset,
    record: CampaignRecord,
    route: Extract<RecordRoute, { kind: "record" }>,
  ) {
    return this.actorRole === "dm"
      ? html`<codex-vault-note .campaign=${dataset} .collection=${route.page.collection} .record=${record}></codex-vault-note>`
      : nothing;
  }

  /** A fact edited in place; its draft lives here, so it survives the fact moving. */
  #inlineField(
    record: CampaignRecord,
    route: Extract<RecordRoute, { kind: "record" }>,
    field: CampaignEditorField,
    label?: string,
  ) {
    return recordInlineField({
      owner: this,
      drafts: this.#inline,
      campaign: this.campaign!,
      collection: route.page.collection,
      record,
      field,
      canEdit: this.canEdit,
      ...(label === undefined ? {} : { label }),
      latest: () =>
        this.campaign === undefined
          ? undefined
          : campaignCollection(this.campaign, route.page.collection).records.find(
              ({ key }) => key === record.key,
            ),
    });
  }

  #openPanel(): void {
    if (this.busy || this.panel) return;
    this.panel = true;
  }

  readonly #changeCollectionView = (event: CustomEvent<CollectionView>): void => {
    event.stopPropagation();
    if (this.route?.kind !== "collection") return;
    this.collectionView = event.detail;
    this.viewStorageUnavailable = !rememberCollectionView(
      this.route.page.id,
      this.actorRole ?? "public",
      event.detail,
    );
    this.dispatchEvent(
      new CustomEvent("campaign-collection-view", {
        detail: {
          href: `${collectionHref(this.route.page)}?${serializeCollectionView(event.detail)}`,
        },
        bubbles: true,
        composed: true,
      }),
    );
  };

  #linkFailure() {
    return this.#links.failed
      ? html`<p class="connection-alert" role="status">${this.#ui.t("wiki.failed")}
      <button type="button" @click=${this.#links.retry}>${this.#ui.t("wiki.retry")}</button></p>`
      : nothing;
  }

  readonly #startCreate = (): void => {
    if (this.canEdit && !this.busy && this.editor === "closed") this.#openEditor("create");
  };

  readonly #startEdit = (): void => {
    if (this.canEdit && !this.busy && this.editor === "closed") this.#openEditor("edit");
  };

  readonly #scrollToHeading = (event: Event): void => {
    const id = (event.currentTarget as HTMLButtonElement).dataset["heading"];
    if (id === undefined) return;
    const heading = document.getElementById(id);
    if (heading === null) return;
    heading.scrollIntoView({
      behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth",
    });
    heading.focus({ preventScroll: true });
  };
}

if (!customElements.get("codex-record-page")) {
  customElements.define("codex-record-page", CodexRecordPage);
}
