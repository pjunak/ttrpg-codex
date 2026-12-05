import { LitElement, html, nothing } from "lit";
import type { CampaignDataset } from "../core/campaign-data.js";
import {
  allMapMarkerIds,
  allUiArtSlots,
  allUiIconNames,
  CUSTOM_ICON_PACK_CONTRACT,
  CustomIconPackError,
  encodeRasterFile,
  isBuiltInIconStyleID,
  isValidCustomPackID,
  matchUploadFilename,
  MAX_CUSTOM_ICON_PACKS,
  parseCustomIconPack,
  parseSvgToVectorIcon,
  slugifyPackID,
  starterIconPackTemplate,
  SvgImportError,
  uiIcon,
  type ArtDefinition,
  type BuiltInIconStyleID,
  type CustomIconPack,
  type IconDefinition,
  type SpriteSheetDefinition,
  type UiArtSlot,
  type UiIconName,
} from "../ui/icons/index.js";
import { campaignIconPacks, campaignIconPacksRecord } from "./campaign-icon-packs.js";
import { saveCampaign } from "./campaign-writes.js";
import { saveFailure } from "./save-failure.js";
import { UiLocalizationController } from "./ui-localization.js";
import { confirmDiscardUnsavedEdit, reportEditState } from "./unsaved-edit.js";

interface PackDraft {
  readonly originalId: string | null;
  readonly id: string;
  readonly idTouched: boolean;
  readonly name: string;
  readonly description: string;
  readonly extends: BuiltInIconStyleID;
  readonly sheets: Readonly<Record<string, SpriteSheetDefinition>>;
  readonly icons: Readonly<Partial<Record<UiIconName, IconDefinition>>>;
  readonly art: Readonly<Partial<Record<UiArtSlot, ArtDefinition>>>;
  readonly markers: Readonly<Partial<Record<string, ArtDefinition>>>;
}

const PREVIEW_ICONS: readonly UiIconName[] = Object.freeze([
  "overview",
  "party",
  "world-map",
  "artifacts",
  "history",
  "mysteries",
]);

/**
 * DM manager for custom icon & sprite packs under Settings → Appearance.
 * Supports JSON pack import/export, batch SVG/PNG/WebP uploads, and interactive
 * sprite-sheet grid mapping, saved optimistically to `settings/iconPacks`.
 */
export class CodexIconPackSettings extends LitElement {
  static override properties = {
    campaign: { attribute: false },
    busy: { type: Boolean },
    draft: { state: true },
    saving: { state: true },
    error: { state: true },
    notice: { state: true },
    targetSlot: { state: true },
    activeSheetId: { state: true },
    sheetCols: { state: true },
    sheetRows: { state: true },
    sheetPixelated: { state: true },
  };
  declare campaign: CampaignDataset | undefined;
  declare busy: boolean;
  declare private draft: PackDraft | undefined;
  declare private saving: boolean;
  declare private error: string;
  declare private notice: string;
  /** Target slot for single-file upload or sprite-sheet click assignment ("icon:<name>" | "art:<slot>" | "marker:<id>"). */
  declare private targetSlot: string;
  declare private activeSheetId: string;
  declare private sheetCols: number;
  declare private sheetRows: number;
  declare private sheetPixelated: boolean;
  readonly #ui = new UiLocalizationController(this);

  constructor() {
    super();
    this.busy = false;
    this.saving = false;
    this.error = "";
    this.notice = "";
    this.targetSlot = "icon:overview";
    this.activeSheetId = "";
    this.sheetCols = 4;
    this.sheetRows = 4;
    this.sheetPixelated = false;
  }

  get #locked(): boolean {
    return this.busy || this.saving;
  }

  protected override createRenderRoot() {
    return this;
  }

  protected override render() {
    if (this.campaign === undefined) return nothing;
    const packs = campaignIconPacks(this.campaign);
    return html`
      <section class="settings-icon-packs" aria-labelledby="icon-packs-title">
        <h3 id="icon-packs-title">${uiIcon("addons")} ${this.#ui.t("iconPacks.title")}</h3>
        <p class="settings-hint">${this.#ui.t("iconPacks.intro")}</p>
        <div class="settings-edit-actions">
          <label class="ui-action icon-pack-upload-btn" ?aria-disabled=${this.#locked}>
            ${uiIcon("add")} ${this.#ui.t("iconPacks.importJson")}
            <input type="file" accept=".json,application/json" ?disabled=${this.#locked} @change=${this.#importJson} />
          </label>
          <button type="button" class="ui-action" ?disabled=${this.#locked || packs.length >= MAX_CUSTOM_ICON_PACKS} @click=${this.#startCreate}>
            ${uiIcon("edit")} ${this.#ui.t("iconPacks.create")}
          </button>
          <button type="button" class="ui-action" data-ui-variant="quiet" @click=${this.#downloadTemplate}>
            ${uiIcon("download")} ${this.#ui.t("iconPacks.template")}
          </button>
        </div>
        ${this.notice ? html`<p class="settings-hint" role="status">${this.notice}</p>` : nothing}
        ${saveFailure(this.error)}
        ${this.draft ? this.#editor(this.draft) : nothing}
        ${
          packs.length === 0
            ? html`<p class="settings-hint">${this.#ui.t("iconPacks.empty")}</p>`
            : html`<div class="settings-icon-pack-list">${packs.map((pack) => this.#row(pack))}</div>`
        }
      </section>
    `;
  }

  #row(pack: CustomIconPack) {
    const iconCount = Object.keys(pack.icons).length;
    const artCount = Object.keys(pack.art).length;
    const markerCount = Object.keys(pack.markers ?? {}).length;
    const sheetCount = Object.keys(pack.sheets).length;
    return html`
      <article class="settings-icon-pack-row" data-pack-id=${pack.id}>
        <span class="settings-icon-style-sample" aria-hidden="true">
          ${PREVIEW_ICONS.map((name) => uiIcon(name, { style: pack.id }))}
        </span>
        <div class="settings-icon-pack-meta">
          <strong>${pack.name}</strong>
          ${pack.description ? html`<small>${pack.description}</small>` : nothing}
          <small>${this.#ui.t("iconPacks.summary", { base: pack.extends, icons: iconCount, art: artCount, markers: markerCount, sheets: sheetCount })}</small>
        </div>
        <div class="settings-icon-pack-actions">
          <button type="button" class="ui-action" ?disabled=${this.#locked} @click=${() => this.#startEdit(pack)}>
            ${uiIcon("edit")} ${this.#ui.t("iconPacks.edit")}
          </button>
          <button type="button" class="ui-action" data-ui-variant="quiet" @click=${() => this.#exportPack(pack)}>
            ${uiIcon("download")} ${this.#ui.t("iconPacks.export")}
          </button>
          <button type="button" class="ui-action" data-ui-variant="danger" ?disabled=${this.#locked} @click=${() => void this.#deletePack(pack)}>
            ${uiIcon("delete")} ${this.#ui.t("iconPacks.delete")}
          </button>
        </div>
      </article>
    `;
  }

  #editor(draft: PackDraft) {
    const sheets = Object.values(draft.sheets);
    const activeSheet =
      draft.sheets[this.activeSheetId] ?? (sheets.length > 0 ? sheets[0] : undefined);
    const overriddenIcons = Object.keys(draft.icons) as UiIconName[];
    const overriddenArt = Object.keys(draft.art) as UiArtSlot[];
    const overriddenMarkers = Object.keys(draft.markers);
    return html`
      <form class="settings-icon-pack-editor" @submit=${this.#saveDraft}>
        <h4>${this.#ui.t(draft.originalId === null ? "iconPacks.newTitle" : "iconPacks.editTitle")}</h4>
        <div class="settings-edit-grid">
          <label>
            <span>${this.#ui.t("iconPacks.name")}</span>
            <input name="packName" required maxlength="80" .value=${draft.name} ?disabled=${this.#locked}
              @input=${(event: Event) => {
                const name = (event.target as HTMLInputElement).value;
                this.#updateDraft({
                  name,
                  ...(draft.originalId === null && !draft.idTouched
                    ? { id: slugifyPackID(name) }
                    : {}),
                });
              }} />
          </label>
          <label>
            <span>${this.#ui.t("iconPacks.id")}</span>
            <input name="packId" required maxlength="48" pattern="[a-z0-9][a-z0-9-]*" .value=${draft.id}
              ?disabled=${this.#locked || draft.originalId !== null}
              @input=${(event: Event) =>
                this.#updateDraft({
                  id: (event.target as HTMLInputElement).value.toLowerCase(),
                  idTouched: true,
                })} />
          </label>
          <label>
            <span>${this.#ui.t("iconPacks.description")}</span>
            <input name="packDescription" maxlength="240" .value=${draft.description} ?disabled=${this.#locked}
              @input=${(event: Event) =>
                this.#updateDraft({ description: (event.target as HTMLInputElement).value })} />
          </label>
          <label>
            <span>${this.#ui.t("iconPacks.base")}</span>
            <select name="packBase" .value=${draft.extends} ?disabled=${this.#locked}
              @change=${(event: Event) => {
                const val = (event.target as HTMLSelectElement).value;
                if (isBuiltInIconStyleID(val)) this.#updateDraft({ extends: val });
              }}>
              <option value="medieval">${this.#ui.t("settings.iconStyleMedieval")}</option>
              <option value="modern">${this.#ui.t("settings.iconStyleModern")}</option>
              <option value="scifi">${this.#ui.t("settings.iconStyleScifi")}</option>
            </select>
          </label>
        </div>

        <fieldset class="icon-pack-section">
          <legend>${this.#ui.t("iconPacks.uploadAssets")}</legend>
          <p class="settings-hint">${this.#ui.t("iconPacks.uploadHint")}</p>
          <div class="settings-edit-grid">
            <label>
              <span>${this.#ui.t("iconPacks.batchFiles")}</span>
              <input type="file" multiple accept=".svg,image/svg+xml,image/png,image/webp,image/jpeg"
                ?disabled=${this.#locked} @change=${this.#uploadBatchFiles} />
            </label>
            <label>
              <span>${this.#ui.t("iconPacks.targetSlot")}</span>
              <select .value=${this.targetSlot} ?disabled=${this.#locked}
                @change=${(event: Event) => {
                  this.targetSlot = (event.target as HTMLSelectElement).value;
                }}>
                <optgroup label=${this.#ui.t("iconPacks.iconGroup")}>
                  ${allUiIconNames.map((name) => html`<option value=${`icon:${name}`}>${name}</option>`)}
                </optgroup>
                <optgroup label=${this.#ui.t("iconPacks.artGroup")}>
                  ${allUiArtSlots.map((slot) => html`<option value=${`art:${slot}`}>${slot}</option>`)}
                </optgroup>
                <optgroup label=${this.#ui.t("iconPacks.markerGroup")}>
                  ${allMapMarkerIds.map((id) => html`<option value=${`marker:${id}`}>${id.replaceAll("_", " ")}</option>`)}
                </optgroup>
              </select>
            </label>
            <label>
              <span>${this.#ui.t("iconPacks.singleFile")}</span>
              <input type="file" accept=".svg,image/svg+xml,image/png,image/webp,image/jpeg"
                ?disabled=${this.#locked} @change=${this.#uploadSingleSlotFile} />
            </label>
          </div>
        </fieldset>

        <fieldset class="icon-pack-section">
          <legend>${this.#ui.t("iconPacks.spriteSheet")}</legend>
          <p class="settings-hint">${this.#ui.t("iconPacks.spriteHint")}</p>
          <div class="settings-edit-grid">
            <label>
              <span>${this.#ui.t("iconPacks.sheetColumns")}</span>
              <input type="number" min="1" max="32" .value=${String(this.sheetCols)} ?disabled=${this.#locked}
                @input=${(event: Event) => {
                  const val = Math.max(
                    1,
                    Math.min(32, Number((event.target as HTMLInputElement).value) || 1),
                  );
                  this.sheetCols = val;
                  if (activeSheet)
                    this.#resizeSheet(activeSheet.id, val, activeSheet.rows, activeSheet.pixelated);
                }} />
            </label>
            <label>
              <span>${this.#ui.t("iconPacks.sheetRows")}</span>
              <input type="number" min="1" max="32" .value=${String(this.sheetRows)} ?disabled=${this.#locked}
                @input=${(event: Event) => {
                  const val = Math.max(
                    1,
                    Math.min(32, Number((event.target as HTMLInputElement).value) || 1),
                  );
                  this.sheetRows = val;
                  if (activeSheet)
                    this.#resizeSheet(
                      activeSheet.id,
                      activeSheet.columns,
                      val,
                      activeSheet.pixelated,
                    );
                }} />
            </label>
            <label class="icon-pack-checkbox">
              <input type="checkbox" .checked=${this.sheetPixelated} ?disabled=${this.#locked}
                @change=${(event: Event) => {
                  this.sheetPixelated = (event.target as HTMLInputElement).checked;
                  if (activeSheet)
                    this.#resizeSheet(
                      activeSheet.id,
                      activeSheet.columns,
                      activeSheet.rows,
                      this.sheetPixelated,
                    );
                }} />
              <span>${this.#ui.t("iconPacks.pixelated")}</span>
            </label>
            <label>
              <span>${this.#ui.t("iconPacks.uploadSheet")}</span>
              <input type="file" accept="image/png,image/webp,image/jpeg" ?disabled=${this.#locked}
                @change=${this.#uploadSpriteSheet} />
            </label>
          </div>
          ${activeSheet ? this.#spritePicker(activeSheet) : nothing}
        </fieldset>

        ${
          overriddenIcons.length > 0 || overriddenArt.length > 0 || overriddenMarkers.length > 0
            ? html`<div class="icon-pack-overrides">
                <strong>${this.#ui.t("iconPacks.overrides")}</strong>
                <div class="icon-pack-override-chips">
                  ${overriddenIcons.map(
                    (name) => html`<span class="icon-pack-chip">
                      <span>${name}</span>
                      <button type="button" aria-label=${this.#ui.t("iconPacks.removeOverride", { name })}
                        @click=${() => this.#removeIconOverride(name)}>${uiIcon("close", { className: "ui-icon-sm" })}</button>
                    </span>`,
                  )}
                  ${overriddenArt.map(
                    (slot) => html`<span class="icon-pack-chip">
                      <span>${slot}</span>
                      <button type="button" aria-label=${this.#ui.t("iconPacks.removeOverride", { name: slot })}
                        @click=${() => this.#removeArtOverride(slot)}>${uiIcon("close", { className: "ui-icon-sm" })}</button>
                    </span>`,
                  )}
                  ${overriddenMarkers.map(
                    (id) => html`<span class="icon-pack-chip">
                      <span>${id.replaceAll("_", " ")}</span>
                      <button type="button" aria-label=${this.#ui.t("iconPacks.removeOverride", { name: id })}
                        @click=${() => this.#removeMarkerOverride(id)}>${uiIcon("close", { className: "ui-icon-sm" })}</button>
                    </span>`,
                  )}
                </div>
              </div>`
            : nothing
        }

        <div class="settings-edit-actions">
          <button type="submit" data-ui-variant="primary" ?disabled=${this.#locked}>
            ${this.#ui.t(this.saving ? "settings.saving" : "dashboard.save")}
          </button>
          <button type="button" ?disabled=${this.#locked} @click=${this.#cancelDraft}>
            ${this.#ui.t("dashboard.cancel")}
          </button>
        </div>
      </form>
    `;
  }

  #spritePicker(sheet: SpriteSheetDefinition) {
    const cells: { col: number; row: number }[] = [];
    for (let row = 0; row < sheet.rows; row++) {
      for (let col = 0; col < sheet.columns; col++) {
        cells.push({ col, row });
      }
    }
    const targetLabel = this.targetSlot.replace(/^(?:icon|art|marker):/u, "");
    return html`
      <div class="icon-pack-sheet-wrap">
        <p class="settings-hint">${this.#ui.t("iconPacks.clickCell", { slot: targetLabel })}</p>
        <div
          class="icon-pack-sheet-grid"
          style=${`--sheet-cols: ${sheet.columns}; --sheet-rows: ${sheet.rows}`}
        >
          ${cells.map(({ col, row }) => {
            const x = sheet.columns <= 1 ? 0 : (col / (sheet.columns - 1)) * 100;
            const y = sheet.rows <= 1 ? 0 : (row / (sheet.rows - 1)) * 100;
            return html`<button
              type="button"
              class=${`icon-pack-sheet-cell${sheet.pixelated ? " is-pixelated" : ""}`}
              title=${`${col + 1}, ${row + 1}`}
              aria-label=${this.#ui.t("iconPacks.assignCell", { col: col + 1, row: row + 1, slot: targetLabel })}
              style=${`--ui-sprite-src: url("${sheet.src}"); --ui-sprite-size: ${sheet.columns * 100}% ${sheet.rows * 100}%; --ui-sprite-pos: ${x}% ${y}%`}
              @click=${() => this.#assignSpriteCell(sheet.id, col, row)}
            ></button>`;
          })}
        </div>
      </div>
    `;
  }

  #startCreate = (): void => {
    this.error = "";
    this.notice = "";
    this.activeSheetId = "";
    this.sheetCols = 4;
    this.sheetRows = 4;
    this.sheetPixelated = false;
    this.draft = {
      originalId: null,
      id: "",
      idTouched: false,
      name: "",
      description: "",
      extends: "medieval",
      sheets: Object.freeze({}),
      icons: Object.freeze({}),
      art: Object.freeze({}),
      markers: Object.freeze({}),
    };
    reportEditState(this, { dirty: true });
  };

  #startEdit(pack: CustomIconPack): void {
    this.error = "";
    this.notice = "";
    const firstSheet = Object.values(pack.sheets)[0];
    this.activeSheetId = firstSheet?.id ?? "";
    this.sheetCols = firstSheet?.columns ?? 4;
    this.sheetRows = firstSheet?.rows ?? 4;
    this.sheetPixelated = firstSheet?.pixelated ?? false;
    this.draft = {
      originalId: pack.id,
      id: pack.id,
      idTouched: true,
      name: pack.name,
      description: pack.description,
      extends: pack.extends,
      sheets: { ...pack.sheets },
      icons: { ...pack.icons },
      art: { ...pack.art },
      markers: { ...pack.markers },
    };
    reportEditState(this, { dirty: true });
  }

  #updateDraft(patch: Partial<PackDraft>): void {
    if (!this.draft) return;
    this.draft = { ...this.draft, ...patch };
    this.error = "";
    reportEditState(this, { dirty: true });
  }

  #cancelDraft = (): void => {
    if (confirmDiscardUnsavedEdit(this.draft !== undefined, (msg) => window.confirm(msg))) {
      this.draft = undefined;
      this.error = "";
      reportEditState(this, { dirty: false });
    }
  };

  #removeIconOverride(name: UiIconName): void {
    if (!this.draft) return;
    const next = { ...this.draft.icons };
    delete next[name];
    this.#updateDraft({ icons: next });
  }

  #removeArtOverride(slot: UiArtSlot): void {
    if (!this.draft) return;
    const next = { ...this.draft.art };
    delete next[slot];
    this.#updateDraft({ art: next });
  }

  #removeMarkerOverride(id: string): void {
    if (!this.draft) return;
    const next = { ...this.draft.markers };
    delete next[id];
    this.#updateDraft({ markers: next });
  }

  #resizeSheet(sheetId: string, columns: number, rows: number, pixelated?: boolean): void {
    if (!this.draft) return;
    const existing = this.draft.sheets[sheetId];
    if (!existing) return;
    const updated: SpriteSheetDefinition = Object.freeze({
      ...existing,
      columns,
      rows,
      ...(pixelated ? { pixelated: true } : {}),
    });
    // Drop out-of-bounds sprite bindings when shrinking grid dimensions.
    const nextIcons: Partial<Record<UiIconName, IconDefinition>> = {};
    for (const [k, v] of Object.entries(this.draft.icons)) {
      if (v && v.kind === "sprite" && v.sheet === sheetId && (v.col >= columns || v.row >= rows)) {
        continue;
      }
      nextIcons[k as UiIconName] = v;
    }
    const nextArt: Partial<Record<UiArtSlot, ArtDefinition>> = {};
    for (const [k, v] of Object.entries(this.draft.art)) {
      if (
        v &&
        typeof v !== "string" &&
        v.kind === "sprite" &&
        v.sheet === sheetId &&
        (v.col >= columns || v.row >= rows)
      ) {
        continue;
      }
      nextArt[k as UiArtSlot] = v;
    }
    const nextMarkers: Partial<Record<string, ArtDefinition>> = {};
    for (const [k, v] of Object.entries(this.draft.markers)) {
      if (
        v &&
        typeof v !== "string" &&
        v.kind === "sprite" &&
        v.sheet === sheetId &&
        (v.col >= columns || v.row >= rows)
      ) {
        continue;
      }
      nextMarkers[k] = v;
    }
    this.#updateDraft({
      sheets: { ...this.draft.sheets, [sheetId]: updated },
      icons: nextIcons,
      art: nextArt,
      markers: nextMarkers,
    });
  }

  #assignSpriteCell(sheetId: string, col: number, row: number): void {
    if (!this.draft) return;
    const ref = Object.freeze({ kind: "sprite" as const, sheet: sheetId, col, row });
    if (this.targetSlot.startsWith("icon:")) {
      const name = this.targetSlot.slice(5) as UiIconName;
      this.#updateDraft({ icons: { ...this.draft.icons, [name]: ref } });
      this.notice = this.#ui.t("iconPacks.assigned", { slot: name });
    } else if (this.targetSlot.startsWith("art:")) {
      const slot = this.targetSlot.slice(4) as UiArtSlot;
      this.#updateDraft({ art: { ...this.draft.art, [slot]: ref } });
      this.notice = this.#ui.t("iconPacks.assigned", { slot });
    } else if (this.targetSlot.startsWith("marker:")) {
      const id = this.targetSlot.slice(7);
      this.#updateDraft({ markers: { ...this.draft.markers, [id]: ref } });
      this.notice = this.#ui.t("iconPacks.assigned", { slot: id });
    }
  }

  readonly #uploadSpriteSheet = async (event: Event): Promise<void> => {
    const input = event.currentTarget as HTMLInputElement;
    const file = input.files?.[0];
    input.value = "";
    if (!file || !this.draft || this.#locked) return;
    this.error = "";
    try {
      const src = await encodeRasterFile(file, 1024, 510 * 1024);
      const sheetId = "sheet1";
      const sheet: SpriteSheetDefinition = Object.freeze({
        id: sheetId,
        src,
        columns: this.sheetCols,
        rows: this.sheetRows,
        ...(this.sheetPixelated ? { pixelated: true } : {}),
      });
      this.activeSheetId = sheetId;
      this.#updateDraft({ sheets: { ...this.draft.sheets, [sheetId]: sheet } });
      this.notice = this.#ui.t("iconPacks.sheetLoaded", { name: file.name });
    } catch (cause: unknown) {
      this.error = cause instanceof Error ? cause.message : this.#ui.t("iconPacks.invalidFile");
    }
  };

  readonly #uploadBatchFiles = async (event: Event): Promise<void> => {
    const input = event.currentTarget as HTMLInputElement;
    const files = input.files ? [...input.files] : [];
    input.value = "";
    if (files.length === 0 || !this.draft || this.#locked) return;
    this.error = "";
    const nextIcons: Partial<Record<UiIconName, IconDefinition>> = { ...this.draft.icons };
    const nextArt: Partial<Record<UiArtSlot, ArtDefinition>> = { ...this.draft.art };
    const nextMarkers: Partial<Record<string, ArtDefinition>> = { ...this.draft.markers };
    let mapped = 0;
    const skipped: string[] = [];
    try {
      for (const file of files) {
        const match = matchUploadFilename(file.name);
        if (!match) {
          skipped.push(file.name);
          continue;
        }
        if (match.kind === "icon") {
          nextIcons[match.name] = await this.#readIconFile(file);
        } else if (match.kind === "art") {
          nextArt[match.slot] = await this.#readArtOrMarkerFile(file, 256, 256 * 1024);
        } else {
          nextMarkers[match.id] = await this.#readArtOrMarkerFile(file, 128, 128 * 1024);
        }
        mapped++;
      }
      if (mapped > 0) this.#updateDraft({ icons: nextIcons, art: nextArt, markers: nextMarkers });
      this.notice =
        skipped.length === 0
          ? this.#ui.t("iconPacks.batchMapped", { count: mapped })
          : this.#ui.t("iconPacks.batchPartial", {
              count: mapped,
              skipped: skipped.slice(0, 4).join(", "),
            });
    } catch (cause: unknown) {
      this.error = cause instanceof Error ? cause.message : this.#ui.t("iconPacks.invalidFile");
    }
  };

  readonly #uploadSingleSlotFile = async (event: Event): Promise<void> => {
    const input = event.currentTarget as HTMLInputElement;
    const file = input.files?.[0];
    input.value = "";
    if (!file || !this.draft || this.#locked) return;
    this.error = "";
    try {
      if (this.targetSlot.startsWith("icon:")) {
        const name = this.targetSlot.slice(5) as UiIconName;
        const iconDef = await this.#readIconFile(file);
        this.#updateDraft({ icons: { ...this.draft.icons, [name]: iconDef } });
        this.notice = this.#ui.t("iconPacks.assigned", { slot: name });
      } else if (this.targetSlot.startsWith("art:")) {
        const slot = this.targetSlot.slice(4) as UiArtSlot;
        const artDef = await this.#readArtOrMarkerFile(file, 256, 256 * 1024);
        this.#updateDraft({ art: { ...this.draft.art, [slot]: artDef } });
        this.notice = this.#ui.t("iconPacks.assigned", { slot });
      } else if (this.targetSlot.startsWith("marker:")) {
        const id = this.targetSlot.slice(7);
        const markerDef = await this.#readArtOrMarkerFile(file, 128, 128 * 1024);
        this.#updateDraft({ markers: { ...this.draft.markers, [id]: markerDef } });
        this.notice = this.#ui.t("iconPacks.assigned", { slot: id });
      }
    } catch (cause: unknown) {
      this.error = cause instanceof Error ? cause.message : this.#ui.t("iconPacks.invalidFile");
    }
  };

  async #readArtOrMarkerFile(
    file: File,
    maxDimension: number,
    maxChars: number,
  ): Promise<ArtDefinition> {
    if (file.type === "image/svg+xml" || file.name.toLowerCase().endsWith(".svg")) {
      return parseSvgToVectorIcon(await file.text());
    }
    return encodeRasterFile(file, maxDimension, maxChars);
  }

  async #readIconFile(file: File): Promise<IconDefinition> {
    if (file.type === "image/svg+xml" || file.name.toLowerCase().endsWith(".svg")) {
      return parseSvgToVectorIcon(await file.text());
    }
    const src = await encodeRasterFile(file, 128, 128 * 1024);
    return Object.freeze({
      kind: "image",
      src,
      ...(this.sheetPixelated ? { pixelated: true } : {}),
    });
  }

  readonly #importJson = async (event: Event): Promise<void> => {
    const input = event.currentTarget as HTMLInputElement;
    const file = input.files?.[0];
    input.value = "";
    if (!file || this.campaign === undefined || this.#locked) return;
    this.error = "";
    this.notice = "";
    try {
      const parsedJson: unknown = JSON.parse(await file.text());
      const pack = parseCustomIconPack(parsedJson);
      await this.#commitPack(pack, pack.id);
    } catch (cause: unknown) {
      this.error =
        cause instanceof CustomIconPackError || cause instanceof SvgImportError
          ? cause.message
          : this.#ui.t("iconPacks.invalidJson");
    }
  };

  readonly #saveDraft = async (event: SubmitEvent): Promise<void> => {
    event.preventDefault();
    if (!this.draft || this.campaign === undefined || this.#locked) return;
    this.error = "";
    this.notice = "";
    if (!isValidCustomPackID(this.draft.id)) {
      this.error = this.#ui.t("iconPacks.invalidId");
      return;
    }
    try {
      const candidate = parseCustomIconPack({
        contractVersion: CUSTOM_ICON_PACK_CONTRACT,
        id: this.draft.id,
        name: this.draft.name,
        description: this.draft.description,
        extends: this.draft.extends,
        sheets: this.draft.sheets,
        icons: this.draft.icons,
        art: this.draft.art,
        ...(Object.keys(this.draft.markers).length > 0 ? { markers: this.draft.markers } : {}),
      });
      const ok = await this.#commitPack(candidate, this.draft.originalId ?? candidate.id);
      if (ok && this.isConnected) {
        this.draft = undefined;
        reportEditState(this, { dirty: false });
      }
    } catch (cause: unknown) {
      this.error = cause instanceof Error ? cause.message : this.#ui.t("iconPacks.invalidJson");
    }
  };

  async #commitPack(pack: CustomIconPack, replaceId: string): Promise<boolean> {
    const campaign = this.campaign;
    if (campaign === undefined) return false;
    const current = campaignIconPacks(campaign);
    const next = current.some((item) => item.id === replaceId)
      ? current.map((item) => (item.id === replaceId ? pack : item))
      : [...current, pack];
    return this.#savePackList(next, this.#ui.t("iconPacks.saved", { name: pack.name }));
  }

  async #deletePack(pack: CustomIconPack): Promise<void> {
    const campaign = this.campaign;
    if (campaign === undefined || this.#locked) return;
    if (!window.confirm(this.#ui.t("iconPacks.deleteConfirm", { name: pack.name }))) return;
    const next = campaignIconPacks(campaign).filter((item) => item.id !== pack.id);
    const ok = await this.#savePackList(next, this.#ui.t("iconPacks.deleted", { name: pack.name }));
    if (ok && this.draft?.originalId === pack.id) {
      this.draft = undefined;
      reportEditState(this, { dirty: false });
    }
  }

  async #savePackList(packs: readonly CustomIconPack[], successMessage: string): Promise<boolean> {
    const campaign = this.campaign;
    if (campaign === undefined) return false;
    this.saving = true;
    this.error = "";
    this.notice = "";
    const result = await saveCampaign(this, "icon-packs", {
      expectedRevision: campaignIconPacksRecord(campaign)?.revision ?? 0,
      packs,
    });
    this.saving = false;
    if (!this.isConnected) return false;
    if (result.ok) {
      this.notice = successMessage;
      return true;
    }
    this.error = result.message;
    return false;
  }

  #exportPack(pack: CustomIconPack): void {
    this.#downloadJson(pack, `${pack.id}.codex-icons.json`);
  }

  readonly #downloadTemplate = (): void => {
    this.#downloadJson(starterIconPackTemplate(), "codex-icon-pack-template.json");
  };

  #downloadJson(payload: unknown, filename: string): void {
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = filename;
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
}

if (!customElements.get("codex-icon-pack-settings")) {
  customElements.define("codex-icon-pack-settings", CodexIconPackSettings);
}
