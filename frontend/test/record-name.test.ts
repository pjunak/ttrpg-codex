import { describe, expect, it } from "vitest";
import {
  renderCampaignMarkdown,
  parseCampaignMarkdown,
  resolveCampaignWikiLink,
  searchCampaignWikiRecords,
} from "../src/app/campaign-markdown.js";
import { projectEntities } from "../src/app/campaign-projection.js";
import { applyRecordFieldPatch } from "../src/app/campaign-record-editor.js";
import {
  CampaignRecordEditError,
  editorFieldsFor,
  editorOptionsFor,
} from "../src/app/record-fields.js";
import { searchCampaign } from "../src/app/campaign-search.js";
import { recordNaming } from "../src/app/record-name.js";
import { campaignPages } from "../src/app/routes.js";
import { parseCampaignDataset } from "../src/core/campaign-data.js";

const values: Record<string, Record<string, Record<string, unknown>>> = {
  characters: {
    bohdan: { name: "Bohdan Remeš", title: "Starosta Radova", species: "Člověk" },
    bailiff: { name: "", title: "Radovský rychtář", species: "Člověk" },
    talia: { name: "Talia", title: "Ranger", faction: "party" },
    guard: { name: "Karel", species: "Elf" },
  },
  locations: { hall: { name: "Radovský rychtář" }, town: { name: "Radov", title: "Město" } },
};
const campaign = parseCampaignDataset({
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
    records: Object.entries(values[name] ?? {}).map(([key, value]) => ({
      key,
      revision: 1,
      value,
    })),
  })),
});
const characters = campaignPages.find((page) => page.collection === "characters")!;

describe("character titles", () => {
  it("puts a title above the name, lets it stand in for one and leaves the party's below", () => {
    const shown = projectEntities(campaign, characters).map(({ name, title, titleFirst }) => [
      name,
      title,
      titleFirst,
    ]);
    expect(shown).toEqual([
      ["Bohdan Remeš", "Starosta Radova", true],
      ["Radovský rychtář", "Člověk", false],
      ["Talia", "Ranger", false],
      ["Karel", "Elf", false],
    ]);
    expect(recordNaming("characters", { key: "nobody", value: {} }).name).toBe("nobody");
  });

  it("shows both in pickers and finds either in a search", () => {
    const field = editorFieldsFor("events").find(({ key }) => key === "characters")!;
    expect(editorOptionsFor(campaign, field, "").map(({ label }) => label)).toEqual([
      "Bohdan Remeš · Starosta Radova",
      "Karel",
      "Radovský rychtář",
      "Talia",
    ]);
    expect(searchCampaign(campaign, "starosta")[0]?.results[0]).toMatchObject({
      key: "bohdan",
      score: 60,
    });
    expect(searchCampaignWikiRecords({ dataset: campaign }, "starosta")).toEqual([
      {
        label: "Characters",
        choices: [{ label: "Bohdan Remeš", hint: "characters:bohdan", detail: "Starosta Radova" }],
      },
    ]);
  });

  it("links by title only when no record has that name, and never by a party member's class", () => {
    const target = (label: string, hint = "") =>
      resolveCampaignWikiLink({ dataset: campaign }, label, hint)?.href;
    expect(target("starosta radova")).toBe("/characters/bohdan");
    expect(target("Radovský rychtář")).toBe("/locations/hall");
    expect(target("Radovský rychtář", "character")).toBe("/characters/bailiff");
    expect(target("Ranger")).toBeUndefined();
    expect(target("Město")).toBeUndefined();
    expect(
      renderCampaignMarkdown(parseCampaignMarkdown("[[Starosta Radova]]"), { dataset: campaign }),
    ).toBeDefined();
  });

  it("saves a character with a name or a title, not without both", () => {
    const save = (current: Record<string, unknown>, patch: Record<string, unknown>) =>
      applyRecordFieldPatch(campaign, "characters", current, patch, "bohdan");
    const both = values["characters"]!["bohdan"]!;
    expect(save(both, { name: "" })).toMatchObject({ name: "", title: "Starosta Radova" });
    expect(save(both, { title: "" })).toMatchObject({ name: "Bohdan Remeš", title: "" });
    expect(() => save(both, { name: "", title: " " })).toThrow(CampaignRecordEditError);
    // An old record without either still takes changes to its other fields.
    expect(save({}, { age: "40" })).toEqual({ age: "40" });
  });
});
