import { LitElement, html, nothing } from "lit";
import { campaignCollection, type CampaignDataset } from "../core/campaign-data.js";
import {
  CampaignHistoryClient,
  type DeletedEntry,
  type EntryVersion,
  type HistoryRole,
} from "../core/campaign-history.js";
import type { CampaignRestore } from "../core/campaign-mutations.js";
import { containDialogTab } from "../ui/focus.js";
import { uiIcon } from "../ui/icons/index.js";
import { fieldLabel } from "./campaign-activity.js";
import type { EntryIdentity } from "./campaign-notebook.js";
import { saveCampaign } from "./campaign-writes.js";
import { versionChanges } from "./entry-versions.js";
import { recordChoiceLabel } from "./record-name.js";
import { campaignPages, recordHref } from "./routes.js";
import { requestNavigation } from "./address.js";
import { uiRequestError } from "./ui-errors.js";
import { currentUiLocale, uiText, UiLocalizationController } from "./ui-localization.js";

/** Asks the app for one entry's history, or for the deleted entries. */
export const historyRequestEvent = "campaign-history";
export function requestHistory(source: EventTarget, entry?: EntryIdentity): void {
  source.dispatchEvent(
    new CustomEvent<EntryIdentity | undefined>(historyRequestEvent, {
      detail: entry,
      bubbles: true,
      composed: true,
    }),
  );
}

type Shown =
  | {
      readonly kind: "entry";
      readonly entry: EntryIdentity;
      readonly versions: readonly EntryVersion[];
    }
  | { readonly kind: "deleted"; readonly entries: readonly DeletedEntry[] };

/**
 * How an entry changed, newest first: when, by a player or the DM, and what.
 * Any earlier version can be put back; that is one more change, so nothing is
 * lost by it. The same window lists deleted entries.
 */
export class CodexEntryHistory extends LitElement {
  static override properties = {
    campaign: { attribute: false },
    canEdit: { type: Boolean },
    entry: { state: true },
    open: { state: true },
    shown: { state: true },
    error: { state: true },
    restoring: { state: true },
  };
  declare campaign: CampaignDataset | undefined;
  declare canEdit: boolean;
  declare private entry: EntryIdentity | undefined;
  declare private open: boolean;
  declare private shown: Shown | undefined;
  declare private error: string;
  declare private restoring: boolean;
  #request: AbortController | undefined;
  #opener: Element | null = null;
  readonly #client = new CampaignHistoryClient();

  constructor() {
    super();
    new UiLocalizationController(this);
    this.campaign = undefined;
    this.canEdit = false;
    this.entry = undefined;
    this.open = false;
    this.shown = undefined;
    this.error = "";
    this.restoring = false;
  }
  protected override createRenderRoot() {
    return this;
  }

  /** Opens the history of one entry, or the deleted entries without one. */
  show(entry?: EntryIdentity): void {
    this.#opener = document.activeElement;
    this.entry = entry;
    this.open = true;
    void this.#load();
  }

  hide(): void {
    this.#request?.abort();
    this.querySelector("dialog")?.close();
    this.open = false;
    this.shown = undefined;
    this.error = "";
    if (this.#opener instanceof HTMLElement && this.#opener.isConnected)
      this.#opener.focus({ preventScroll: true });
    this.#opener = null;
  }

  protected override willUpdate(): void {
    // Another reader, or none, must not keep what the previous one saw.
    if (this.open && (!this.canEdit || this.campaign === undefined)) {
      this.#request?.abort();
      this.open = false;
      this.shown = undefined;
    }
  }
  protected override updated(): void {
    const dialog = this.querySelector("dialog");
    if (dialog && !dialog.open) dialog.showModal();
  }

  async #load(): Promise<void> {
    this.#request?.abort();
    const request = new AbortController();
    this.#request = request;
    this.shown = undefined;
    this.error = "";
    const entry = this.entry;
    try {
      const shown: Shown = entry
        ? {
            kind: "entry",
            entry,
            versions: await this.#client.entry(entry.collection, entry.key, request.signal),
          }
        : { kind: "deleted", entries: await this.#client.deleted(request.signal) };
      if (!request.signal.aborted) this.shown = shown;
    } catch (cause: unknown) {
      if (!request.signal.aborted)
        this.error = uiText("history.failed", { "0": uiRequestError(cause) });
    }
  }

  protected override render() {
    if (!this.open || this.campaign === undefined) return nothing;
    return html`<dialog class="history-dialog" aria-labelledby="history-title"
      @keydown=${(event: KeyboardEvent) => containDialogTab(event.currentTarget as HTMLDialogElement, event)}
      @cancel=${(event: Event) => {
        event.preventDefault();
        this.hide();
      }}>
      <header><h2 id="history-title">${this.entry ? uiText("history.of", { "0": this.#name(this.entry) }) : uiText("history.deletedEntries")}</h2>
        <button type="button" class="ui-action" @click=${() => this.hide()}>${uiText("Close")}</button></header>
      ${this.error ? html`<p role="alert">${this.error}</p>` : nothing}
      ${
        this.shown === undefined
          ? this.error
            ? nothing
            : html`<p role="status">${uiText("history.loading")}</p>`
          : this.shown.kind === "entry"
            ? this.#versions(this.shown.entry, this.shown.versions)
            : this.#deletions(this.shown.entries)
      }
    </dialog>`;
  }

  #versions(entry: EntryIdentity, versions: readonly EntryVersion[]) {
    const current = this.#record(entry)?.revision ?? versions[0]?.revision ?? 0;
    return versions.length === 0
      ? html`<p class="empty-state">${uiText("history.empty")}</p>`
      : html`<ol class="history-list">${versions.map((version, index) => {
          const changes = versionChanges(
            this.campaign!,
            entry.collection,
            version,
            versions[index + 1],
          );
          const fields = version.fields.map((key) => fieldLabel(entry.collection, key));
          const summary = html`<span class="history-what">${uiText(`history.${version.kind}`)}${version.kind === "updated" && fields.length ? `: ${[...new Set(fields)].join(", ")}` : ""}</span>
            ${this.#stamp(version)}`;
          return html`<li>
            ${changes.length ? html`<details><summary>${summary}</summary>${changes.map((change) => html`<div class="history-change"><h3>${change.label}</h3>${change.removed.map((line) => html`<p class="is-removed"><span class="visually-hidden">${uiText("history.was")}</span>${line}</p>`)}${change.added.map((line) => html`<p class="is-added"><span class="visually-hidden">${uiText("history.is")}</span>${line}</p>`)}</div>`)}</details>` : html`<div class="history-plain">${summary}</div>`}
            ${
              index === 0 || version.value === undefined
                ? nothing
                : html`<button type="button" class="ui-action" ?disabled=${this.restoring} @click=${() =>
                    void this.#restore({
                      ...entry,
                      revision: version.revision,
                      expectedRevision: current,
                    })}>${uiIcon("undo", { className: "ui-icon-sm" })} ${uiText("history.restore")}</button>`
            }
          </li>`;
        })}</ol>`;
  }

  #deletions(entries: readonly DeletedEntry[]) {
    return entries.length === 0
      ? html`<p class="empty-state">${uiText("history.noDeleted")}</p>`
      : html`<ol class="history-list">${entries.map((entry) => {
          const page = campaignPages.find((item) => item.collection === entry.collection);
          return html`<li><div class="history-plain"><span class="history-what"><strong>${entry.name || entry.key}</strong> · ${page?.singular ?? ""}</span>${this.#stamp(entry)}</div>
            <button type="button" class="ui-action" ?disabled=${this.restoring} @click=${() =>
              void this.#restore(
                {
                  collection: entry.collection,
                  key: entry.key,
                  revision: entry.revision,
                  expectedRevision: entry.revision,
                },
                page && recordHref(page, entry.key),
              )}>${uiIcon("undo", { className: "ui-icon-sm" })} ${uiText("history.restore")}</button>
          </li>`;
        })}</ol>`;
  }

  #stamp({ at, by }: { readonly at: string; readonly by: HistoryRole }) {
    const date = new Intl.DateTimeFormat(currentUiLocale(), {
      dateStyle: "medium",
      timeStyle: "short",
    }).format(new Date(at));
    return html`<span class="history-when">${by ? html`<span class="history-by" data-role=${by}>${uiText(by === "dm" ? "history.byDM" : "history.byPlayer")}</span>` : nothing}<time datetime=${at}>${date}</time></span>`;
  }

  async #restore(restore: CampaignRestore, open?: string): Promise<void> {
    this.restoring = true;
    this.error = "";
    const result = await saveCampaign(this, "restore", restore);
    this.restoring = false;
    if (!this.open) return;
    if (result.ok) {
      this.hide();
      if (open) requestNavigation(open);
    } else {
      this.error = result.message;
      if (result.conflict) {
        const message = result.message;
        await this.#load();
        this.error ||= message;
      }
    }
  }

  #record({ collection, key }: EntryIdentity) {
    return this.campaign
      ? campaignCollection(this.campaign, collection).records.find((item) => item.key === key)
      : undefined;
  }
  #name(entry: EntryIdentity): string {
    const record = this.#record(entry);
    return record ? recordChoiceLabel(entry.collection, record) : entry.key;
  }
}
if (!customElements.get("codex-entry-history"))
  customElements.define("codex-entry-history", CodexEntryHistory);
