import { describe, expect, it } from "vitest";
import { parseCampaignDataset, type CampaignDataset } from "../src/core/campaign-data.js";
import {
  addClue,
  addQuestion,
  addTheory,
  allQuestions,
  createMystery,
  mysteriesAbout,
  mysterySolved,
  NotebookError,
  notebookClues,
  notebookQuestions,
  notebookTheories,
  questionToMystery,
  relatedMysteries,
  setClue,
  setQuestion,
  setRelated,
  setTheory,
  type NotebookWrite,
} from "../src/app/campaign-notebook.js";
import {
  collectionFacetChoices,
  collectionModel,
  queryCollection,
} from "../src/app/collection-model.js";
import { defaultCollectionView } from "../src/app/collection-view.js";
import { campaignPages } from "../src/app/routes.js";
import { setUiLocale } from "../src/app/ui-localization.js";

type Records = Record<string, { key: string; revision: number; value: unknown }[]>;

function dataset(changes: Records): CampaignDataset {
  return parseCampaignDataset({
    contractVersion: "campaign-data.v1",
    collections: [
      "characters",
      "relationships",
      "locations",
      "events",
      "mysteries",
      "factions",
      "pantheon",
      "artifacts",
      "creatures",
      "settings",
      "historicalEvents",
      "campaign",
      "companions",
    ].map((name) => ({
      name,
      shape: ["factions", "settings", "campaign"].includes(name) ? "keyed" : "list",
      materialized: true,
      revision: 1,
      records: changes[name] ?? [],
    })),
  });
}
const record = (key: string, value: unknown, revision = 1) => ({ key, revision, value });
const mysteries = campaignPages.find((page) => page.collection === "mysteries")!;
const ryn = { collection: "characters", key: "ryn" } as const;

const player = { canManage: false };

/** What one change saves into its entry. */
function saved(write: NotebookWrite, campaign: CampaignDataset): Record<string, unknown> {
  const [mutation, ...more] = write.mutations(campaign, player);
  expect(more).toEqual([]);
  if (mutation?.operation !== "put") throw new Error("expected a saved entry");
  return mutation.value as Record<string, unknown>;
}

describe("notebook questions", () => {
  const campaign = dataset({
    characters: [
      record("ryn", { name: "Ryn", questions: ["Plain?", { text: "Who?", answer: "" }] }, 4),
    ],
  });

  it("reads any stored shape and skips what is no question", () => {
    expect(
      notebookQuestions({ questions: [null, 8, " ", { answer: "x" }, { text: "Who?" }, "Why?"] }),
    ).toEqual([
      { text: "Who?", answer: "" },
      { text: "Why?", answer: "" },
    ]);
  });

  it("adds a question to the newest version of the entry", () => {
    expect(addQuestion(ryn, "  Where?  ").mutations(campaign, player)).toMatchObject([
      { operation: "put", collection: "characters", key: "ryn", expectedRevision: 4 },
    ]);
    expect(saved(addQuestion(ryn, "Where?"), campaign)).toMatchObject({
      name: "Ryn",
      questions: [
        { text: "Plain?", answer: "" },
        { text: "Who?", answer: "" },
        { text: "Where?", answer: "" },
      ],
    });
    expect(() => addQuestion(ryn, " ").mutations(campaign, player)).toThrow(NotebookError);
  });

  it("answers, rewords and removes the question it was opened for", () => {
    const who = { text: "Who?", answer: "" };
    expect(saved(setQuestion(ryn, who, { answer: "Ada" }), campaign)["questions"]).toEqual([
      { text: "Plain?", answer: "" },
      { text: "Who?", answer: "Ada" },
    ]);
    expect(saved(setQuestion(ryn, who, undefined), campaign)["questions"]).toEqual([
      { text: "Plain?", answer: "" },
    ]);
  });

  it("does not overwrite an answer someone else wrote meanwhile", () => {
    const stale = { text: "Who?", answer: "" };
    const moved = dataset({
      characters: [record("ryn", { questions: [{ text: "Who?", answer: "Bo" }] })],
    });
    expect(() => setQuestion(ryn, stale, { answer: "Ada" }).mutations(moved, player)).toThrow(
      "gone",
    );
    expect(() => setQuestion(ryn, stale, undefined).mutations(moved, player)).toThrow("gone");
    expect(saved(setQuestion(ryn, stale, { text: "Who did it?" }), moved)["questions"]).toEqual([
      { text: "Who did it?", answer: "Bo" },
    ]);
  });

  it("moves a question into a mystery of its own", () => {
    const write = questionToMystery(ryn, { text: "Who?", answer: "" });
    const [mystery, entry] = write.mutations(campaign, player);
    expect(mystery).toMatchObject({
      collection: "mysteries",
      key: write.entry.key,
      expectedRevision: 0,
      value: {
        name: "Who?",
        visibility: "public",
        clues: [{ collection: "characters", key: "ryn" }],
      },
    });
    expect(entry).toMatchObject({ key: "ryn", value: { questions: [{ text: "Plain?" }] } });
  });

  it("relates a mystery made from another mystery's question, hidden like its source", () => {
    const cult = dataset({
      mysteries: [record("cult", { name: "Cult", visibility: "dm", questions: ["Who leads it?"] })],
    });
    const write = questionToMystery(
      { collection: "mysteries", key: "cult" },
      { text: "Who leads it?", answer: "" },
    );
    expect(write.mutations(cult, player)[0]).toMatchObject({
      value: { visibility: "dm", related: ["cult"] },
    });
  });

  it("lists the questions of every entry", () => {
    const all = dataset({
      characters: [record("z", { name: "Žofie", questions: ["Kde je Žofie?"] })],
      locations: [record("inn", { name: "Inn", questions: [{ text: "Who pays?", answer: "Bo" }] })],
      mysteries: [record("case/%2F", { name: "Záhada", questions: ["Public?"] })],
    });
    expect(allQuestions(all)).toHaveLength(3);
    expect(allQuestions(all, "ZOFIE").map((item) => item.route)).toEqual(["/characters/z"]);
    expect(allQuestions(all, "public")[0]?.route).toBe("/mysteries/case%2F%252F");
  });
});

describe("notebook theories and clues", () => {
  const value = {
    name: "Who leads the cult?",
    theories: [
      { id: "t1", text: "The mayor", state: "" },
      { id: "t2", text: "The baker", state: "ruledOut" },
    ],
    clues: [
      {
        id: "c1",
        text: "A ring",
        theory: "t1",
        against: true,
        collection: "characters",
        key: "ryn",
      },
      { id: "c2", text: "A letter" },
      { id: "c3", text: "", collection: "nowhere", key: "x" },
      { id: "c4", text: "Lost its theory", theory: "gone", against: true },
    ],
  };
  const campaign = dataset({
    characters: [record("ryn", { name: "Ryn" })],
    mysteries: [record("lead", value, 2), record("goal", { name: "Goal", related: ["lead"] })],
  });

  it("reads only what still makes sense", () => {
    expect(notebookTheories(value).map(({ state }) => state)).toEqual(["", "ruledOut"]);
    expect(notebookClues(value)).toEqual([
      {
        id: "c1",
        text: "A ring",
        theory: "t1",
        against: true,
        collection: "characters",
        key: "ryn",
      },
      { id: "c2", text: "A letter", theory: "", against: false, collection: "", key: "" },
      { id: "c4", text: "Lost its theory", theory: "", against: false, collection: "", key: "" },
    ]);
  });

  it("counts a new clue for its theory until it is switched", () => {
    const clues = saved(addClue("lead", { text: "", theory: "t1", about: ryn }), campaign)["clues"];
    expect((clues as unknown[]).at(-1)).toMatchObject({
      text: "",
      theory: "t1",
      against: false,
      collection: "characters",
      key: "ryn",
    });
    expect(() => addClue("lead", { text: " " }).mutations(campaign, player)).toThrow("invalid");
    expect(() =>
      addClue("lead", { text: "x", theory: "gone" }).mutations(campaign, player),
    ).toThrow("gone");
  });

  it("never leaves a clue against no theory, nor one that says nothing", () => {
    expect(saved(setClue("lead", "c1", { theory: "" }), campaign)["clues"]).toMatchObject([
      { id: "c1", theory: "", against: false },
      {},
      {},
    ]);
    expect(() => setClue("lead", "c2", { text: "" }).mutations(campaign, player)).toThrow(
      "invalid",
    );
  });

  it("keeps the clues of a deleted theory for the mystery", () => {
    const next = saved(setTheory("lead", "t1", undefined), campaign);
    expect(next["theories"]).toHaveLength(1);
    expect(next["clues"]).toMatchObject([{ id: "c1", theory: "", against: false }, {}, {}]);
  });

  it("is solved by an accepted theory", () => {
    expect(mysterySolved(value)).toBe(false);
    expect(mysterySolved(saved(setTheory("lead", "t1", { state: "accepted" }), campaign))).toBe(
      true,
    );
    expect(saved(addTheory("goal", "Money"), campaign)["theories"]).toMatchObject([
      { text: "Money", state: "" },
    ]);
  });

  it("links two mysteries once and unlinks them from either side", () => {
    expect(relatedMysteries(campaign, "lead").map(({ key }) => key)).toEqual(["goal"]);
    expect(relatedMysteries(campaign, "goal").map(({ key }) => key)).toEqual(["lead"]);
    expect(setRelated("lead", "goal", false).mutations(campaign, player)).toMatchObject([
      { key: "goal", value: { related: [] } },
    ]);
  });

  it("finds the mysteries that use an entry", () => {
    expect(mysteriesAbout(campaign, ryn).map(({ key }) => key)).toEqual(["lead"]);
  });

  it("creates a mystery from a name alone", () => {
    expect(createMystery("Plan").mutations(campaign, { canManage: true })).toMatchObject([
      { value: { visibility: "dm" } },
    ]);
    expect(saved(createMystery("Where is the ring?"), campaign)).toMatchObject({
      name: "Where is the ring?",
      visibility: "public",
    });
  });
});

describe("mystery lists", () => {
  it("filters by state and searches everything written about a mystery", () => {
    const data = dataset({
      mysteries: [
        record("done", {
          name: "Žár",
          theories: [{ id: "t", text: "Strážce", state: "accepted" }],
        }),
        record("open", { name: "Open case", questions: [{ text: "How?", answer: " " }] }),
      ],
    });
    const model = collectionModel(data, mysteries);
    expect(
      queryCollection(model, {
        ...defaultCollectionView,
        filters: [{ field: "solved", value: "solved" }],
      }).groups[0]!.entries.map((item) => item.key),
    ).toEqual(["done"]);
    expect(
      collectionFacetChoices(model, defaultCollectionView, "solved").find(
        (choice) => choice.value === "unsolved",
      )?.count,
    ).toBe(1);
    setUiLocale("cs");
    try {
      expect(
        queryCollection(collectionModel(data, mysteries), {
          ...defaultCollectionView,
          query: "vyresena strazce",
        }).count,
      ).toBe(1);
    } finally {
      setUiLocale("en");
    }
  });
});
