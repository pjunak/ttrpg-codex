import { uiText } from "./ui-localization.js";
import { requestNavigation } from "./address.js";
import { LitElement, html, nothing } from "lit";
import { iconPicker } from "./icon-picker.js";
import { onIconStyleChange, renderStoredIcon, uiIcon } from "../ui/icons/index.js";
import type { CampaignDataset, CampaignRecord } from "../core/campaign-data.js";
import { MediaClient, MediaHTTPError } from "../core/media.js";
import { createCampaignRecordKey } from "./campaign-record-editor.js";
import { editorOptionsFor } from "./record-fields.js";
import {
  recordValue,
  safeMediaURL,
  text,
  projectEffectiveAttitudes,
} from "./campaign-projection.js";
import { recordFieldControl } from "./record-field-controls.js";
import { enhanceControls, type UIControlsHandle } from "../ui/controls.js";
import {
  mapLocationRecord,
  mapLocations,
  mapViews,
  mapViewRecord,
  mapParent,
  locationPage,
  mapCoordinate,
  mapEventPoints,
  mapEventRecord,
  eventMapParent,
  hasEventPin,
  eventPage,
  validBounds,
  mapZoomScaleRatio,
  mapMarkerScale,
  mapDetailFields,
  type MapSaveDetail,
  type MapUploadDetail,
  type MapBounds,
  type MapLocation,
  type MapView,
  type MapEventPoint,
} from "./campaign-map.js";
import { campaignCollection } from "../core/campaign-data.js";
import { mapHref, mapSettingsHref, recordHref, type AppRoute } from "./routes.js";
import { UiLocalizationController } from "./ui-localization.js";
import { confirmDiscardUnsavedEdit, reportEditState } from "./unsaved-edit.js";
import { saveCampaign, type CampaignWriteKind, type CampaignWrites } from "./campaign-writes.js";
import type { BrowserContributionRegistry } from "../addons/browser-sdk.js";
import type { BrowserRole } from "../addons/generation-manager.js";
import "./codex-record-contributions.js";
import "./codex-map-search.js";
import type { CodexMapSearch } from "./codex-map-search.js";
import { loadMapImage, MapCanvas, type MapPosition } from "./map-canvas.js";
import { drawEventMarker, drawEventPath, drawLocationMarker, drawNewPin } from "./map-markers.js";
import { contextMenuRequestEvent, isContextMenuRequest } from "./context-menu-request.js";
import type { ContextMenuItem } from "../ui/context-menu.js";

type MapRoute = Extract<AppRoute, { kind: "map" }>;
type LocationDraft = Extract<MapSaveDetail, { kind: "location" }>;
type ViewDraft = Extract<MapSaveDetail, { action: "create" | "update" }>;
type EventDraft = Extract<MapSaveDetail, { kind: "event" }> & {
  readonly name: string;
  readonly hadPin: boolean;
};

export class CodexMap extends LitElement {
  static override properties = {
    campaign: { attribute: false },
    route: { attribute: false },
    canEdit: { type: Boolean },
    canManageCampaign: { type: Boolean },
    busy: { type: Boolean },
    writing: { state: true },
    error: { state: true },
    editing: { state: true },
    placing: { state: true },
    draft: { state: true },
    selected: { state: true },
    status: { state: true },
    zoom: { state: true },
    viewBoundsUnavailable: { state: true },
    eventsVisible: { state: true },
    eventUnavailable: { state: true },
    locationUnavailable: { state: true },
    minZoom: { state: true },
    registry: { attribute: false },
    actorRole: { attribute: false },
  };
  declare campaign: CampaignDataset | undefined;
  declare registry: BrowserContributionRegistry | undefined;
  declare actorRole: BrowserRole | undefined;
  declare route: MapRoute | undefined;
  declare canEdit: boolean;
  declare canManageCampaign: boolean;
  /** The app is saving or otherwise busy, so no write may start. */
  declare busy: boolean;
  /** This view's own map save or upload is running. */
  declare private writing: boolean;
  declare private error: string;
  declare private editing: boolean;
  declare private placing: string | null;
  /** The open edit: a location, a saved view or an event's position. */
  declare private draft: LocationDraft | ViewDraft | EventDraft | undefined;
  declare private selected: string | undefined;
  declare private status: "loading" | "ready" | "empty" | "error" | "missing";
  declare private zoom: number;
  declare private minZoom: number;
  declare private viewBoundsUnavailable: boolean;
  declare private eventsVisible: boolean;
  declare private eventUnavailable: boolean;
  declare private locationUnavailable: boolean;
  #routeTargetPending = false;
  #placementBase: { readonly key: string; readonly revision: number } | undefined;
  #detailCampaign: CampaignDataset | undefined;
  #detailValue: Readonly<Record<string, unknown>> = {};
  #canvas: MapCanvas | undefined;
  #request: AbortController | undefined;
  #imageURL: string | undefined;
  #dirty = false;
  #dragging = false;
  #unsubscribeIconStyle: (() => void) | undefined;
  readonly #media = new MediaClient();
  readonly #ui = new UiLocalizationController(this);

  constructor() {
    super();
    this.campaign = undefined;
    this.route = undefined;
    this.canEdit = false;
    this.canManageCampaign = false;
    this.busy = false;
    this.writing = false;
    this.error = "";
    this.editing = false;
    this.placing = null;
    this.draft = undefined;
    this.selected = undefined;
    this.status = "loading";
    this.zoom = 0;
    this.viewBoundsUnavailable = false;
    this.eventsVisible = false;
    this.eventUnavailable = false;
    this.locationUnavailable = false;
    this.minZoom = -8;
    this.addEventListener(contextMenuRequestEvent, this.#onMenuRequest);
  }
  protected override createRenderRoot() {
    return this;
  }
  override connectedCallback(): void {
    super.connectedCallback();
    this.#unsubscribeIconStyle = onIconStyleChange(() => this.#renderMarkers());
  }
  override disconnectedCallback(): void {
    this.#unsubscribeIconStyle?.();
    this.#unsubscribeIconStyle = undefined;
    this.#panelControls?.handle.dispose();
    this.#panelControls = undefined;
    this.#dispose();
    super.disconnectedCallback();
  }
  get #locationDraft(): LocationDraft | undefined {
    return this.draft?.kind === "location" ? this.draft : undefined;
  }
  get #viewDraft(): ViewDraft | undefined {
    return this.draft?.kind === "view" ? this.draft : undefined;
  }
  get #eventDraft(): EventDraft | undefined {
    return this.draft?.kind === "event" ? this.draft : undefined;
  }
  // Only the location form borrows the shared controls; the map canvas keeps its own widgets.
  #panelControls: { readonly root: HTMLElement; readonly handle: UIControlsHandle } | undefined;
  #syncPanelControls(): void {
    const form = this.querySelector<HTMLElement>(".sc-location-editor form");
    if (form === this.#panelControls?.root) return;
    this.#panelControls?.handle.dispose();
    this.#panelControls = form ? { root: form, handle: enhanceControls(form) } : undefined;
  }
  protected override willUpdate(changed: Map<PropertyKey, unknown>): void {
    if (changed.has("route") || (changed.has("canEdit") && !this.canEdit)) {
      this.#clearDrafts();
      this.error = "";
    }
    if (
      changed.has("canManageCampaign") &&
      !this.canManageCampaign &&
      this.#viewDraft !== undefined
    ) {
      this.draft = undefined;
      this.#setDirty(false);
    }
    if (!this.canEdit) this.editing = false;
    if (changed.has("route")) {
      this.selected = undefined;
      this.#clearSearch();
      this.editing = false;
      this.eventUnavailable = false;
      this.locationUnavailable = false;
      this.#routeTargetPending = true;
      this.#placementBase = undefined;
    }
  }
  protected override updated(changed: Map<PropertyKey, unknown>): void {
    this.#syncPanelControls();
    if (
      changed.has("route") ||
      (changed.has("campaign") &&
        this.route?.parentId !== null &&
        this.#localImage() !== this.#imageURL)
    ) {
      void this.#loadMap();
    } else {
      if (["campaign", "draft", "editing", "busy", "writing"].some((key) => changed.has(key)))
        this.#renderMarkers();
      if (
        ["campaign", "draft", "eventsVisible", "editing", "busy", "writing"].some((key) =>
          changed.has(key),
        )
      )
        this.#renderEvents();
    }
  }
  #localImage(): string | undefined {
    return this.campaign !== undefined && this.route?.parentId
      ? safeMediaURL(recordValue(mapLocationRecord(this.campaign, this.route.parentId))["localMap"])
      : undefined;
  }
  protected override render() {
    if (this.campaign === undefined || this.route === undefined) return nothing;
    const parent =
      this.route.parentId === null
        ? undefined
        : mapLocationRecord(this.campaign, this.route.parentId);
    const locations = mapLocations(this.campaign, this.route.parentId);
    const unplaced = this.#unplaced();
    const events = campaignCollection(this.campaign, "events").records.filter((record) => {
      const value = recordValue(record);
      return !hasEventPin(value) || eventMapParent(value) === this.route!.parentId;
    });
    // Without an image there is nothing to find, pan or fit, so only the title,
    // the way back and the edit toggle stay.
    const imageless = this.status === "empty" || this.status === "missing",
      canUpload = this.canEdit && (this.route.parentId !== null || this.canManageCampaign);
    return html`<section class="sc-shell" aria-label=${this.#ui.t("map.world")}>
      <header class="sc-toolbar">
        <h1 class="sc-title">${uiIcon("world-map")} ${parent === undefined ? this.#ui.t("map.world") : text(recordValue(parent)["name"])}</h1>
        ${parent === undefined ? nothing : html`<a class="ui-action" href=${mapHref(null)}>${uiIcon("arrow-left", { className: "ui-icon-sm" })} ${this.#ui.t("map.world")}</a>`}
        ${imageless ? nothing : this.#navigationTools(locations, mapViews(this.campaign, this.route.parentId))}
        ${
          this.editing
            ? html`
          <button class="ui-action" ?disabled=${this.#locked || this.status !== "ready"} @click=${() => this.#place("")}>${uiIcon("add")} ${this.#ui.t("map.add")}</button>
          ${
            unplaced.length === 0
              ? nothing
              : html`<select class="sc-select" aria-label=${this.#ui.t("map.placeExisting")} ?disabled=${this.#locked || this.status !== "ready"}
            @change=${(event: Event) => {
              const select = event.target as HTMLSelectElement;
              if (select.value) this.#place(select.value);
              select.value = "";
            }}>
            <option value="">${this.#ui.t("map.placeExisting")}</option>${unplaced.map((record) => html`<option value=${record.key}>${text(recordValue(record)["name"]) || record.key}</option>`)}
          </select>`
          }
          ${
            events.length === 0
              ? nothing
              : html`<select class="sc-select sc-event-select" aria-label=${this.#ui.t("map.pickEvent")} ?disabled=${this.#locked || this.status !== "ready"}
            @change=${(event: Event) => {
              const select = event.target as HTMLSelectElement;
              if (select.value) this.#openEvent(select.value, true);
              select.value = "";
            }}>
            <option value="">${this.#ui.t("map.pickEvent")}</option>${events.map((record) => html`<option value=${record.key}>${text(recordValue(record)["name"]) || record.key}</option>`)}
          </select>`
          }
          ${this.canManageCampaign ? html`<button class="ui-action" ?disabled=${this.#locked || this.status !== "ready"} @click=${() => this.#openView()}>${uiIcon("add")} ${this.#ui.t("map.saveView")}</button>` : nothing}
          ${this.canManageCampaign ? html`<a class="ui-action" href=${mapSettingsHref(this.route.parentId)}>${uiIcon("settings")} ${this.#ui.t("map.settings")}</a>` : nothing}
        `
            : nothing
        }
        ${imageless ? nothing : html`<span class="sc-hint">${this.placing !== null || this.#eventDraft?.x === null ? this.#ui.t("map.placeHint") : this.#ui.t("map.panHint")}</span>`}
        ${
          this.canEdit
            ? html`<button class="ui-action" aria-pressed=${this.editing} ?disabled=${this.#locked}
          @click=${this.#toggleEditing}>${uiIcon("edit")} ${this.#ui.t(this.editing ? "map.done" : "map.edit")}</button>`
            : nothing
        }
      </header>
      ${this.error ? html`<p class="sc-message" role="alert">${this.error}</p>` : nothing}
      ${this.viewBoundsUnavailable ? html`<p class="sc-message" role="alert">${this.#ui.t("map.viewBoundsUnavailable")}</p>` : nothing}
      ${this.eventUnavailable ? html`<p class="sc-message" role="alert">${this.#ui.t("map.eventUnavailable")}</p>` : nothing}
      ${this.locationUnavailable ? html`<p class="sc-message" role="alert">${this.#ui.t("map.locationUnavailable")}</p>` : nothing}
      ${this.editing && canUpload && !imageless ? this.#uploadControl() : nothing}
      <div class="sc-stage">
        <div class="sc-map" role="region" aria-label=${this.#ui.t("map.canvas")}></div>
        ${
          this.status === "ready"
            ? html`<div class="sc-zoom-panel">
          <button class="sc-zoom-btn" aria-label=${this.#ui.t("map.zoomIn")} @click=${() => this.#canvas?.zoomIn()}>+</button>
          <input class="sc-zoom-slider-vertical" type="range" min=${String(this.minZoom)} max="2" step="0.25" .value=${String(this.zoom)} aria-label=${this.#ui.t("map.zoom")}
            @input=${(event: Event) => this.#canvas?.zoomTo(Number((event.target as HTMLInputElement).value))} />
          <button class="sc-zoom-btn" aria-label=${this.#ui.t("map.zoomOut")} @click=${() => this.#canvas?.zoomOut()}>−</button>
          <button class="sc-zoom-btn sc-zoom-readout-btn" aria-label=${this.#ui.t("map.actualSize")} @click=${() => this.#canvas?.zoomTo(0)}>${(2 ** this.zoom).toFixed(2)}×</button>
        </div>`
            : html`<div class="sc-map-state" role="status">${this.#ui.t(this.status === "loading" ? "map.loading" : this.status === "empty" ? "map.empty" : this.status === "missing" ? "map.missing" : "map.failed")}
          ${this.status === "error" ? html`<button class="ui-action" @click=${() => void this.#loadMap()}>${this.#ui.t("shell.tryAgain")}</button>` : nothing}
          ${this.status === "empty" && canUpload ? this.#uploadControl() : nothing}
        </div>`
        }
        ${
          this.eventsVisible && this.status === "ready"
            ? html`<aside class="sc-legend" aria-label=${this.#ui.t("map.eventPaths")}>
          <div class="legend-title">${this.#ui.t("map.eventPaths")}</div>
          <div class="legend-item"><span class="legend-line"></span>${this.#ui.t("map.storyPath")}</div>
          <div class="legend-item"><span class="sc-event-marker-tiny is-sitting">S#</span>${this.#ui.t("map.inSession")}</div>
          <div class="legend-item"><span class="sc-event-marker-tiny is-past">${uiIcon("sparkle")}</span>${this.#ui.t("map.pastEvent")}</div>
          ${mapEventPoints(this.campaign, this.route.parentId).length === 0 ? html`<p class="legend-hint">${this.#ui.t("map.noEvents")}</p>` : nothing}
        </aside>`
            : nothing
        }
        ${this.#panel()}
      </div>
    </section>`;
  }
  #panel() {
    if (this.draft?.kind === "event") return this.#eventPanel(this.draft);
    if (this.draft?.kind === "view") return this.#viewPanel(this.draft);
    return this.#locationPanel(this.draft);
  }
  #eventPanel(draft: EventDraft) {
    return html`<aside class="sc-panel" aria-label=${this.#ui.t("map.eventPosition")}>
      <button class="sc-panel-close" aria-label=${this.#ui.t("map.close")} @click=${this.#closePanel} ?disabled=${this.#locked}>${uiIcon("close")}</button>
      <h2>${draft.name}</h2>
      <a class="ui-action" href=${recordHref(eventPage, draft.key)}>${this.#ui.t("map.eventArticle")}</a>
      ${
        draft.x === null
          ? html`<p>${this.#ui.t("map.placeHint")}</p>`
          : html`<form @submit=${this.#saveEvent} @input=${this.#eventInput}>
        <label>${this.#ui.t("map.x")}<input name="x" type="number" required step="any" .value=${percent(draft.x)} ?readonly=${this.#locked} /></label>
        <label>${this.#ui.t("map.y")}<input name="y" type="number" required step="any" .value=${percent(draft.y)} ?readonly=${this.#locked} /></label>
        <button class="ui-action" type="submit" ?disabled=${this.#locked}>${this.#ui.t("dashboard.save")}</button>
        <button class="ui-action" type="button" ?disabled=${this.#locked} @click=${() => {
          this.draft = { ...draft, x: null, y: null };
        }}>${this.#ui.t("map.chooseEventPosition")}</button>
      </form>`
      }
      <button class="ui-action" type="button" @click=${this.#closePanel} ?disabled=${this.#locked}>${this.#ui.t("dashboard.cancel")}</button>
      ${draft.hadPin ? html`<button class="ui-action" type="button" @click=${this.#removeEvent} ?disabled=${this.#locked}>${this.#ui.t("map.removeEvent")}</button>` : nothing}
    </aside>`;
  }
  #viewPanel(draft: ViewDraft) {
    return html`<aside class="sc-panel" aria-label=${this.#ui.t("map.savedView")}>
      <button class="sc-panel-close" aria-label=${this.#ui.t("map.close")} @click=${this.#closePanel} ?disabled=${this.#locked}>${uiIcon("close")}</button>
      <form @submit=${this.#saveView} @input=${this.#viewInput}>
        <h2>${this.#ui.t("map.savedView")}</h2>
        <label>${this.#ui.t("map.viewName")}<input name="label" required maxlength="200" .value=${draft.label} ?readonly=${this.#locked} /></label>
        ${iconPicker({
          name: "icon",
          label: this.#ui.t("map.viewIcon"),
          value: draft.icon,
          fallback: "locations",
          disabled: this.#locked,
        })}
        <p class="sc-view-bounds">${this.#ui.t("map.viewBounds", { x1: percent(draft.bounds.x1, 1), y1: percent(draft.bounds.y1, 1), x2: percent(draft.bounds.x2, 1), y2: percent(draft.bounds.y2, 1) })}</p>
        <button class="ui-action" type="button" ?disabled=${this.#locked || this.status !== "ready"} @click=${this.#captureView}>${this.#ui.t("map.captureView")}</button>
        <button class="ui-action" type="button" ?disabled=${this.status !== "ready"} @click=${() => this.#showView(draft)}>${this.#ui.t("map.previewView")}</button>
        <div><button class="ui-action" type="submit" ?disabled=${this.#locked}>${this.#ui.t("dashboard.save")}</button>
          <button class="ui-action" type="button" @click=${this.#closePanel} ?disabled=${this.#locked}>${this.#ui.t("dashboard.cancel")}</button></div>
        ${draft.action === "create" ? nothing : html`<button class="ui-action" type="button" @click=${this.#deleteView} ?disabled=${this.#locked}>${this.#ui.t("map.deleteView")}</button>`}
      </form>
    </aside>`;
  }
  #locationPanel(draft: LocationDraft | undefined) {
    if (
      this.campaign === undefined ||
      (this.selected === undefined && draft === undefined && this.placing === null)
    )
      return nothing;
    const record =
      this.selected === undefined ? undefined : mapLocationRecord(this.campaign, this.selected);
    const value = recordValue(record);
    const definitions = mapDetailFields();
    const typeField = definitions.find((field) => field.key === "pinType")!;
    const markerType = editorOptionsFor(this.campaign, typeField, record?.key ?? "").find(
      (option) => option.value === value["pinType"],
    )?.label;
    const attitudes = projectEffectiveAttitudes(this.campaign, "locations", value);
    const draftValue = { ...this.#detailValue, ...draft?.fields };
    if (Array.isArray(draft?.fields?.["attitudes"]))
      draftValue["attitudes"] = (draft.fields["attitudes"] as string[]).map((id) => ({ id }));
    return html`<aside class=${draft === undefined ? "sc-panel" : "sc-panel sc-location-editor"} aria-label=${this.#ui.t("map.location")}>
      <button class="sc-panel-close" aria-label=${this.#ui.t("map.close")} @click=${this.#closePanel} ?disabled=${this.#locked}>${uiIcon("close")}</button>
      ${
        draft === undefined
          ? html`
        <h2>${text(value["name"]) || this.#ui.t("map.add")}</h2>
        ${this.placing !== null ? html`<p>${this.#ui.t("map.placeHint")}</p>` : nothing}
        ${
          record === undefined
            ? nothing
            : html`
          ${markerType ? html`<p class="sc-marker-type">${typeField.label}: ${markerType}</p>` : nothing}
          ${attitudes.length ? html`<p class="sc-marker-attitudes">${attitudes.map((attitude) => html`<span class="attitude-badge" style=${`--attitude-color: ${attitude.color}`}>${attitude.label}</span>`)}</p>` : nothing}
          <p>${text(value["mapNotes"])}</p>
          <a class="ui-action" href=${recordHref(locationPage, record.key)}>${this.#ui.t("map.article")}</a>
          ${safeMediaURL(value["localMap"]) === undefined ? nothing : html`<a class="ui-action" href=${mapHref(record.key)}>${this.#ui.t("map.local")}</a>`}
          ${this.editing ? html`<button class="ui-action" @click=${() => this.#editSelected()}>${this.#ui.t("map.editLocation")}</button>` : nothing}
          <codex-record-contributions .registry=${this.registry} .actorRole=${this.actorRole} .record=${record}
            .collection=${"locations"} .mode=${"map"}></codex-record-contributions>
        `
        }
      `
          : html`<form @submit=${this.#saveLocation} @input=${this.#draftInput}>
        <div class="sc-detail-body">
        <h2>${draft.expectedRevision === 0 ? this.#ui.t("map.add") : text(this.#detailValue["name"])}</h2>
        ${record === undefined && draft.expectedRevision > 0 ? html`<p role="alert">${this.#ui.t("map.missingDraft")}</p>` : nothing}
        ${draft.expectedRevision === 0 ? html`<label>${this.#ui.t("map.name")}<input name="name" required maxlength="200" .value=${draft.name ?? ""} ?readonly=${this.#locked} /></label>` : nothing}
        <fieldset class="sc-detail-fields" ?disabled=${this.#locked}>
          <legend class="visually-hidden">${this.#ui.t("map.editLocation")}</legend>
          ${definitions.filter((field) => field.key !== "size").map((field) => recordFieldControl(this.#detailCampaign ?? this.campaign!, field, draftValue, draft.key, { collection: "locations" }))}
          <details class="sc-marker-details"><summary>${this.#ui.t("map.markerDetails")}</summary>
            ${definitions.filter((field) => field.key === "size").map((field) => recordFieldControl(this.#detailCampaign ?? this.campaign!, field, draftValue, draft.key, { collection: "locations" }))}
          </details>
        </fieldset>
        <label>${this.#ui.t("map.x")}<input name="x" type="number" required step="any" .value=${percent(draft.x)} ?readonly=${this.#locked} /></label>
        <label>${this.#ui.t("map.y")}<input name="y" type="number" required step="any" .value=${percent(draft.y)} ?readonly=${this.#locked} /></label>
        </div>
        <div class="sc-detail-actions">
          <button class="ui-action" type="submit" ?disabled=${this.#locked}>${this.#ui.t("dashboard.save")}</button>
          <button class="ui-action" type="button" @click=${this.#closePanel} ?disabled=${this.#locked}>${this.#ui.t("dashboard.cancel")}</button>
          ${draft.expectedRevision === 0 ? nothing : html`<button class="ui-action" type="button" @click=${this.#removePin} ?disabled=${this.#locked}>${this.#ui.t("map.removePin")}</button>`}
        </div>
      </form>`
      }
    </aside>`;
  }
  async #loadMap(): Promise<void> {
    const previous =
      this.#canvas === undefined
        ? undefined
        : { url: this.#canvas.image.url, view: this.#canvas.view };
    this.#dispose();
    if (this.campaign === undefined || this.route === undefined || !this.isConnected) return;
    const request = new AbortController();
    this.#request = request;
    this.status = "loading";
    try {
      if (
        this.route.parentId !== null &&
        mapLocationRecord(this.campaign, this.route.parentId) === undefined
      ) {
        this.status = "missing";
        return;
      }
      const url =
        this.route.parentId === null
          ? (await this.#media.latest("world-map", "main", request.signal)).url
          : this.#localImage();
      this.#imageURL = url;
      if (url === undefined) {
        this.status = "empty";
        return;
      }
      const image = await loadMapImage(this.#media, url, request.signal);
      await this.updateComplete;
      if (request.signal.aborted || !this.isConnected) return;
      const canvas = new MapCanvas(this.querySelector<HTMLElement>(".sc-map")!, image, {
        zoomed: this.#zoomed,
        clicked: (position) => this.#mapClick(position),
        failed: () => {
          this.status = "error";
        },
      });
      this.#canvas = canvas;
      if (previous?.url === url) canvas.view = previous.view;
      this.#zoomed();
      this.status = "ready";
      this.#applyRouteTarget();
      this.#renderMarkers();
      this.#renderEvents();
    } catch (cause) {
      if (!request.signal.aborted)
        this.status = cause instanceof MediaHTTPError && cause.status === 404 ? "empty" : "error";
    }
  }
  #dispose(): void {
    this.#request?.abort();
    this.#canvas?.dispose();
    this.#canvas = undefined;
    this.#dragging = false;
  }
  readonly #zoomed = (): void => {
    if (this.#canvas === undefined) return;
    this.zoom = this.#canvas.zoom;
    this.minZoom = this.#canvas.minZoom;
    this.#applyMarkerScale();
  };
  #applyMarkerScale(): void {
    if (this.#canvas === undefined || this.campaign === undefined || this.route === undefined)
      return;
    const scale = mapMarkerScale(
      this.#canvas.zoom,
      mapZoomScaleRatio(this.campaign, this.route.parentId),
    );
    this.querySelectorAll<HTMLElement>(".sc-pin").forEach((pin) =>
      pin.style.setProperty("--sc-pin-base-scale", String(scale)),
    );
  }
  #renderMarkers(): void {
    const canvas = this.#canvas;
    if (
      this.campaign === undefined ||
      this.route === undefined ||
      canvas === undefined ||
      this.#dragging
    )
      return;
    canvas.locations.clearLayers();
    for (const location of mapLocations(this.campaign, this.route.parentId)) {
      const moved = this.#locationDraft?.key === location.key ? this.#locationDraft : undefined;
      drawLocationMarker(canvas, location, {
        moved: positioned(moved),
        draggable:
          this.editing &&
          this.canEdit &&
          !this.#locked &&
          (this.draft === undefined || this.draft.kind === "location") &&
          (!this.#dirty || moved !== undefined),
        open: () => this.#select(location),
        dragStarted: (marker) => {
          if (this.#dirty && this.#locationDraft?.key !== location.key) {
            marker.dragging?.disable();
            return;
          }
          this.#dragging = true;
          this.#editLocation(location.key);
        },
        dropped: (position) => {
          this.#dragging = false;
          const draft = this.#locationDraft;
          if (draft?.key !== location.key) {
            this.#renderMarkers();
            return;
          }
          this.draft = { ...draft, ...position };
          this.#setDirty(true);
        },
      });
    }
    const draft = this.draft;
    const fresh =
      (draft?.kind === "location" && draft.expectedRevision === 0) ||
      (draft?.kind === "event" && !draft.hadPin)
        ? draft
        : undefined;
    const position = positioned(fresh);
    if (fresh !== undefined && position !== undefined) drawNewPin(canvas, position, fresh.kind);
    this.#applyMarkerScale();
  }
  #renderEvents(): void {
    const canvas = this.#canvas;
    if (this.#dragging || canvas === undefined) return;
    canvas.events.clearLayers();
    if (!this.eventsVisible || this.campaign === undefined || this.route === undefined) return;
    const points = mapEventPoints(this.campaign, this.route.parentId);
    for (const [index, point] of points.entries()) {
      const previous = points[index - 1];
      if (previous !== undefined && (previous.x !== point.x || previous.y !== point.y))
        drawEventPath(canvas, previous, point);
      const value = recordValue(mapEventRecord(this.campaign, point.key));
      const ownPin = hasEventPin(value) && eventMapParent(value) === this.route.parentId;
      const moved = ownPin && this.#eventDraft?.key === point.key ? this.#eventDraft : undefined;
      drawEventMarker(canvas, point, {
        moved: positioned(moved),
        draggable:
          ownPin &&
          this.editing &&
          this.canEdit &&
          !this.#locked &&
          (this.draft === undefined || (moved !== undefined && moved.x !== null)),
        open: () => {
          if (this.editing && this.canEdit) this.#openEvent(point.key, false, point);
          else requestNavigation(recordHref(eventPage, point.key));
        },
        dragStarted: () => {
          this.#dragging = true;
          if (this.#eventDraft?.key !== point.key) this.#openEvent(point.key, false, point);
        },
        dropped: (position) => {
          this.#dragging = false;
          const draft = this.#eventDraft;
          if (draft?.key !== point.key) {
            this.#renderEvents();
            return;
          }
          this.draft = { ...draft, ...position };
          this.#setDirty(true);
        },
      });
    }
  }
  #applyRouteTarget(): void {
    if (
      !this.#routeTargetPending ||
      this.campaign === undefined ||
      this.route === undefined ||
      this.#canvas === undefined
    )
      return;
    this.#routeTargetPending = false;
    const location = this.route.location;
    if (location !== undefined) {
      const record = mapLocationRecord(this.campaign, location.key);
      if (record === undefined || mapParent(recordValue(record)) !== this.route.parentId) {
        this.locationUnavailable = true;
        return;
      }
      const point = mapLocations(this.campaign, this.route.parentId).find(
        (point) => point.key === location.key,
      );
      if (point !== undefined) {
        this.#canvas.show(point, 0);
        this.#select(point);
      }
      if (location.mode === "place" && this.canEdit) {
        this.editing = true;
        this.#place(location.key);
      } else if (point === undefined) this.locationUnavailable = true;
      return;
    }
    const target = this.route.event;
    if (target === undefined) return;
    this.eventsVisible = true;
    const record = mapEventRecord(this.campaign, target.key);
    if (record === undefined) {
      this.eventUnavailable = true;
      return;
    }
    const point = mapEventPoints(this.campaign, this.route.parentId).find(
      (point) => point.key === target.key,
    );
    if (point !== undefined) this.#canvas.show(point, 0);
    if (target.mode === "place" && this.canEdit) {
      this.editing = true;
      this.#openEvent(target.key, true);
    } else if (point === undefined) this.eventUnavailable = true;
  }
  #openEvent(key: string, choosePosition: boolean, point?: MapEventPoint): void {
    if (this.campaign === undefined || this.route === undefined || !this.canEdit || this.#locked)
      return;
    if (this.#eventDraft?.key === key && !choosePosition) return;
    const record = mapEventRecord(this.campaign, key),
      value = recordValue(record);
    const hadPin = hasEventPin(value);
    if (record === undefined || (hadPin && eventMapParent(value) !== this.route.parentId)) {
      this.eventUnavailable = true;
      return;
    }
    if (!this.#discard()) return;
    this.draft = undefined;
    this.selected = undefined;
    this.placing = null;
    this.eventUnavailable = false;
    this.eventsVisible = true;
    this.draft = {
      kind: "event",
      key,
      name: text(value["name"]) || key,
      hadPin,
      expectedRevision: record.revision,
      parentId: this.route.parentId,
      x: choosePosition
        ? null
        : hadPin && mapCoordinate(value["mapX"])
          ? value["mapX"]
          : (point?.x ?? null),
      y: choosePosition
        ? null
        : hadPin && mapCoordinate(value["mapY"])
          ? value["mapY"]
          : (point?.y ?? null),
    };
  }
  readonly #eventInput = (event: Event): void => {
    const draft = this.#eventDraft;
    if (draft === undefined || this.#locked) return;
    const input = event.target as HTMLInputElement;
    if ((input.name === "x" || input.name === "y") && input.value !== "" && input.validity.valid) {
      this.draft = { ...draft, [input.name]: Number(input.value) / 100 };
    }
    this.#setDirty(true);
  };
  readonly #saveEvent = (event: SubmitEvent): void => {
    const draft = this.#eventDraft;
    event.preventDefault();
    if (draft !== undefined && draft.x !== null && draft.y !== null && !this.#locked)
      this.#emitSave(draft);
  };
  readonly #removeEvent = (): void => {
    const draft = this.#eventDraft;
    if (draft?.hadPin && !this.#locked) this.#emitSave({ ...draft, x: null, y: null });
  };
  readonly #toggleEvents = (): void => {
    this.eventsVisible = !this.eventsVisible;
    if (
      !this.eventsVisible ||
      this.campaign === undefined ||
      this.route === undefined ||
      this.#canvas === undefined
    )
      return;
    const played = mapEventPoints(this.campaign, this.route.parentId).filter(
      (point) => point.sitting > 0,
    );
    if (played.length) this.#canvas.fitPositions(played);
    else this.#fit();
  };
  #clearSearch(): void {
    this.querySelector<CodexMapSearch>("codex-map-search")?.clear();
  }
  #select(location: MapLocation, pan = false): void {
    if (!this.#discard()) return;
    this.draft = undefined;
    this.placing = null;
    this.selected = location.key;
    this.#clearSearch();
    if (pan) this.#canvas?.panTo(location);
  }
  #editLocation(key: string): void {
    if (this.campaign === undefined || this.route === undefined || !this.canEdit || this.#locked)
      return;
    if (this.#locationDraft?.key === key) return;
    if (!this.#discard()) return;
    const record = mapLocationRecord(this.campaign, key);
    if (record === undefined) return;
    const value = recordValue(record);
    this.placing = null;
    this.#placementBase = undefined;
    this.#detailCampaign = this.campaign;
    this.#detailValue = value;
    this.selected = key;
    this.draft = {
      kind: "location",
      key,
      expectedRevision: record.revision,
      parentId: this.route.parentId,
      x: mapCoordinate(value["x"]) ? value["x"] : 0,
      y: mapCoordinate(value["y"]) ? value["y"] : 0,
    };
  }
  #editSelected(): void {
    if (this.selected !== undefined) this.#editLocation(this.selected);
  }
  #place(key: string): void {
    if (!this.canEdit || this.campaign === undefined || this.route === undefined || this.#locked)
      return;
    const record = mapLocationRecord(this.campaign, key);
    if (key && (record === undefined || mapParent(recordValue(record)) !== this.route.parentId)) {
      this.locationUnavailable = true;
      return;
    }
    if (!this.#discard()) return;
    this.locationUnavailable = false;
    this.#detailCampaign = this.campaign;
    this.#detailValue = record ? recordValue(record) : { pinType: "custom", attitudes: [] };
    this.#placementBase = record === undefined ? undefined : { key, revision: record.revision };
    this.draft = undefined;
    this.selected = key || undefined;
    this.placing = key;
  }
  #unplaced(): readonly CampaignRecord[] {
    if (this.campaign === undefined || this.route === undefined) return [];
    const parentId = this.route.parentId;
    return campaignCollection(this.campaign, "locations").records.filter((record) => {
      const value = recordValue(record);
      return (
        mapParent(value) === parentId && (!mapCoordinate(value["x"]) || !mapCoordinate(value["y"]))
      );
    });
  }
  /** Places a location ("" for a new one) at a map point, as a click in placing mode would. */
  #placeAt(key: string, x: number, y: number): void {
    this.editing = true;
    this.#place(key);
    if (this.placing === key) this.#mapClick({ x, y });
  }
  #pinEventAt(key: string, x: number, y: number): void {
    this.editing = true;
    this.#openEvent(key, true);
    if (this.#eventDraft?.key === key && this.#eventDraft.x === null) this.#mapClick({ x, y });
  }
  /** Map actions for a pin or an empty spot, added to the app's context menu. */
  readonly #onMenuRequest = (event: Event): void => {
    if (!isContextMenuRequest(event)) return;
    const detail = event.detail,
      target = event.target as Element,
      canvas = this.#canvas,
      campaign = this.campaign,
      route = this.route;
    if (canvas === undefined || campaign === undefined || route === undefined) return;
    if (this.status !== "ready" || !target.closest(".sc-map") || target.closest(".leaflet-control"))
      return;
    const editable = detail.canEdit && this.canEdit;
    const blocked = detail.writeBlocked || (this.#locked ? uiText("menu.blocked") : "") || false;
    const items: ContextMenuItem[] = detail.items;
    const locationKey = target.closest<HTMLElement>("[data-location-key]")?.dataset["locationKey"];
    const eventKey = target.closest<HTMLElement>("[data-event-key]")?.dataset["eventKey"];
    if (locationKey !== undefined) {
      const location = mapLocations(campaign, route.parentId).find(
        (item) => item.key === locationKey,
      );
      const record = mapLocationRecord(campaign, locationKey);
      if (location === undefined || record === undefined) return;
      detail.record = { page: locationPage, key: locationKey };
      items.push({
        label: uiText("menu.zoomTo"),
        icon: "search",
        run: () => {
          canvas.show(location, Math.max(canvas.zoom, 0));
          this.#select(location);
        },
      });
      if (safeMediaURL(recordValue(record)["localMap"]) !== undefined)
        items.push({
          label: uiText("map.local"),
          icon: "world-map",
          run: () => requestNavigation(mapHref(locationKey)),
        });
      if (editable)
        items.push(
          {
            label: uiText("menu.movePin"),
            icon: "move",
            disabled: blocked,
            run: () => {
              this.editing = true;
              this.#place(locationKey);
            },
          },
          {
            label: uiText("map.removePin"),
            icon: "close",
            danger: true,
            disabled: blocked,
            run: () => {
              if (!this.#discard()) return;
              this.#emitSave({
                kind: "location",
                key: locationKey,
                expectedRevision: record.revision,
                parentId: route.parentId,
                x: null,
                y: null,
              });
            },
          },
        );
      return;
    }
    if (eventKey !== undefined) {
      const record = mapEventRecord(campaign, eventKey);
      if (record === undefined) return;
      detail.record = { page: eventPage, key: eventKey };
      const value = recordValue(record);
      const ownPin = hasEventPin(value) && eventMapParent(value) === route.parentId;
      if (!editable) return;
      items.push({
        label: uiText(ownPin ? "menu.movePin" : "map.placeEvent"),
        icon: "move",
        disabled: blocked,
        run: () => {
          this.editing = true;
          this.#openEvent(eventKey, true);
        },
      });
      if (ownPin)
        items.push({
          label: uiText("map.removeEvent"),
          icon: "close",
          danger: true,
          disabled: blocked,
          run: () => {
            if (!this.#discard()) return;
            this.#emitSave({
              kind: "event",
              key: eventKey,
              expectedRevision: record.revision,
              parentId: route.parentId,
              x: null,
              y: null,
            });
          },
        });
      return;
    }
    const position = canvas.positionAt(detail.point.x, detail.point.y);
    const { x, y } = position;
    const parent =
      route.parentId === null ? undefined : mapLocationRecord(campaign, route.parentId);
    detail.title = parent
      ? text(recordValue(parent)["name"]) || route.parentId!
      : uiText("map.world");
    items.push(
      {
        label: uiText("map.zoomIn"),
        icon: "add",
        run: () => canvas.show(position, canvas.zoom + 1),
      },
      { label: uiText("map.fit"), icon: "globe", run: this.#fit },
    );
    if (!editable || !mapCoordinate(x) || !mapCoordinate(y)) return;
    const named = (records: readonly CampaignRecord[]) =>
      records
        .map((record) => ({ record, name: text(recordValue(record)["name"]) || record.key }))
        .sort((a, b) => a.name.localeCompare(b.name, this.#ui.locale, { numeric: true }));
    const unplaced = named(this.#unplaced());
    const unpinned = named(
      campaignCollection(campaign, "events").records.filter(
        (record) => !hasEventPin(recordValue(record)),
      ),
    );
    items.push(
      {
        label: uiText("menu.newLocationHere"),
        icon: "locations",
        separator: true,
        disabled: blocked,
        run: () => this.#placeAt("", x, y),
      },
      {
        label: uiText("menu.placeLocationHere"),
        icon: "target",
        disabled: blocked || (unplaced.length === 0 ? uiText("menu.nothingToPlace") : false),
        searchable: unplaced.length > 8,
        children: () =>
          unplaced.map(({ record, name }) => ({
            label: name,
            run: () => this.#placeAt(record.key, x, y),
          })),
      },
      {
        label: uiText("menu.pinEventHere"),
        icon: "sparkle",
        disabled: blocked || (unpinned.length === 0 ? uiText("menu.nothingToPlace") : false),
        searchable: unpinned.length > 8,
        children: () =>
          unpinned.map(({ record, name }) => ({
            label: name,
            run: () => this.#pinEventAt(record.key, x, y),
          })),
      },
    );
  };
  #mapClick({ x, y }: MapPosition): void {
    if (!this.canEdit || !this.editing || this.#locked || this.route === undefined) return;
    if (!mapCoordinate(x) || !mapCoordinate(y)) return;
    if (this.#eventDraft?.x === null) {
      this.draft = { ...this.#eventDraft, x, y };
      this.#setDirty(true);
      return;
    }
    if (this.placing === null) return;
    if (this.placing) {
      if (this.#placementBase?.key !== this.placing) return;
      this.draft = {
        kind: "location",
        key: this.placing,
        expectedRevision: this.#placementBase.revision,
        parentId: this.route.parentId,
        x,
        y,
      };
    } else
      this.draft = {
        kind: "location",
        key: createCampaignRecordKey("location"),
        name: "",
        expectedRevision: 0,
        parentId: this.route.parentId,
        x,
        y,
      };
    this.placing = null;
    this.#setDirty(true);
  }
  readonly #draftInput = (event: Event): void => {
    const draft = this.#locationDraft;
    if (draft === undefined || this.#locked) return;
    const input = event.target as HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement;
    if (input instanceof HTMLInputElement && input.type === "number" && !input.validity.valid) {
      this.#setDirty(true);
      return;
    }
    if (input.name === "name") this.draft = { ...draft, name: input.value };
    if (mapDetailFields().some((field) => field.key === input.name)) {
      const value =
        input instanceof HTMLSelectElement && input.multiple
          ? [...input.selectedOptions].map((option) => option.value)
          : input.value;
      this.draft = { ...draft, fields: { ...draft.fields, [input.name]: value } };
    }
    if ((input.name === "x" || input.name === "y") && input.value !== "" && input.validity.valid)
      this.draft = { ...draft, [input.name]: Number(input.value) / 100 };
    this.#setDirty(true);
  };
  readonly #saveLocation = (event: SubmitEvent): void => {
    const draft = this.#locationDraft;
    event.preventDefault();
    if (draft !== undefined && !this.#locked) this.#emitSave(draft);
  };
  readonly #removePin = (): void => {
    const draft = this.#locationDraft;
    if (
      draft !== undefined &&
      !this.#locked &&
      this.querySelector<HTMLFormElement>(".sc-panel form")?.reportValidity()
    )
      this.#emitSave({ ...draft, x: null, y: null });
  };
  #emitSave(detail: MapSaveDetail): void {
    void this.#write("map", detail);
  }
  /** A confirmed save or upload ends the open drafts and reloads the map. */
  async #write<K extends CampaignWriteKind>(kind: K, detail: CampaignWrites[K]): Promise<void> {
    const route = this.route;
    this.writing = true;
    this.error = "";
    const result = await saveCampaign(this, kind, detail);
    this.writing = false;
    if (!this.isConnected || this.route !== route) return;
    if (!result.ok) {
      this.error = result.message;
      return;
    }
    this.#clearDrafts();
    await this.updateComplete;
    if (this.isConnected && this.route === route) void this.#loadMap();
  }
  #clearDrafts(): void {
    this.draft = undefined;
    this.viewBoundsUnavailable = false;
    this.placing = null;
    this.#setDirty(false);
    this.#detailCampaign = undefined;
    this.#detailValue = {};
  }
  /** No new write starts while any write runs, this view's own included. */
  get #locked(): boolean {
    return this.busy || this.writing;
  }
  readonly #closePanel = (): void => {
    if (this.#discard()) {
      this.draft = undefined;
      this.selected = undefined;
      this.placing = null;
    }
  };
  readonly #toggleEditing = (): void => {
    if (this.#discard()) {
      this.editing = !this.editing;
      this.draft = undefined;
      this.placing = null;
    }
  };
  #discard(): boolean {
    const edits = this.registry?.edits.state();
    if (
      this.#locked ||
      edits?.saving ||
      !confirmDiscardUnsavedEdit(this.#dirty || edits?.dirty === true, (message) =>
        window.confirm(message),
      )
    )
      return false;
    this.#detailCampaign = undefined;
    this.#detailValue = {};
    this.#setDirty(false);
    this.viewBoundsUnavailable = false;
    return true;
  }
  #setDirty(dirty: boolean): void {
    this.#dirty = dirty;
    reportEditState(this, { dirty });
  }
  readonly #fit = (): void => {
    this.#canvas?.fit();
  };
  #showView(view: { readonly bounds: MapBounds }): void {
    if (this.#canvas !== undefined) this.#canvas.visibleBounds = view.bounds;
  }
  #visibleBounds(): MapBounds | undefined {
    if (this.#canvas === undefined) return undefined;
    const bounds = this.#canvas.visibleBounds;
    this.viewBoundsUnavailable = !validBounds(bounds);
    return this.viewBoundsUnavailable ? undefined : bounds;
  }
  #openView(view?: MapView): void {
    if (
      this.campaign === undefined ||
      this.route === undefined ||
      !this.canManageCampaign ||
      this.#locked
    )
      return;
    const bounds = view?.bounds ?? this.#visibleBounds();
    if (bounds === undefined || !this.#discard()) return;
    this.draft = undefined;
    this.selected = undefined;
    this.placing = null;
    this.draft = {
      kind: "view",
      action: view === undefined ? "create" : "update",
      id: view?.id ?? createCampaignRecordKey("view"),
      label: view?.label ?? "",
      icon: view?.icon ?? "",
      expectedRevision: mapViewRecord(this.campaign)?.revision ?? 0,
      parentId: this.route.parentId,
      bounds,
    };
    this.#setDirty(view === undefined);
    void this.updateComplete.then(() =>
      this.querySelector<HTMLInputElement>('.sc-panel input[name="label"]')?.focus(),
    );
  }
  readonly #viewInput = (event: Event): void => {
    const draft = this.#viewDraft;
    if (draft === undefined || this.#locked) return;
    const input = event.target as HTMLInputElement;
    if (input.name === "label" || input.name === "icon") {
      this.draft = { ...draft, [input.name]: input.value };
      this.#setDirty(true);
    }
  };
  readonly #captureView = (): void => {
    const draft = this.#viewDraft;
    if (draft === undefined || this.#locked) return;
    const bounds = this.#visibleBounds();
    if (bounds !== undefined) {
      this.draft = { ...draft, bounds };
      this.#setDirty(true);
    }
  };
  readonly #saveView = (event: SubmitEvent): void => {
    const draft = this.#viewDraft;
    event.preventDefault();
    if (draft !== undefined && !this.#locked) this.#emitSave(draft);
  };
  readonly #deleteView = (): void => {
    const draft = this.#viewDraft;
    if (
      draft === undefined ||
      this.#locked ||
      !window.confirm(this.#ui.t("map.deleteViewConfirm", { name: draft.label }))
    )
      return;
    this.#emitSave({
      kind: "view",
      action: "delete",
      id: draft.id,
      parentId: draft.parentId,
      expectedRevision: draft.expectedRevision,
    });
  };
  #navigationTools(locations: readonly MapLocation[], views: readonly MapView[]) {
    return html`<codex-map-search .locations=${locations}
          @map-location-chosen=${(event: CustomEvent<MapLocation>) => this.#select(event.detail, true)}></codex-map-search>
        <button class="ui-action" aria-pressed=${this.eventsVisible} @click=${this.#toggleEvents} ?disabled=${this.status !== "ready"}>${uiIcon("history")} ${this.#ui.t("map.eventPaths")}</button>
        <button class="ui-action" @click=${this.#fit} ?disabled=${this.status !== "ready"}>${uiIcon("globe")} ${this.#ui.t("map.fit")}</button>
        ${views.map(
          (
            view,
          ) => html`<span class="sc-view-preset"><button class="ui-action" ?disabled=${this.status !== "ready"}
          @click=${() => this.#showView(view)}>${renderStoredIcon(view.icon, { fallback: "locations" })} ${view.label}</button>
          ${
            this.editing && this.canManageCampaign
              ? html`<button class="ui-action sc-view-edit" aria-label=${this.#ui.t("map.editView", { name: view.label })}
            ?disabled=${this.#locked} @click=${() => this.#openView(view)}>${uiIcon("edit")}</button>`
              : nothing
          }</span>`,
        )}`;
  }
  #uploadControl() {
    return html`<label class="sc-upload" data-codex-ui>
        ${this.#ui.t("map.upload")} <input class="ui-control" type="file" accept="image/png,image/jpeg,image/webp,image/gif,image/svg+xml"
          aria-label=${this.#ui.t("map.upload")} ?disabled=${this.#locked || this.draft !== undefined} @change=${this.#upload} />
      </label>`;
  }
  readonly #upload = (event: Event): void => {
    const input = event.target as HTMLInputElement,
      file = input.files?.[0];
    if (
      file !== undefined &&
      this.campaign !== undefined &&
      this.route !== undefined &&
      !this.#locked
    ) {
      const detail: MapUploadDetail = {
        file,
        parentId: this.route.parentId,
        expectedRevision:
          this.route.parentId === null
            ? 0
            : (mapLocationRecord(this.campaign, this.route.parentId)?.revision ?? 0),
      };
      void this.#write("map-upload", detail);
    }
    input.value = "";
  };
}
function percent(value: number | null, digits = 6): string {
  return String(Number(((value ?? 0) * 100).toFixed(digits)));
}
/** A draft's position, once one is chosen. */
function positioned(
  draft: { readonly x: number | null; readonly y: number | null } | undefined,
): MapPosition | undefined {
  return draft === undefined || draft.x === null || draft.y === null
    ? undefined
    : { x: draft.x, y: draft.y };
}
if (!customElements.get("codex-map")) customElements.define("codex-map", CodexMap);
