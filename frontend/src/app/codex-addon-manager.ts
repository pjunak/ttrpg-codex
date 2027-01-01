import { formText } from "../core/forms.js";
import "./codex-runtime-diagnostics.js";
import { LitElement, html, nothing } from "lit";
import { repeat } from "lit/directives/repeat.js";
import { uiIcon } from "../ui/icons/index.js";
import type { BrowserContributionRegistry } from "../addons/browser-sdk.js";
import type { BrowserRole } from "../addons/generation-manager.js";
import { AddonContributionsController } from "./addon-contributions-controller.js";
import { confirmDiscardUnsavedEdit } from "./unsaved-edit.js";
import {
  AddonAdminClient,
  localizedManifestText,
  type AddonReview,
  type AddonSnapshot,
} from "../core/addon-admin.js";
import {
  UiLocalizationController,
  uiSourceLabel,
  uiText,
  type MessageKey,
} from "./ui-localization.js";
import { uiRequestError } from "./ui-errors.js";
import "./codex-addon-install.js";
import "./codex-addon-schema-upgrade.js";
import "./codex-package-storage.js";
import { AddonGitHubController, githubError } from "./addon-github-controller.js";
import { AddonGitHubClient, type GitHubDiscovery } from "../core/addon-github.js";
import {
  availableUpdates,
  isDataBlocker,
  updateAll,
  updatePlan,
  type UpdateAllResult,
  type UpdateAttention,
  type UpdateIssue,
} from "./addon-update-all.js";
import { githubTokenHelp } from "./github-access.js";
import { githubCandidateDetails, githubCandidateVersion } from "./github-candidate-details.js";
import {
  type CodexAddonConfiguration,
  type ConfigurationAddon,
} from "./codex-addon-configuration.js";
import type { ServiceSelections } from "../core/addon-configuration.js";
import "./codex-addon-configuration.js";
import "./codex-addon-settings.js";
import type { InstalledGeneration } from "../core/addon-admin.js";
import type { AddonDisableReview } from "../core/addon-disable.js";
import type { AddonUninstallReview } from "../core/addon-uninstall.js";
import { HostRequestError } from "../core/api.js";
import { UIControlsController } from "../ui/controller.js";
import { openContextMenu } from "../ui/context-menu.js";
import { AdminRequestController } from "./admin-request-controller.js";

export class CodexAddonManager extends LitElement {
  static override properties = {
    csrfToken: { attribute: false },
    snapshots: { state: true },
    review: { state: true },
    removal: { state: true },
    disabling: { state: true },
    message: { state: true },
    grants: { state: true },
    registry: { attribute: false },
    actorRole: { attribute: false },
    canManage: { attribute: false },
    addonTarget: { attribute: false },
    installOpen: { state: true },
    installTarget: { state: true },
    staged: { state: true },
    activeTab: { state: true },
    configurationAddons: { state: true },
    configurationError: { state: true },
    services: { state: true },
    automaticCleanup: { state: true },
    updateSummary: { state: true },
  };
  declare csrfToken: string;
  declare registry: BrowserContributionRegistry | undefined;
  declare actorRole: BrowserRole | undefined;
  declare canManage: boolean;
  declare addonTarget: string | null | undefined;
  readonly #contributions = new AddonContributionsController(this, () => ({
    registry: this.registry,
    role: this.actorRole,
  }));
  declare private activeTab: string;
  declare private configurationError: string;
  declare private configurationAddons: readonly ConfigurationAddon[];
  declare private services: ServiceSelections | undefined;
  declare private automaticCleanup: boolean;
  #visibleTab = "";
  #inventoryLoaded = false;
  declare private snapshots: AddonSnapshot[];
  declare private review: AddonReview | undefined;
  declare private removal: AddonUninstallReview | undefined;
  declare private disabling: AddonDisableReview | undefined;
  #disableOpener: HTMLElement | null = null;
  declare private message: string;
  declare private grants: string[];
  readonly #requests = new AdminRequestController(this);
  declare private installOpen: boolean;
  declare private installTarget: string;
  declare private staged: InstalledGeneration | undefined;
  /** The last Update all run: what it updated and what still needs the DM. */
  declare private updateSummary: UpdateAllResult | undefined;
  #focusSummary = false;
  #updatingAll = false;
  #opener: HTMLElement | null = null;
  #installBusy = false;
  #configurationBusy = false;
  get #busy(): boolean {
    return (
      this.#requests.pending || this.#github.pending || this.#installBusy || this.#configurationBusy
    );
  }
  readonly #ui = new UiLocalizationController(this);
  readonly #github = new AddonGitHubController(
    this,
    () => this.csrfToken,
    (key, parameters) => this.#ui.t(key, parameters),
  );
  constructor() {
    super();
    new UIControlsController(this);
    this.activeTab = "";
    this.configurationAddons = [];
    this.configurationError = "";
    this.automaticCleanup = false;
    this.canManage = false;
    this.snapshots = [];
    this.review = undefined;
    this.message = "";
    this.grants = [];
    this.installOpen = false;
    this.installTarget = "";
  }
  protected override createRenderRoot() {
    return this;
  }
  override connectedCallback(): void {
    super.connectedCallback();
    this.#inventoryLoaded = false;
    this.requestUpdate();
  }
  override disconnectedCallback(): void {
    this.#installBusy = false;
    this.#configurationBusy = false;
    this.installOpen = false;
    this.staged = undefined;
    this.review = undefined;
    this.removal = undefined;
    this.disabling = undefined;
    this.updateSummary = undefined;
    super.disconnectedCallback();
  }
  protected override willUpdate(changed: Map<PropertyKey, unknown>): void {
    if (changed.has("addonTarget")) this.activeTab = this.addonTarget ?? "";
    if (changed.has("canManage")) {
      this.configurationAddons = [];
      this.services = undefined;
      this.configurationError = "";
      this.#requests.reset();
      this.#inventoryLoaded = false;
      this.snapshots = [];
      this.review = undefined;
      this.removal = undefined;
      this.disabling = undefined;
      this.#github.reset();
      this.updateSummary = undefined;
      this.#installBusy = false;
      this.installOpen = false;
      this.staged = undefined;
      this.#configurationBusy = false;
      this.#requests.error = "";
      this.message = "";
    }
    if (this.isConnected && this.canManage && !this.#inventoryLoaded && !this.#busy) {
      this.#inventoryLoaded = true;
      void this.#run(async (client) => {
        this.snapshots = await client.inventory();
        await this.#github.refresh();
      }, false);
    }
  }
  protected override updated(changed: Map<PropertyKey, unknown>): void {
    const selected = this.#selectedTab();
    if (selected !== this.#visibleTab) {
      this.#visibleTab = selected;
      this.querySelector<HTMLElement>(".addon-settings-tabs [aria-selected=true]")?.scrollIntoView({
        block: "nearest",
        inline: "nearest",
      });
    }
    const dialog = this.querySelector<HTMLDialogElement>(".addon-install-dialog");
    if (dialog && !dialog.open) {
      dialog.showModal();
      dialog.querySelector<HTMLElement>("h3")?.focus();
    }
    if (
      (changed.has("disabling") && this.disabling) ||
      (changed.has("review") && this.review) ||
      (changed.has("removal") && this.removal)
    ) {
      this.querySelector(".addon-review")?.scrollIntoView({ block: "start" });
      this.querySelector<HTMLElement>("#addon-review-title")?.focus({ preventScroll: true });
    }
    if (changed.has("updateSummary") && this.updateSummary && this.#focusSummary) {
      this.#focusSummary = false;
      this.querySelector<HTMLElement>("#addon-update-summary-title")?.focus();
    }
  }

  #tabs(): ConfigurationAddon[] {
    const addons = new Map(this.configurationAddons.map((addon) => [addon.id, addon])),
      catalogs = this.registry?.catalogs.entries() ?? [];
    for (const active of this.#contributions.list("settings")) {
      if (!addons.has(active.addonId))
        addons.set(active.addonId, {
          id: active.addonId,
          name:
            catalogs.find((entry) => entry.addonId === active.addonId)?.addonName || active.addonId,
        });
    }
    return [
      ...(this.canManage ? [{ id: "", name: this.#ui.t("addons.management") }] : []),
      ...[...addons.values()]
        .sort((a, b) => a.id.localeCompare(b.id))
        .map((addon) => ({ ...addon, name: this.#addonName(addon.id, addon.name) })),
    ];
  }
  #selectedTab(tabs = this.#tabs()): string {
    return tabs.some((tab) => tab.id === this.activeTab) ? this.activeTab : (tabs[0]?.id ?? "");
  }
  #selectTab(id: string): void {
    this.activeTab = id;
  }
  protected override render() {
    const t = this.#ui.t.bind(this.#ui),
      tabs = this.#tabs(),
      selected = this.#selectedTab(tabs),
      // A strip with one tab is noise: management alone needs no tabs.
      tabbed = tabs.length > 1;
    const addonIds = [
      ...new Set(this.#contributions.list("settings").map((active) => active.addonId)),
    ].sort();
    return html`<section class="settings-ledger addon-manager" aria-busy=${this.#busy}>
      <header class="settings-ledger-heading"><div><span class="settings-category-mark" aria-hidden="true">${uiIcon("addons")}</span><div><h2>${t("addons.title")}</h2><p>${t(this.canManage ? "addons.intro" : "addons.settingsIntro")}</p></div></div></header>
      ${
        tabbed
          ? html`<div class="addon-settings-tabs" role="tablist" data-ui-tabs aria-label=${t("addons.title")}>
        ${repeat(
          tabs,
          (tab) => tab.id,
          (
            tab,
          ) => html`<button type="button" role="tab" id=${`addon-tab-${tab.id ? "addon-" + tab.id : "management"}`} data-addon-tab=${tab.id}
          aria-selected=${tab.id === selected} aria-controls=${tab.id ? "addon-settings-panel" : "addon-management-panel"} tabindex=${tab.id === selected ? 0 : -1}
          @click=${() => this.#selectTab(tab.id)}>${tab.name}</button>`,
        )}
      </div>`
          : nothing
      }
      ${this.#missingSettings(tabs.map((tab) => tab.id))}
        ${this.#requests.error && !this.installOpen ? html`<p role="alert">${this.#requests.error}</p><button ?disabled=${this.#busy} @click=${() => this.#checkUpdates()}>${t("github.retry")}</button>` : nothing}
        ${this.#github.error ? html`<p role="alert">${this.#github.error}</p>` : nothing}
        ${this.message || this.#github.message ? html`<p role="status">${this.#github.message || this.message}</p>` : nothing}
      ${this.canManage && !this.configurationAddons.some((addon) => addon.id === selected) && this.configurationError ? html`<p role="alert">${this.configurationError}</p><button ?disabled=${this.#busy} @click=${() => this.querySelector<CodexAddonConfiguration>("codex-addon-configuration")?.refresh()}>${t("configuration.refresh")}</button>` : nothing}
      ${!tabs.length && !this.addonTarget ? html`<p>${t("addons.settingsEmpty")}</p>` : nothing}
      ${
        this.canManage
          ? html`<div id="addon-management-panel" role=${tabbed ? "tabpanel" : nothing} aria-labelledby=${tabbed ? "addon-tab-management" : nothing} tabindex=${tabbed ? 0 : nothing} ?hidden=${selected !== ""}>
        <div class="addon-actions addon-toolbar"><button ?disabled=${this.#busy} @click=${() => this.#checkUpdates()}>${t(this.#github.pending ? "github.checking" : "github.check")}</button>
          ${availableUpdates(this.#github.results).length > 1 ? html`<button ?disabled=${this.#busy} @click=${() => this.#updateAll()}>${t(this.#updatingAll ? "github.updatingAll" : "github.updateAll")}</button>` : nothing}
          <button data-ui-variant="primary" ?disabled=${this.#busy} @click=${() => this.#openInstall()}>${t("github.add")}</button></div>
        ${this.updateSummary ? this.#updateSummaryPanel(this.updateSummary) : nothing}
        ${this.installOpen ? this.#installDialog() : nothing}
        ${this.removal ? this.#uninstallPanel(this.removal) : nothing}
        ${this.disabling ? this.#disablePanel(this.disabling) : nothing}
        ${this.#requests.pending && !this.snapshots.length ? html`<p role="status">${t("addons.loading")}</p>` : !this.snapshots.length ? html`<p>${t("addons.empty")}</p>` : nothing}
        <div class="addon-list">${repeat(
          this.snapshots,
          (snapshot) => snapshot.state.addonId,
          (snapshot) => this.#addonRow(snapshot),
        )}</div>
        <codex-package-storage .csrfToken=${this.csrfToken}
          @package-storage-mode=${(event: CustomEvent<boolean>) => {
            this.automaticCleanup = event.detail;
          }}
          .inventoryRevision=${JSON.stringify(this.snapshots.map((snapshot) => [snapshot.state, snapshot.generations.map((item) => item.generationId)]))}></codex-package-storage>
        ${this.#tokens()}
      </div>`
          : nothing
      }
      <div id="addon-settings-panel" role=${tabbed ? "tabpanel" : nothing} aria-labelledby=${tabbed && selected ? `addon-tab-addon-${selected}` : nothing} tabindex=${tabbed ? 0 : nothing} ?hidden=${!selected}>
        ${selected ? html`<h3>${tabs.find((tab) => tab.id === selected)?.name}</h3>` : nothing}
        ${
          this.canManage
            ? html`<codex-addon-configuration .csrfToken=${this.csrfToken} .addonId=${selected} .manifestText=${this.#translate} .disabled=${this.#requests.pending || this.#github.pending || this.#installBusy}
          @addon-configuration-error=${(event: CustomEvent<string>) => {
            this.configurationError = event.detail;
          }}
          @addon-configuration-discovered=${(event: CustomEvent<readonly ConfigurationAddon[]>) => {
            this.configurationAddons = event.detail;
          }}
          @addon-services-discovered=${(event: CustomEvent<ServiceSelections>) => {
            this.services = event.detail;
          }}
          @addon-lifecycle-request=${(event: Event) => {
            if (!this.#confirmLifecycle()) event.preventDefault();
          }}
          .inventoryRevision=${JSON.stringify(this.snapshots.map((snapshot) => [snapshot.state, snapshot.generations.map((generation) => generation.generationId)]))}
          @addon-configuration-busy=${(event: CustomEvent<boolean>) => {
            this.#configurationBusy = event.detail;
            if (event.detail) {
              this.review = undefined;
              this.removal = undefined;
            }
            this.requestUpdate();
          }}
          @addon-configuration-applied=${() => {
            this.review = undefined;
            void this.#reloadInventory();
          }}></codex-addon-configuration>`
            : nothing
        }
        ${repeat(
          addonIds,
          (id) => id,
          (id) =>
            html`<div data-addon-settings=${id} ?hidden=${id !== selected}>${this.#settings(id, id === selected)}</div>`,
        )}
      </div>
    </section>`;
  }
  #openInstall(target = ""): void {
    if (this.#busy) return;
    this.#opener = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    this.installTarget = target;
    this.installOpen = true;
    this.staged = undefined;
    this.review = undefined;
    this.removal = undefined;
    this.disabling = undefined;
    this.#requests.error = "";
  }
  #closeInstall(force = false): void {
    if (this.#busy && !force) return;
    if (!force && this.review) {
      const review = this.review;
      void this.#run(async (client) => {
        await client.cancelReview(review);
        this.#closeInstall(true);
        this.snapshots = await client.inventory();
      }, false);
      return;
    }
    this.querySelector<HTMLDialogElement>(".addon-install-dialog")?.close();
    this.installOpen = false;
    this.review = undefined;
    this.staged = undefined;
    void this.updateComplete.then(() => {
      (this.#opener?.isConnected
        ? this.#opener
        : this.querySelector<HTMLElement>(`[data-ui-variant="primary"]`)
      )?.focus();
    });
  }
  #installDialog() {
    const t = this.#ui.t.bind(this.#ui);
    return html`<dialog class="addon-install-dialog" data-ui-dialog aria-labelledby="addon-install-title" @cancel=${(
      event: Event,
    ) => {
      event.preventDefault();
      this.#closeInstall();
    }}>
      <header><h3 id="addon-install-title" tabindex="-1">${t(this.review || this.staged || this.#requests.pending ? "addons.review" : this.installTarget ? "github.editSource" : "github.add")}</h3></header>
      <div class="addon-dialog-body">
      ${this.#requests.error ? html`<p role="alert">${this.#requests.error}</p>` : nothing}
      ${
        this.review
          ? this.#reviewPanel(this.review)
          : this.staged || this.#requests.pending
            ? html`<p role="status">${t(this.#requests.pending ? "github.preparing" : "github.staged")}</p>
        ${this.staged && !this.#requests.pending ? html`<button ?disabled=${this.#busy} @click=${() => this.#loadReview()}>${t("addons.review")}</button>` : nothing}`
            : html`
        <codex-addon-install .csrfToken=${this.csrfToken} .target=${this.installTarget} .status=${this.#github.status}
          .link=${this.#github.status?.sources.find((link) => link.addonId === this.installTarget)} .disabled=${this.#requests.pending || this.#github.pending}
          @addon-install-busy=${(event: CustomEvent<boolean>) => {
            this.#installBusy = event.detail;
            this.requestUpdate();
          }}
          @addon-package-staged=${(event: CustomEvent<InstalledGeneration>) => {
            this.staged = event.detail;
            this.#loadReview();
          }}
          @addon-source-saved=${() => {
            this.#closeInstall();
            void this.#github.checkAll();
          }}></codex-addon-install>`
      }
      </div>
      ${!this.review ? html`<footer><button ?disabled=${this.#busy} @click=${() => this.#closeInstall()}>${t("github.close")}</button></footer>` : nothing}
    </dialog>`;
  }
  #loadReview(): void {
    const generation = this.staged;
    if (!generation) return;
    void this.#run(async (client) => {
      this.snapshots = await client.inventory();
      this.review = await client.review(generation.addonId, generation.generationId);
      this.grants = [...new Set([...this.review.required, ...this.review.suggested])];
      await this.#github.refresh();
    });
  }
  #checkUpdates(): void {
    void this.#run(async (client) => {
      this.updateSummary = undefined;
      this.snapshots = await client.inventory();
      await this.#github.checkAll();
    }, false);
  }
  #checkResult(addonId: string) {
    const result = this.#github.results[addonId];
    if (result === undefined) return nothing;
    return html`<div class="github-source">${typeof result === "string" ? html`<p role="alert">${result}</p>` : this.#candidates(result, addonId)}</div>`;
  }
  #source(addonId: string) {
    const t = this.#ui.t.bind(this.#ui),
      link = this.#github.status?.sources.find((link) => link.addonId === addonId);
    return html`<section class="addon-row-section"><h4>${t("github.updateSource")}</h4>
      ${
        link
          ? html`<p><a href=${`https://github.com/${link.source.repo}`} target="_blank" rel="noreferrer">${link.source.repo}</a> · ${t(link.source.channel === "actions" ? "github.actions" : "github.release")}</p>
          <p>${t("github.token")}: ${t(this.#github.status?.credentials.repositories.includes(link.source.repo) ? "github.scopedToken" : `github.token.${this.#github.status?.credentials.defaultSource ?? "none"}`)}</p>`
          : html`<p>${t("github.manualSource")}</p>`
      }
      <div class="addon-actions"><button ?disabled=${this.#busy} @click=${() => this.#openInstall(addonId)}>${t(link ? "github.editSource" : "github.connectSource")}</button>
        ${link ? html`<button ?disabled=${this.#busy} @click=${() => this.#github.unlink(link)}>${t("github.unlink")}</button>` : nothing}</div>
    </section>`;
  }
  /** Which active add-ons this one uses and is used by, from the service graph. */
  #links(addonId: string) {
    const t = this.#ui.t.bind(this.#ui),
      rows = this.services?.services.filter((row) => row.active) ?? [];
    const uses = new Set<string>(),
      usedBy = new Set<string>();
    let missing = false;
    for (const row of rows) {
      if (row.requirement.consumerAddonId === addonId) {
        for (const provider of row.resolution.providers)
          if (provider !== addonId) uses.add(provider);
        if (row.requirement.required && row.resolution.status !== "resolved") missing = true;
      } else if (row.resolution.providers.includes(addonId)) {
        usedBy.add(row.requirement.consumerAddonId);
      }
    }
    if (!uses.size && !usedBy.size && !missing) return nothing;
    const names = (ids: Set<string>) => [...ids].map((id) => this.#name(id)).join(", ");
    return html`<p class="addon-row-links">
      ${uses.size ? html`<span>${t("addons.uses", { names: names(uses) })}</span>` : nothing}
      ${usedBy.size ? html`<span>${t("addons.usedBy", { names: names(usedBy) })}</span>` : nothing}
      ${missing ? html`<span class="addon-chip" data-tone="danger">${t("addons.missingService")}</span>` : nothing}
    </p>`;
  }
  #name(addonId: string): string {
    return this.#addonName(addonId, this.#shown(addonId)?.name || addonId);
  }
  /** The generation an add-on's row shows: the active one, else the newest. */
  #shown(addonId: string) {
    const snapshot = this.snapshots.find((item) => item.state.addonId === addonId);
    const active = snapshot?.generations.find(
      (generation) => generation.generationId === snapshot.state.activeGenerationId,
    );
    return active ?? snapshot?.generations[0];
  }
  /**
   * An add-on's manifest text, such as `manifest.description`, in the reader's
   * language: from the generation its row shows, else from the active add-on's
   * catalog, which adds language packs and is all that a reader who cannot
   * manage add-ons gets.
   * Undefined means the manifest's English.
   */
  #manifestText(addonId: string, key: string): string | undefined {
    const shown = this.#shown(addonId);
    return (
      (shown && localizedManifestText(shown.manifestTexts, key, this.#ui.locale)) ??
      this.registry?.catalogs.manifestText(addonId, key, this.#ui.locale)
    );
  }
  readonly #translate = (addonId: string, key: string) => this.#manifestText(addonId, key);
  #addonName(addonId: string, english: string): string {
    return this.#manifestText(addonId, "manifest.name") ?? english;
  }
  /** The packages one check found. A single update is installed from the row's own button. */
  #candidates(result: GitHubDiscovery, addonId: string) {
    const t = this.#ui.t.bind(this.#ui),
      several = result.candidates.length > 1;
    return html`<div class="github-candidates">${!result.candidates.length ? html`<p role="status">${t("github.noPackage")}</p>` : nothing}
      <ul>${result.candidates.map(
        (candidate) =>
          html`<li><div class="github-candidate-info">${githubCandidateDetails(
            candidate,
            result.source,
            t,
            this.#ui.locale,
            {
              label: t(candidate.active ? "github.current" : "github.available"),
              showName: several,
            },
          )}</div>${
            candidate.active || !several
              ? nothing
              : html`
        <button ?disabled=${this.#busy} @click=${() => this.#stageCandidate(result, candidate.id, addonId)}>${t("update.action")}</button>`
          }</li>`,
      )}</ul></div>`;
  }
  #stageCandidate(result: GitHubDiscovery, candidateId: string, addonId: string): void {
    this.#openInstall();
    void this.#run(async (client) => {
      this.staged = await new AddonGitHubClient(this.csrfToken, client.signal).stage(
        result.source,
        candidateId,
        addonId,
      );
      this.snapshots = await client.inventory();
      this.review = await client.review(this.staged.addonId, this.staged.generationId);
      this.grants = [...new Set([...this.review.required, ...this.review.suggested])];
    });
  }
  /**
   * Updates every checked add-on that asks for nothing new, then lists each
   * one that still needs the DM (new permissions, saved data, a blocker or a
   * failure) with the action that continues it.
   */
  #updateAll(): void {
    const plan = updatePlan(this.#github.results);
    if (!this.#confirmLifecycle()) return;
    this.#updatingAll = true;
    void this.#run(async (client) => {
      this.updateSummary = undefined;
      const github = new AddonGitHubClient(this.csrfToken, client.signal);
      const result = await updateAll(
        plan.targets,
        {
          stage: (target) =>
            github.stage(target.discovery.source, target.candidateId, target.addonId),
          review: (addonId, generationId) => client.review(addonId, generationId),
          activate: (review, grants) => client.activate(review, grants),
        },
        client.signal,
      );
      for (const addonId of result.updated) this.#github.clear(addonId);
      this.#focusSummary = true;
      this.updateSummary = {
        updated: result.updated,
        attention: [...result.attention, ...plan.attention],
      };
      this.snapshots = await client.inventory();
    }).finally(() => {
      this.#updatingAll = false;
      this.requestUpdate();
    });
  }
  #updateSummaryPanel(summary: UpdateAllResult) {
    const t = this.#ui.t.bind(this.#ui);
    return html`<section class="addon-update-summary" aria-labelledby="addon-update-summary-title">
      <header><h3 id="addon-update-summary-title" tabindex="-1">${t("github.summaryTitle")}</h3>
        <button @click=${() => {
          this.updateSummary = undefined;
        }}>${t("github.summaryDismiss")}</button></header>
      <p>${summary.updated.length ? t("github.updatedAll", { names: summary.updated.map((id) => this.#name(id)).join(", ") }) : t("github.nothingUpdated")}</p>
      ${
        summary.attention.length
          ? html`<h4>${t("github.needsAttention")}</h4><ul>${summary.attention.map(
              (item) => html`<li data-update-attention=${item.addonId}>
            <div><strong>${this.#name(item.addonId)}</strong><span>${this.#issueText(item.issue)}</span></div>${this.#issueAction(item)}</li>`,
            )}</ul>`
          : nothing
      }
    </section>`;
  }
  #issueText(issue: UpdateIssue): string {
    const t = this.#ui.t.bind(this.#ui);
    switch (issue.kind) {
      case "permissions":
        return t("github.issuePermissions", { permissions: issue.permissions.join(", ") });
      case "data":
        return t("github.issueData");
      case "blocked":
        return [...new Set(issue.codes.map(blockerMessage))].join(" ");
      case "disabled":
        return t("github.issueDisabled");
      case "failed":
        return `${t("github.issueFailed")} ${githubError(issue.error, t)}`;
      case "choose":
        return t("github.issueChoose");
      case "unchecked":
        return `${t("github.issueUnchecked")} ${issue.message}`;
    }
  }
  /** Continues one update from the summary: its review, a retry or its package list. */
  #issueAction(item: UpdateAttention) {
    const t = this.#ui.t.bind(this.#ui),
      discovery = this.#github.results[item.addonId],
      found = discovery && typeof discovery !== "string" ? discovery : undefined,
      update = found?.candidates.find((candidate) => !candidate.active),
      staged = this.snapshots
        .find((snapshot) => snapshot.state.addonId === item.addonId)
        ?.generations.some((generation) => generation.generationId === item.generationId);
    if (item.generationId && staged)
      return html`<button data-ui-variant="primary" ?disabled=${this.#busy} @click=${() => this.#prepare(item.addonId, item.generationId!)}>${t("addons.reviewUpdate")}</button>`;
    if (item.issue.kind === "choose")
      return html`<button ?disabled=${this.#busy} @click=${() => this.#showPackages(item.addonId)}>${t("github.showPackages")}</button>`;
    if (found && update && found.candidates.length === 1)
      return html`<button ?disabled=${this.#busy} @click=${() => this.#stageCandidate(found, update.id, item.addonId)}>${t(item.issue.kind === "failed" ? "github.retry" : "addons.reviewUpdate")}</button>`;
    return nothing;
  }
  #showPackages(addonId: string): void {
    const row = this.querySelector<HTMLElement>(`[data-addon-id="${CSS.escape(addonId)}"]`);
    row?.scrollIntoView({ block: "start" });
    row?.querySelector<HTMLElement>(".github-candidates button")?.focus({ preventScroll: true });
  }
  /** A reviewed update the summary was waiting for is now active. */
  #settled(review: AddonReview): void {
    const summary = this.updateSummary;
    const waiting = (item: UpdateAttention) =>
      item.addonId === review.addonId &&
      (!item.generationId || item.generationId === review.generationId);
    if (!summary?.attention.some(waiting)) return;
    this.updateSummary = {
      updated: [...summary.updated, review.addonId],
      attention: summary.attention.filter((item) => item.addonId !== review.addonId),
    };
  }
  #tokens() {
    const status = this.#github.status,
      t = this.#ui.t.bind(this.#ui);
    if (!status) return nothing;
    return html`<details class="github-tokens"><summary>${t("github.tokens")}</summary><p>${t("github.tokenHint")}</p>
      <p>${t("github.defaultToken")}: ${t(`github.token.${status.credentials.defaultSource}`)}</p>
      <form class="addon-source-form" @submit=${(event: SubmitEvent) => {
        event.preventDefault();
        if (this.#busy) return;
        const form = event.currentTarget as HTMLFormElement,
          data = new FormData(form),
          input = form.querySelector<HTMLInputElement>('input[name="token"]');
        if (input) input.value = "";
        void this.#github.token(formText(data, "repo"), formText(data, "token"));
      }}><label>${t("github.tokenScope")}<input name="repo" maxlength="250" placeholder=${t("github.defaultToken")} ?disabled=${this.#busy}></label>
        <label>${t("github.token")}<input name="token" type="password" required minlength="8" maxlength="255" autocomplete="new-password" ?disabled=${this.#busy}></label><button ?disabled=${this.#busy}>${t("github.saveToken")}</button></form>
      <ul>${(status.credentials.defaultSource === "stored"
        ? ["", ...status.credentials.repositories]
        : status.credentials.repositories
      ).map(
        (repo) => html`<li>${repo || t("github.defaultToken")}
        <button ?disabled=${this.#busy} @click=${() => this.#github.token(repo, "")}>${t("github.removeToken")}</button></li>`,
      )}</ul>
      <details><summary>${t("github.tokenInstructions")}</summary>${githubTokenHelp(t)}</details></details>`;
  }
  #missingSettings(addonIds: readonly string[]) {
    return this.activeTab && !addonIds.includes(this.activeTab)
      ? html`<p role="status">${this.#ui.t("addons.settingsUnavailable")}</p>`
      : nothing;
  }
  #settings(addonId: string, active: boolean) {
    return html`<codex-addon-settings .registry=${this.registry} .actorRole=${this.actorRole} .addonId=${addonId}
      .active=${active} ?inert=${this.#busy}></codex-addon-settings>`;
  }
  #addonRow(snapshot: AddonSnapshot) {
    const t = this.#ui.t.bind(this.#ui),
      state = snapshot.state;
    const active = snapshot.generations.find(
      (generation) => generation.generationId === state.activeGenerationId,
    );
    // Generations are newest first; an inactive add-on shows its newest package.
    const shown = active ?? snapshot.generations[0];
    const discovery = this.#github.results[state.addonId];
    const found = discovery && typeof discovery !== "string" ? discovery : undefined;
    const update = found?.candidates.find((candidate) => !candidate.active);
    const version = found && update ? githubCandidateVersion(update, found.source) : "";
    const failed = snapshot.runtimeState === "failed" || Boolean(active?.lastError);
    const description =
      this.#manifestText(state.addonId, "manifest.description") ?? shown?.description;
    const settings = this.#tabs().some((tab) => tab.id && tab.id === state.addonId);
    const status = !active
      ? { tone: "off", label: t("addons.disabled") }
      : failed
        ? { tone: "danger", label: t("addons.notRunning") }
        : { tone: "ok", label: t("addons.active") };
    return html`<article class="addon-row" data-addon-id=${state.addonId} data-github-addon=${state.addonId}
      @contextmenu=${(event: MouseEvent) => {
        if (this.#busy || (event.target as Element).closest("a, button, input, summary")) return;
        event.preventDefault();
        this.#moreActions(snapshot, null, { x: event.clientX, y: event.clientY });
      }}>
      <header class="addon-row-head">
        <div class="addon-row-title">
          <h3>${this.#name(state.addonId)}</h3>
          <div class="addon-row-meta">
            ${shown ? html`<span class="addon-row-version">v${shown.version}</span>` : nothing}
            <span class="addon-chip" data-tone=${status.tone}>${status.label}</span>
            ${update ? html`<span class="addon-chip" data-tone="info">${t("addons.updateAvailable", { version })}</span>` : nothing}
          </div>
          ${description ? html`<p class="addon-row-description">${description}</p>` : nothing}
          ${this.#links(state.addonId)}
          ${failed ? html`<p role="alert">${t("addons.notRunningHelp")}</p>` : nothing}
        </div>
        <div class="addon-actions">
          ${found && update ? html`<button data-ui-variant="primary" ?disabled=${this.#busy} @click=${() => this.#stageCandidate(found, update.id, state.addonId)}>${t("addons.updateTo", { version })}</button>` : nothing}
          ${settings ? html`<button ?disabled=${this.#busy} @click=${() => this.#selectTab(state.addonId)}>${t("addons.settings")}</button>` : nothing}
          ${
            active
              ? html`<button ?disabled=${this.#busy} @click=${() => this.#prepareDisable(state.addonId)}>${t("addons.disable")}</button>`
              : shown
                ? html`<button data-ui-variant=${update ? nothing : "primary"} ?disabled=${this.#busy} @click=${() => this.#prepare(state.addonId, shown.generationId)}>${t("addons.enable")}</button>`
                : nothing
          }
          <button class="addon-more" aria-haspopup="menu" aria-label=${t("addons.moreActions")} title=${t("addons.moreActions")}
            ?disabled=${this.#busy} @click=${(event: MouseEvent) => {
              const button = event.currentTarget as HTMLButtonElement,
                box = button.getBoundingClientRect();
              this.#moreActions(snapshot, button, { x: box.left, y: box.bottom });
            }}>${uiIcon("more")}</button>
        </div>
      </header>
      ${this.#checkResult(state.addonId)}
      <details class="addon-row-details"><summary>${t("addons.details")}</summary>
        <p class="addon-row-id">${state.addonId}</p>
        ${this.#source(state.addonId)}
        <section class="addon-row-section"><h4>${t("addons.versions")}</h4><p>${t("addons.versionsHint")}</p><ul>${snapshot.generations.map(
          (generation) => html`<li data-generation=${generation.generationId}>
          <div><strong>${generation.version}</strong> ${t(generation.generationId === state.activeGenerationId ? "addons.active" : "addons.savedInactive")}<small>${this.#ui.relativeDate(generation.installedAt)} · ${t("addons.generation")} <code title=${generation.generationId}>${generation.generationId.slice(0, 12)}</code></small>
            ${generation.lastError ? html`<p role="alert">${t("addons.failed")}</p><details><summary>${uiText("Technical details")}</summary><p>${generation.lastError}</p></details>` : nothing}</div>
          ${generation.generationId !== state.activeGenerationId ? html`<button ?disabled=${this.#busy} @click=${() => this.#prepare(state.addonId, generation.generationId)}>${t(!active ? "addons.review" : snapshot.generations.indexOf(generation) < snapshot.generations.indexOf(active) ? "addons.reviewUpdate" : "addons.rollback")}</button>` : nothing}</li>`,
        )}</ul></section>
        <codex-runtime-diagnostics .snapshot=${snapshot}></codex-runtime-diagnostics>
        ${snapshot.events.length ? html`<details><summary>${t("addons.history")}</summary><ul>${snapshot.events.map((event) => html`<li><div>${uiSourceLabel(event.kind)}<small>${this.#ui.relativeDate(event.occurredAt)}</small>${event.message ? html`<details><summary>${uiText("Technical details")}</summary><p>${event.message}</p></details>` : nothing}</div></li>`)}</ul></details>` : nothing}
      </details>
    </article>`;
  }
  /** The rarer actions of one add-on, from its ⋯ button or a right click. */
  #moreActions(
    snapshot: AddonSnapshot,
    opener: HTMLElement | null,
    point: { x: number; y: number },
  ): void {
    const t = this.#ui.t.bind(this.#ui),
      addonId = snapshot.state.addonId;
    openContextMenu(
      this.ownerDocument,
      point,
      [
        ...(snapshot.state.activeGenerationId
          ? [
              {
                label: t("addons.reload"),
                icon: "refresh" as const,
                run: () => this.#action(snapshot, "reload"),
              },
            ]
          : []),
        {
          label: t("addons.uninstall"),
          icon: "delete",
          danger: true,
          separator: true,
          run: () => this.#prepareUninstall(addonId),
        },
      ],
      { title: this.#name(addonId), returnFocus: opener },
    );
  }
  #reviewPanel(review: AddonReview) {
    const t = this.#ui.t.bind(this.#ui),
      translated = (key: string, english: string) =>
        localizedManifestText(review.manifestTexts, key, this.#ui.locale) ?? english,
      description = translated("manifest.description", review.description);
    const changes = review.changes.filter(
      (change) => change.added.length + change.changed.length + change.removed.length,
    );
    const dataBlocked = review.blockers.some((blocker) => isDataBlocker(blocker.code));
    const otherBlockers = review.blockers.filter((blocker) => !isDataBlocker(blocker.code));
    return html`<section class="addon-review" aria-labelledby="addon-review-title">
      <h3 id="addon-review-title" tabindex="-1">${t("addons.review")}: ${translated("manifest.name", review.name)}</h3>
      ${description ? html`<p>${description}</p>` : nothing}
      <p>${review.currentVersion ? `${t("addons.current")}: ${review.currentVersion} → ` : ""}${t("addons.target")}: ${review.version}</p>
      ${review.currentVersion && this.automaticCleanup ? html`<p class="settings-hint">${t("storage.automatic")}</p>` : nothing}
      <details><summary>${t("addons.generation")}</summary><code>${review.generationId}</code></details>
      ${review.rulesetName ? html`<p>${t("configuration.defines", { ruleset: translated("manifest.rules.name", review.rulesetName) })}</p>` : review.supportedRulesets.length ? html`<p>${t("configuration.supports", { rulesets: review.supportedRulesets.join(", ") })}</p>` : nothing}
      ${review.disabledSources.length ? html`<p>${t("configuration.initialOff", { books: review.disabledSources.join(", ") })}</p>` : nothing}
      <h4>${t("addons.changes")}</h4>${review.runtimeChanged ? html`<p>${t("addons.runtimeChanged")}</p>` : nothing}
      ${!changes.length && !review.runtimeChanged ? html`<p>${t("addons.noChanges")}</p>` : nothing}
      <ul>${changes.map((change) => html`<li><strong>${t(`addons.${change.category}` as MessageKey)}</strong>${(["added", "changed", "removed"] as const).map((kind) => (change[kind].length ? html`<p>${t(`addons.${kind}`)}: ${change[kind].join(", ")}</p>` : nothing))}</li>`)}</ul>
      <h4>${t("update.requirements")}</h4>
      ${!otherBlockers.length ? html`<p>${t("update.compatible")}</p>` : nothing}
      ${
        review.dependencies.length || review.services.length
          ? html`<ul>
        ${review.dependencies.map((dependency) => {
          const reason = translated(
            `manifest.dependency.${dependency.id}.reason`,
            dependency.reason,
          );
          return html`<li data-dependency=${dependency.id}>${this.#name(dependency.id)} ${dependency.range} · ${t(dependency.required ? "addons.required" : "update.optional")}${reason ? html`<small>${reason}</small>` : nothing}</li>`;
        })}
        ${review.services.map((service) => html`<li>${service.contract} ${service.range} · ${t(service.required ? "addons.required" : "update.optional")}</li>`)}
      </ul>`
          : nothing
      }
      ${review.restarted.length ? html`<p>${t("addons.restart")}: ${review.restarted.join(", ")}</p>` : nothing}
      <fieldset ?disabled=${this.#busy}><legend>${t("addons.permissions")}</legend><p>${t("addons.grantHint")}</p>
        ${
          review.permissions.length
            ? review.permissions.map(
                (
                  permission,
                ) => html`<label class="addon-permission"><input type="checkbox" .checked=${this.grants.includes(permission.id)}
          @change=${(event: Event) => {
            this.grants = (event.target as HTMLInputElement).checked
              ? [...this.grants, permission.id]
              : this.grants.filter((id) => id !== permission.id);
          }}>
          <span><strong>${permission.id}</strong> ${review.required.includes(permission.id) ? `(${t("addons.required")})` : ""}<small>${permission.resources.join(", ")}</small><span>${translated(`manifest.permission.${permission.id}.reason`, permission.reason)}</span></span></label>`,
              )
            : html`<p>${t("addons.noPermissions")}</p>`
        }
      </fieldset>
      ${otherBlockers.length ? html`<div role="alert"><h4>${t("addons.blocked")}</h4><ul>${otherBlockers.map((blocker) => html`<li>${blockerMessage(blocker.code)}${["COMPATIBILITY", "RULESET", "DEPENDENCY", "SERVICE"].includes(blocker.code) ? html`<p class="addon-blocker-reason">${blocker.message}</p>` : nothing}<details><summary>${uiText("Technical details")}</summary><code>${blocker.code}</code>${["COMPATIBILITY", "RULESET", "DEPENDENCY", "SERVICE"].includes(blocker.code) ? nothing : html`<p>${blocker.message}</p>`}</details></li>`)}</ul></div>` : nothing}
      ${
        dataBlocked && !otherBlockers.length
          ? html`<codex-addon-schema-upgrade
        .csrfToken=${this.csrfToken} .activation=${review} .grants=${this.grants}
        .disabled=${this.#requests.pending || this.#github.pending || review.required.some((id) => !this.grants.includes(id))}
        @addon-update-start=${(event: Event) => {
          if (!this.#confirmLifecycle()) event.preventDefault();
        }}
        @addon-schema-busy=${(event: CustomEvent<boolean>) => {
          this.#installBusy = event.detail;
          this.requestUpdate();
        }}
        @addon-update-exit=${() => this.#closeInstall()}
        @addon-update-refresh=${() => this.#loadReview()}
        @addon-update-applied=${() => {
          this.#github.clear(review.addonId);
          this.#settled(review);
          this.#closeInstall(true);
          void this.#run(async (client) => {
            this.snapshots = await client.inventory();
            this.message = t("addons.done");
          });
        }}></codex-addon-schema-upgrade>`
          : nothing
      }
      <div class="addon-actions">${
        !dataBlocked
          ? html`<button ?disabled=${this.#busy || otherBlockers.length > 0 || review.required.some((id) => !this.grants.includes(id))}
        @click=${() => this.#activate(review)}>${t("addons.approve")}</button>`
          : nothing
      }<button ?disabled=${this.#busy} @click=${() => this.#closeInstall()}>${t("addons.cancel")}</button></div>
    </section>`;
  }
  #disablePanel(review: AddonDisableReview) {
    const t = this.#ui.t.bind(this.#ui),
      restarting = review.restarted;
    return html`<section class="addon-review addon-disable-review" aria-labelledby="addon-review-title">
      <h3 id="addon-review-title" tabindex="-1">${t("disable.review")}: ${this.#addonName(review.addonId, review.name)}</h3>
      <p>${review.addonId} · ${review.version}</p><p>${t("disable.help")}</p><p>${t("disable.keep")}</p>
      ${[true, false].map((disabled) => {
        const effects = review.effects.filter((effect) => effect.disabled === disabled);
        return effects.length
          ? html`<h4>${t(disabled ? "disable.required" : "disable.remaining")}</h4>
          ${!disabled ? html`<p>${t("disable.reconnect")}</p>` : nothing}
          <ul>${effects.map((effect) => this.#effect(effect))}</ul>`
          : nothing;
      })}
      ${review.stopped.length ? html`<p>${t("disable.stop", { addons: review.stopped.join(", ") })}</p>` : nothing}
      ${restarting.length ? html`<p>${t("disable.restart", { addons: restarting.join(", ") })}</p>` : nothing}
      <div class="addon-actions"><button ?disabled=${this.#busy} @click=${() => this.#disable(review)}>${t("disable.confirm")}</button>
        <button ?disabled=${this.#busy} @click=${() => {
          this.disabling = undefined;
          void this.updateComplete.then(() => this.#disableOpener?.focus());
        }}>${t("addons.cancel")}</button></div>
    </section>`;
  }
  #uninstallPanel(review: AddonUninstallReview) {
    const t = this.#ui.t.bind(this.#ui);
    const restarting = review.stopped.filter(
      (id) =>
        id !== review.addonId &&
        !review.effects.some((effect) => effect.addonId === id && effect.disabled),
    );
    return html`<section class="addon-review addon-uninstall-review" aria-labelledby="addon-review-title">
      <h3 id="addon-review-title" tabindex="-1">${t("addons.uninstallReview")}: ${this.#addonName(review.addonId, review.name)}</h3>
      <p>${review.addonId} · ${review.version}</p><p>${t("addons.uninstallHelp")}</p><p>${t("addons.uninstallKeep")}</p>
      ${review.rulesetName ? html`<p>${t("addons.uninstallRules", { ruleset: this.#manifestText(review.addonId, "manifest.rules.name") ?? review.rulesetName })}</p>` : nothing}
      ${review.unlinksSource ? html`<p>${t("addons.uninstallSource")}</p>` : nothing}
      ${[true, false].map((disabled) => {
        const effects = review.effects.filter((effect) => effect.disabled === disabled);
        return effects.length
          ? html`<h4>${t(disabled ? "addons.uninstallDisable" : "addons.uninstallOptional")}</h4>${!disabled ? html`<p>${t("addons.uninstallReconnect")}</p>` : nothing}<ul>${effects.map((effect) => this.#effect(effect))}</ul>`
          : nothing;
      })}
      ${review.stopped.length ? html`<p>${t("addons.uninstallStop", { addons: review.stopped.join(", ") })}</p>` : nothing}
      <p>${restarting.length ? t("configuration.restart", { addons: restarting.join(", ") }) : t("configuration.noRestart")}</p>
      <h4>${t("addons.uninstallData")}</h4>${review.retainedData.length ? html`<ul>${review.retainedData.map((data) => html`<li>${data.id} · ${t("addons.uninstallDocuments", { count: data.documents })}</li>`)}</ul>` : html`<p>${t("addons.uninstallNoData")}</p>`}
      <div class="addon-actions"><button ?disabled=${this.#busy} @click=${() => this.#uninstall(review)}>${t("addons.uninstallConfirm")}</button><button ?disabled=${this.#busy} @click=${() => {
        this.removal = undefined;
      }}>${t("addons.cancel")}</button></div>
    </section>`;
  }
  /** One add-on a disable or uninstall affects, named in the reader's language. */
  #effect(effect: { addonId: string; name: string; reasons: readonly string[] }) {
    const name = this.#addonName(effect.addonId, effect.name);
    return html`<li>${name}${name !== effect.addonId ? ` (${effect.addonId})` : ""}<small>${effect.reasons.join(", ")}</small></li>`;
  }
  #prepareDisable(addonId: string): void {
    this.#disableOpener =
      document.activeElement instanceof HTMLElement ? document.activeElement : null;
    void this.#run(async (client) => {
      this.review = undefined;
      this.disabling = await client.reviewDisable(addonId);
    }, false);
  }
  #disable(review: AddonDisableReview): void {
    if (!this.#confirmLifecycle()) return;
    void this.#run(
      async (client) => {
        for (const target of review.targets) this.#github.clear(target.addonId);
        const result = await client.disable(review);
        this.message = this.#ui.t(
          result.failures.length || result.recoveryError ? "disable.recovery" : "disable.done",
        );
        this.#requests.error = [
          result.recoveryError,
          ...result.failures.map((failure) => `${failure.addonId}: ${failure.error}`),
        ]
          .filter(Boolean)
          .join(" ");
        this.snapshots = await client.inventory();
      },
      true,
      "disable",
    );
  }
  #prepareUninstall(addonId: string): void {
    void this.#run(async (client) => {
      this.review = undefined;
      this.removal = await client.reviewUninstall(addonId);
    });
  }
  #uninstall(review: AddonUninstallReview): void {
    if (!this.#confirmLifecycle()) return;
    void this.#run(
      async (client) => {
        this.#github.clear(review.addonId);
        for (const effect of review.effects)
          if (effect.disabled) this.#github.clear(effect.addonId);
        const result = await client.uninstall(review);
        this.removal = undefined;
        this.message = this.#ui.t(
          result.failures.length || result.recoveryError
            ? "addons.uninstallRecovery"
            : "addons.uninstalled",
        );
        this.#requests.error = [
          result.recoveryError,
          ...result.failures.map((failure) => `${failure.addonId}: ${failure.error}`),
        ]
          .filter(Boolean)
          .join(" ");
        this.snapshots = await client.inventory();
      },
      true,
      "uninstall",
    );
  }
  #prepare(id: string, generation: string): void {
    this.#openInstall();
    this.staged = this.snapshots
      .find((snapshot) => snapshot.state.addonId === id)
      ?.generations.find((value) => value.generationId === generation);
    this.#loadReview();
  }
  #activate(review: AddonReview): void {
    if (!this.#confirmLifecycle()) return;
    void this.#run(async (client) => {
      this.#github.clear(review.addonId);
      await client.activate(review, this.grants);
      this.#settled(review);
      this.#closeInstall(true);
      this.snapshots = await client.inventory();
      this.message = this.#ui.t("addons.done");
    });
  }
  #action(snapshot: AddonSnapshot, action: "reload"): void {
    if (!this.#confirmLifecycle()) return;
    void this.#run(async (client) => {
      await client.action(snapshot, action);
      this.review = undefined;
      this.snapshots = await client.inventory();
      this.message = this.#ui.t("addons.done");
    });
  }
  async #run(
    operation: (client: AddonAdminClient) => Promise<void>,
    mutating = true,
    operationKind?: "uninstall" | "disable",
  ): Promise<void> {
    if (this.#busy || !this.canManage || !this.isConnected) return;
    this.message = "";
    this.removal = undefined;
    this.disabling = undefined;
    if (mutating) this.#github.clearFeedback();
    await this.#requests.run((signal) => operation(new AddonAdminClient(this.csrfToken, signal)), {
      mutating,
      failure: (error) => {
        this.review = undefined;
        return `${this.#ui.t("addons.failed")} ${operationKind === "disable" ? this.#ui.t(error instanceof HostRequestError && error.status === 409 ? "disable.conflict" : "disable.uncertain") : operationKind === "uninstall" && error instanceof HostRequestError && error.status === 409 ? this.#ui.t("addons.uninstallConflict") : uiRequestError(error)}`;
      },
    });
  }
  /** Follows a configuration change, which already held the busy state while it applied. */
  async #reloadInventory(): Promise<void> {
    const signal = this.#requests.signal;
    const snapshots = await new AddonAdminClient(this.csrfToken, signal)
      .inventory()
      .catch(() => undefined);
    if (!signal.aborted && snapshots) this.snapshots = snapshots;
  }
  #confirmLifecycle(): boolean {
    const edits = this.registry?.edits.state();
    if (edits?.saving) {
      this.#requests.error = this.#ui.t("addons.settingsSaving");
      this.requestUpdate();
      return false;
    }
    return confirmDiscardUnsavedEdit(edits?.dirty === true, (message) => window.confirm(message));
  }
}
customElements.define("codex-addon-manager", CodexAddonManager);

function blockerMessage(code: string): string {
  switch (code) {
    case "RULESET":
      return uiText("Review the package compatibility before activation.");
    case "COMPATIBILITY":
      return uiText("github.incompatible");
    case "DEPENDENCY":
    case "DEPENDENT_INCOMPATIBLE":
      return uiText("Resolve the required add-on dependencies before activation.");
    case "SERVICE":
      return uiText("Resolve service-provider conflicts before activation.");
    case "DATA_REVIEW":
      return uiText("Review the stored data and the package data definitions.");
    case "DATA_MIGRATION_REQUIRED":
      return uiText(
        "Saved data uses a different format. Follow the add-on's documented upgrade procedure before activating. Uninstalling and reinstalling keeps this data.",
      );
    case "INVALID_STORED_DOCUMENT":
      return uiText(
        "A saved record does not match this package's data format. Review the affected record in the technical details and follow the add-on's upgrade instructions.",
      );
    case "DATA_DEFINITION_REMOVED":
      return uiText(
        "This package no longer declares data that is still saved. Follow the add-on's upgrade instructions before activating.",
      );
    case "RECOVERY_REQUIRED":
      return uiText("Recovery is required before this add-on can be activated.");
    default:
      return uiText("Activation is blocked. Review the technical details.");
  }
}
