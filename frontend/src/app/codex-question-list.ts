import { LitElement, html, nothing } from "lit";
import { repeat } from "lit/directives/repeat.js";
import type { ContextMenuItem } from "../ui/context-menu.js";
import { requestNavigation } from "./address.js";
import {
  questionToMystery,
  setQuestion,
  type EntryIdentity,
  type NotebookQuestion,
} from "./campaign-notebook.js";
import {
  parseCampaignMarkdown,
  renderCampaignMarkdown,
  type CampaignMarkdownContext,
} from "./campaign-markdown.js";
import { saveCampaign } from "./campaign-writes.js";
import type { CodexNoteLine } from "./codex-note-line.js";
import "./codex-note-line.js";
import { answerNoteMenus, noteMenuButton } from "./note-menu.js";
import { uiText, UiLocalizationController } from "./ui-localization.js";

export interface ListedQuestion extends NotebookQuestion {
  readonly entry: EntryIdentity;
  /** Where the question is, when the list mixes several entries. */
  readonly source?: string;
  readonly route?: string;
  readonly visibility?: "public" | "dm";
}

/** Questions with their answers; each is answered and changed in place. */
export class CodexQuestionList extends LitElement {
  static override properties = {
    questions: { attribute: false },
    context: { attribute: false },
    canEdit: { type: Boolean },
    open: { state: true },
    error: { state: true },
  };
  declare questions: readonly ListedQuestion[];
  declare context: CampaignMarkdownContext;
  declare canEdit: boolean;
  /** The note being written, such as "answer" to one question. */
  declare private open: { readonly id: string; readonly part: "text" | "answer" } | undefined;
  declare private error: string;

  constructor() {
    super();
    new UiLocalizationController(this);
    this.questions = [];
    this.canEdit = false;
    this.open = undefined;
    this.error = "";
    answerNoteMenus(this, (id) => {
      const question = this.questions.find((item) => questionId(item) === id);
      return question && { title: question.text, items: this.#menu(question) };
    });
  }
  protected override createRenderRoot() {
    return this;
  }

  protected override render() {
    if (this.questions.length === 0) return nothing;
    return html`<ul class="notebook-list">${repeat(this.questions, questionId, (question) => {
      const id = questionId(question),
        part = this.canEdit && this.open?.id === id ? this.open.part : undefined;
      return html`<li class=${`notebook-note${question.answer ? " is-settled" : ""}`} data-note=${id}>
        <div class="notebook-body">
          ${
            part === "text"
              ? this.#line(question, "text", uiText("Question"))
              : html`<div class="notebook-text">${renderCampaignMarkdown(parseCampaignMarkdown(question.text), this.context)}</div>`
          }
          ${
            part === "answer"
              ? this.#line(question, "answer", uiText("Answer"))
              : question.answer
                ? html`<div class="notebook-answer"><span class="visually-hidden">${uiText("Answer")}</span>${renderCampaignMarkdown(parseCampaignMarkdown(question.answer), this.context)}</div>`
                : nothing
          }
          ${
            question.route
              ? html`<p class="notebook-source"><a class="article-reference" href=${question.route}>${question.source}</a>
            ${question.visibility === "dm" ? html`<span class="dm-badge">${uiText("DM")}</span>` : nothing}</p>`
              : nothing
          }
        </div>
        ${
          !this.canEdit || part
            ? nothing
            : html`${question.answer ? nothing : html`<button type="button" class="ui-action" data-ui-variant="quiet" @click=${() => this.#edit(id, "answer")}>${uiText("notebook.answer")}</button>`}
          ${noteMenuButton(question.text, () => this.#menu(question))}`
        }
      </li>`;
    })}</ul>${this.error ? html`<p role="alert">${this.error}</p>` : nothing}`;
  }

  #line(question: ListedQuestion, part: "text" | "answer", label: string) {
    return html`<codex-note-line .label=${label} .value=${question[part]} .cancel=${() => {
      this.open = undefined;
    }} .optional=${part === "answer" && question.answer !== ""}
      .save=${(text: string) => saveCampaign(this, "notebook", setQuestion(question.entry, question, { [part]: text }))}></codex-note-line>`;
  }

  #edit(id: string, part: "text" | "answer"): void {
    this.open = { id, part };
    this.error = "";
    void this.updateComplete.then(async () => {
      const line = this.querySelector<CodexNoteLine>("codex-note-line");
      await line?.updateComplete;
      line?.focus();
    });
  }

  #menu(question: ListedQuestion): readonly ContextMenuItem[] {
    const id = questionId(question);
    return [
      {
        label: uiText(question.answer ? "notebook.changeAnswer" : "notebook.answer"),
        icon: "check",
        run: () => this.#edit(id, "answer"),
      },
      { label: uiText("Edit"), icon: "edit", run: () => this.#edit(id, "text") },
      ...(question.answer
        ? []
        : [
            {
              label: uiText("notebook.toMystery"),
              icon: "mysteries",
              run: () => void this.#toMystery(question),
            },
          ]),
      {
        label: uiText("Delete"),
        icon: "delete",
        danger: true,
        separator: true,
        run: () => void this.#write(setQuestion(question.entry, question, undefined)),
      },
    ];
  }

  async #toMystery(question: ListedQuestion): Promise<void> {
    const write = questionToMystery(question.entry, question);
    if (await this.#write(write))
      requestNavigation(`/mysteries/${encodeURIComponent(write.entry.key)}`);
  }

  async #write(write: Parameters<typeof saveCampaign<"notebook">>[2]): Promise<boolean> {
    const result = await saveCampaign(this, "notebook", write);
    this.error = result.ok ? "" : result.message;
    return result.ok;
  }
}

function questionId(question: ListedQuestion): string {
  return JSON.stringify([question.entry.collection, question.entry.key, question.text]);
}

if (!customElements.get("codex-question-list"))
  customElements.define("codex-question-list", CodexQuestionList);
