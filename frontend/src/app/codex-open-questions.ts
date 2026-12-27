import { LitElement, html, nothing } from "lit";
import type { CampaignDataset } from "../core/campaign-data.js";
import { allQuestions } from "./campaign-notebook.js";
import type { CampaignMarkdownContext } from "./campaign-markdown.js";
import "./codex-question-list.js";
import { uiText, UiLocalizationController } from "./ui-localization.js";

/** The unanswered questions of the whole campaign, answered where they stand. */
export class CodexOpenQuestions extends LitElement {
  static override properties = {
    campaign: { attribute: false },
    context: { attribute: false },
    canEdit: { type: Boolean },
    query: { state: true },
  };
  declare campaign: CampaignDataset;
  declare context: CampaignMarkdownContext;
  declare canEdit: boolean;
  declare private query: string;
  constructor() {
    super();
    new UiLocalizationController(this);
    this.canEdit = false;
    this.query = "";
  }
  protected override createRenderRoot() {
    return this;
  }
  protected override render() {
    if (!this.campaign) return nothing;
    const open = allQuestions(this.campaign, this.query).filter((item) => !item.answer);
    return html`<section class="open-questions" aria-label=${uiText("notebook.openQuestions")}>
      <h2 class="collection-group-title">${uiText("notebook.openQuestions")}</h2>
      ${
        open.length > 8 || this.query
          ? html`<input type="search" class="ui-control" maxlength="512" aria-label=${uiText("notebook.searchQuestions")}
          placeholder=${uiText("notebook.searchQuestions")} .value=${this.query} @input=${(
            event: Event,
          ) => {
            this.query = (event.target as HTMLInputElement).value;
          }} />`
          : nothing
      }
      ${open.length ? html`<codex-question-list .questions=${open} .context=${this.context} .canEdit=${this.canEdit}></codex-question-list>` : html`<p class="empty-state">${uiText(this.query ? "notebook.noMatches" : "notebook.noQuestions")}</p>`}
    </section>`;
  }
}
if (!customElements.get("codex-open-questions"))
  customElements.define("codex-open-questions", CodexOpenQuestions);
