import { bindLongPress, openContextMenu } from "../ui/context-menu.js";
import { uiArt, uiIcon } from "../ui/icons/index.js";
import {
  factionRankMenu,
  recordContextMenu,
  type RecordMenuActions,
} from "./record-context-menu.js";
import { requestViewMenu } from "./context-menu-request.js";
import { BusyLeases, busyLeaseRequestEvent, type BusyLeaseRequest } from "./busy-lease.js";
import { CampaignWriteController } from "./campaign-write-controller.js";
import type { CampaignRecordSavedDetail } from "./codex-record-page.js";
import { uiRequestError } from "./ui-errors.js";
import { isRecord } from "../core/boundary.js";
import { LitElement, html, nothing } from "lit";
import { CampaignController, type CampaignState } from "./campaign-controller.js";
import { applyCampaignTheme } from "./campaign-appearance.js";
import { applyCampaignLanguages } from "./campaign-language.js";
import { isPlayerPreview, previewResourceURL } from "../core/player-preview.js";
import { activeContributionLabel } from "../addons/contribution-label.js";
import { listBrowserNavigation } from "../addons/navigation.js";
import { applyBrandingFavicon, campaignBranding, defaultLogo } from "./campaign-branding.js";
import { parseAppRoute, canonicalAppHref, type AppRoute } from "./routes.js";
import { addressFor, currentAppHref } from "./address.js";
import { UiLocalizationController, uiText } from "./ui-localization.js";
import "./codex-dashboard.js";
import "./codex-dm-dashboard.js";
import "./codex-record-page.js";
import { AddonLinksController } from "./addon-links-controller.js";
import { AddonOutletsController, type AddonState } from "./addon-outlets-controller.js";
import { bindRuleDetails } from "./codex-addon-rule-details.js";
import "./codex-search.js";
import { rememberRecentRecord } from "./recent-records.js";
import { navigateTabs } from "../ui/focus.js";
import "./codex-settings.js";
import "./codex-addon-markdown.js";
import "./codex-addon-markdown-editor.js";
import "./codex-map.js";
import "./codex-timeline.js";
import "./codex-campaign-graph.js";
import type { CodexAccountMenu } from "./codex-account-menu.js";
import "./codex-account-menu.js";
import type { CodexQuickSearch } from "./codex-quick-search.js";
import { historyRequestEvent, type CodexEntryHistory } from "./codex-entry-history.js";
import "./codex-entry-history.js";
import { openNoteDialog } from "./note-dialog.js";
import { recordMenuAttribute } from "./record-menu-button.js";
import type { EntryIdentity } from "./campaign-notebook.js";
import "./codex-quick-search.js";
import { coreRouteActive, mobileNavigation } from "./codex-shell-navigation.js";
import { NavigationGuard } from "./navigation-guard.js";
import { SessionController, type Authority, type LiveState } from "./session-controller.js";
import { sessionRecovery } from "./session-recovery.js";

/**
 * The campaign shell: sidebar, page, alerts and the record context menu. The
 * session, the add-ons, campaign loading, writes and leaving open edits each
 * have their own controller; this element routes between pages and wires
 * them together.
 */
export class CodexApp extends LitElement {
  static override properties = {
    route: { state: true },
    errorMessage: { state: true },
    recordSaved: { state: true },
    characterView: { state: true },
    menuOpen: { state: true },
    mobileViewport: { state: true },
    contextNotice: { state: true },
  };

  declare private route: AppRoute;
  declare private errorMessage: string;
  /** A confirmed record save, shown until the next edit or another page. */
  declare private recordSaved: string;
  declare private contextNotice: string;
  declare private characterView: "profile" | "addons";
  declare private menuOpen: boolean;
  declare private mobileViewport: boolean;
  #contextNoticeTimer: ReturnType<typeof setTimeout> | undefined;
  #recordSaveDestination = "";
  /** The address shown, without its query, to notice when another page opens. */
  #shownPath = "";
  /** The authority the last render showed, to notice when it changes. */
  #shownAuthority: Authority | undefined;
  #longPressAt = 0;
  #listening: AbortController | undefined;
  #disposeRuleDetails: (() => void) | undefined;
  readonly #mobileMedia = window.matchMedia("(max-width: 768px)");
  readonly #ui = new UiLocalizationController(this);
  readonly #busy = new BusyLeases(() => this.requestUpdate());
  readonly #campaign = new CampaignController(this, {
    mayRefresh: (retainCurrent) => {
      if (this.#session.recovering) return false;
      // Live refresh first confirms a signed-in session is still valid.
      if (retainCurrent && this.#session.authenticated && !isPlayerPreview())
        return this.#session.check();
      return true;
    },
    apply: (campaign) => {
      applyCampaignTheme(campaign);
      applyCampaignLanguages(campaign);
      applyBrandingFavicon(campaignBranding(campaign));
    },
    accepted: () => this.#addons.campaignShown(),
    refreshFailed: (cause) => {
      this.errorMessage = uiText("Campaign refresh failed: {0}", { "0": uiRequestError(cause) });
    },
  });
  readonly #addons = new AddonOutletsController(this, {
    auth: () => this.#session.auth,
    route: () => this.route,
    campaign: () => this.#campaign.campaign,
    currentHref: () => this.#guard.href,
    locale: () => this.#ui.locale,
    canEdit: () => this.#session.authenticated,
    recoveryRequested: async () => {
      await this.#session.check();
      return this.#session.recovering;
    },
    authorityLost: (signal, current) => this.#session.addonAuthorityLost(signal, current),
    cleanupFailed: (message) => {
      this.errorMessage = message;
    },
  });
  readonly #guard = new NavigationGuard(this, {
    busy: () => this.busy,
    registry: () => this.#addons.contributions,
    navigated: (href) => this.#navigated(href),
    edited: () => {
      this.recordSaved = "";
    },
    refused: (message) => {
      this.errorMessage = this.#refusal = message;
    },
  });
  /** A refused navigation explains itself until the next one succeeds. */
  #refusal = "";
  readonly #session = new SessionController(this, {
    campaign: this.#campaign,
    addons: this.#addons,
    busy: this.#busy,
    guard: this.#guard,
    report: (message, append = false) => {
      this.errorMessage = append ? this.errorMessage + message : message;
    },
    signedOut: () => {
      if (this.route.kind === "addon") this.#guard.navigate("/", { confirmed: true });
    },
    resumed: () => {
      void this.updateComplete.then(() => {
        if (this.#session.signal?.aborted === false)
          this.querySelector<HTMLElement>("#campaign-content")?.focus();
      });
    },
  });
  readonly #writes = new CampaignWriteController(this, {
    campaign: this.#campaign,
    busy: this.#busy,
    writer: () => {
      const auth = this.#session.auth;
      return this.#session.signal !== undefined && auth?.authenticated
        ? { csrfToken: auth.csrfToken, canManage: this.#session.canManage }
        : undefined;
    },
  });
  readonly #links = new AddonLinksController(this, () => ({
    registry: this.#addons.contributions,
    role: this.#session.role,
  }));

  constructor() {
    super();
    this.route = { kind: "dashboard" };
    this.errorMessage = "";
    this.characterView = preferredCharacterView(currentAppHref());
    this.recordSaved = "";
    this.contextNotice = "";
    this.menuOpen = false;
    this.mobileViewport = this.#mobileMedia.matches;
  }

  protected override createRenderRoot(): HTMLElement | DocumentFragment {
    return this;
  }

  override connectedCallback(): void {
    super.connectedCallback();
    this.#disposeRuleDetails = bindRuleDetails(this, this.#links);
    this.route = parseAppRoute(this.#guard.href);
    this.#shownPath = this.#guard.href.split("?")[0]!;
    window.addEventListener("keydown", this.#onKeyDown);
    this.#mobileMedia.addEventListener("change", this.#onViewportChange);
    const listening = new AbortController();
    this.#listening = listening;
    this.addEventListener(busyLeaseRequestEvent, this.#onBusyLeaseRequest, {
      signal: listening.signal,
    });
    this.addEventListener("contextmenu", this.#onContextMenu, { signal: listening.signal });
    this.addEventListener("click", this.#onMenuButton, { signal: listening.signal });
    this.addEventListener(
      historyRequestEvent,
      (event) => this.#showHistory((event as CustomEvent<EntryIdentity | undefined>).detail),
      { signal: listening.signal },
    );
    bindLongPress(
      this,
      (target, point) => {
        const opened = this.#openRecordMenu(target, point);
        if (opened) this.#longPressAt = Date.now();
        return opened;
      },
      listening.signal,
    );
  }

  override disconnectedCallback(): void {
    clearTimeout(this.#contextNoticeTimer);
    this.#disposeRuleDetails?.();
    this.#disposeRuleDetails = undefined;
    this.#listening?.abort();
    this.#listening = undefined;
    this.#busy.clear();
    window.removeEventListener("keydown", this.#onKeyDown);
    this.#mobileMedia.removeEventListener("change", this.#onViewportChange);
    super.disconnectedCallback();
  }

  /** A write, a sign-in or view change, or an add-on administration request is running. */
  get busy(): boolean {
    return this.#busy.busy;
  }

  /** The shell's progress, which the browser tests wait for. */
  get campaignState(): CampaignState {
    return this.#campaign.state;
  }
  get liveState(): LiveState {
    return this.#session.liveState;
  }
  get addonState(): AddonState {
    return this.#addons.state;
  }

  protected override render() {
    const campaign = this.#campaign.campaign;
    const session = this.#session;
    const branding = campaignBranding(campaign);
    return html`
      <a class="skip-link" href="#campaign-content" @click=${this.#focusContent}>${this.#ui.t("shell.skip")}</a>
      <div class="codex-shell">
        <aside id="campaign-sidebar" class=${`campaign-sidebar ${this.menuOpen ? "is-open" : ""}`} .inert=${this.mobileViewport && !this.menuOpen}>
          <header class="campaign-brand">
            <a href="/" aria-label=${this.#ui.t("shell.openOverview")}>
              <img class="campaign-sigil" src=${previewResourceURL(branding.logoUrl || defaultLogo)} alt="" @error=${(
                event: Event,
              ) => {
                const image = event.currentTarget as HTMLImageElement;
                if (image.getAttribute("src") !== defaultLogo) image.src = defaultLogo;
              }} />
              <span><strong>${branding.title}</strong><small>${branding.subtitle}</small></span>
            </a>
          </header>
          <a class="sidebar-search" href="/search" aria-haspopup="dialog" @click=${this.#openQuickSearch}><span aria-hidden="true">${uiIcon("search")}</span>${this.#ui.t("shell.search")}…<kbd>Ctrl K</kbd></a>
          <codex-shell-navigation .campaign=${campaign} .route=${this.route} .canManage=${session.canManage}></codex-shell-navigation>
          <section class="addon-navigation-section" aria-labelledby="addon-navigation-title" ?hidden=${this.#addons.navigationCount === 0}>
            <h2 id="addon-navigation-title">${this.#ui.t("shell.addons")}</h2>
            <nav class="addon-navigation" data-addon-navigation hidden></nav>
          </section>
          <footer class="sidebar-footer">
            ${session.canManage ? html`<a href="/dm" aria-current=${this.route.kind === "dm" ? "page" : nothing}>${uiIcon("dm")} ${this.#ui.t("dm.title")}</a>` : nothing}
            <a href="/settings" aria-current=${coreRouteActive(this.route, "settings") ? "page" : nothing}>${uiIcon("settings")} ${this.#ui.t("shell.settings")}</a>
            <codex-account-menu .authority=${session.authority} .readiness=${session.readiness}
              .liveState=${session.liveState} .addonState=${this.#addons.state} .busy=${this.busy}
              .signIn=${(password: string) => session.login(password)}
              .signOut=${() => void session.logout()}
              .closePreview=${() => void session.closePreview()}></codex-account-menu>
          </footer>
        </aside>
        <button class="sidebar-backdrop" aria-label=${this.#ui.t("shell.closeMenu")} ?hidden=${!this.mobileViewport || !this.menuOpen} @click=${this.#closeMenu}></button>
        <main id="campaign-content" class=${`campaign-content route-${this.route.kind}`} tabindex="-1" .inert=${this.mobileViewport && this.menuOpen}>
          ${
            isPlayerPreview()
              ? html`<div class="player-preview-notice" role="status">
            ${this.#ui.t(session.authority.state === "checking" ? "shell.checkingSession" : session.authenticated ? "preview.notice" : "preview.unavailable")}
            <button class="text-button" type="button" @click=${() => void session.closePreview()}>${this.#ui.t("preview.close")}</button>
          </div>`
              : nothing
          }
          ${session.liveState === "reconnecting" ? html`<p class="connection-alert" role="status">${this.#ui.t("shell.reconnecting")}</p>` : nothing}
          ${
            session.recovering
              ? sessionRecovery({
                  busy: this.busy,
                  error: session.recoveryError,
                  resume: (password) => session.resume(password),
                })
              : nothing
          }
          ${session.restored && !this.recordSaved ? html`<p class="record-save-confirmation" role="status">${this.#ui.t("session.restored")}</p>` : nothing}
          ${
            this.errorMessage === ""
              ? nothing
              : html`
            <p class="application-alert" role="alert">
              <span>${this.errorMessage}</span>
              <button type="button" @click=${this.#dismissError}>${this.#ui.t("shell.dismiss")}</button>
            </p>
          `
          }
          ${this.recordSaved && session.authenticated ? html`<p class="record-save-confirmation record-save-toast" role="status">${this.recordSaved}</p>` : nothing}
          <p class="context-notice" role="status" ?hidden=${this.contextNotice === ""}>${this.contextNotice}</p>
          ${this.#characterTabs()}
          <div id="character-profile-panel" role=${this.#hasCharacterTabs ? "tabpanel" : nothing}
            aria-labelledby=${this.#hasCharacterTabs ? "character-view-profile" : nothing}
            ?hidden=${this.#hasCharacterTabs && this.characterView === "addons"}>
            ${this.#campaignTemplate()}
          </div>
          <section class="addon-dashboard" data-addon-slot hidden aria-label=${this.#ui.t("shell.campaignAddons")}></section>
          <div id="character-addons-panel" role=${this.#hasCharacterTabs ? "tabpanel" : nothing}
            aria-labelledby=${this.#hasCharacterTabs ? "character-view-addons" : nothing}
            ?hidden=${this.#hasCharacterTabs && this.characterView === "profile"}>
            ${this.#hasCharacterTabs ? html`<h1 class="visually-hidden">${this.#characterName}</h1>` : nothing}
            <section class="addon-article" data-addon-article hidden aria-label=${this.#ui.t("shell.recordAddons")}></section>
          </div>
          <section class="addon-route" data-addon-route-outlet hidden aria-label=${this.#ui.t("shell.addonPage")}></section>
        </main>

        ${mobileNavigation(this.route, this.menuOpen, this.#toggleMenu)}
      </div>
      <codex-quick-search .campaign=${campaign} .registry=${this.#addons.contributions}
        .actorRole=${session.role} .currentHref=${this.#guard.href}
        .fallbackFocus=${this.#searchFallbackFocus}></codex-quick-search>
      <codex-entry-history .campaign=${campaign} .canEdit=${session.authenticated}></codex-entry-history>
    `;
  }

  protected override willUpdate(): void {
    // A different viewer must not keep a search over what the previous one saw.
    if (this.#session.authority !== this.#shownAuthority) this.#quickSearch?.hide(false);
  }

  protected override updated(changed: Map<PropertyKey, unknown>): void {
    const campaign = this.#campaign.campaign,
      authority = this.#session.authority;
    if (campaign !== undefined && (changed.has("route") || authority !== this.#shownAuthority))
      rememberRecentRecord(campaign, this.route, this.#session.role ?? "public");
    this.#shownAuthority = authority;
  }

  readonly #onBusyLeaseRequest = (event: Event): void => {
    if (!this.isConnected) return;
    event.stopPropagation();
    (event as CustomEvent<BusyLeaseRequest>).detail.grant(this.#busy.acquire());
  };

  get #quickSearch(): CodexQuickSearch | null {
    return this.querySelector<CodexQuickSearch>("codex-quick-search");
  }

  get #hasCharacterTabs(): boolean {
    return (
      this.route.kind === "record" &&
      this.route.page.collection === "characters" &&
      this.#addons.articleCount > 0 &&
      this.#addons.recordContext !== null
    );
  }

  /** The add-on tab's page heading; the add-ons show the name in their own layout. */
  get #characterName(): string {
    const context = this.#addons.recordContext;
    return isRecord(context) &&
      isRecord(context["value"]) &&
      typeof context["value"]["name"] === "string" &&
      context["value"]["name"].trim() !== ""
      ? context["value"]["name"]
      : uiText("Character");
  }

  #characterTabs() {
    if (!this.#hasCharacterTabs) return nothing;
    const role = this.#session.role ?? null;
    const contributions = role
      ? (this.#addons.contributions
          ?.list("article-section", role)
          .filter((active) => active.descriptor.config["collection"] === "characters") ?? [])
      : [];
    const addonLabel =
      contributions.length === 1
        ? activeContributionLabel(
            contributions[0]!,
            this.#ui.locale,
            this.#addons.contributions?.catalogs,
          )
        : this.#ui.t("shell.recordAddons");
    return html`<nav class="character-view-tabs record-tabs" role="tablist" aria-label=${uiText("Character view")}>
      ${(["profile", "addons"] as const).map(
        (view) => html`<button type="button" role="tab" id=${`character-view-${view}`}
        aria-controls=${`character-${view}-panel`} aria-selected=${this.characterView === view}
        tabindex=${this.characterView === view ? 0 : -1}
        @click=${() => this.#selectCharacterView(view)} @keydown=${this.#characterTabKey}>
        ${view === "profile" ? uiText("Profile") : addonLabel}
      </button>`,
      )}
    </nav>`;
  }

  #selectCharacterView(view: "profile" | "addons"): void {
    this.characterView = view;
    if (this.route.kind === "record") {
      try {
        window.sessionStorage.setItem(`codex:character-view:${this.route.key}`, view);
      } catch {
        /* The active view still works without storage. */
      }
    }
  }

  readonly #characterTabKey = (event: KeyboardEvent): void => {
    const list = (event.currentTarget as HTMLElement).closest<HTMLElement>('[role="tablist"]');
    if (list) navigateTabs(list, event);
  };

  #campaignTemplate() {
    const state = this.#campaign.state;
    if (state.state === "loading") {
      return html`<section class="loading-page" aria-live="polite">${uiArt("loading-seal", { className: "ui-art-seal" })}<p>${this.#ui.t("shell.openingCampaign")}</p></section>`;
    }
    if (state.state === "unavailable") {
      return html`
        <section class="unavailable-page">
          <p class="page-kicker">${this.#ui.t("shell.campaignArchive")}</p>
          <h1>${this.#ui.t("shell.campaignOpenFailed")}</h1>
          <p>${state.message}</p>
          <button type="button" @click=${this.#retryCampaign} ?disabled=${this.busy}>${this.#ui.t("shell.tryAgain")}</button>
        </section>
      `;
    }
    const campaign = state.campaign;
    const session = this.#session;
    const registry = this.#addons.contributions;
    const addons = this.#addons.state;
    switch (this.route.kind) {
      case "dm":
        return html`<codex-dm-dashboard .campaign=${campaign} .canManage=${session.canManage}
          .csrfToken=${session.auth?.authenticated ? session.auth.csrfToken : ""}
          .registry=${registry} .health=${this.#addons.health}
          .loading=${addons.state === "loading"}
          .degraded=${addons.state === "degraded" || (addons.state === "ready" && addons.failures > 0)}
          @dm-retry-addons=${this.#retryDmAddons}></codex-dm-dashboard>`;
      case "campaign-graph":
        return html`<codex-campaign-graph .campaign=${campaign} .mode=${this.route.mode}
          .registry=${registry} .actorRole=${session.role}></codex-campaign-graph>`;
      case "timeline":
        return html`<codex-timeline .campaign=${campaign} .canEdit=${session.authenticated} .busy=${this.busy}
          .registry=${registry} .actorRole=${session.role}></codex-timeline>`;
      case "map":
        return html`<codex-map .campaign=${campaign} .route=${this.route} .canEdit=${session.authenticated}
          .registry=${registry}
          .actorRole=${session.role}
          .canManageCampaign=${session.canManage} .busy=${this.busy}></codex-map>`;
      case "dashboard":
      case "party":
        return html`<codex-dashboard .campaign=${campaign} .partyOnly=${this.route.kind === "party"}
          .authenticated=${session.authenticated} .canManageCampaign=${session.canManage} .canEdit=${session.authenticated}
          .busy=${this.busy} @campaign-sign-in=${this.#showSignIn}
        ></codex-dashboard>`;
      case "search":
        return html`<codex-search .campaign=${campaign} .query=${this.route.query ?? ""} .registry=${registry}
          .actorRole=${session.role}></codex-search>`;
      case "settings":
        return html`<codex-settings
          .registry=${registry}
          .actorRole=${session.role}
          .addonTarget=${this.route.addonId}
          .category=${this.route.category}
          .addonPages=${session.canManage && registry !== undefined ? listBrowserNavigation(registry, "dm", this.#ui.locale) : []}
          .csrfToken=${session.auth?.authenticated ? session.auth.csrfToken : ""}
          .campaign=${campaign}
          .mapTarget=${this.route.mapParentId}
          .canManageCampaign=${session.canManage}
          .busy=${this.busy}
          .openPlayerPreview=${() => void session.openPreview()}
        ></codex-settings>`;
      case "collection":
      case "record":
      case "create":
        return html`<codex-record-page
          .campaign=${campaign}
          .registry=${registry}
          .actorRole=${session.role}
          .route=${this.route}
          .canEdit=${session.authenticated}
          .canManageVisibility=${session.canManage}
          .busy=${this.busy}
          @campaign-record-saved=${this.#onRecordSaved}
          @campaign-collection-view=${this.#onCollectionView}
          @campaign-sign-in=${this.#showSignIn}
        ></codex-record-page>`;
      case "addon":
        if (!session.authenticated) {
          return html`<section class="unavailable-page"><p class="page-kicker">${this.#ui.t("shell.addonPage")}</p><h1>${this.#ui.t("shell.signInAddon")}</h1><p>${this.#ui.t("shell.addonRoleHint")}</p></section>`;
        }
        if (this.#addons.routeCount === 0) {
          return html`<section class="loading-page">${uiArt("loading-seal", { className: "ui-art-seal" })}<p>${this.#ui.t("shell.openingAddon")}</p></section>`;
        }
        return nothing;
      case "not-found":
        return html`<section class="unavailable-page"><p class="page-kicker">${this.#ui.t("shell.campaignArchive")}</p><h1>${this.#ui.t("shell.pageMissing")}</h1><p>${this.#ui.t("shell.pageMissingHint")}</p><a class="primary-link" href="/">${this.#ui.t("shell.returnOverview")}</a></section>`;
    }
  }

  readonly #onContextMenu = (event: MouseEvent): void => {
    // Shift keeps the browser's own menu for copying, inspecting and the like.
    if (event.shiftKey || event.defaultPrevented) return;
    // Touch long-press can also fire a native contextmenu; the menu is already open.
    if (Date.now() - this.#longPressAt < 700) {
      event.preventDefault();
      return;
    }
    const keyboard = event.clientX === 0 && event.clientY === 0;
    const target = event.target as Element;
    const anchor = keyboard ? target.getBoundingClientRect() : undefined;
    if (
      this.#openRecordMenu(
        target,
        anchor ? { x: anchor.left, y: anchor.bottom } : { x: event.clientX, y: event.clientY },
      )
    )
      event.preventDefault();
  };

  /** The visible "⋮" of a card or a page opens the menu a right click would. */
  readonly #onMenuButton = (event: MouseEvent): void => {
    const button = (event.target as Element).closest<HTMLElement>(`[${recordMenuAttribute}]`);
    if (!button) return;
    event.preventDefault();
    const box = button.getBoundingClientRect();
    this.#openRecordMenu(button, { x: box.left, y: box.bottom + 4 });
  };

  #showHistory(entry?: EntryIdentity): void {
    this.querySelector<CodexEntryHistory>("codex-entry-history")?.show(entry);
  }

  /**
   * Opens the menu for a record link, the current record's header, or an
   * element whose view answers a context-menu request (map pins, timeline
   * cards, faction ranks).
   */
  #openRecordMenu(target: Element, point: { x: number; y: number }): boolean {
    const campaign = this.#campaign.campaign;
    if (campaign === undefined) return false;
    if (target.closest("input, textarea, select, [contenteditable], .ui-menu, dialog:modal"))
      return false;
    const canEdit = this.#session.authenticated;
    const writeBlocked = this.busy || this.#guard.editing ? uiText("menu.blocked") : "";
    const request = requestViewMenu(target, { point, canEdit, writeBlocked });
    const button = target.closest<HTMLElement>(`[${recordMenuAttribute}]`);
    const link = target.closest<HTMLAnchorElement>("a[href^='/']");
    const href = button?.getAttribute(recordMenuAttribute) ?? link?.getAttribute("href");
    let route = href ? parseAppRoute(href) : undefined;
    if (request.record)
      route = { kind: "record", page: request.record.page, key: request.record.key };
    if (
      route?.kind !== "record" &&
      this.route.kind === "record" &&
      target.closest(".record-masthead")
    )
      route = this.route;
    if (route?.kind !== "record") {
      if (
        this.route.kind === "record" &&
        this.route.page.collection === "factions" &&
        request.items.length === 0
      ) {
        const group = target.closest<HTMLElement>("[data-rank-chain]");
        const rank = group
          ? factionRankMenu(
              campaign,
              this.route.key,
              group.dataset["rankChain"] ?? "",
              group.dataset["rank"] ?? "",
              this.#menuActions(canEdit, writeBlocked),
            )
          : undefined;
        if (rank) {
          openContextMenu(document, point, rank.items, {
            title: rank.title,
            returnFocus: target.closest<HTMLElement>("[tabindex], button, a"),
          });
          return true;
        }
      }
      if (request.items.length === 0) return false;
      openContextMenu(document, point, request.items, {
        ...(request.title ? { title: request.title } : {}),
        returnFocus: target.closest<HTMLElement>("[tabindex], button, a"),
      });
      return true;
    }
    const menu = recordContextMenu(campaign, route.page, route.key, {
      ...this.#menuActions(canEdit, writeBlocked),
      opens:
        button !== null ||
        link !== null ||
        (this.route.kind === "record" &&
          this.route.page.id === route.page.id &&
          this.route.key === route.key),
      // A list keeps its place: the form opened from a card returns to it.
      returnTo: this.route.kind === "record" ? undefined : this.#guard.href,
    });
    if (!menu) return false;
    const extra = request.items;
    openContextMenu(
      document,
      point,
      extra.length
        ? [...menu.items, { ...extra[0]!, separator: true }, ...extra.slice(1)]
        : menu.items,
      {
        title: menu.title,
        returnFocus: button ?? link ?? target.closest<HTMLElement>("[tabindex], button, a"),
      },
    );
    return true;
  }

  #menuActions(canEdit: boolean, writeBlocked: string): RecordMenuActions {
    return {
      canEdit,
      canManageVisibility: this.#session.canManage,
      writeBlocked,
      navigate: (href) => {
        this.#guard.navigate(href);
      },
      openInNewTab: (href) => {
        // A preview tab shares its token with the new tab (see addressFor).
        if (isPlayerPreview()) window.open(addressFor(href), "_blank");
        else window.open(new URL(href, window.location.href).href, "_blank", "noopener");
      },
      copy: (text, done) => {
        navigator.clipboard.writeText(text).then(
          () => this.#notify(done),
          () => this.#notify(uiText("menu.copyFailed")),
        );
      },
      history: (entry) => this.#showHistory(entry),
      note: ({ title, label, optional, done, write }) =>
        openNoteDialog(document, {
          title,
          label,
          ...(optional === undefined ? {} : { optional }),
          save: async (words) => {
            const result = await this.#writes.save("notebook", write(words));
            if (result.ok) this.#notify(done);
            return result;
          },
        }),
      notebook: (write, done) => {
        void this.#writes
          .save("notebook", write)
          .then((result) => this.#notify(result.ok ? done : result.message));
      },
      patch: (collection, record, fields, done, extra) => {
        void this.#writes
          .save("record-patch", { collection, base: record, fields, ...extra })
          .then((result) => this.#notify(result.ok ? done : result.message));
      },
    };
  }

  #notify(message: string): void {
    clearTimeout(this.#contextNoticeTimer);
    this.contextNotice = message;
    this.#contextNoticeTimer = setTimeout(() => {
      this.contextNotice = "";
    }, 4000);
  }

  /** The guard accepted a new address. */
  #navigated(href: string): void {
    if (this.#refusal !== "" && this.errorMessage === this.#refusal) this.errorMessage = "";
    this.#refusal = "";
    this.menuOpen = false;
    if (href !== this.#recordSaveDestination) this.recordSaved = "";
    if (this.#quickSearch?.isOpen) this.#quickSearch.hide(false);
    this.route = parseAppRoute(href);
    this.characterView = preferredCharacterView(href);
    // Another page opens at its top; a query change keeps the reader's place.
    const path = href.split("?")[0]!;
    const scroll = path !== this.#shownPath;
    this.#shownPath = path;
    void this.updateComplete.then(() => {
      if (scroll) window.scrollTo({ top: 0, behavior: "instant" });
      this.#addons.refresh();
    });
  }

  /** The confirmation stays visible on the page the saved form returns to. */
  readonly #onRecordSaved = (event: CustomEvent<CampaignRecordSavedDetail>): void => {
    this.#recordSaveDestination = canonicalAppHref(event.detail.destination);
    this.recordSaved = event.detail.notice ?? uiText("save.entrySaved");
  };

  /** A collection's filters changed; the address follows without a navigation. */
  readonly #onCollectionView = (event: CustomEvent<{ href: string }>): void => {
    const route = parseAppRoute(event.detail.href);
    if (
      route.kind !== "collection" ||
      this.route.kind !== "collection" ||
      route.page.id !== this.route.page.id
    )
      return;
    this.#guard.replace(event.detail.href);
    this.route = route;
  };

  readonly #retryDmAddons = (): void => {
    const signal = this.#session.signal;
    if (!this.#session.canManage || this.busy || signal === undefined) return;
    void this.#addons.retry(signal);
  };

  readonly #showSignIn = async (): Promise<void> => {
    if (this.#session.authenticated) return;
    if (this.mobileViewport) this.menuOpen = true;
    await this.updateComplete;
    await this.querySelector<CodexAccountMenu>("codex-account-menu")?.openSignIn();
  };

  readonly #onViewportChange = (): void => {
    this.mobileViewport = this.#mobileMedia.matches;
    if (!this.mobileViewport) this.menuOpen = false;
  };

  readonly #focusContent = (event: Event): void => {
    event.preventDefault();
    this.menuOpen = false;
    void this.updateComplete.then(() => {
      const content = this.querySelector<HTMLElement>("#campaign-content");
      content?.focus();
      content?.scrollIntoView();
    });
  };

  readonly #toggleMenu = (): void => {
    if (this.menuOpen) {
      this.#closeMenu();
      return;
    }
    this.menuOpen = true;
    void this.updateComplete.then(() =>
      this.querySelector<HTMLElement>(".sidebar-search")?.focus(),
    );
  };

  readonly #closeMenu = (): void => {
    this.menuOpen = false;
    void this.updateComplete.then(() =>
      this.querySelector<HTMLElement>("[data-menu-toggle]")?.focus(),
    );
  };

  readonly #onKeyDown = (event: KeyboardEvent): void => {
    if (event.defaultPrevented || event.isComposing) return;
    if (event.key === "Escape" && this.menuOpen) {
      event.preventDefault();
      this.#closeMenu();
    } else if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "k") {
      event.preventDefault();
      if (this.#quickSearch?.isOpen) this.#quickSearch.hide();
      else this.#openQuickSearch();
    }
  };

  readonly #openQuickSearch = (event?: MouseEvent): void => {
    if (
      event &&
      (event.button !== 0 || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey)
    )
      return;
    if (this.#campaign.campaign === undefined) return;
    event?.preventDefault();
    this.#quickSearch?.show();
    this.menuOpen = false;
  };

  readonly #searchFallbackFocus = (): HTMLElement | null =>
    this.querySelector<HTMLElement>(this.mobileViewport ? "[data-menu-toggle]" : ".sidebar-search");

  readonly #dismissError = (): void => {
    this.errorMessage = "";
  };

  readonly #retryCampaign = (): void => {
    const signal = this.#session.signal;
    if (signal !== undefined) void this.#campaign.reload(signal);
  };
}

function preferredCharacterView(href: string): "profile" | "addons" {
  const route = parseAppRoute(href);
  if (route.kind === "record" && route.editing) return "profile";
  try {
    if (
      route.kind === "record" &&
      route.page.collection === "characters" &&
      window.sessionStorage.getItem(`codex:character-view:${route.key}`) === "addons"
    )
      return "addons";
  } catch {
    /* Default to the profile when browser storage is unavailable. */
  }
  return "profile";
}

if (!customElements.get("codex-app")) {
  customElements.define("codex-app", CodexApp);
}
