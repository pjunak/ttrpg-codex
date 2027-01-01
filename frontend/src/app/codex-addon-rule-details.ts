import { LitElement, css, html, nothing } from "lit";
import type {
  AddonLinkState,
  AddonLinksController,
  AddonPreviewState,
} from "./addon-links-controller.js";
import type { WikiReference } from "../addons/wiki-links.js";
import { uiIcon } from "../ui/icons/index.js";
import { UiLocalizationController } from "./ui-localization.js";
import { linkSearchEvent, type LinkSearchRequest } from "./writer-link-search.js";
import {
  previewEvent,
  renderRuleCard,
  resolveEvent,
  ruleCardStyles,
  type PreviewDetails,
  type ResolveDetails,
} from "./rule-card.js";
import "./codex-addon-markdown.js";

import {
  parseRuleDetails,
  showRuleDetailsEvent,
  type RuleDetails,
} from "../addons/rule-details.js";
const validReference = (reference: unknown): reference is WikiReference =>
  typeof reference === "object" &&
  reference !== null &&
  typeof (reference as WikiReference).label === "string" &&
  typeof (reference as WikiReference).hint === "string" &&
  (reference as WikiReference).label.length <= 200 &&
  (reference as WikiReference).hint.length <= 300;

/**
 * One mounted application supplies the existing generation/role-scoped resolver
 * to descendant rule details and to writers searching for a link target.
 */
export function bindRuleDetails(
  root: HTMLElement,
  links: AddonLinksController,
  { presentSDK = true } = {},
): () => void {
  const active = new Set<() => void>();
  let presented: CodexAddonRuleDetails | undefined;
  let disposePresented: (() => void) | undefined;
  const show = (event: Event): void => {
    if (!(event instanceof CustomEvent) || event.defaultPrevented) return;
    const data = event.detail as { details: RuleDetails; signal: AbortSignal; closed?: () => void };
    if (!data || !(data.signal instanceof AbortSignal) || data.signal.aborted) return;
    const details = parseRuleDetails(data.details);
    event.preventDefault();
    disposePresented?.();
    const trigger = root.ownerDocument.activeElement;
    const element = new CodexAddonRuleDetails();
    element.details = details;
    element.style.cssText = "position:fixed;left:50%;top:25%;z-index:1000";
    root.append(element);
    presented = element;
    let disposed = false;
    const dispose = (): void => {
      if (disposed) return;
      disposed = true;
      data.signal.removeEventListener("abort", dispose);
      element.remove();
      if (presented === element) {
        presented = undefined;
        disposePresented = undefined;
      }
      if (typeof data.closed === "function") data.closed();
    };
    disposePresented = dispose;
    data.signal.addEventListener("abort", dispose, { once: true });
    element.addEventListener(
      "rule-details-closed",
      () => {
        dispose();
        if (trigger instanceof HTMLElement && trigger.isConnected) trigger.focus();
      },
      { once: true },
    );
    void element.updateComplete.then(() => {
      if (element.isConnected) element.show();
    });
  };
  const listener = (event: Event): void => {
    if (!(event instanceof CustomEvent)) return;
    const detail = event.detail as ResolveDetails | PreviewDetails;
    if (!detail || typeof detail.update !== "function" || !validReference(detail.reference)) return;
    const reference = detail.reference;
    event.stopPropagation();
    // The resolve settles first; the preview follows the same notifications.
    const update =
      event.type === previewEvent
        ? (): void => (detail as PreviewDetails).update(links.preview(reference))
        : (): void => (detail as ResolveDetails).update(links.resolve(reference));
    const unsubscribe = links.subscribe(update);
    const dispose = (): void => {
      unsubscribe();
      active.delete(dispose);
    };
    active.add(dispose);
    detail.dispose = dispose;
    update();
  };
  const search = (event: Event): void => {
    if (!(event instanceof CustomEvent)) return;
    const detail = event.detail as LinkSearchRequest;
    if (
      !detail ||
      typeof detail.query !== "string" ||
      !(detail.signal instanceof AbortSignal) ||
      typeof detail.respond !== "function"
    )
      return;
    event.stopPropagation();
    event.preventDefault();
    void links.find(detail.query, detail.signal).then((results) => {
      if (detail.signal.aborted) return;
      detail.respond(
        results
          .map((result) => ({
            label: result.active.descriptor.label,
            failed: result.failed,
            choices: result.matches.map(({ label, hint, description }) => ({
              label,
              hint,
              description,
            })),
          }))
          .filter((group) => group.failed || group.choices.length),
      );
    });
  };
  root.addEventListener(resolveEvent, listener);
  root.addEventListener(previewEvent, listener);
  root.addEventListener(linkSearchEvent, search);
  if (presentSDK) root.ownerDocument.addEventListener(showRuleDetailsEvent, show);
  return () => {
    disposePresented?.();
    root.ownerDocument.removeEventListener(showRuleDetailsEvent, show);
    root.removeEventListener(resolveEvent, listener);
    root.removeEventListener(previewEvent, listener);
    root.removeEventListener(linkSearchEvent, search);
    for (const dispose of active) dispose();
  };
}

export class CodexAddonRuleDetails extends LitElement {
  static override properties = {
    details: { attribute: false },
    link: { state: true },
    card: { state: true },
    opened: { state: true },
    compact: { type: Boolean },
  };
  declare compact: boolean;
  readonly #ui = new UiLocalizationController(this);
  declare details: RuleDetails;
  declare private link: AddonLinkState;
  declare private card: AddonPreviewState;
  declare private opened: boolean;
  #dispose: (() => void) | undefined;
  #disposeCard: (() => void) | undefined;
  #pinned = false;
  #hide: ReturnType<typeof setTimeout> | undefined;
  #restoringFocus = false;
  #preview: ReturnType<typeof setTimeout> | undefined;
  #trail: RuleDetails[] = [];
  readonly #id = `rule-detail-${crypto.randomUUID()}`;
  static override styles = [
    ruleCardStyles,
    css`
    :host{display:inline;--detail-border:var(--border-subtle,#777)}button,a{font:inherit;color:inherit}
    button.trigger{border:0;border-radius:3px;background:transparent;padding:.1em .15em;cursor:help;text-align:inherit;min-height:24px;color:color-mix(in srgb,var(--accent-gold,#795400) 55%,currentColor);scroll-margin-block:6rem;transition:background-color .12s,color .12s}
    button.trigger:is(:hover,[aria-expanded="true"]){background:rgba(var(--accent-gold-rgb,121,84,0),.16);color:var(--accent-gold,#795400)}
    :is(button,a):focus-visible{outline:2px solid var(--accent-gold,#795400);outline-offset:3px}
    [popover]{position:fixed;inset:auto;margin:0;width:min(27rem,calc(100vw - 2rem));max-height:min(70vh,36rem);overflow:auto;box-sizing:border-box;padding:.9rem 1rem .7rem;border:1px solid rgba(var(--accent-gold-rgb,121,84,0),.22);border-radius:.6rem;background:var(--bg-raised,#fff);color:var(--text-light,#222);box-shadow:0 10px 35px #0004;font:400 var(--text-md,.95rem)/1.5 var(--font-ui,system-ui)}
    h3,p{margin:.25rem 0 .7rem}h3{font-size:1.1rem;color:var(--text-parchment)}
    h3 a{text-decoration:underline;text-decoration-color:color-mix(in srgb,currentColor 35%,transparent);text-underline-offset:.2em}h3 a:hover{color:var(--accent-gold);text-decoration-color:currentColor}
    button.close{float:right;min-width:32px;min-height:32px;margin-left:1rem;border:0;border-radius:var(--radius-sm);background:transparent;color:var(--text-muted);font-size:var(--text-lg);line-height:1;cursor:pointer}button.close:hover{background:var(--surface-sunken);color:var(--text-parchment)}button.back{border:0;background:transparent;padding:0;margin:0 0 .5rem;color:var(--accent-gold);cursor:pointer;min-height:24px}dl{display:grid;grid-template-columns:1fr 1fr;gap:.4rem}dd{margin:0;overflow-wrap:anywhere}.sources{display:flex;gap:.5rem;flex-wrap:wrap}small{display:block}
    .ui-icon{display:inline-block;width:1.05em;height:1.05em;flex-shrink:0;vertical-align:-.15em;fill:none;stroke:currentColor;stroke-width:1.65;stroke-linecap:round;stroke-linejoin:round}
    .ui-icon-solid{fill:currentColor;stroke:none}
    .ui-icon-sm{width:.95em;height:.95em;vertical-align:-.12em}
    .ui-icon-raster{background-image:var(--ui-icon-src);background-position:center;background-repeat:no-repeat;background-size:contain}
    .ui-icon-sprite{background-image:var(--ui-sprite-src);background-position:var(--ui-sprite-pos);background-repeat:no-repeat;background-size:var(--ui-sprite-size)}
    .ui-icon.is-pixelated{image-rendering:pixelated}
  `,
  ];
  constructor() {
    super();
    this.details = { label: "Rule details" };
    this.link = { status: "missing" };
    this.card = { status: "none" };
    this.opened = false;
    this.compact = false;
    this.addEventListener("keydown", (event) => {
      if (event.key === "Escape" && this.opened) {
        event.preventDefault();
        event.stopPropagation();
        this.#close();
        this.#focusTrigger();
      }
    });
    this.addEventListener("rule-details-follow", (event) => {
      if (event.target === this || !(event instanceof CustomEvent)) return;
      event.preventDefault();
      event.stopPropagation();
      const data = event.detail as { details: RuleDetails; pin: boolean };
      if (data.pin) {
        this.#trail.push(this.details);
        this.details = parseRuleDetails(data.details);
        this.#pinned = true;
        void this.updateComplete.then(() =>
          this.renderRoot.querySelector<HTMLElement>("h3")?.focus(),
        );
      }
    });
  }
  override disconnectedCallback(): void {
    this.#dispose?.();
    this.#dispose = undefined;
    this.#disposeCard?.();
    this.#disposeCard = undefined;
    clearTimeout(this.#hide);
    clearTimeout(this.#preview);
    this.#stopPositioning();
    super.disconnectedCallback();
  }
  show(): void {
    this.#show(true);
  }
  protected override updated(changed: Map<PropertyKey, unknown>): void {
    if (changed.has("details")) {
      this.#dispose?.();
      this.#dispose = undefined;
      this.#disposeCard?.();
      this.#disposeCard = undefined;
      this.link = { status: "missing" };
      this.card = { status: "none" };
      const reference = this.#reference();
      if (reference) {
        const request: ResolveDetails = {
          reference,
          update: (state) => {
            if (this.isConnected) this.link = state;
          },
        };
        this.dispatchEvent(
          new CustomEvent(resolveEvent, { bubbles: true, composed: true, detail: request }),
        );
        this.#dispose = request.dispose;
      }
      if (this.opened) this.#requestCard();
    }
    if (this.opened) this.#position();
  }
  #reference(): WikiReference | undefined {
    return (
      this.details?.wiki ??
      (this.details?.reference
        ? {
            label: this.details.label,
            hint: `${this.details.reference.kind}:${this.details.reference.id}`,
          }
        : undefined)
    );
  }
  /** A consumer's own summary or explanation takes the place of the provider's card. */
  #requestCard(): void {
    const details = this.details,
      reference = this.#reference();
    if (this.#disposeCard || !reference || details.summary !== undefined || details.explanation)
      return;
    const request: PreviewDetails = {
      reference,
      update: (state) => {
        if (this.isConnected) this.card = state;
      },
    };
    this.dispatchEvent(
      new CustomEvent(previewEvent, { bubbles: true, composed: true, detail: request }),
    );
    this.#disposeCard = request.dispose ?? (() => {});
  }
  #show(pin: boolean): void {
    clearTimeout(this.#preview);
    this.#preview = undefined;
    if (
      !this.dispatchEvent(
        new CustomEvent("rule-details-follow", {
          bubbles: true,
          composed: true,
          cancelable: true,
          detail: { details: this.details, pin },
        }),
      )
    )
      return;
    if (this.#restoringFocus && !pin) return;
    clearTimeout(this.#hide);
    this.#pinned ||= pin;
    const popover = this.renderRoot.querySelector<HTMLElement>("[popover]");
    if (!popover) return;
    if (!popover.matches(":popover-open")) popover.showPopover();
    this.opened = true;
    this.#requestCard();
    this.#position();
    window.addEventListener("resize", this.#position);
    window.addEventListener("scroll", this.#position, true);
    if (pin) popover.querySelector<HTMLElement>("h3")?.focus();
  }
  #position = (): void => {
    const popover = this.renderRoot.querySelector<HTMLElement>("[popover]");
    if (!this.opened || !popover) return;
    const trigger = this.renderRoot.querySelector("button.trigger")!.getBoundingClientRect();
    const below = Math.max(0, innerHeight - trigger.bottom - 14),
      above = Math.max(0, trigger.top - 14);
    const useBelow = below >= Math.min(0.7 * innerHeight, 400) || below >= above;
    popover.style.maxHeight = `${Math.max(32, Math.min(0.7 * innerHeight, useBelow ? below : above))}px`;
    const bounds = popover.getBoundingClientRect();
    popover.style.left = `${Math.max(8, Math.min(innerWidth - bounds.width - 8, trigger.left))}px`;
    popover.style.top = `${Math.max(8, useBelow ? trigger.bottom + 6 : trigger.top - bounds.height - 6)}px`;
  };
  #stopPositioning(): void {
    window.removeEventListener("resize", this.#position);
    window.removeEventListener("scroll", this.#position, true);
  }
  #close = (): void => {
    clearTimeout(this.#preview);
    this.#preview = undefined;
    this.#stopPositioning();
    this.renderRoot.querySelector<HTMLElement>("[popover]")?.hidePopover();
    this.#pinned = false;
    this.opened = false;
    this.dispatchEvent(new Event("rule-details-closed"));
  };
  #focusTrigger(): void {
    // Restoring focus after dismissal must not immediately reopen the preview.
    this.#restoringFocus = true;
    try {
      this.renderRoot.querySelector<HTMLButtonElement>(".trigger")?.focus();
    } finally {
      this.#restoringFocus = false;
    }
  }
  #hover = (event: PointerEvent): void => {
    if (event.pointerType !== "mouse" || this.#pinned) return;
    clearTimeout(this.#preview);
    clearTimeout(this.#hide);
    // Let the pointer settle before a preview can cover neighboring controls.
    this.#preview = setTimeout(() => {
      this.#preview = undefined;
      if (this.isConnected && this.renderRoot.querySelector(".trigger")?.matches(":hover"))
        this.#show(false);
    }, 300);
  };
  #leave = (): void => {
    clearTimeout(this.#preview);
    this.#preview = undefined;
    clearTimeout(this.#hide);
    this.#hide = setTimeout(() => {
      if (!this.#pinned && !this.matches(":focus-within")) this.#close();
    }, 180);
  };
  protected override render() {
    let data: RuleDetails;
    try {
      data = parseRuleDetails(this.details);
    } catch {
      return html`<span>${this.#ui.t("ruleDetails.unavailable")}</span>`;
    }
    const explanation = data.explanation,
      card = this.card.status === "ready" ? this.card.preview : undefined,
      // A card is usually a moment behind the resolve; avoid flashing the plain summary.
      summary =
        data.summary ??
        (this.link.status === "resolved" && this.card.status !== "loading"
          ? this.link.description
          : "");
    const close = html`<button type="button" class="close" aria-label=${this.#ui.t("ruleDetails.close")} @click=${() => {
        this.#close();
        this.#focusTrigger();
      }}>${uiIcon("close", { className: "ui-icon-sm" })}</button>`,
      back = this.#trail.length
        ? html`<button type="button" class="back" @click=${() => {
            this.details = this.#trail.pop()!;
          }}>${this.#ui.t("ruleDetails.back")}</button>`
        : nothing,
      // The title opens the full entry once the reference resolves.
      title = (text: string) =>
        html`<h3 id=${`${this.#id}-title`} tabindex="-1">${
          this.link.status === "resolved"
            ? html`<a href=${this.link.href} title=${this.#ui.t("ruleDetails.open")}>${text}</a>`
            : text
        }</h3>`;
    // No whitespace between trigger and popover: inline, it would space off following punctuation.
    return html`<button type="button" class="trigger" part="trigger" aria-label=${this.compact ? this.#ui.t("ruleDetails.for", { name: data.label }) : data.label} aria-haspopup="dialog" aria-expanded=${this.opened} aria-controls=${this.#id}
      @pointerenter=${this.#hover} @pointerleave=${this.#leave}
      @focus=${() => this.#show(false)} @blur=${this.#leave} @click=${() => this.#show(true)}>${this.compact ? uiIcon("info", { className: "ui-icon-sm" }) : data.label}</button><div id=${this.#id} popover="auto" role="dialog" aria-labelledby=${`${this.#id}-title`} @pointerenter=${() => clearTimeout(this.#hide)} @pointerleave=${this.#leave}
        @toggle=${(event: ToggleEvent) => {
          const wasOpen = this.opened;
          this.opened = event.newState === "open";
          if (!this.opened) {
            this.#pinned = false;
            this.#stopPositioning();
            if (wasOpen) this.dispatchEvent(new Event("rule-details-closed"));
          }
        }}>
        ${
          card
            ? renderRuleCard(card, title(card.title), this.#ui.t("ruleDetails.more"), {
                close,
                back,
              })
            : html`${close}
        ${title(explanation?.label ?? data.label)}
        ${back}
        ${summary ? html`<p>${summary}</p>` : nothing}`
        }
        ${
          explanation
            ? html`<p><strong>${display(explanation.value)} ${explanation.unit ?? ""}</strong></p><p>${explanation.formula}</p>
          ${explanation.minimum !== undefined || explanation.maximum !== undefined ? html`<p>${this.#ui.t("ruleDetails.bounds", { min: explanation.minimum ?? "—", max: explanation.maximum ?? "—" })}</p>` : nothing}
          <dl>${explanation.terms.map((term) => html`<dt>${term.label}${term.status ? html`<small>${term.status}</small>` : nothing}</dt><dd>${display(term.value)}</dd>`)}</dl>
          <div class="sources">${explanation.sources.map((reference) => {
            const saved = data.savedSources?.find(
              (source) =>
                source.reference.kind === reference.kind && source.reference.id === reference.id,
            );
            return html`<codex-addon-rule-details .details=${{ label: saved?.name ?? reference.id, reference, ...(saved ? { summary: saved.summary, savedSources: [saved] } : {}) }}></codex-addon-rule-details>`;
          })}</div>`
            : nothing
        }
        ${card || this.link.status === "resolved" || !(data.reference || data.wiki) ? nothing : html`<p role="status">${this.#ui.t(this.link.status === "loading" ? "ruleDetails.loading" : "ruleDetails.missing")}</p>`}
      </div>`;
  }
}
function display(value: unknown): string {
  if (value === undefined || value === null) return "—";
  if (Array.isArray(value)) return value.map(display).join(", ");
  if (typeof value === "object")
    return Object.entries(value)
      .map(([key, item]) => `${key}: ${display(item)}`)
      .join("; ");
  return typeof value === "string" || typeof value === "number" || typeof value === "boolean"
    ? String(value)
    : "—";
}
customElements.define("codex-addon-rule-details", CodexAddonRuleDetails);
