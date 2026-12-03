import { LitElement, html, nothing } from "lit";
import { live } from "lit/directives/live.js";
import type { BrowserCatalogStore } from "../addons/catalog-store.js";
import type { CampaignDataset } from "../core/campaign-data.js";
import { getCustomIconPacks, uiIcon, type UiIconName } from "../ui/icons/index.js";
import {
  campaignAppearanceRecord,
  campaignIconStyle,
  campaignIconStyles,
  campaignTheme,
  campaignThemes,
  onThemeChange,
  personalIconStyle,
  personalTheme,
  setPersonalIconStyle,
  setPersonalTheme,
  type CampaignAppearanceSaveDetail,
  type CampaignIconStyleID,
  type CampaignThemeID,
} from "./campaign-appearance.js";
import { saveCampaign } from "./campaign-writes.js";
import "./codex-branding-settings.js";
import "./codex-icon-pack-settings.js";
import "./codex-interface-consistency.js";
import { saveFailure } from "./save-failure.js";
import { UiLocalizationController } from "./ui-localization.js";

interface StyleOption {
  readonly id: CampaignIconStyleID;
  readonly label: string;
  readonly hint: string;
  readonly previewIcons: readonly UiIconName[];
}

const CUSTOM_PREVIEW_ICONS: readonly UiIconName[] = Object.freeze([
  "overview",
  "party",
  "world-map",
  "artifacts",
  "history",
  "mysteries",
]);

/**
 * Settings → Appearance. Everyone picks this browser's theme and icon style or
 * follows the site; the DM also chooses the site's defaults, custom icon packs,
 * and branding.
 */
export class CodexAppearanceSettings extends LitElement {
  static override properties = {
    campaign: { attribute: false },
    canManage: { type: Boolean },
    busy: { type: Boolean },
    catalogs: { attribute: false },
    pending: { state: true },
    pendingIconStyle: { state: true },
    error: { state: true },
    notice: { state: true },
    iconStyleError: { state: true },
    iconStyleNotice: { state: true },
  };
  declare campaign: CampaignDataset | undefined;
  /** The viewer is the DM outside player preview. */
  declare canManage: boolean;
  /** The app is saving or otherwise busy, so no write may start. */
  declare busy: boolean;
  /** The add-on session's catalogs, which name the add-ons in the consistency map. */
  declare catalogs: BrowserCatalogStore | undefined;
  /** The site theme being saved, shown until that save finishes or fails. */
  declare private pending: CampaignThemeID | undefined;
  /** The site icon style being saved, shown until that save finishes or fails. */
  declare private pendingIconStyle: CampaignIconStyleID | undefined;
  declare private error: string;
  declare private notice: string;
  declare private iconStyleError: string;
  declare private iconStyleNotice: string;
  readonly #ui = new UiLocalizationController(this);
  #unsubscribe: (() => void) | undefined;

  constructor() {
    super();
    this.canManage = false;
    this.busy = false;
    this.error = "";
    this.notice = "";
    this.iconStyleError = "";
    this.iconStyleNotice = "";
  }

  protected override createRenderRoot() {
    return this;
  }

  override connectedCallback(): void {
    super.connectedCallback();
    this.#unsubscribe = onThemeChange(() => this.requestUpdate());
  }

  override disconnectedCallback(): void {
    super.disconnectedCallback();
    this.#unsubscribe?.();
    this.#unsubscribe = undefined;
  }

  protected override render() {
    const personal = personalTheme(),
      site = this.campaign === undefined ? "classic" : campaignTheme(this.campaign),
      personalIcons = personalIconStyle(),
      siteIcons = this.campaign === undefined ? "medieval" : campaignIconStyle(this.campaign);
    return html`
      <section class="settings-ledger settings-personal-panel" aria-labelledby="settings-appearance-title">
        <header class="settings-ledger-heading">
          <div>
            <span class="settings-category-mark" aria-hidden="true">${uiIcon("appearance")}</span>
            <div>
              <h2 id="settings-appearance-title">${this.#ui.t("settings.appearance")}</h2>
              <p>${this.#ui.t("settings.appearanceIntro")}</p>
            </div>
          </div>
        </header>
        <form class="settings-theme-form" @submit=${(event: Event) => event.preventDefault()}>
          <fieldset>
            <legend>${this.#ui.t("settings.appearanceLabel")}</legend>
            <div class="settings-theme-list">
              <label class="settings-theme-choice">
                <input type="radio" name="theme" value="" .checked=${live(personal === undefined)}
                  @change=${() => setPersonalTheme(undefined)} />
                <span class="settings-theme-sample" data-theme-sample=${site} aria-hidden="true"><i></i><b></b><em></em></span>
                <span><strong>${this.#ui.t("settings.appearanceFollowSite")}</strong>
                  <small>${this.#ui.t("settings.appearanceFollowSiteHint", { theme: this.#label(site) })}</small></span>
              </label>
              ${campaignThemes.map(
                (theme) => html`
                <label class="settings-theme-choice">
                  <input type="radio" name="theme" value=${theme.id} .checked=${live(theme.id === personal)}
                    @change=${() => setPersonalTheme(theme.id)} />
                  <span class="settings-theme-sample" data-theme-sample=${theme.id} aria-hidden="true"><i></i><b></b><em></em></span>
                  <span><strong>${this.#ui.t(theme.labelKey)}</strong><small>${this.#ui.t(theme.hintKey)}</small></span>
                </label>`,
              )}
            </div>
          </fieldset>
          <p class="settings-hint">${this.#ui.t("settings.themeApplies")}</p>
        </form>
        ${this.canManage && this.campaign !== undefined ? this.#siteForm(this.pending ?? site) : nothing}
        ${this.#iconStyleSection(personalIcons, siteIcons)}
        ${
          this.canManage && this.campaign !== undefined
            ? html`<codex-icon-pack-settings .campaign=${this.campaign} .busy=${this.busy}></codex-icon-pack-settings>
              <codex-branding-settings .campaign=${this.campaign} .busy=${this.busy}></codex-branding-settings>
              <codex-interface-consistency .catalogs=${this.catalogs}></codex-interface-consistency>`
            : nothing
        }
      </section>`;
  }

  #styleOptions(): readonly StyleOption[] {
    const builtIn: StyleOption[] = campaignIconStyles.map((style) => ({
      id: style.id,
      label: this.#ui.t(style.labelKey),
      hint: this.#ui.t(style.hintKey),
      previewIcons: style.previewIcons,
    }));
    const custom: StyleOption[] = getCustomIconPacks().map((pack) => ({
      id: pack.id,
      label: pack.name,
      hint: pack.description || this.#ui.t("iconPacks.customHint", { base: pack.extends }),
      previewIcons: CUSTOM_PREVIEW_ICONS,
    }));
    return [...builtIn, ...custom];
  }

  #iconStyleSection(personal: CampaignIconStyleID | undefined, site: CampaignIconStyleID) {
    const options = this.#styleOptions();
    const multiple = options.length > 1;
    return html`
      <form class="settings-icon-style-form" @submit=${(event: Event) => event.preventDefault()}>
        <fieldset>
          <legend>${this.#ui.t("settings.iconStyle")}</legend>
          <div class="settings-theme-list">
            ${
              multiple
                ? html`<label class="settings-theme-choice">
                    <input type="radio" name="iconStyle" value="" .checked=${live(personal === undefined)}
                      @change=${() => setPersonalIconStyle(undefined)} />
                    ${this.#iconPreview(site, options)}
                    <span><strong>${this.#ui.t("settings.appearanceFollowSite")}</strong>
                      <small>${this.#ui.t("settings.iconStyleFollowSiteHint", { style: this.#iconStyleLabel(site, options) })}</small></span>
                  </label>`
                : nothing
            }
            ${options.map(
              (style) => html`
                <label class="settings-theme-choice">
                  <input type="radio" name="iconStyle" value=${style.id}
                    .checked=${live(multiple ? style.id === personal : true)}
                    @change=${() => setPersonalIconStyle(multiple ? style.id : undefined)} />
                  ${this.#iconPreview(style.id, options)}
                  <span><strong>${style.label}</strong><small>${style.hint}</small></span>
                </label>`,
            )}
          </div>
        </fieldset>
        <p class="settings-hint">${this.#ui.t("settings.iconStyleHint")}</p>
      </form>
      ${
        multiple && this.canManage && this.campaign !== undefined
          ? this.#siteIconStyleForm(this.pendingIconStyle ?? site, options)
          : nothing
      }`;
  }

  #iconPreview(style: CampaignIconStyleID, options: readonly StyleOption[]) {
    const definition = options.find(({ id }) => id === style) ?? options[0]!;
    return html`<span class="settings-icon-style-sample" aria-hidden="true">${definition.previewIcons.map((name) => uiIcon(name, { style }))}</span>`;
  }

  #siteForm(current: CampaignThemeID) {
    const disabled = this.busy || this.pending !== undefined || this.pendingIconStyle !== undefined;
    return html`
      <form class="settings-site-theme" aria-labelledby="settings-site-theme-title"
        @submit=${(event: Event) => event.preventDefault()}>
        <h3 id="settings-site-theme-title">${this.#ui.t("settings.siteTheme")}</h3>
        <p class="settings-hint">${this.#ui.t("settings.siteThemeIntro")}</p>
        <fieldset data-ui="choices" aria-labelledby="settings-site-theme-title" ?disabled=${disabled}>
          ${campaignThemes.map(
            (theme) => html`<label><input type="radio" name="siteTheme" value=${theme.id}
              .checked=${live(theme.id === current)} @change=${() => void this.#saveSite(theme.id)} />${this.#ui.t(theme.labelKey)}</label>`,
          )}
        </fieldset>
        <p class="settings-hint" role="status">${this.pending === undefined ? this.notice : this.#ui.t("settings.saving")}</p>
        ${saveFailure(this.error)}
      </form>`;
  }

  #siteIconStyleForm(current: CampaignIconStyleID, options: readonly StyleOption[]) {
    const disabled = this.busy || this.pending !== undefined || this.pendingIconStyle !== undefined;
    return html`
      <form class="settings-site-icon-style" aria-labelledby="settings-site-icon-style-title"
        @submit=${(event: Event) => event.preventDefault()}>
        <h3 id="settings-site-icon-style-title">${this.#ui.t("settings.siteIconStyle")}</h3>
        <p class="settings-hint">${this.#ui.t("settings.siteIconStyleIntro")}</p>
        <fieldset data-ui="choices" aria-labelledby="settings-site-icon-style-title" ?disabled=${disabled}>
          ${options.map(
            (style) => html`<label><input type="radio" name="siteIconStyle" value=${style.id}
              .checked=${live(style.id === current)} @change=${() => void this.#saveSiteIconStyle(style.id)} />${style.label}</label>`,
          )}
        </fieldset>
        <p class="settings-hint" role="status">${this.pendingIconStyle === undefined ? this.iconStyleNotice : this.#ui.t("settings.saving")}</p>
        ${saveFailure(this.iconStyleError)}
      </form>`;
  }

  #label(theme: CampaignThemeID): string {
    const definition = campaignThemes.find(({ id }) => id === theme) ?? campaignThemes[0]!;
    return this.#ui.t(definition.labelKey);
  }

  #iconStyleLabel(style: CampaignIconStyleID, options: readonly StyleOption[]): string {
    return (options.find(({ id }) => id === style) ?? options[0]!).label;
  }

  /** A theme is a reversible shared choice, so it saves as soon as it is picked. */
  async #saveSite(theme: CampaignThemeID): Promise<void> {
    const campaign = this.campaign;
    if (
      this.busy ||
      this.pending !== undefined ||
      this.pendingIconStyle !== undefined ||
      campaign === undefined ||
      !this.canManage
    )
      return;
    if (theme === campaignTheme(campaign)) return;
    this.pending = theme;
    this.error = "";
    this.notice = "";
    const detail: CampaignAppearanceSaveDetail = Object.freeze({
      theme,
      expectedRevision: campaignAppearanceRecord(campaign)?.revision ?? 0,
    });
    const result = await saveCampaign(this, "appearance", detail);
    this.pending = undefined;
    if (!this.isConnected) return;
    if (result.ok) this.notice = this.#ui.t("settings.siteThemeSaved");
    else this.error = result.message;
  }

  async #saveSiteIconStyle(iconStyle: CampaignIconStyleID): Promise<void> {
    const campaign = this.campaign;
    if (
      this.busy ||
      this.pending !== undefined ||
      this.pendingIconStyle !== undefined ||
      campaign === undefined ||
      !this.canManage
    )
      return;
    if (iconStyle === campaignIconStyle(campaign)) return;
    this.pendingIconStyle = iconStyle;
    this.iconStyleError = "";
    this.iconStyleNotice = "";
    const detail: CampaignAppearanceSaveDetail = Object.freeze({
      iconStyle,
      expectedRevision: campaignAppearanceRecord(campaign)?.revision ?? 0,
    });
    const result = await saveCampaign(this, "appearance", detail);
    this.pendingIconStyle = undefined;
    if (!this.isConnected) return;
    if (result.ok) this.iconStyleNotice = this.#ui.t("settings.siteIconStyleSaved");
    else this.iconStyleError = result.message;
  }
}

customElements.define("codex-appearance-settings", CodexAppearanceSettings);
