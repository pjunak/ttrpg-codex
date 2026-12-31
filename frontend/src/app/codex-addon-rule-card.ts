import { LitElement, css, html, nothing } from "lit";
import type { AddonLinkState, AddonPreviewState } from "./addon-links-controller.js";
import type { WikiReference } from "../addons/wiki-links.js";
import {
  previewEvent,
  renderRuleCard,
  resolveEvent,
  ruleCardStyles,
  type PreviewDetails,
  type ResolveDetails,
} from "./rule-card.js";
import { UiLocalizationController } from "./ui-localization.js";

/**
 * A rule entry shown whole inside an article: `![[Label|kind:id]]`. An entry the
 * reader may not see, or whose add-on is gone, leaves nothing behind.
 */
export class CodexAddonRuleCard extends LitElement {
  static override properties = {
    reference: { attribute: false },
    link: { state: true },
    card: { state: true },
  };
  static override styles = [
    ruleCardStyles,
    css`
    :host{display:block;margin:.75rem 0 1rem}
    section{box-sizing:border-box;max-width:36rem;padding:.9rem 1rem .7rem;border:1px solid rgba(var(--accent-gold-rgb,121,84,0),.22);border-radius:.6rem;background:var(--bg-raised,#fff);color:var(--text-light,#222);font:400 var(--text-md,.95rem)/1.5 var(--font-ui,system-ui)}
    h3 a{color:inherit;text-decoration:underline;text-decoration-color:color-mix(in srgb,currentColor 35%,transparent);text-underline-offset:.2em}h3 a:hover{color:var(--accent-gold);text-decoration-color:currentColor}
    dl{display:grid}dd{margin:0;overflow-wrap:anywhere}small{display:block}
    a:focus-visible{outline:2px solid var(--accent-gold,#795400);outline-offset:3px}
    @media print{section{break-inside:avoid}}
  `,
  ];
  declare reference: WikiReference;
  declare private link: AddonLinkState;
  declare private card: AddonPreviewState;
  readonly #ui = new UiLocalizationController(this);
  readonly #disposers = new Set<() => void>();
  constructor() {
    super();
    this.reference = { label: "", hint: "" };
    this.link = { status: "loading" };
    this.card = { status: "loading" };
  }
  override connectedCallback(): void {
    super.connectedCallback();
    if (this.hasUpdated) this.#request();
  }
  override disconnectedCallback(): void {
    this.#release();
    super.disconnectedCallback();
  }
  protected override updated(changed: Map<PropertyKey, unknown>): void {
    const before = changed.get("reference") as WikiReference | undefined;
    if (
      changed.has("reference") &&
      (before?.label !== this.reference.label || before.hint !== this.reference.hint)
    )
      this.#request();
  }
  #release(): void {
    for (const dispose of this.#disposers) dispose();
    this.#disposers.clear();
  }
  #request(): void {
    this.#release();
    this.link = { status: "missing" };
    this.card = { status: "none" };
    const { reference } = this;
    const send = <T extends ResolveDetails | PreviewDetails>(type: string, detail: T): void => {
      this.dispatchEvent(new CustomEvent(type, { bubbles: true, composed: true, detail }));
      if (detail.dispose) this.#disposers.add(detail.dispose);
    };
    send<ResolveDetails>(resolveEvent, { reference, update: (state) => (this.link = state) });
    // Answers "none" until the reference resolves, then follows the same notifications.
    send<PreviewDetails>(previewEvent, { reference, update: (state) => (this.card = state) });
  }
  protected override render() {
    const { link, card } = this,
      { label } = this.reference;
    if (link.status === "missing") return nothing;
    if (link.status === "failed") return html`<p role="status">${this.#ui.t("wiki.failed")}</p>`;
    if (link.status !== "resolved" || card.status === "loading")
      return html`<p role="status">${this.#ui.t("wiki.loading")}</p>`;
    if (card.status !== "ready") return html`<p><a href=${link.href}>${label}</a></p>`;
    return html`<section aria-label=${card.preview.title}>${renderRuleCard(
      card.preview,
      html`<h3><a href=${link.href} title=${this.#ui.t("ruleDetails.open")}>${card.preview.title}</a></h3>`,
      this.#ui.t("ruleDetails.more"),
    )}</section>`;
  }
}
customElements.define("codex-addon-rule-card", CodexAddonRuleCard);
