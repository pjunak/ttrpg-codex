import { LitElement, html, nothing } from "lit";
import { keyed } from "lit/directives/keyed.js";
import { isUiIconName, uiIcon, type UiIconName } from "../ui/icons/index.js";
import type { CampaignDataset } from "../core/campaign-data.js";
import type { CampaignEnumCategory } from "../core/campaign-mutations.js";
import { campaignEnumDescriptors } from "./campaign-settings.js";
import { UiLocalizationController } from "./ui-localization.js";
import "./codex-appearance-settings.js";
import "./codex-language-settings.js";
import "./codex-map-settings.js";
import "./codex-party-settings.js";
import "./codex-preparation-settings.js";
import "./codex-sidebar-settings.js";
import "./codex-vocabulary-settings.js";
import "./codex-addon-manager.js";
import "./codex-credential-settings.js";
import "./codex-recovery-settings.js";
import type { BrowserNavigationEntry } from "../addons/navigation.js";
import type { BrowserContributionRegistry } from "../addons/browser-sdk.js";
import type { BrowserRole } from "../addons/generation-manager.js";
import { AddonContributionsController } from "./addon-contributions-controller.js";
import { UIControlsController } from "../ui/controller.js";
import { mapSettingsHref, settingsHref, type SettingsSlug } from "./routes.js";

type SettingsCategory =
  | "language"
  | "appearance"
  | "maps"
  | "playerParty"
  | "preparation"
  | "sidebar"
  | "addons"
  | "account"
  | "backup"
  | CampaignEnumCategory;

const categorySlugs: Record<Exclude<SettingsCategory, "addons" | "maps">, SettingsSlug> = {
  language: "language",
  appearance: "appearance",
  playerParty: "party",
  preparation: "preparation",
  sidebar: "sidebar",
  relationshipTypes: "relationships",
  genders: "genders",
  pinTypes: "map-markers",
  characterStatuses: "character-statuses",
  eventPriorities: "event-priorities",
  attitudes: "attitudes",
  account: "access",
  backup: "backup",
};

function categoryHref(category: SettingsCategory): string {
  if (category === "addons") return "/settings/addons";
  if (category === "maps") return mapSettingsHref(null);
  return settingsHref(categorySlugs[category]);
}

function slugCategory(slug: SettingsSlug): SettingsCategory {
  return (Object.keys(categorySlugs) as (keyof typeof categorySlugs)[]).find(
    (category) => categorySlugs[category] === slug,
  )!;
}

export class CodexSettings extends LitElement {
  static override properties = {
    campaign: { attribute: false },
    mapTarget: { attribute: false },
    canManageCampaign: { type: Boolean, attribute: false },
    busy: { type: Boolean },
    activeCategory: { state: true },
    addonPages: { attribute: false },
    csrfToken: { attribute: false },
    registry: { attribute: false },
    actorRole: { attribute: false },
    addonTarget: { attribute: false },
    category: { attribute: false },
    openPlayerPreview: { attribute: false },
  };

  declare campaign: CampaignDataset | undefined;
  declare mapTarget: string | null | undefined;
  declare canManageCampaign: boolean;
  /** The app is saving or otherwise busy, so no write may start. */
  declare busy: boolean;
  declare private activeCategory: SettingsCategory;
  declare addonPages: readonly BrowserNavigationEntry[];
  declare csrfToken: string;
  declare registry: BrowserContributionRegistry | undefined;
  declare actorRole: BrowserRole | undefined;
  declare addonTarget: string | null | undefined;
  /** The category named by the route; maps and add-ons use their own route targets. */
  declare category: SettingsSlug | undefined;
  /** Opens a separate tab signed in as a player; the DM session stays here. */
  declare openPlayerPreview: () => void;
  readonly #contributions = new AddonContributionsController(this, () => ({
    registry: this.registry,
    role: this.actorRole,
  }));
  readonly #ui = new UiLocalizationController(this);
  #credentialsSaving = false;
  #addonSettingsShown = false;

  constructor() {
    super();
    new UIControlsController(this);
    this.addonPages = [];
    this.campaign = undefined;
    this.mapTarget = undefined;
    this.canManageCampaign = false;
    this.busy = false;
    this.activeCategory = "language";
    this.openPlayerPreview = () => undefined;
  }

  protected override createRenderRoot(): HTMLElement | DocumentFragment {
    return this;
  }

  protected override willUpdate(changed: Map<PropertyKey, unknown>): void {
    // The view opens once the campaign is loaded, usually before the add-ons
    // register their settings, so a player's add-on route is resolved again
    // when they arrive. Settings that disappear later keep the add-on page,
    // which then says they are unavailable.
    const addonSettingsShown = this.#contributions.list("settings").length > 0;
    const addonSettingsArrived = addonSettingsShown && !this.#addonSettingsShown;
    this.#addonSettingsShown = addonSettingsShown;
    if (
      changed.has("category") ||
      changed.has("mapTarget") ||
      changed.has("addonTarget") ||
      changed.has("canManageCampaign") ||
      addonSettingsArrived
    ) {
      const requested: SettingsCategory =
        this.mapTarget !== undefined && this.canManageCampaign
          ? "maps"
          : this.addonTarget !== undefined
            ? "addons"
            : this.category !== undefined
              ? slugCategory(this.category)
              : "language";
      this.activeCategory = this.#visibleCategory(requested) ? requested : "language";
    }
  }

  protected override render() {
    if (this.campaign === undefined) return nothing;
    if (this.activeCategory === "language") return this.#shell(this.#languagePanel());
    if (this.activeCategory === "appearance") return this.#shell(this.#appearancePanel());
    if (this.activeCategory === "addons")
      return this.#shell(html`<codex-addon-manager .csrfToken=${this.csrfToken}
      .registry=${this.registry} .actorRole=${this.actorRole} .canManage=${this.canManageCampaign}
      .addonTarget=${this.addonTarget}></codex-addon-manager>`);
    if (!this.canManageCampaign) return this.#shell(this.#languagePanel());
    if (this.activeCategory === "account")
      return this.#shell(html`<codex-credential-settings .csrfToken=${this.csrfToken}
      .busy=${this.busy} .openPlayerPreview=${this.openPlayerPreview}
      @campaign-edit-dirty=${this.#onSystemSaving}></codex-credential-settings>`);
    if (this.activeCategory === "backup")
      return this.#shell(html`<codex-recovery-settings .csrfToken=${this.csrfToken}
      @campaign-edit-dirty=${this.#onSystemSaving}></codex-recovery-settings>`);
    if (this.activeCategory === "sidebar")
      return this.#shell(
        html`<codex-sidebar-settings .campaign=${this.campaign} .addonPages=${this.addonPages} .busy=${this.busy}></codex-sidebar-settings>`,
      );
    if (this.activeCategory === "playerParty")
      return this.#shell(
        html`<codex-party-settings .campaign=${this.campaign} .busy=${this.busy}></codex-party-settings>`,
      );
    if (this.activeCategory === "preparation")
      return this.#shell(
        html`<codex-preparation-settings .campaign=${this.campaign} .busy=${this.busy}></codex-preparation-settings>`,
      );
    if (this.activeCategory === "maps")
      return this.#shell(html`<codex-map-settings .campaign=${this.campaign}
      .initialParentId=${this.mapTarget ?? null} .busy=${this.busy}></codex-map-settings>`);
    // Each category starts afresh, without the previous one's open form.
    return this.#shell(
      keyed(
        this.activeCategory,
        html`<codex-vocabulary-settings .campaign=${this.campaign} .category=${this.activeCategory} .busy=${this.busy}></codex-vocabulary-settings>`,
      ),
    );
  }

  #shell(content: unknown) {
    type Group = "personal" | "campaign" | "vocabulary" | "system";
    const categories: readonly {
      readonly id: SettingsCategory;
      readonly label: string;
      readonly icon: UiIconName | (string & {});
      readonly group: Group;
    }[] = [
      {
        id: "language",
        label: this.#ui.t("settings.language"),
        icon: "language",
        group: "personal",
      },
      {
        id: "appearance",
        label: this.#ui.t("settings.appearance"),
        icon: "appearance",
        group: "personal",
      },
      ...(!this.canManageCampaign &&
      (this.#contributions.list("settings").length > 0 || this.activeCategory === "addons")
        ? [
            {
              id: "addons" as const,
              label: this.#ui.t("addons.title"),
              icon: "addons" as const,
              group: "system" as const,
            },
          ]
        : []),
      ...(this.canManageCampaign
        ? [
            {
              id: "maps" as const,
              label: this.#ui.t("map.settings"),
              icon: "world-map" as const,
              group: "campaign" as const,
            },
            {
              id: "playerParty" as const,
              label: this.#ui.t("settings.playerParty"),
              icon: "party" as const,
              group: "campaign" as const,
            },
            {
              id: "preparation" as const,
              label: this.#ui.t("preparation.title"),
              icon: "dm" as const,
              group: "campaign" as const,
            },
            {
              id: "sidebar" as const,
              label: this.#ui.t("sidebar.title"),
              icon: "sidebar" as const,
              group: "campaign" as const,
            },
            ...campaignEnumDescriptors.map((descriptor) => ({
              id: descriptor.category as SettingsCategory,
              label: descriptor.label,
              icon: descriptor.icon,
              group: "vocabulary" as const,
            })),
            {
              id: "addons" as const,
              label: this.#ui.t("addons.title"),
              icon: "addons" as const,
              group: "system" as const,
            },
            {
              id: "account" as const,
              label: this.#ui.t("credentials.title"),
              icon: "sessions" as const,
              group: "system" as const,
            },
            {
              id: "backup" as const,
              label: this.#ui.t("recovery.title"),
              icon: "recovery" as const,
              group: "system" as const,
            },
          ]
        : []),
    ];
    const groups = (["personal", "campaign", "vocabulary", "system"] as const)
      .map((group) => ({ group, items: categories.filter((category) => category.group === group) }))
      .filter(({ items }) => items.length);
    const groupLabels = {
      personal: "settings.groupPersonal",
      campaign: "settings.groupCampaign",
      vocabulary: "settings.groupVocabulary",
      system: "settings.groupSystem",
    } as const;
    const busy = this.busy || this.#credentialsSaving;
    const detail =
      this.category !== undefined || this.addonTarget !== undefined || this.mapTarget !== undefined;
    return html`
      <section class=${`settings-page ${detail ? "is-detail" : "is-index"}`}>
        <header class="settings-page-heading">
          <p class="page-kicker">${this.#ui.t("settings.kicker")}</p>
          <h1>${this.#ui.t("settings.title")}</h1>
          <p>${this.#ui.t(this.canManageCampaign ? "settings.intro" : "settings.introPlayer")}</p>
        </header>
        <a class="settings-back" href="/settings">${uiIcon("arrow-left", { className: "ui-icon-sm" })} ${this.#ui.t("settings.allSettings")}</a>
        <div class="settings-workspace">
          <nav class="settings-index" aria-label=${this.#ui.t("settings.categories")}>
            ${groups.map(
              ({ group, items }) => html`
              ${groups.length > 1 ? html`<p class="settings-index-group" aria-hidden="true">${this.#ui.t(groupLabels[group])}</p>` : nothing}
              ${items.map(
                (category) => html`
                <a href=${categoryHref(category.id)} data-category=${category.id}
                  aria-current=${category.id === this.activeCategory ? "page" : nothing}
                  aria-disabled=${busy ? "true" : nothing}
                  @click=${(event: Event) => {
                    if (busy) event.preventDefault();
                  }}>
                  <span aria-hidden="true">${isUiIconName(category.icon) ? uiIcon(category.icon) : category.icon}</span>
                  <span>${category.label}</span>
                </a>
              `,
              )}`,
            )}
          </nav>
          ${content}
        </div>
      </section>`;
  }

  #languagePanel() {
    return html`<codex-language-settings .campaign=${this.campaign} ?canManage=${this.canManageCampaign}
      ?busy=${this.busy} .catalogs=${this.registry?.catalogs} .csrfToken=${this.csrfToken}></codex-language-settings>`;
  }

  #appearancePanel() {
    return html`<codex-appearance-settings .campaign=${this.campaign} ?canManage=${this.canManageCampaign}
      ?busy=${this.busy} .catalogs=${this.registry?.catalogs}></codex-appearance-settings>`;
  }

  /** Account and backup requests keep the other categories closed while they save. */
  readonly #onSystemSaving = (event: CustomEvent<{ saving?: boolean }>): void => {
    this.#credentialsSaving = event.detail.saving === true;
    this.requestUpdate();
  };

  #visibleCategory(category: SettingsCategory): boolean {
    return (
      category === "language" ||
      category === "appearance" ||
      (category === "addons" && this.#contributions.list("settings").length > 0) ||
      (this.canManageCampaign &&
        (category === "maps" ||
          category === "playerParty" ||
          category === "preparation" ||
          category === "sidebar" ||
          category === "addons" ||
          category === "account" ||
          category === "backup" ||
          isEnumCategory(category)))
    );
  }
}

function isEnumCategory(category: SettingsCategory): category is CampaignEnumCategory {
  return campaignEnumDescriptors.some((descriptor) => descriptor.category === category);
}

if (!customElements.get("codex-settings")) customElements.define("codex-settings", CodexSettings);
