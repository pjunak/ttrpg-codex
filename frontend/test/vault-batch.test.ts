import { describe, expect, it } from "vitest";
import type { CampaignDataset } from "../src/core/campaign-data.js";
import { vaultHref } from "../src/app/campaign-preparation.js";
import {
  draftNotes,
  nameTaken,
  prepareBatch,
  VaultBatchError,
  type ChosenNote,
} from "../src/app/vault-batch.js";
import { entryNote, prepareEntryNotes, siteEntries } from "../src/app/vault-links.js";
import {
  keptEntry,
  notePage,
  suggestedParts,
  vaultCollectionName,
  VaultIndex,
  type VaultReading,
} from "../src/app/vault-notes.js";

const names = [
  "characters",
  "locations",
  "factions",
  "artifacts",
  "creatures",
  "pantheon",
  "historicalEvents",
  "relationships",
  "settings",
] as const;
function campaign(
  records: Readonly<Record<string, Readonly<Record<string, unknown>>>> = {},
): CampaignDataset {
  return {
    contractVersion: "campaign-data.v1",
    collections: names.map((name) => ({
      name,
      shape: name === "settings" || name === "factions" ? ("keyed" as const) : ("list" as const),
      materialized: true,
      revision: 1,
      records: Object.entries(records)
        .filter(([site]) => site.startsWith(`${name}/`))
        .map(([site, value]) => ({ key: site.slice(name.length + 1), revision: 3, value })),
    })),
  };
}
const reading: VaultReading = {
  source: "server",
  by: "type",
  kinds: {
    character: "characters",
    place: "locations",
    faction: "factions",
    item: "artifacts",
    god: "pantheon",
    past: "history",
  },
  secret: ["secret"],
};
const vault: Readonly<Record<string, readonly [string, string]>> = {
  "NPC/Mara.md": [
    'type: character\nlocation: "[[Ford]]"\nfaction: "[[Guild]]"',
    "Runs the ferry at [[Ford]] for the [[Guild]].\n## Secret\nA spy of [[Ford]].",
  ],
  "Places/Ford.md": ['type: place\npart_of: "[[Ford]]"', "Home of [[Mara]]."],
  "Guild.md": ["type: faction", "Salt."],
  "Ring.md": ['type: item\nholder: "[[Mara]]"', "Cold."],
  "Sun.md": ["type: god\ndomain: light", "Warm."],
  "War.md": ['type: past\nstart: 900\ncharacters:\n  - "[[Mara]]"', "Long ago."],
};
const index = new VaultIndex(
  Object.entries(vault).map(([path, [properties]]) => ({ path, properties })),
);
const choose = (...paths: string[]): ChosenNote[] =>
  paths.map((path) => {
    const note = index.at(path)!;
    return {
      note,
      page: notePage(note, reading)!,
      key: `new-${note.name.toLowerCase()}`,
      source: vault[path]![1],
    };
  });
const entries = (dataset: CampaignDataset, chosen: readonly ChosenNote[]) =>
  draftNotes(dataset, index, reading, chosen).map(({ chosen: item, fields, pieces }) => ({
    collection: vaultCollectionName(item.page),
    key: item.key,
    note: item.note.path,
    value: keptEntry(item.note, item.page, fields, pieces, (part) =>
      suggestedParts(fields, pieces).has(part),
    ),
  }));
const written = (dataset: CampaignDataset, chosen: readonly ChosenNote[]) =>
  new Map(
    prepareBatch(dataset, entries(dataset, chosen)).map((mutation) => [
      `${mutation.collection}/${mutation.key}`,
      mutation.operation === "put" ? (mutation.value as Record<string, unknown>) : {},
    ]),
  );

describe("creating many entries from notes", () => {
  it("links the new entries to each other and keeps every secret out", () => {
    const made = written(campaign(), choose(...Object.keys(vault)));
    expect(made.get("characters/new-mara")).toMatchObject({
      name: "Mara",
      location: "new-ford",
      faction: "new-guild",
      visibility: "dm",
      description:
        "Runs the ferry at [[Ford|locations:new-ford]] for the [[Guild|factions:new-guild]].",
    });
    // A place written as a part of itself stays without a parent.
    expect(made.get("locations/new-ford")).toMatchObject({
      parentId: "",
      description: "Home of [[Mara|characters:new-mara]].",
    });
    expect(made.get("artifacts/new-ring")).toMatchObject({ ownerCharacterId: "new-mara" });
    expect(made.get("pantheon/new-sun")).toMatchObject({ domain: "light" });
    expect(made.get("historicalEvents/new-war")).toMatchObject({
      start: "900",
      characters: ["new-mara"],
      body: "Long ago.",
    });
    for (const [site, value] of made)
      if (!site.startsWith("settings/")) expect(value["visibility"]).toBe("dm");
    expect(JSON.stringify([...made])).not.toMatch(/spy/u);
  });

  it("refers to nothing that is left out", () => {
    const made = written(campaign(), choose("NPC/Mara.md"));
    expect(made.get("characters/new-mara")).toMatchObject({
      location: "",
      faction: "neutral",
      description: "Runs the ferry at Ford for the Guild.",
    });
    const all = choose("NPC/Mara.md", "Places/Ford.md");
    const [mara, ford] = draftNotes(campaign(), index, reading, all, all.slice(1));
    expect(mara!.pieces[0]!.body).toContain("[[Ford|locations:new-ford]]");
    expect(ford!.pieces[0]!.body).toBe("Home of Mara.");
  });

  it("remembers which note each entry came from, beside the earlier ones", () => {
    const settings = {
      vault: "Notes",
      vaultNotes: { "characters/old": "NPC/Old.md" },
      later: true,
    };
    const dataset = campaign({ "settings/preparation": settings });
    const mutations = prepareBatch(dataset, entries(dataset, choose("Guild.md")));
    expect(mutations.at(-1)).toEqual({
      operation: "put",
      collection: "settings",
      key: "preparation",
      expectedRevision: 3,
      value: {
        ...settings,
        vaultNotes: { "characters/old": "NPC/Old.md", "factions/new-guild": "Guild.md" },
      },
    });
  });

  it("names the note that cannot become an entry", () => {
    const [guild] = entries(campaign(), choose("Guild.md"));
    const long = { ...guild!, value: { ...guild!.value, name: "x".repeat(201) } };
    expect(() => prepareBatch(campaign(), [long])).toThrow(VaultBatchError);
    expect(() => prepareBatch(campaign(), [])).toThrow();
  });

  it("notices an entry with the same name", () => {
    const [mara] = choose("NPC/Mara.md");
    expect(nameTaken(campaign({ "characters/m": { name: " mara " } }), mara!)).toBe(true);
    expect(nameTaken(campaign({ "locations/m": { name: "Mara" } }), mara!)).toBe(false);
  });
});

describe("remembered notes", () => {
  const remembering = (notes: Readonly<Record<string, string>>) =>
    campaign({
      "characters/m1": { name: "Mara" },
      "locations/f1": { name: "Ford" },
      "settings/preparation": { vault: "Notes", vaultNotes: notes },
    });

  it("find a note where it is now, unless its site property says otherwise", () => {
    const dataset = remembering({
      "characters/m1": "Old folder/Mara.md",
      "locations/f1": "Gone.md",
    });
    expect(entryNote(dataset, index, "characters", "m1")?.path).toBe("NPC/Mara.md");
    expect(entryNote(dataset, index, "locations", "f1")).toBeUndefined();
    expect(
      siteEntries(dataset, index, index.at("NPC/Mara.md")!).map(({ record }) => record.key),
    ).toEqual(["m1"]);

    const named = new VaultIndex([
      { path: "NPC/Mara.md", properties: "" },
      { path: "NPC/Marie.md", properties: "site: characters/m1" },
    ]);
    expect(entryNote(dataset, named, "characters", "m1")?.name).toBe("Marie");
    expect(siteEntries(dataset, named, named.at("NPC/Mara.md")!)).toEqual([]);
  });

  it("open in Obsidian by the file's name", () => {
    const href = new URL(
      vaultHref(remembering({ "characters/m1": "NPC/Mara.md" }), "characters", "m1")!,
    );
    expect(href.searchParams.get("query")).toBe('["site":"characters/m1"] OR file:"Mara.md"');
  });

  it("can be forgotten", () => {
    const dataset = remembering({ "characters/m1": "NPC/Mara.md", "locations/f1": "Ford.md" });
    expect(
      prepareEntryNotes(dataset, [{ collection: "characters", key: "m1", note: "" }]),
    ).toMatchObject({ value: { vault: "Notes", vaultNotes: { "locations/f1": "Ford.md" } } });
  });
});
