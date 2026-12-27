import { html } from "lit";
import { openContextMenu, type ContextMenuItem } from "../ui/context-menu.js";
import { uiIcon } from "../ui/icons/index.js";
import {
  contextMenuRequestEvent,
  isContextMenuRequest,
  type ContextMenuRequestDetail,
} from "./context-menu-request.js";
import { uiText } from "./ui-localization.js";

/** The small "⋮" beside a note; a right click on the note opens the same menu. */
export function noteMenuButton(title: string, items: () => readonly ContextMenuItem[]) {
  return html`<button type="button" class="note-menu inline-edit-button" aria-haspopup="menu"
    aria-label=${uiText("notebook.actions", { "0": title })} title=${uiText("More actions")}
    @click=${(event: MouseEvent) => {
      const button = event.currentTarget as HTMLButtonElement,
        box = button.getBoundingClientRect();
      openContextMenu(button.ownerDocument, { x: box.left, y: box.bottom + 4 }, items(), {
        returnFocus: button,
      });
    }}>${uiIcon("more")}</button>`;
}

/** Adds the menu of the note under the pointer to the app's context menu. */
export function answerNoteMenus(
  host: HTMLElement,
  find: (
    id: string,
  ) => { readonly title: string; readonly items: readonly ContextMenuItem[] } | undefined,
): void {
  host.addEventListener(contextMenuRequestEvent, (event) => {
    if (!isContextMenuRequest(event) || !event.detail.canEdit) return;
    const id = (event.target as Element).closest<HTMLElement>("[data-note]")?.dataset["note"];
    const menu = id === undefined ? undefined : find(id);
    if (menu === undefined) return;
    const detail: ContextMenuRequestDetail = event.detail;
    detail.items.push(...menu.items);
    detail.title ??= menu.title;
  });
}
