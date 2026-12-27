import { html } from "lit";
import { uiIcon } from "../ui/icons/index.js";
import { uiText } from "./ui-localization.js";

/** The attribute naming the entry whose menu a button opens; the app answers the click. */
export const recordMenuAttribute = "data-record-menu";

/** The visible way to an entry's menu, which a right click or a long press also opens. */
export function recordMenuButton(href: string, name: string, className = "ui-card-action") {
  return html`<button type="button" class=${className} data-record-menu=${href} aria-haspopup="menu"
    aria-label=${uiText("menu.actionsFor", { "0": name })} title=${uiText("More actions")}>${uiIcon("more")}</button>`;
}
