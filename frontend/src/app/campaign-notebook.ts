import { isRecord } from "../core/boundary.js";
import {
  campaignCollection,
  type CampaignCollectionName,
  type CampaignDataset,
} from "../core/campaign-data.js";
import type { CampaignMutation } from "../core/campaign-mutations.js";
import { projectEntities, recordValue, stringList, text } from "./campaign-projection.js";
import { newEntryVisibility } from "./campaign-preparation.js";
import { createCampaignRecordKey, createToken } from "./campaign-record-editor.js";
import { campaignPages } from "./routes.js";
import { searchable, searchTokens } from "./campaign-search.js";

/*
 * The players' notebook: questions on every entry, and theories and clues on
 * mysteries. It is stored inside the entries themselves, and every change is
 * written against the newest version, so several people can add at once.
 */

export interface NotebookQuestion {
  readonly text: string;
  readonly answer: string;
}
export type TheoryState = "" | "accepted" | "ruledOut";
export interface NotebookTheory {
  readonly id: string;
  readonly text: string;
  readonly state: TheoryState;
}
export interface NotebookClue {
  readonly id: string;
  readonly text: string;
  /** The theory it belongs to; "" for the mystery as a whole. */
  readonly theory: string;
  readonly against: boolean;
  /** The entry it is about, if any. */
  readonly collection: CampaignCollectionName | "";
  readonly key: string;
}
export interface EntryIdentity {
  readonly collection: CampaignCollectionName;
  readonly key: string;
}

export const noteMaximumLength = 10_000;
const maximumNotes = 500;

type Value = Readonly<Record<string, unknown>>;

export function notebookQuestions(value: Value): readonly NotebookQuestion[] {
  return list(value["questions"]).flatMap((item) => {
    const question = typeof item === "string" ? item.trim() : text(item["text"]);
    return question
      ? [{ text: question, answer: typeof item === "string" ? "" : text(item["answer"]) }]
      : [];
  });
}

export function notebookTheories(value: Value): readonly NotebookTheory[] {
  return list(value["theories"]).flatMap((item) => {
    if (typeof item === "string" || !text(item["id"]) || !text(item["text"])) return [];
    const state = item["state"];
    return [
      {
        id: text(item["id"]),
        text: text(item["text"]),
        state: state === "accepted" || state === "ruledOut" ? state : "",
      },
    ];
  });
}

export function notebookClues(value: Value): readonly NotebookClue[] {
  const theories = new Set(notebookTheories(value).map(({ id }) => id));
  return list(value["clues"]).flatMap((item, index) => {
    if (typeof item === "string")
      return item.trim() ? [{ ...emptyClue, id: `clue-${index}`, text: item.trim() }] : [];
    const page = campaignPages.find(({ collection }) => collection === item["collection"]);
    const key = page ? text(item["key"]) : "";
    if (!text(item["id"]) || (!key && !text(item["text"]))) return [];
    const theory = text(item["theory"]);
    return [
      {
        id: text(item["id"]),
        text: text(item["text"]),
        theory: theories.has(theory) ? theory : "",
        against: item["against"] === true && theories.has(theory),
        collection: key ? page!.collection : ("" as const),
        key,
      },
    ];
  });
}
const emptyClue = { theory: "", against: false, collection: "", key: "" } as const;

/** A mystery is solved once its players accept a theory. */
export function mysterySolved(value: Value): boolean {
  return notebookTheories(value).some(({ state }) => state === "accepted");
}

/** Everything written in the notebook of one entry, for search. */
export function notebookText(value: Value): string {
  return [
    ...notebookQuestions(value).flatMap((question) => [question.text, question.answer]),
    ...notebookTheories(value).map((theory) => theory.text),
    ...notebookClues(value).map((clue) => clue.text),
  ].join(" ");
}

/** The mysteries that use an entry as a clue. */
export function mysteriesAbout(campaign: CampaignDataset, entry: EntryIdentity) {
  return campaignCollection(campaign, "mysteries").records.filter((record) =>
    notebookClues(recordValue(record)).some(
      (clue) => clue.collection === entry.collection && clue.key === entry.key,
    ),
  );
}

/** Related mysteries, whichever of the two the link was made on. */
export function relatedMysteries(campaign: CampaignDataset, key: string) {
  const records = campaignCollection(campaign, "mysteries").records;
  const own = new Set(stringList(recordValue(records.find((item) => item.key === key))["related"]));
  return records.filter(
    (item) =>
      item.key !== key &&
      (own.has(item.key) || stringList(recordValue(item)["related"]).includes(key)),
  );
}

export interface QuestionSource extends NotebookQuestion {
  readonly entry: EntryIdentity;
  readonly source: string;
  readonly route: string;
  readonly visibility: "public" | "dm";
}

/** The questions of all entries. */
export function allQuestions(dataset: CampaignDataset, query = ""): readonly QuestionSource[] {
  const tokens = searchTokens(query);
  return campaignPages.flatMap((page) =>
    projectEntities(dataset, page).flatMap((entity) =>
      notebookQuestions(entity.raw)
        .filter((question) => {
          const words = searchable([entity.name, question.text, question.answer].join(" "));
          return tokens.every((token) => words.includes(token));
        })
        .map((question) => ({
          ...question,
          entry: { collection: page.collection, key: entity.key },
          source: entity.name,
          route: entity.route,
          visibility: entity.visibility,
        })),
    ),
  );
}

export interface NoteAuthor {
  /** The DM, whose new entries may start hidden. */
  readonly canManage: boolean;
}

/** One change to the notebook, worked out again whenever the entry moved on. */
export interface NotebookWrite {
  /** The entry the answer shows. */
  readonly entry: EntryIdentity;
  mutations(campaign: CampaignDataset, author: NoteAuthor): readonly CampaignMutation[];
}

export class NotebookError extends Error {
  override readonly name = "NotebookError";
  constructor(readonly kind: "gone" | "full" | "invalid") {
    super(`notebook note is ${kind}`);
  }
}

export function addQuestion(entry: EntryIdentity, question: string): NotebookWrite {
  return change(entry, (value) => ({
    questions: added(notebookQuestions(value), { text: note(question), answer: "" }),
  }));
}

/** Changes a question, or removes it when `next` is undefined. */
export function setQuestion(
  entry: EntryIdentity,
  question: NotebookQuestion,
  next: Partial<NotebookQuestion> | undefined,
): NotebookWrite {
  return change(entry, (value) => ({ questions: withQuestion(value, question, next) }));
}

function withQuestion(
  value: Value,
  question: NotebookQuestion,
  next: Partial<NotebookQuestion> | undefined,
): readonly NotebookQuestion[] {
  const questions = notebookQuestions(value);
  const exact = questions.findIndex(
    (item) => item.text === question.text && item.answer === question.answer,
  );
  const index = exact < 0 ? questions.findIndex((item) => item.text === question.text) : exact;
  // An answer someone else changed meanwhile is not overwritten.
  if (index < 0 || (exact < 0 && (next === undefined || next.answer !== undefined)))
    throw new NotebookError("gone");
  return replaced(questions, index, next && { ...questions[index]!, ...checked(next) });
}

export function addTheory(mystery: string, theory: string): NotebookWrite {
  return change(mysteryEntry(mystery), (value) => ({
    theories: added(notebookTheories(value), { id: createToken(), text: note(theory), state: "" }),
  }));
}

/** Changes a theory, or removes it; its clues then belong to the mystery. */
export function setTheory(
  mystery: string,
  id: string,
  next: Partial<Omit<NotebookTheory, "id">> | undefined,
): NotebookWrite {
  return change(mysteryEntry(mystery), (value) => {
    const theories = notebookTheories(value),
      index = found(theories, id);
    return {
      theories: replaced(theories, index, next && { ...theories[index]!, ...checked(next) }),
      ...(next === undefined
        ? {
            clues: notebookClues(value).map((clue) =>
              clue.theory === id ? { ...clue, theory: "", against: false } : clue,
            ),
          }
        : {}),
    };
  });
}

export interface NewClue {
  readonly text: string;
  readonly theory?: string;
  readonly about?: EntryIdentity;
}

export function addClue(mystery: string, clue: NewClue): NotebookWrite {
  return change(mysteryEntry(mystery), (value) => {
    if (clue.theory && !notebookTheories(value).some(({ id }) => id === clue.theory))
      throw new NotebookError("gone");
    return { clues: added(notebookClues(value), newClue(clue)) };
  });
}

function newClue({ text: words, theory = "", about }: NewClue): NotebookClue {
  return {
    id: createToken(),
    text: about ? words.trim() : note(words),
    theory,
    against: false,
    collection: about?.collection ?? "",
    key: about?.key ?? "",
  };
}

/** Changes a clue, or removes it when `next` is undefined. */
export function setClue(
  mystery: string,
  id: string,
  next: Partial<Omit<NotebookClue, "id">> | undefined,
): NotebookWrite {
  return change(mysteryEntry(mystery), (value) => {
    const clues = notebookClues(value),
      index = found(clues, id);
    const clue = next && { ...clues[index]!, ...next };
    if (clue && !clue.key && !clue.text.trim()) throw new NotebookError("invalid");
    return {
      clues: replaced(
        clues,
        index,
        clue && { ...clue, against: clue.against && clue.theory !== "" },
      ),
    };
  });
}

/** Links two mysteries, or removes the link from whichever side holds it. */
export function setRelated(mystery: string, other: string, related: boolean): NotebookWrite {
  return {
    entry: mysteryEntry(mystery),
    mutations(campaign, author) {
      if (related)
        return change(mysteryEntry(mystery), (value) => ({
          related: [...new Set([...stringList(value["related"]), other])],
        })).mutations(campaign, author);
      return [
        [mystery, other],
        [other, mystery],
      ].flatMap(([key, peer]) =>
        change(mysteryEntry(key!), (value) => {
          const linked = stringList(value["related"]);
          return linked.includes(peer!) ? { related: linked.filter((item) => item !== peer) } : {};
        }).mutations(campaign, author),
      );
    },
  };
}

/** A new mystery, which needs only its name; it may start with a clue. */
export function createMystery(name: string, clue?: NewClue): NotebookWrite {
  const key = createCampaignRecordKey(name);
  return {
    entry: mysteryEntry(key),
    mutations: (campaign, author) => [
      newMystery(campaign, author, key, name, clue?.about, clue ? { clue } : {}),
    ],
  };
}

/** Moves a question into a mystery of its own, which starts from its entry. */
export function questionToMystery(entry: EntryIdentity, question: NotebookQuestion): NotebookWrite {
  const key = createCampaignRecordKey(question.text);
  return {
    entry: mysteryEntry(key),
    mutations: (campaign, author) => [
      newMystery(
        campaign,
        author,
        key,
        question.text,
        entry,
        entry.collection === "mysteries"
          ? { related: entry.key }
          : { clue: { text: "", about: entry } },
      ),
      ...setQuestion(entry, question, undefined).mutations(campaign, author),
    ],
  };
}

function newMystery(
  campaign: CampaignDataset,
  author: NoteAuthor,
  key: string,
  name: string,
  source: EntryIdentity | undefined,
  start: { readonly clue?: NewClue; readonly related?: string },
): CampaignMutation {
  // What starts from a hidden entry stays hidden with it.
  const visibility =
    source && recordValue(current(campaign, source))["visibility"] === "dm"
      ? "dm"
      : newEntryVisibility(campaign, author.canManage);
  return {
    operation: "put",
    collection: "mysteries",
    key,
    expectedRevision: 0,
    value: {
      id: key,
      name: note(name).slice(0, 200),
      visibility,
      ...(start.clue ? { clues: [newClue(start.clue)] } : {}),
      ...(start.related ? { related: [start.related] } : {}),
    },
  };
}

const mysteryEntry = (key: string): EntryIdentity => ({ collection: "mysteries", key });

function change(entry: EntryIdentity, edit: (value: Value) => Value): NotebookWrite {
  return {
    entry,
    mutations(campaign) {
      const record = current(campaign, entry);
      const value = recordValue(record);
      const next = { ...value, ...edit(value) };
      return JSON.stringify(next) === JSON.stringify(value)
        ? []
        : [
            {
              operation: "put",
              collection: entry.collection,
              key: entry.key,
              expectedRevision: record.revision,
              value: next,
            },
          ];
    },
  };
}

function current(campaign: CampaignDataset, { collection, key }: EntryIdentity) {
  const record = campaignCollection(campaign, collection).records.find((item) => item.key === key);
  if (record === undefined) throw new NotebookError("gone");
  return record;
}

function note(value: string): string {
  const trimmed = value.trim();
  if (trimmed === "" || trimmed.length > noteMaximumLength) throw new NotebookError("invalid");
  return trimmed;
}

function checked<T extends { readonly text?: string }>(next: T): T {
  return next.text === undefined ? next : { ...next, text: note(next.text) };
}

function added<T>(items: readonly T[], item: T): readonly T[] {
  if (items.length >= maximumNotes) throw new NotebookError("full");
  return [...items, item];
}

function found(items: readonly { readonly id: string }[], id: string): number {
  const index = items.findIndex((item) => item.id === id);
  if (index < 0) throw new NotebookError("gone");
  return index;
}

function replaced<T>(items: readonly T[], index: number, item: T | undefined): readonly T[] {
  return items.flatMap((existing, position) =>
    position !== index ? [existing] : item === undefined ? [] : [item],
  );
}

function list(value: unknown): readonly (string | Value)[] {
  return Array.isArray(value)
    ? value.filter((item): item is string | Value => typeof item === "string" || isRecord(item))
    : [];
}
