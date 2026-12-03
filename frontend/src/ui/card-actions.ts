import { html } from "lit";
import { uiIcon } from "./icons/index.js";

/** Sibling of the card's primary link; editing retains native link navigation. */
export function cardEditLink(href: string, label: string) {
  return html`<a class="ui-card-action" href=${href} aria-label=${label} title=${label}>
    ${uiIcon("edit")}
  </a>`;
}
