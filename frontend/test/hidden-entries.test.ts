import { describe, expect, it } from "vitest";
import { hiddenEntries, prepareReveal } from "../src/app/hidden-entries.js";
import type {
  CampaignCollectionName,
  CampaignDataset,
  CampaignRecord,
} from "../src/core/campaign-data.js";

const collection = (name: CampaignCollectionName, records: readonly CampaignRecord[]) => ({
  name,
  shape: "list" as const,
  materialized: true,
  revision: 1,
  records,
});

const campaign: CampaignDataset = {
  contractVersion: "campaign-data.v1",
  collections: [
    collection("characters", [
      { key: "zora", revision: 3, value: { name: "Zora", visibility: "dm", "addon:x": 1 } },
      { key: "guard", revision: 1, value: { name: "", title: "Gate guard", visibility: "dm" } },
      { key: "mayor", revision: 2, value: { name: "Mayor", visibility: "public" } },
    ]),
    collection("locations", [{ key: "fort", revision: 1, value: { name: "Fort" } }]),
    ...(
      [
        "events",
        "mysteries",
        "pantheon",
        "artifacts",
        "creatures",
        "historicalEvents",
        "factions",
      ] as const
    ).map((name) => collection(name, [])),
  ],
};

describe("hidden entries", () => {
  it("lists them by page under the name the DM knows, without empty pages", () => {
    expect(
      hiddenEntries(campaign, "en").map(({ page, entries }) => [
        page.id,
        entries.map(({ name }) => name),
      ]),
    ).toEqual([["characters", ["Gate guard", "Zora"]]]);
  });

  it("reveals the chosen ones and changes nothing else", () => {
    expect(
      prepareReveal(campaign, [
        { collection: "characters", key: "zora" },
        { collection: "characters", key: "mayor" },
        { collection: "characters", key: "deleted" },
      ]),
    ).toEqual([
      {
        operation: "put",
        collection: "characters",
        key: "zora",
        expectedRevision: 3,
        value: { name: "Zora", visibility: "public", "addon:x": 1 },
      },
    ]);
  });
});
