import { LitElement, html, nothing } from "lit";
import type { CampaignCollectionName, CampaignRecord } from "../core/campaign-data.js";
import { openContextMenu, type ContextMenuItem } from "../ui/context-menu.js";
import { uiIcon } from "../ui/icons/index.js";
import { recordValue } from "./campaign-projection.js";
import { collectionManagesVisibility } from "./campaign-record-editor.js";
import { saveCampaign } from "./campaign-writes.js";
import { UiLocalizationController, uiText } from "./ui-localization.js";

const isHidden = (record: CampaignRecord): boolean => recordValue(record)["visibility"] === "dm";

/** The action that reveals or hides a whole record; undefined where records have no visibility. */
export function audienceMenuItem(
  collection: CampaignCollectionName,
  record: CampaignRecord,
  change: (visibility: "public" | "dm", done: string) => void,
): ContextMenuItem | undefined {
  if (!collectionManagesVisibility(collection)) return undefined;
  if (isHidden(record))
    return {
      label: uiText("audience.reveal"),
      detail: uiText("audience.revealDetail"),
      icon: "eye",
      run: () => change("public", uiText("audience.revealed")),
    };
  const party = collection === "characters" && recordValue(record)["faction"] === "party";
  return {
    label: uiText("audience.hide"),
    ...(party ? {} : { detail: uiText("audience.hideDetail") }),
    icon: "eye-off",
    disabled: party ? uiText("audience.party") : false,
    run: () => change("dm", uiText("audience.hidden")),
  };
}

/** Says who sees the record on screen; its menu reveals or hides the record. */
export class CodexRecordAudience extends LitElement {
  static override properties = {
    record: { attribute: false },
    collection: { attribute: false },
    disabled: { type: Boolean },
    pending: { state: true },
    message: { state: true },
  };
  declare record: CampaignRecord;
  declare collection: CampaignCollectionName;
  declare disabled: boolean;
  declare private pending: boolean;
  declare private message: string;
  #failed = false;

  constructor() {
    super();
    new UiLocalizationController(this);
    this.disabled = false;
    this.pending = false;
    this.message = "";
  }
  protected override createRenderRoot() {
    return this;
  }
  protected override willUpdate(changed: Map<PropertyKey, unknown>): void {
    const previous = changed.get("record") as CampaignRecord | undefined;
    if (previous && previous.key !== this.record.key) this.message = "";
  }
  protected override render() {
    if (!this.record || !collectionManagesVisibility(this.collection)) return nothing;
    const hidden = isHidden(this.record);
    return html`<button type="button" class="ui-action record-toolbar-button record-audience"
        data-audience=${hidden ? "dm" : "public"} aria-haspopup="menu"
        title=${uiText(hidden ? "audience.onlyDM" : "audience.everyone")}
        ?disabled=${this.disabled || this.pending} @click=${this.#open}>${uiIcon(hidden ? "eye-off" : "eye")}<span
          class="record-toolbar-label">${uiText(hidden ? "audience.stateHidden" : "audience.stateVisible")}</span></button>
      ${
        this.message
          ? html`<p class="record-audience-note" role=${this.#failed ? "alert" : "status"}><span>${this.message}</span>
        <button type="button" class="ui-action" data-ui-variant="quiet" @click=${this.#close}>${uiText("Close")}</button></p>`
          : nothing
      }`;
  }
  readonly #close = (): void => {
    this.message = "";
  };
  readonly #open = (event: Event): void => {
    const button = event.currentTarget as HTMLElement,
      box = button.getBoundingClientRect(),
      base = this.record;
    const item = audienceMenuItem(
      this.collection,
      base,
      (visibility, done) => void this.#save(base, visibility, done),
    );
    if (item)
      openContextMenu(button.ownerDocument, { x: box.left, y: box.bottom + 4 }, [item], {
        title: uiText(isHidden(base) ? "audience.onlyDM" : "audience.everyone"),
        returnFocus: button,
      });
  };
  async #save(base: CampaignRecord, visibility: "public" | "dm", done: string): Promise<void> {
    if (this.pending || this.disabled) return;
    this.pending = true;
    this.message = "";
    const result = await saveCampaign(this, "record-patch", {
      collection: this.collection,
      base,
      fields: {},
      visibility,
    });
    this.pending = false;
    this.#failed = !result.ok;
    this.message = result.ok ? done : result.message;
  }
}
if (!customElements.get("codex-record-audience"))
  customElements.define("codex-record-audience", CodexRecordAudience);
