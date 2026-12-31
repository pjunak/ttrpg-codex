import { describe, expect, it } from "vitest";
import {
  campaignPreparation,
  newEntryVisibility,
  prepareCampaignPreparationSave,
  vaultHref,
} from "../src/app/campaign-preparation.js";
import { prepareMapSave } from "../src/app/campaign-map.js";
import type { CampaignDataset } from "../src/core/campaign-data.js";

function dataset(value?: unknown): CampaignDataset {
  const collection = (
    name: "settings" | "locations",
    records: CampaignDataset["collections"][number]["records"],
  ) => ({
    name,
    shape: name === "settings" ? ("keyed" as const) : ("list" as const),
    materialized: true,
    revision: 1,
    records,
  });
  return {
    contractVersion: "campaign-data.v1",
    collections: [
      collection(
        "settings",
        value === undefined ? [] : [{ key: "preparation", revision: 2, value }],
      ),
      collection("locations", []),
    ],
  };
}

describe("DM preparation settings", () => {
  it("starts the DM's entries hidden unless the campaign says otherwise", () => {
    expect(campaignPreparation(dataset())).toEqual({
      vault: "",
      newEntries: "dm",
      reading: undefined,
    });
    expect(newEntryVisibility(dataset(), "locations", true)).toBe("dm");
    expect(newEntryVisibility(dataset({ newEntries: "public" }), "locations", true)).toBe("public");
    expect(newEntryVisibility(dataset(), "locations", false)).toBe("public");
  });

  it("starts an event visible, because it records what already happened", () => {
    expect(newEntryVisibility(dataset({ newEntries: "dm" }), "events", true)).toBe("public");
  });

  it("gives a new map pin the chosen visibility", () => {
    const pin = {
      kind: "location",
      key: "keep",
      name: "Keep",
      expectedRevision: 0,
      parentId: null,
      x: 0.5,
      y: 0.5,
    } as const;
    expect(prepareMapSave(dataset(), pin, "dm")).toMatchObject({ value: { visibility: "dm" } });
  });

  it("links a record to its note by the site property, whatever the names hold", () => {
    expect(vaultHref(dataset(), "characters", "ryn")).toBeUndefined();
    const href = new URL(
      vaultHref(dataset({ vault: "Aeltera & notes" }), "characters", 'žofie "a"')!,
    );
    expect(href.protocol + href.host).toBe("obsidian:search");
    expect(href.searchParams.get("vault")).toBe("Aeltera & notes");
    expect(href.searchParams.get("query")).toBe('["site":"characters/žofie \\"a\\""]');
  });

  it("saves against the opened revision and keeps unknown fields", () => {
    const campaign = dataset({ vault: "Old", later: 1 });
    const draft = {
      vault: " Aeltera ",
      newEntries: "public",
      reading: undefined,
      expectedRevision: 2,
    } as const;
    expect(prepareCampaignPreparationSave(campaign, draft)).toEqual({
      operation: "put",
      collection: "settings",
      key: "preparation",
      expectedRevision: 2,
      value: { vault: "Aeltera", newEntries: "public", later: 1 },
    });
    expect(() =>
      prepareCampaignPreparationSave(campaign, { ...draft, expectedRevision: 1 }),
    ).toThrow("stale");
    expect(() => prepareCampaignPreparationSave(campaign, { ...draft, vault: "a\nb" })).toThrow(
      "invalid",
    );
  });

  it("keeps how the vault is read, and forgets it when disconnected", () => {
    const reading = {
      source: "server",
      by: "type",
      kinds: { character: "characters" },
      secret: [" Secret ", "", "Secret"],
    } as const;
    const detail = { vault: "", newEntries: "dm", reading, expectedRevision: 2 } as const;
    const saved = prepareCampaignPreparationSave(dataset({}), detail);
    const value = saved.operation === "put" ? saved.value : undefined;
    expect(campaignPreparation(dataset(value)).reading).toEqual({ ...reading, secret: ["Secret"] });
    expect(
      prepareCampaignPreparationSave(dataset(value), { ...detail, reading: undefined }),
    ).toMatchObject({ value: { vault: "", newEntries: "dm" } });
    expect(
      campaignPreparation(
        dataset({ vaultReading: { source: "browser", kinds: { a: "settings", b: "locations" } } }),
      ).reading,
    ).toMatchObject({ by: "", kinds: { b: "locations" } });
    expect(
      campaignPreparation(dataset({ vaultReading: { source: "cloud" } })).reading,
    ).toBeUndefined();
  });
});
