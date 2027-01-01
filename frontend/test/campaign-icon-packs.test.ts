import { afterEach, describe, expect, it } from "vitest";
import {
  activeIconStyle,
  applyCampaignTheme,
  applySiteIconStyle,
  setPersonalIconStyle,
} from "../src/app/campaign-appearance.js";
import { campaignIconPacks, prepareCampaignIconPacksSave } from "../src/app/campaign-icon-packs.js";
import type {
  CampaignCollection,
  CampaignCollectionName,
  CampaignDataset,
} from "../src/core/campaign-data.js";
import { setCustomIconPacks, starterIconPackTemplate } from "../src/ui/icons/index.js";

describe("campaign custom icon packs", () => {
  afterEach(() => {
    setCustomIconPacks([]);
    setPersonalIconStyle(undefined);
    applySiteIconStyle("standard");
  });

  it("prepares optimistic settings/iconPacks saves and preserves unknown fields", () => {
    const template = starterIconPackTemplate();
    const campaign = dataset([
      {
        key: "iconPacks",
        revision: 2,
        value: { extra: true, packs: [] },
      },
    ]);
    const mutation = prepareCampaignIconPacksSave(campaign, {
      expectedRevision: 2,
      packs: [template],
    });
    expect(mutation).toEqual({
      operation: "put",
      collection: "settings",
      key: "iconPacks",
      expectedRevision: 2,
      value: { extra: true, packs: [template] },
    });
  });

  it("rejects stale revisions and duplicate pack IDs", () => {
    const template = starterIconPackTemplate();
    expect(() =>
      prepareCampaignIconPacksSave(dataset(), {
        expectedRevision: 1,
        packs: [template],
      }),
    ).toThrow("custom icon packs revision is stale");
    expect(() =>
      prepareCampaignIconPacksSave(dataset(), {
        expectedRevision: 0,
        packs: [template, template],
      }),
    ).toThrow('Duplicate icon pack ID "my-custom-pack"');
  });

  it("activates custom packs from campaign data and falls back cleanly when removed", () => {
    const custom = starterIconPackTemplate();
    const withPack = dataset([
      { key: "iconPacks", revision: 1, value: { packs: [custom] } },
      { key: "appearance", revision: 1, value: { theme: "classic", iconStyle: custom.id } },
    ]);
    expect(campaignIconPacks(withPack)).toHaveLength(1);
    applyCampaignTheme(withPack);
    expect(activeIconStyle()).toBe("my-custom-pack");

    // Deleting the pack reverts active icon style to the built-in icons.
    const removed = dataset([
      { key: "iconPacks", revision: 2, value: { packs: [] } },
      { key: "appearance", revision: 1, value: { theme: "classic", iconStyle: custom.id } },
    ]);
    applyCampaignTheme(removed);
    expect(activeIconStyle()).toBe("standard");
  });
});

const names: readonly CampaignCollectionName[] = [
  "characters",
  "relationships",
  "locations",
  "events",
  "mysteries",
  "factions",
  "pantheon",
  "artifacts",
  "settings",
  "historicalEvents",
  "campaign",
  "companions",
];

function dataset(settings: CampaignCollection["records"] = []): CampaignDataset {
  return {
    contractVersion: "campaign-data.v1",
    collections: names.map((name) => ({
      name,
      shape:
        name === "factions" || name === "settings" || name === "campaign"
          ? ("keyed" as const)
          : ("list" as const),
      materialized: true,
      revision: 1,
      records: name === "settings" ? settings : [],
    })),
  };
}
