import { LitElement, html, nothing } from "lit";
import { repeat } from "lit/directives/repeat.js";
import type { CampaignDataset, CampaignRecord } from "../core/campaign-data.js";
import type { ContextMenuItem } from "../ui/context-menu.js";
import { uiIcon } from "../ui/icons/index.js";
import { articleReference } from "./article-context.js";
import { renderArticleChip } from "./article-context-view.js";
import {
  addClue,
  addQuestion,
  addTheory,
  mysterySolved,
  notebookClues,
  notebookQuestions,
  notebookTheories,
  relatedMysteries,
  setClue,
  setTheory,
  type EntryIdentity,
  type NotebookClue,
  type NotebookTheory,
  type NotebookWrite,
} from "./campaign-notebook.js";
import {
  parseCampaignMarkdown,
  renderCampaignMarkdown,
  type CampaignMarkdownContext,
} from "./campaign-markdown.js";
import { recordValue } from "./campaign-projection.js";
import { saveCampaign } from "./campaign-writes.js";
import type { CodexNoteLine } from "./codex-note-line.js";
import "./codex-note-line.js";
import "./codex-question-list.js";
import { entryChoices } from "./entry-choices.js";
import { answerNoteMenus, noteMenuButton } from "./note-menu.js";
import { uiText, UiLocalizationController } from "./ui-localization.js";

/**
 * What the players wrote about one entry: questions on any entry, and on a
 * mystery its theories and the clues for or against them. Everything is added
 * by writing one line; rarer changes sit in each note's menu.
 */
export class CodexNotebook extends LitElement {
  static override properties = {
    campaign: { attribute: false },
    record: { attribute: false },
    entry: { attribute: false },
    context: { attribute: false },
    canEdit: { type: Boolean },
    open: { state: true },
    error: { state: true },
  };
  declare campaign: CampaignDataset;
  declare record: CampaignRecord;
  declare entry: EntryIdentity;
  declare context: CampaignMarkdownContext;
  declare canEdit: boolean;
  /** The one line open besides those that always are: a changed note, or a theory's new clue. */
  declare private open: string;
  declare private error: string;

  constructor() {
    super();
    new UiLocalizationController(this);
    this.canEdit = false;
    this.open = "";
    this.error = "";
    answerNoteMenus(this, (id) => {
      const value = recordValue(this.record);
      const theory = notebookTheories(value).find((item) => `theory:${item.id}` === id);
      if (theory) return { title: theory.text, items: this.#theoryMenu(theory) };
      const clue = notebookClues(value).find((item) => `clue:${item.id}` === id);
      return clue && { title: this.#clueTitle(clue), items: this.#clueMenu(clue) };
    });
  }
  protected override createRenderRoot() {
    return this;
  }

  protected override render() {
    if (!this.campaign || !this.record) return nothing;
    const value = recordValue(this.record);
    const questions = [...notebookQuestions(value)]
      .sort((a, b) => Number(a.answer !== "") - Number(b.answer !== ""))
      .map((question) => ({ ...question, entry: this.entry }));
    return html`${this.entry.collection === "mysteries" ? this.#mystery() : nothing}
      ${
        questions.length || this.canEdit
          ? html`<section class="notebook-part" aria-label=${uiText("notebook.questions")}>
        <h2 class="record-section-title">${uiText("notebook.questions")}</h2>
        <codex-question-list .questions=${questions} .context=${this.context} .canEdit=${this.canEdit}></codex-question-list>
        ${this.#newLine("notebook.ask", (text) => addQuestion(this.entry, text))}
      </section>`
          : nothing
      }
      ${this.error ? html`<p role="alert">${this.error}</p>` : nothing}`;
  }

  #mystery() {
    const value = recordValue(this.record),
      key = this.entry.key;
    const order = { accepted: 0, "": 1, ruledOut: 2 };
    const theories = [...notebookTheories(value)].sort((a, b) => order[a.state] - order[b.state]);
    const clues = notebookClues(value);
    const loose = clues.filter((clue) => clue.theory === "");
    const related = relatedMysteries(this.campaign, key);
    return html`
      ${
        theories.length || this.canEdit
          ? html`<section class="notebook-part" aria-label=${uiText("notebook.theories")}>
        <h2 class="record-section-title">${uiText("notebook.theories")}</h2>
        <ul class="notebook-list notebook-theories">${repeat(
          theories,
          (theory) => theory.id,
          (theory) =>
            this.#theory(
              theory,
              clues.filter((clue) => clue.theory === theory.id),
            ),
        )}</ul>
        ${this.#newLine("notebook.addTheory", (text) => addTheory(key, text))}
      </section>`
          : nothing
      }
      ${
        loose.length || this.canEdit
          ? html`<section class="notebook-part" aria-label=${uiText("notebook.clues")}>
        <h2 class="record-section-title">${uiText("notebook.clues")}</h2>
        ${this.#clues(loose)}
        ${this.#newLine("notebook.addClue", (text) => addClue(key, { text }))}
      </section>`
          : nothing
      }
      ${
        related.length
          ? html`<section class="notebook-part" aria-label=${uiText("notebook.related")}>
        <h2 class="record-section-title">${uiText("notebook.related")}</h2>
        <ul class="article-chip-list">${related.map((item) => html`<li>${renderArticleChip(articleReference(this.campaign, "mysteries", item.key))}</li>`)}</ul>
      </section>`
          : nothing
      }`;
  }

  #theory(theory: NotebookTheory, clues: readonly NotebookClue[]) {
    const id = `theory:${theory.id}`,
      adding = `clue-for:${theory.id}`;
    return html`<li class=${`notebook-theory${theory.state === "ruledOut" ? " is-ruled-out" : theory.state === "accepted" ? " is-accepted" : ""}`}>
      <div class="notebook-note" data-note=${id}>
        <div class="notebook-body">${
          this.canEdit && this.open === id
            ? this.#editLine(theory.text, uiText("notebook.theory"), (text) =>
                setTheory(this.entry.key, theory.id, { text }),
              )
            : html`${theory.state ? html`<span class="notebook-state">${uiIcon(theory.state === "accepted" ? "check" : "close", { className: "ui-icon-sm" })} ${uiText(theory.state === "accepted" ? "notebook.accepted" : "notebook.ruledOut")}</span>` : nothing}
            ${this.#text(theory.text)}`
        }</div>
        ${this.canEdit && this.open !== id ? noteMenuButton(theory.text, () => this.#theoryMenu(theory)) : nothing}
      </div>
      ${this.#clues(clues)}
      ${
        !this.canEdit || theory.state !== ""
          ? nothing
          : this.open === adding
            ? this.#editLine("", uiText("notebook.addClue"), (text) =>
                addClue(this.entry.key, { text, theory: theory.id }),
              )
            : html`<button type="button" class="ui-action notebook-add" data-ui-variant="quiet" @click=${() => this.#edit(adding)}>+ ${uiText("notebook.clue")}</button>`
      }
    </li>`;
  }

  #clues(clues: readonly NotebookClue[]) {
    if (clues.length === 0) return nothing;
    return html`<ul class="notebook-list notebook-clues">${repeat(
      clues,
      (clue) => clue.id,
      (clue) => {
        const id = `clue:${clue.id}`,
          editing = this.canEdit && this.open === id;
        return html`<li class=${`notebook-note${clue.against ? " is-against" : ""}`} data-note=${id}>
          <div class="notebook-body">
            ${clue.against ? html`<span class="notebook-state">${uiText("notebook.against")}</span>` : nothing}
            ${clue.key ? renderArticleChip(articleReference(this.campaign, clue.collection, clue.key)) : nothing}
            ${
              editing
                ? this.#editLine(
                    clue.text,
                    uiText("notebook.clue"),
                    (text) => setClue(this.entry.key, clue.id, { text }),
                    clue.key !== "",
                  )
                : clue.text
                  ? this.#text(clue.text)
                  : nothing
            }
          </div>
          ${this.canEdit && !editing ? noteMenuButton(this.#clueTitle(clue), () => this.#clueMenu(clue)) : nothing}
        </li>`;
      },
    )}</ul>`;
  }

  #theoryMenu(theory: NotebookTheory): readonly ContextMenuItem[] {
    const key = this.entry.key;
    const state = (next: NotebookTheory["state"]) => () =>
      void this.#write(setTheory(key, theory.id, { state: next }));
    return [
      ...(theory.state === ""
        ? [
            { label: uiText("notebook.accept"), icon: "check", run: state("accepted") },
            { label: uiText("notebook.ruleOut"), icon: "close", run: state("ruledOut") },
          ]
        : [{ label: uiText("notebook.reopen"), icon: "undo", run: state("") }]),
      { label: uiText("Edit"), icon: "edit", run: () => this.#edit(`theory:${theory.id}`) },
      {
        label: uiText("Delete"),
        icon: "delete",
        danger: true,
        separator: true,
        run: () => void this.#write(setTheory(key, theory.id, undefined)),
      },
    ];
  }

  #clueMenu(clue: NotebookClue): readonly ContextMenuItem[] {
    const key = this.entry.key;
    const change = (next: Partial<Omit<NotebookClue, "id">> | undefined) =>
      void this.#write(setClue(key, clue.id, next));
    const theories = notebookTheories(recordValue(this.record));
    return [
      ...(clue.theory
        ? [
            {
              label: uiText(clue.against ? "notebook.countFor" : "notebook.countAgainst"),
              icon: "swap",
              run: () => change({ against: !clue.against }),
            },
          ]
        : []),
      ...(theories.length
        ? [
            {
              label: uiText("notebook.belongsTo"),
              icon: "mysteries",
              searchable: theories.length > 8,
              children: [
                {
                  label: uiText("notebook.wholeMystery"),
                  checked: clue.theory === "",
                  run: () => change({ theory: "" }),
                },
                ...theories.map((theory) => ({
                  label: theory.text,
                  checked: clue.theory === theory.id,
                  run: () => change({ theory: theory.id, against: false }),
                })),
              ],
            },
          ]
        : []),
      {
        label: uiText("notebook.about"),
        icon: "link",
        children: () =>
          entryChoices(this.campaign, {
            current: clue.key
              ? { collection: clue.collection || "events", key: clue.key }
              : undefined,
            clearable: clue.text !== "",
            except: this.entry,
            choose: (entry) =>
              change({ collection: entry?.collection ?? "", key: entry?.key ?? "" }),
          }),
      },
      { label: uiText("Edit"), icon: "edit", run: () => this.#edit(`clue:${clue.id}`) },
      {
        label: uiText("Delete"),
        icon: "delete",
        danger: true,
        separator: true,
        run: () => change(undefined),
      },
    ];
  }

  #clueTitle(clue: NotebookClue): string {
    return clue.text || articleReference(this.campaign, clue.collection, clue.key).label;
  }

  #text(source: string) {
    return html`<div class="notebook-text">${renderCampaignMarkdown(parseCampaignMarkdown(source), this.context)}</div>`;
  }

  /** The always open line that adds a note. */
  #newLine(
    label: "notebook.ask" | "notebook.addTheory" | "notebook.addClue",
    write: (text: string) => NotebookWrite,
  ) {
    return this.canEdit
      ? html`<codex-note-line .label=${uiText(label)} .save=${(text: string) => saveCampaign(this, "notebook", write(text))}></codex-note-line>`
      : nothing;
  }

  #editLine(
    value: string,
    label: string,
    write: (text: string) => NotebookWrite,
    optional = false,
  ) {
    return html`<codex-note-line data-open-note .label=${label} .value=${value} .optional=${optional} .cancel=${() => {
      this.open = "";
    }} .save=${(text: string) => saveCampaign(this, "notebook", write(text))}></codex-note-line>`;
  }

  #edit(id: string): void {
    this.open = id;
    this.error = "";
    void this.updateComplete.then(async () => {
      const line = this.querySelector<CodexNoteLine>("codex-note-line[data-open-note]");
      await line?.updateComplete;
      line?.focus();
    });
  }

  async #write(write: NotebookWrite): Promise<void> {
    const result = await saveCampaign(this, "notebook", write);
    this.error = result.ok ? "" : result.message;
  }
}

/** Whether a mystery is solved, for lists and the head of its page. */
export function mysteryBadge(value: Readonly<Record<string, unknown>>) {
  const solved = mysterySolved(value);
  return html`<span class=${`mystery-badge ${solved ? "is-solved" : "is-open"}`}>${uiText(solved ? "notebook.solved" : "notebook.unsolved")}</span>`;
}

if (!customElements.get("codex-notebook")) customElements.define("codex-notebook", CodexNotebook);
