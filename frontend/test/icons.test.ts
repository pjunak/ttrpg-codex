import { afterEach, describe, expect, it } from "vitest";
import { articleReference } from "../src/app/article-context.js";
import { bundledMarkerIcon, bundledMarkerSprite } from "../src/app/campaign-map.js";
import { projectEntity } from "../src/app/campaign-projection.js";
import { campaignPages } from "../src/app/routes.js";
import type { CampaignDataset } from "../src/core/campaign-data.js";
import {
  allMapMarkerIds,
  allUiArtSlots,
  allUiIconNames,
  CUSTOM_ICON_PACK_CONTRACT,
  getActiveIconStyle,
  iconPack,
  iconStyleIds,
  isIconStyleID,
  isUiIconName,
  matchUploadFilename,
  parseCustomIconPack,
  renderStoredIcon,
  setActiveIconStyle,
  setCustomIconPacks,
  slugifyPackID,
  starterIconPackTemplate,
  storedIconName,
  storedIconPlainText,
  storedIconToken,
  uiArt,
  uiIcon,
  uiMarker,
} from "../src/ui/icons/index.js";

const TINY_PNG =
  "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8/5+hHgAHggJ/PchI7wAAAABJRU5ErkJggg==";

describe("icon style packs", () => {
  afterEach(() => {
    setCustomIconPacks([]);
    setActiveIconStyle("medieval");
  });

  it("registers medieval, modern, and scifi packs with medieval as the default", () => {
    expect(iconStyleIds).toEqual(["medieval", "modern", "scifi"]);
    expect(isIconStyleID("medieval")).toBe(true);
    expect(isIconStyleID("modern")).toBe(true);
    expect(isIconStyleID("scifi")).toBe(true);
    expect(isIconStyleID("steampunk")).toBe(false);
    expect(getActiveIconStyle()).toBe("medieval");
    setActiveIconStyle("steampunk" as never);
    expect(getActiveIconStyle()).toBe("medieval");
    setActiveIconStyle("scifi");
    expect(getActiveIconStyle()).toBe("scifi");
  });

  it("provides every UI icon and art slot across medieval, modern, and scifi packs", () => {
    for (const style of iconStyleIds) {
      const pack = iconPack(style);
      for (const name of allUiIconNames) {
        expect(isUiIconName(name)).toBe(true);
        const def = pack.icons[name];
        expect(def).toBeTruthy();
        expect(uiIcon(name, { style })).toBeTruthy();
      }
      for (const slot of allUiArtSlots) {
        expect(pack.art[slot]).toBeTruthy();
        expect(uiArt(slot, { style })).toBeTruthy();
      }
    }
    expect(isUiIconName("not-an-icon")).toBe(false);
  });

  it("validates custom packs with vector, raster, and sprite-sheet overrides and merges onto base", () => {
    const custom = parseCustomIconPack({
      contractVersion: CUSTOM_ICON_PACK_CONTRACT,
      id: "pixel-dungeon",
      name: "Pixel Dungeon",
      description: "Retro RPG sprite pack",
      extends: "modern",
      sheets: {
        main: { src: TINY_PNG, columns: 4, rows: 4, pixelated: true },
      },
      icons: {
        overview: { kind: "sprite", sheet: "main", col: 2, row: 1 },
        party: { kind: "image", src: TINY_PNG, pixelated: true },
        search: {
          kind: "vector",
          paths: [{ kind: "circle", cx: 12, cy: 12, r: 6 }],
        },
      },
      art: {
        "loading-seal": { kind: "sprite", sheet: "main", col: 0, row: 0 },
        "empty-archive": TINY_PNG,
      },
    });

    setCustomIconPacks([custom]);
    expect(isIconStyleID("pixel-dungeon")).toBe(true);
    const resolved = iconPack("pixel-dungeon");
    expect(resolved.icons.overview).toEqual({ kind: "sprite", sheet: "main", col: 2, row: 1 });
    expect(resolved.icons.party).toEqual({ kind: "image", src: TINY_PNG, pixelated: true });
    // Non-overridden icons inherit cleanly from the `extends` base pack (`modern`).
    expect(resolved.icons.events).toEqual(iconPack("modern").icons.events);
    expect(resolved.art["loading-seal"]).toEqual({ kind: "sprite", sheet: "main", col: 0, row: 0 });
    expect(resolved.art["empty-graph"]).toEqual(iconPack("modern").art["empty-graph"]);
    expect(uiIcon("overview", { style: "pixel-dungeon" })).toBeTruthy();
    expect(uiArt("loading-seal", { style: "pixel-dungeon" })).toBeTruthy();
  });

  it("rejects unsafe or malformed custom packs", () => {
    expect(() => parseCustomIconPack({ contractVersion: "wrong" })).toThrow();
    expect(() =>
      parseCustomIconPack({
        ...starterIconPackTemplate(),
        id: "medieval",
      }),
    ).toThrow();
    expect(() =>
      parseCustomIconPack({
        ...starterIconPackTemplate(),
        icons: { overview: { kind: "image", src: "javascript:alert(1)" } },
      }),
    ).toThrow();
    expect(() =>
      parseCustomIconPack({
        ...starterIconPackTemplate(),
        sheets: { main: { src: TINY_PNG, columns: 2, rows: 2 } },
        icons: { overview: { kind: "sprite", sheet: "main", col: 5, row: 0 } },
      }),
    ).toThrow();
    const withPath = (d: string): unknown =>
      parseCustomIconPack({
        ...starterIconPackTemplate(),
        icons: { overview: { paths: [{ kind: "path", d }] } },
      });
    expect(withPath("M4 11-2.5 4e-1L20 7Z")).toBeTruthy();
    expect(() => withPath("M4 11 L20 7 <")).toThrow();
    expect(() => withPath("M4 11 L20 7 @")).toThrow();
  });

  it("matches upload filenames and slugifies pack IDs", () => {
    expect(matchUploadFilename("overview.svg")).toEqual({ kind: "icon", name: "overview" });
    expect(matchUploadFilename("world_map.png")).toEqual({ kind: "icon", name: "world-map" });
    expect(matchUploadFilename("dragon.svg")).toEqual({ kind: "icon", name: "dragon" });
    expect(matchUploadFilename("loading_seal.webp")).toEqual({ kind: "art", slot: "loading-seal" });
    expect(matchUploadFilename("castle.png")).toEqual({ kind: "marker", id: "castle" });
    expect(matchUploadFilename("major-city.webp")).toEqual({ kind: "marker", id: "major_city" });
    expect(matchUploadFilename("marker-fortress.png")).toEqual({ kind: "marker", id: "fortress" });
    expect(matchUploadFilename("fortress.svg")).toEqual({ kind: "icon", name: "fortress" });
    expect(matchUploadFilename("random-photo.jpg")).toBeUndefined();
    expect(slugifyPackID("Cyberpunk 2099!")).toBe("cyberpunk-2099");
    expect(slugifyPackID("Medieval")).toBe("custom-medieval");
  });

  it("resolves stored icon tokens and default glyphs without touching custom user text", () => {
    expect(storedIconToken("dragon")).toBe("icon:dragon");
    expect(storedIconName("icon:dragon")).toBe("dragon");
    expect(storedIconName("icon:not-real")).toBeUndefined();
    expect(storedIconName("🛡")).toBe("party");
    expect(storedIconName("⚑")).toBe("flag");
    expect(storedIconName("✝")).toBe("cross");
    expect(storedIconName("🐾")).toBe("companions");
    expect(storedIconName("📍")).toBe("locations");
    // User-authored emojis and plain text stay literal.
    expect(storedIconName("🦉")).toBeUndefined();
    expect(storedIconName("⚔")).toBeUndefined();
    expect(storedIconName("★")).toBeUndefined();
    expect(renderStoredIcon("🦉")).toBe("🦉");
    expect(typeof renderStoredIcon("icon:dragon")).toBe("object");
    expect(storedIconPlainText("icon:dragon")).toBe("");
    expect(storedIconPlainText("🦉")).toBe("🦉");
    expect(storedIconPlainText("🛡")).toBe("🛡");

    // Semantic icon tokens pass through short-icon guards in projections and article references.
    const campaign: CampaignDataset = {
      contractVersion: "campaign-data.v1",
      collections: [
        {
          name: "factions",
          shape: "keyed",
          materialized: true,
          revision: 1,
          records: [
            {
              key: "drakes",
              revision: 1,
              value: { name: "Order of Drakes", badge: "icon:dragon" },
            },
            { key: "long", revision: 1, value: { name: "Long Badge", badge: "not-a-valid-token" } },
          ],
        },
        {
          name: "characters",
          shape: "list",
          materialized: true,
          revision: 1,
          records: [{ key: "kael", revision: 1, value: { name: "Kael", faction: "drakes" } }],
        },
        {
          name: "settings",
          shape: "keyed",
          materialized: true,
          revision: 1,
          records: [],
        },
      ],
    };
    const factionsPage = campaignPages.find((p) => p.collection === "factions")!;
    expect(projectEntity(campaign, campaign.collections[0]!.records[0]!, factionsPage).icon).toBe(
      "icon:dragon",
    );
    expect(
      projectEntity(campaign, campaign.collections[0]!.records[1]!, factionsPage).icon,
    ).toBeUndefined();
    expect(articleReference(campaign, "characters", "kael").icon).toBe("icon:dragon");
  });

  it("validates custom map marker overrides and serves them for active custom packs", () => {
    expect(allMapMarkerIds.length).toBe(28);
    expect(bundledMarkerIcon("castle")).toBe("/icons-defaults/castle.svg");
    expect(bundledMarkerSprite("castle")).toBeUndefined();

    const custom = parseCustomIconPack({
      ...starterIconPackTemplate(),
      id: "atlas-custom",
      name: "Atlas Custom",
      sheets: { pins: { src: TINY_PNG, columns: 4, rows: 2, pixelated: true } },
      markers: {
        castle: TINY_PNG,
        tower: { kind: "sprite", sheet: "pins", col: 3, row: 1 },
      },
    });
    setCustomIconPacks([custom]);
    setActiveIconStyle("atlas-custom");

    expect(uiMarker("castle")).toEqual({ kind: "image", src: TINY_PNG });
    expect(bundledMarkerIcon("castle")).toBe(TINY_PNG);
    expect(bundledMarkerIcon("tower")).toBeUndefined();
    expect(bundledMarkerSprite("tower")).toEqual({
      style: `--ui-sprite-src: url("${TINY_PNG}"); --ui-sprite-size: 400% 200%; --ui-sprite-pos: 100% 100%`,
      pixelated: true,
    });
    // Non-overridden markers keep the bundled default SVG.
    expect(bundledMarkerIcon("village")).toBe("/icons-defaults/village.svg");

    expect(() =>
      parseCustomIconPack({
        ...starterIconPackTemplate(),
        markers: { "unknown-pin": TINY_PNG },
      }),
    ).toThrow();

    // Modern and Sci-Fi built-in packs provide distinct vector map markers for every bundled ID.
    for (const style of ["modern", "scifi"] as const) {
      setActiveIconStyle(style);
      for (const id of allMapMarkerIds) {
        const marker = uiMarker(id);
        expect(marker?.kind).toBe("image");
        expect(bundledMarkerIcon(id)).toMatch(/^data:image\/svg\+xml,/u);
      }
    }

    // Custom packs also accept vector art and vector marker definitions.
    const vectorCustom = parseCustomIconPack({
      ...starterIconPackTemplate(),
      id: "vector-atlas",
      name: "Vector Atlas",
      extends: "modern",
      art: {
        "loading-seal": { kind: "vector", paths: [{ kind: "circle", cx: 12, cy: 12, r: 8 }] },
      },
      markers: {
        castle: { kind: "vector", paths: [{ kind: "rect", x: 5, y: 5, width: 14, height: 14 }] },
      },
    });
    setCustomIconPacks([vectorCustom]);
    setActiveIconStyle("vector-atlas");
    expect(uiArt("loading-seal")).toBeTruthy();
    expect(bundledMarkerIcon("castle")).toMatch(/^data:image\/svg\+xml,/u);
    const modernVillage = uiMarker("village", "modern");
    expect(modernVillage?.kind).toBe("image");
    if (modernVillage?.kind === "image") {
      expect(bundledMarkerIcon("village")).toBe(modernVillage.src);
    }
  });
});
