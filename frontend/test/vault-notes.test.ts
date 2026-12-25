import { describe, expect, it } from "vitest";
import type { CampaignDataset } from "../src/core/campaign-data.js";
import { noteProperties } from "../src/app/vault-folder.js";
import { parseVaultListing, ServerVault } from "../src/core/vault.js";
import {
  keptText,
  kindProperties,
  notePage,
  parseProperties,
  proposedFields,
  readNoteText,
  siteEntries,
  suggestReading,
  VaultIndex,
  type VaultReading,
} from "../src/app/vault-notes.js";
import { collectionFacetChoices, queryCollection } from "../src/app/collection-model.js";
import { collectionTree, type CollectionBranch } from "../src/app/collection-tree.js";
import { defaultCollectionView } from "../src/app/collection-view.js";
import { vaultCollection } from "../src/app/vault-collection.js";

function campaign(
  records: Readonly<Record<string, Readonly<Record<string, unknown>>>> = {},
): CampaignDataset {
  const names = [
    "characters",
    "locations",
    "factions",
    "artifacts",
    "historicalEvents",
    "settings",
  ] as const;
  return {
    contractVersion: "campaign-data.v1",
    collections: names.map((name) => ({
      name,
      shape: name === "settings" ? ("keyed" as const) : ("list" as const),
      materialized: true,
      revision: 1,
      records: Object.entries(records)
        .filter(([site]) => site.startsWith(`${name}/`))
        .map(([site, value]) => ({ key: site.slice(name.length + 1), revision: 1, value })),
    })),
  };
}

const note = (path: string, properties = "") => ({ path, properties });
const reading: VaultReading = {
  source: "server",
  by: "type",
  kinds: { character: "characters", location: "locations" },
  secret: ["secret", "(DM)"],
};
function read(source: string, title = "Solen", files = [note("Solen.md")], dataset = campaign()) {
  return readNoteText(source, title, {
    index: new VaultIndex(files),
    campaign: dataset,
    secret: reading.secret,
  });
}

describe("note properties", () => {
  it("reads the property types Obsidian writes", () => {
    const parsed = parseProperties(
      [
        "type: character",
        'location: "[[Places/Radov|Radov]]"',
        "bare: [[Radov]]",
        "flow: [one, \"two, three\", 'it''s']",
        "Aliases:",
        "  - Bloody Mary",
        "- 'The Baker'",
        "empty:",
        "age: 64 # guessed",
        "story: >-",
        "  two",
        "  lines",
        "date: 2026-12-24",
      ].join("\n"),
    );
    expect(Object.fromEntries(parsed)).toEqual({
      type: ["character"],
      location: ["[[Places/Radov|Radov]]"],
      bare: ["[[Radov]]"],
      flow: ["one", "two, three", "it's"],
      aliases: ["Bloody Mary", "The Baker"],
      empty: [],
      age: ["64"],
      story: ["two lines"],
      date: ["2026-12-24"],
    });
  });

  it("takes the block only from the start of a note", () => {
    expect(noteProperties("\uFEFF---\r\ntype: x\r\nage: 1\r\n---\r\ntext")).toBe("type: x\nage: 1");
    expect(noteProperties("---\n---\ntext")).toBe("");
    expect(noteProperties("text\n---\ntype: x\n---\n")).toBe("");
    expect(noteProperties("---\ntype: x\n")).toBe("");
  });

  it("refuses a listing it does not understand", () => {
    const file = { path: "A.md", size: 1, properties: "a: b" };
    expect(parseVaultListing({ contractVersion: "vault-listing.v1", files: [file] })).toEqual([
      { path: "A.md", properties: "a: b" },
    ]);
    for (const value of [
      null,
      { contractVersion: "vault-listing.v2", files: [] },
      { contractVersion: "vault-listing.v1", files: [{ ...file, path: 1 }] },
      { contractVersion: "vault-listing.v1", files: [{ ...file, extra: 1 }] },
    ])
      expect(() => parseVaultListing(value)).toThrow();
  });
});

describe("recognising notes", () => {
  it("suggests the property that sorts them", () => {
    const index = new VaultIndex([
      note("a.md", "type: Character\nmood: grim"),
      note("b.md", "type: character\nmood: grim"),
      note("c.md", "type: location"),
      note("d.md", "type: scene"),
      note("System/Templates/Person.md", "type: character"),
    ]);
    expect(kindProperties(index)[0]).toBe("type");
    expect(suggestReading(index)).toEqual({
      by: "type",
      kinds: { character: "characters", location: "locations" },
    });
    expect(notePage(index.note("a")!, reading)).toBe("characters");
    expect(notePage(index.note("d")!, reading)).toBeUndefined();
    expect(notePage(index.note("Person")!, reading)).toBeUndefined();
  });

  it("falls back to folders, where the deepest chosen one decides", () => {
    const index = new VaultIndex([
      note("World/01 - NPCs/Radov/Solen.md"),
      note("World/01 - NPCs/Shops/Bakery.md"),
      note("World/Places/Radov.md"),
    ]);
    const suggestion = suggestReading(index);
    expect(suggestion).toEqual({
      by: "",
      kinds: { "world/01 - npcs": "characters", "world/places": "locations" },
    });
    const folders: VaultReading = {
      ...reading,
      by: "",
      kinds: { ...suggestion.kinds, "world/01 - npcs/shops": "locations" },
    };
    expect(notePage(index.note("Solen")!, folders)).toBe("characters");
    expect(notePage(index.note("Bakery")!, folders)).toBe("locations");
  });

  it("finds a linked note by name or path, the way Obsidian does", () => {
    const index = new VaultIndex([
      note("World/Radov/Radov.md"),
      note("Radov.md"),
      note("Pictures/Map.PNG"),
    ]);
    expect(index.note("radov")?.path).toBe("Radov.md");
    expect(index.note("Radov/Radov")?.path).toBe("World/Radov/Radov.md");
    expect(index.note("ov/Radov")).toBeUndefined();
    expect(index.picture("map.png")).toBe("Pictures/Map.PNG");
    expect(index.picture("Radov.md")).toBeUndefined();
  });
});

describe("the text of a note", () => {
  it("marks secret headings with everything under them, and secret callouts", () => {
    const { pieces } = read(
      [
        "---",
        "type: character",
        "---",
        "# Solen",
        "Intro",
        "## Looks",
        "Tall",
        "> [!secret] Scar",
        "> From the war",
        "",
        "> [!note] Hat",
        "> Red",
        "## Secrets and plans",
        "### Later",
        "Betrays them",
        "## Habits (DM)",
        "Drinks",
        "## After",
        "Fine",
      ].join("\n"),
    );
    expect(pieces.map(({ heading, body, secret }) => [heading, body, secret])).toEqual([
      ["", "Intro", false],
      ["Looks", "Tall\n\n> **Hat**\n>\n> Red", false],
      ["", "> **Scar**\n>\n> From the war", true],
      ["Secrets and plans", "", true],
      ["Later", "Betrays them", true],
      ["Habits (DM)", "Drinks", true],
      ["After", "Fine", false],
    ]);
    expect(pieces[4]!.within).toEqual([pieces[3]!.id]);
  });

  it("never lets a comment, embed or generated block through", () => {
    const { pieces, pictures } = read(
      [
        "Seen %%hidden%% text ^block-1",
        "%%",
        "## Hidden heading",
        "hidden",
        "%%",
        "![[Secret note]]",
        "![[face.png|200]]",
        "![Map](Art/town%20map.png)",
        "```dataview",
        "LIST hidden",
        "```",
        "```",
        "[[kept]] as written",
        "```",
        "## In the campaign",
        "![[Story.base#Plans]]",
        "<!-- hidden -->",
        "## Last",
        "==bright== %% never closed",
        "hidden",
      ].join("\n"),
      "Solen",
      [note("Solen.md"), note("Art/face.png"), note("Art/town map.png")],
    );
    expect(pieces).toHaveLength(2);
    expect(pieces[0]!.body).toBe("Seen  text\n\n```\n[[kept]] as written\n```");
    expect(pieces[1]!.body).toBe('<mark data-md-highlight="gold">bright</mark>');
    expect(JSON.stringify(pieces)).not.toMatch(/hidden|dataview|Secret note/u);
    expect(pictures).toEqual(["Art/face.png", "Art/town map.png"]);
  });

  it("links to entries that exist and keeps only the words of other links", () => {
    const files = [
      note("Radov.md", "site: locations/radov_1"),
      note("Old mill.md", "site:\n  - locations/gone\n  - locations/mill"),
      note("Tom.md"),
    ];
    const dataset = campaign({
      "locations/radov_1": { name: "Radov" },
      "locations/mill": { name: "Mill" },
    });
    const { pieces } = read(
      [
        "In [[Radov#History|the town]], [[Radov]] and [[Folder/Tom]] with [Tom](Tom.md).",
        "[[Nowhere|a place]], [site](https://example.test/a) [mill](Old%20mill.md)",
        "",
        "| Who |",
        "| --- |",
        "| [[Radov\\|there]] |",
      ].join("\n"),
      "Solen",
      files,
      dataset,
    );
    expect(pieces[0]!.body).toBe(
      [
        "In [[the town|locations:radov_1]], [[Radov|locations:radov_1]] and Tom with Tom.",
        "a place, [site](https://example.test/a) [[mill|locations:mill]]",
        "",
        "| Who |",
        "| --- |",
        "| [[there\\|locations:radov_1]] |",
      ].join("\n"),
    );
    const index = new VaultIndex(files);
    expect(siteEntries(dataset, index.note("Old mill")!).map(({ record }) => record.key)).toEqual([
      "mill",
    ]);
    expect(index.noteFor("locations", "mill")?.name).toBe("Old mill");
  });

  it("turns the kept parts into the entry's text and known facts", () => {
    const { pieces } = read("Intro\n## Known\n- One\n- Two\n## Looks\nTall\n## Secret\nNo");
    const open = pieces.filter(({ secret }) => !secret);
    expect(keptText(open, "characters")).toEqual({
      description: "Intro\n\n## Looks\n\nTall",
      known: ["One", "Two"],
    });
    expect(keptText(open, "locations").description).toContain("## Known\n\n- One");
  });
});

it("fills fields from properties and says which have no match", () => {
  const dataset = campaign({
    "locations/radov_1": { name: "Radov" },
    "factions/guild": { name: "Salt Guild" },
  });
  const index = new VaultIndex([
    note("Town.md", "site: locations/radov_1"),
    note(
      "Solen.md",
      'type: character\nrole: Noble\nage: 64\nlocation: "[[Town]]"\nfaction: ["[[Nobody]]", salt guild]\ntags: [spy]\nspecies: ""',
    ),
    note("Tom.md", 'type: character\nlocation: "[[Elsewhere]]"'),
  ]);
  const fields = (name: string) =>
    proposedFields(dataset, index, index.note(name)!, "characters", reading).map(
      ({ key, shown, value, suggested }) => [key, shown, value, suggested],
    );
  expect(fields("Solen")).toEqual([
    ["title", "Noble", "Noble", true],
    ["age", "64", "64", true],
    ["faction", "Nobody, salt guild", "guild", true],
    ["location", "Town", "radov_1", true],
    ["tags", "spy", ["spy"], false],
  ]);
  expect(fields("Tom")).toEqual([["location", "Elsewhere", undefined, false]]);
});

it("says why the server's vault cannot be read", async () => {
  const answer = (status: number, kind: string) =>
    new ServerVault(() =>
      Promise.resolve(Response.json({ error: { kind, message: "no" } }, { status })),
    );
  const { signal } = new AbortController();
  for (const [status, kind, expected] of [
    [404, "VAULT_NOT_CONFIGURED", "not-configured"],
    [503, "VAULT_UNAVAILABLE", "unavailable"],
    [413, "VAULT_TOO_LARGE", "too-large"],
  ] as const)
    await expect(answer(status, kind).list(signal)).rejects.toMatchObject({ kind: expected });
  await expect(answer(404, "NOT_FOUND").read("Gone.md", signal)).rejects.toMatchObject({
    kind: "missing",
  });
});

describe("browsing a vault's notes", () => {
  const files = [
    note(
      "World/People/Ada.md",
      'type: character\nrole: Smith\nimportance: major\nlocation: "[[Inn]]"\nage: 30',
    ),
    note(
      "World/People/Radov/Bo.md",
      'type: character\nimportance: minor\nlocation: "[[Radov]]"\nage: 30',
    ),
    note(
      "World/People/Radov/Čeněk.md",
      "type: character\nimportance: minor\nsite: characters/cenek",
    ),
    note("World/Places/Radov.md", 'type: location\npart_of: "[[Kingdom]]"'),
    note("World/Places/Inn.md", 'type: location\npart_of: "[[Radov]]"'),
    note("World/Places/Kingdom.md", 'type: location\npart_of: "[[Radov]]"'),
    note("Scenes/One.md", 'type: scene\ncharacters:\n  - "[[Ada]]"\n  - "[[Bo]]"'),
    note("Scenes/Two.md", 'type: scene\ncharacters:\n  - "[[Ada]]"'),
    note("Templates/Scene.md", 'type: scene\ncharacters: "[[Bo]]"'),
  ];
  const dataset = campaign({ "characters/cenek": { name: "Čeněk" } });
  const people = vaultCollection(dataset, new VaultIndex(files), reading, "characters");
  const outline = (branches: readonly CollectionBranch[]): readonly unknown[] =>
    branches.map(({ label, count, entries, branches: below }) => [
      label,
      count,
      ...entries.map(({ name }) => name),
      ...outline(below),
    ]);
  const tree = (
    model: typeof people,
    group: string,
    filters: typeof defaultCollectionView.filters = [],
  ) =>
    outline(
      collectionTree(
        queryCollection(model, { ...defaultCollectionView, group, filters }).groups,
        model.facets.find(({ key }) => key === group)!,
      ),
    );

  it("offers the vault's own shared properties as groups and filters", () => {
    expect(people.facets.map(({ key }) => key)).toEqual([
      "folder",
      "property:importance",
      "links",
      "entry",
    ]);
    const counts = (key: string) =>
      Object.fromEntries(
        collectionFacetChoices(people, defaultCollectionView, key).map(({ label, count }) => [
          label,
          count,
        ]),
      );
    expect(counts("property:importance")).toEqual({ major: 1, minor: 2 });
    // Templates do not count as appearances.
    expect(counts("links")).toEqual({ "0": 1, "1": 1, "2–4": 1 });
  });

  it("nests folders, joins empty ones and lets a filter take what lies below", () => {
    expect(tree(people, "folder")).toEqual([
      ["World / People", 3, "Ada", ["Radov", 2, "Bo", "Čeněk"]],
    ]);
    const filters = [{ field: "folder", value: "World" }];
    expect(queryCollection(people, { ...defaultCollectionView, filters }).count).toBe(3);
  });

  it("nests places in places, even when two contain each other", () => {
    const places = vaultCollection(dataset, new VaultIndex(files), reading, "locations");
    expect(tree(places, "property:part_of")).toEqual([
      ["Radov", 3, "Radov", "Inn", ["Kingdom", 1, "Kingdom"]],
    ]);
  });

  it("finds notes by any property, without accents, and sorts by appearances", () => {
    const names = (query: string, sort = "name", direction: "asc" | "desc" = "asc") =>
      queryCollection(people, { ...defaultCollectionView, query, sort, direction }).groups.flatMap(
        ({ entries }) => entries.map(({ name }) => name),
      );
    expect(names("cenek")).toEqual(["Čeněk"]);
    expect(names("inn smith")).toEqual(["Ada"]);
    expect(names("", "links", "desc")).toEqual(["Ada", "Bo", "Čeněk"]);
  });
});

it("fills items and history from their notes", () => {
  const index = new VaultIndex([
    note("Mask.md", 'type: item\nlocation: "[[Radov]]"'),
    note("War.md", 'type: history\nyear: 1200\npeople:\n  - "[[Ada]]"\n  - "[[Nobody]]"'),
    note("Radov.md", "site: locations/radov"),
    note("Ada.md", "site: characters/ada"),
    note("Nobody.md"),
  ]);
  const dataset = campaign({
    "locations/radov": { name: "Radov" },
    "characters/ada": { name: "Ada" },
  });
  const values = (name: string, page: "artifacts" | "history") =>
    proposedFields(dataset, index, index.note(name)!, page, reading).map(({ key, value }) => [
      key,
      value,
    ]);
  expect(values("Mask", "artifacts")).toEqual([["locationId", "radov"]]);
  // A list with a person the site does not have is left for the DM.
  expect(values("War", "history")).toEqual([
    ["start", "1200"],
    ["characters", undefined],
  ]);
});
