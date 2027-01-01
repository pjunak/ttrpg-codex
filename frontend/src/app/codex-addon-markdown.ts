import { LitElement, html } from "lit";
import "./codex-addon-rule-card.js";
import type { RuleReference } from "../addons/rule-details.js";
import { parseCampaignMarkdown, renderCampaignMarkdown } from "./campaign-markdown.js";
import type { CampaignDataset } from "../core/campaign-data.js";
import { campaignPages } from "./routes.js";
import { UiLocalizationController } from "./ui-localization.js";

/** Add-on prose sees no records, so its links never name or reveal one. */
const noCampaign: CampaignDataset = {
  contractVersion: "campaign-data.v1",
  collections: campaignPages.map(({ collection }) => ({
    name: collection,
    shape: "list",
    materialized: false,
    revision: 0,
    records: [],
  })),
};

/** Public integrated add-on component: safe prose rendering, with no campaign access. */
export class CodexAddonMarkdown extends LitElement {
  static override properties = {
    source: { attribute: false },
    resolve: { attribute: false },
  };
  declare source: string;
  declare resolve: ((label: string, hint: string) => RuleReference | undefined) | undefined;
  readonly #ui = new UiLocalizationController(this);
  readonly #headingPrefix = `addon-prose-${crypto.randomUUID()}-`;
  constructor() {
    super();
    this.source = "";
    this.resolve = undefined;
  }
  protected override createRenderRoot() {
    return this;
  }
  protected override render() {
    if (typeof this.source !== "string" || this.source.length > 200_000)
      return html`<p role="alert">${this.#ui.t("recordAddons.markdownInvalid")}</p>`;
    const document = parseCampaignMarkdown(this.source);
    return renderCampaignMarkdown(
      {
        ...document,
        headingIDs: new Map(
          [...document.headingIDs].map(([token, id]) => [token, `${this.#headingPrefix}${id}`]),
        ),
      },
      {
        dataset: noCampaign,
        addonWiki: () => ({ status: "loading" }),
        ...(this.resolve === undefined ? {} : { resolveRule: this.resolve }),
      },
    );
  }
}
customElements.define("codex-addon-markdown", CodexAddonMarkdown);
