import { afterEach, describe, expect, it } from "vitest";
import {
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
  setActiveIconStyle,
  setCustomIconPacks,
  slugifyPackID,
  starterIconPackTemplate,
  uiArt,
  uiIcon,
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
  });

  it("matches upload filenames and slugifies pack IDs", () => {
    expect(matchUploadFilename("overview.svg")).toEqual({ kind: "icon", name: "overview" });
    expect(matchUploadFilename("world_map.png")).toEqual({ kind: "icon", name: "world-map" });
    expect(matchUploadFilename("loading_seal.webp")).toEqual({ kind: "art", slot: "loading-seal" });
    expect(matchUploadFilename("random-photo.jpg")).toBeUndefined();
    expect(slugifyPackID("Cyberpunk 2099!")).toBe("cyberpunk-2099");
    expect(slugifyPackID("Medieval")).toBe("custom-medieval");
  });
});
