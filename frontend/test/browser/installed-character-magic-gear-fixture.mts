import assert from "node:assert/strict";
import { test } from "node:test";
import { resolve } from "node:path";
import { openSheet, save, type Fixture } from "./installed-character-builder-fixture.mts";
import { readyCharacter } from "./installed-character-command-fixture.mts";

interface Attack {
  itemId?: string;
  ref?: string;
  attackBonus: number;
  damage: string;
}

/** "1d8 +2" with its modifier raised by `bonus`. */
const raised = (damage: string, bonus: number): string => {
  const match = /^(\S+) ([+-]\d+)$/u.exec(damage);
  assert.ok(match, damage);
  const modifier = Number(match[2]) + bonus;
  return `${match[1]} ${modifier < 0 ? "" : "+"}${modifier}`;
};

export function registerMagicGearTest(enabled: boolean, fixture: () => Fixture): void {
  void test(
    "Compendium magic weapons and shields count on the sheet, and a named one says what is left",
    { skip: !enabled, timeout: 120000 },
    async (t) => {
      const f = fixture(),
        key = "magic-gear",
        initial = await readyCharacter(f, key),
        input = initial.state.inputs;
      const item = (id: string, kind: string, ref: string, extra: object = {}) => ({
        id,
        name: "Personal " + id,
        reference: { kind, id: ref },
        quantity: 1,
        location: "equipped",
        attuned: false,
        acquisition: "",
        notes: "",
        ...extra,
      });
      input.play.inventory = [
        item("plain", "weapon", "longsword"),
        item("shield", "armor", "shield"),
      ];
      const plain = await save(f, key, input, initial.revision, "plain");
      // The DMG records cover every base and +1 to +3; each item picks its own.
      input.play.inventory = [
        item("plain", "weapon", "longsword"),
        item("magic", "magic-item", "weapon-1-2-or-3", {
          name: "Weapon, +1, +2, or +3",
          baseItemId: "longsword",
          bonus: 1,
        }),
        item("shield", "magic-item", "shield-1-2-or-3", {
          name: "Shield, +1, +2, or +3",
          bonus: 2,
        }),
        // A named weapon whose extra damage is only in its text.
        item("flame", "magic-item", "flame-tongue", {
          name: "Flame Tongue",
          baseItemId: "shortsword",
          location: "carried",
        }),
      ];
      const magic = await save(f, key, input, plain.revision, "magic");
      const before = plain.state.projection.sheet,
        after = magic.state.projection.sheet;
      const row = (sheet: { weapons: Attack[] }, id: string): Attack => {
        const found = sheet.weapons.find((weapon) => weapon.itemId === id);
        assert.ok(found, JSON.stringify(sheet.weapons));
        return found;
      };
      const longsword = row(before, "plain"),
        enchanted = row(after, "magic");
      assert.equal(enchanted.ref, "longsword");
      assert.equal(enchanted.attackBonus, longsword.attackBonus + 1);
      assert.equal(enchanted.damage, raised(longsword.damage, 1));
      assert.equal(after.derived.armorClass, before.derived.armorClass + 2);
      assert.deepEqual(
        magic.evaluation.issues.filter((issue: { id: string }) => issue.id.startsWith("item-")),
        [],
      );

      const { page, sheet } = await openSheet(t, f, key, "en", "combat");
      // The row names the magic weapon and notes what it is.
      const attack = sheet.locator(".dsc-attack-table tbody tr").filter({
        has: page.locator(".dsc-gear", { hasText: "Longsword, +1" }),
      });
      await attack.waitFor();
      assert.match((await attack.locator("th").textContent()) ?? "", /^Weapon, \+1, \+2, or \+3/u);
      assert.match(
        (await attack.locator(".dsc-hit").textContent()) ?? "",
        new RegExp(`^\\+${enchanted.attackBonus}\\b`, "u"),
      );
      if (process.env["CODEX_UI_SCREENSHOTS"] === "1")
        await page.screenshot({ path: resolve(f.output, "magic-gear.png") });

      input.play.inventory = [
        {
          ...input.play.inventory.find((entry: { id: string }) => entry.id === "flame")!,
          location: "equipped",
          attuned: true,
        },
        // What this one's bonus turns into each turn is only in its text.
        item("defender", "magic-item", "defender", {
          name: "Defender",
          baseItemId: "longsword",
          attuned: true,
        }),
      ];
      const flame = await save(f, key, input, magic.revision, "flame");
      assert.equal(row(flame.state.projection.sheet, "flame").ref, "shortsword");
      const combat = await openSheet(t, f, key, "en", "combat");
      await combat.sheet.locator(".dsc-attack-table").getByText("+2d6 Fire while ablaze").waitFor();
      if (process.env["CODEX_UI_SCREENSHOTS"] === "1")
        await combat.page.screenshot({ path: resolve(f.output, "magic-gear-extra.png") });
      const equipment = await openSheet(t, f, key, "en", "equipment");
      await equipment.sheet.locator('[data-focus-key^="storage/open"]').first().click();
      const backpack = equipment.sheet.getByRole("dialog");
      const flameRow = backpack.locator('.dsc-bp-row[data-item="flame"]');
      await flameRow.click({ button: "right" });
      const location = equipment.page.getByRole("menuitem", { name: "Location", exact: true });
      await location.waitFor();
      await equipment.page.keyboard.press("Escape");
      await backpack.locator('.dsc-bp-row[data-item="defender"] .dsc-bp-name').click();
      await backpack.getByText("The sheet does not calculate everything this item does").waitFor();
      if (process.env["CODEX_UI_SCREENSHOTS"] === "1")
        await equipment.page.screenshot({ path: resolve(f.output, "magic-gear-note.png") });
    },
  );

  void test(
    "An item's kind, charges and spells work on the sheet, and dawn is not a rest",
    { skip: !enabled, timeout: 120000 },
    async (t) => {
      const f = fixture(),
        key = "item-charges",
        initial = await readyCharacter(f, key),
        input = initial.state.inputs;
      const worn = (id: string, ref: string, name: string) => ({
        id,
        name,
        reference: { kind: "magic-item", id: ref },
        quantity: 1,
        location: "equipped",
        attuned: true,
        acquisition: "",
        notes: "",
      });
      input.play.inventory = [
        worn("belt", "belt-of-giant-strength", "Belt of Giant Strength"),
        worn("helm", "medallion-of-thoughts", "Medallion of Thoughts"),
        worn("ring", "ring-of-elemental-command", "Ring of Elemental Command"),
      ];
      await save(f, key, input, initial.revision, "charges");

      // The owner says which giant's belt it is.
      const { page, sheet, saveChange } = await openSheet(t, f, key, "en", "equipment");
      const shot = async (name: string): Promise<void> => {
        if (process.env["CODEX_UI_SCREENSHOTS"] === "1")
          await page.screenshot({ path: resolve(f.output, name) });
      };
      await sheet.locator('[data-focus-key^="storage/open"]').first().click();
      const backpack = sheet.getByRole("dialog");
      await backpack.locator('.dsc-bp-row[data-item="belt"] .dsc-bp-name').click();
      await saveChange(() => backpack.getByLabel("Kind", { exact: true }).selectOption("storm"));
      await backpack.locator(".dsc-gear", { hasText: "Storm Giant" }).first().waitFor();
      await shot("item-kind.png");
      await backpack.locator('.dsc-bp-row[data-item="ring"] .dsc-bp-name').click();
      await saveChange(() => backpack.getByLabel("Kind", { exact: true }).selectOption("fire"));

      // Its own level, save DC and charges stand beside each spell.
      const spells = await openSheet(t, f, key, "en", "spells");
      const firestorm = spells.sheet.locator('[data-spell-grant="item:ring:fire-storm"]');
      await firestorm.getByText("Save DC 18 · Charges: 4").waitFor();
      await spells.sheet.locator('[data-spell-grant="item:helm:detect-thoughts"]').waitFor();
      await firestorm.scrollIntoViewIfNeeded();
      if (process.env["CODEX_UI_SCREENSHOTS"] === "1")
        await spells.page.screenshot({ path: resolve(f.output, "item-spells.png") });
      await spells.saveChange(() =>
        firestorm.getByRole("button", { name: "Cast", exact: true }).click(),
      );

      // A long rest only reminds of what dawn gives back.
      const rest = await openSheet(t, f, key, "en", "combat");
      await rest.sheet.getByText("1 / 5", { exact: true }).first().waitFor();
      await rest.sheet.getByRole("button", { name: "Long rest", exact: true }).click();
      const dawn = rest.sheet.getByRole("dialog").locator("li", { hasText: "Dawn +1d4+1" });
      await dawn.getByText("1 / 5").waitFor();
      if (process.env["CODEX_UI_SCREENSHOTS"] === "1")
        await rest.page.screenshot({ path: resolve(f.output, "item-dawn.png") });
    },
  );
}
