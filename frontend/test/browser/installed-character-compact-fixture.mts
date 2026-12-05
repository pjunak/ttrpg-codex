import assert from "node:assert/strict";
import { test } from "node:test";
import { resolve } from "node:path";
import { openBuilder, save, type Fixture } from "./installed-character-builder-fixture.mts";
import { readyCharacter } from "./installed-character-command-fixture.mts";

const control = (key: string): string => "[data-focus-key=" + JSON.stringify(key) + "]";

export function registerCompactTests(enabled: boolean, fixture: () => Fixture): void {
  for (const locale of ["en", "cs"])
    void test(
      "Compact mockup uses real cards, Equipment dialogs and class navigation (" + locale + ")",
      { skip: !enabled, timeout: 120000 },
      async (t) => {
        const f = fixture(),
          key = "compact-final-" + locale,
          initial = await readyCharacter(f, key),
          input = initial.state.inputs;
        const item = (id: string, kind: string, ref: string, location: string) => ({
          id,
          name: "Personal " + id,
          reference: { kind, id: ref },
          quantity: 1,
          location,
          attuned: false,
          acquisition: "Reward",
          notes: "Keep " + id,
        });
        input.play.inventory = [
          { ...item("armor", "armor", "chain-mail", "equipped"), bodyPlacement: "body" },
          item("blade", "weapon", "longsword", "equipped"),
          item("shield", "armor", "shield", "equipped"),
          { ...item("dagger", "weapon", "dagger", "carried"), containerId: "pouch", quantity: 2 },
          {
            ...item("ring", "magic-item", "ring-of-protection", "equipped"),
            bodyPlacement: "other",
            attuned: true,
          },
        ];
        input.play.containers = [{ id: "pouch", name: "Utility pouch" }];
        input.play.hp = 5;
        input.play.inspiration = true;
        input.play.currency = { cp: 1, sp: 2, ep: 3, gp: 4, pp: 5 };
        input.play.quickUse = ["dagger"];
        let stored = await save(f, key, input, initial.revision, "inventory");
        for (const [hand, itemId] of [
          ["main", "blade"],
          ["off", "shield"],
        ])
          stored = await f.call("save", {
            key,
            operation: "play",
            operationId: key + hand,
            expectedRevision: stored.revision,
            change: { operation: "set-hand", hand, itemId },
          });
        assert.equal(stored.status, "ready");
        const { page, sheet, status, read } = await openBuilder(t, f, key, locale);
        const text =
          locale === "cs"
            ? {
                saved: /^Uloženo$/,
                inspiration: "Inspirace",
                search: "Hledat v inventáři",
                sort: "Řadit podle",
                add: "Přidat předmět",
                find: "Najít předmět v katalogu",
                addDagger: "Přidat: Dagger",
                selected: "Přidat vybrané předměty",
                addTo: "Přidat do",
                close: "Zavřít",
              }
            : {
                saved: /^Saved$/,
                inspiration: "Inspiration",
                search: "Search inventory",
                sort: "Sort by",
                add: "Add item",
                find: "Find catalog item",
                addDagger: "Add Dagger",
                selected: "Add selected items",
                addTo: "Add to",
                close: "Close",
              };
        assert.equal(await sheet.locator("#dnd-builder-tab-levels").count(), 0);
        await sheet.locator("#dnd-tab-sheet").click();
        assert.equal(
          await sheet.locator('.dnd-sheet-tabs [role="tab"] > [data-ui-icon] > .ui-icon').count(),
          6,
        );
        assert.equal(
          await sheet
            .getByLabel(locale === "cs" ? "Aktuální životy" : "Current HP", { exact: true })
            .count(),
          1,
        );
        assert.equal(
          await sheet
            .getByRole("meter", {
              name: locale === "cs" ? "Aktuální zdraví" : "Current health",
              exact: true,
            })
            .getAttribute("aria-valuenow"),
          "5",
        );
        await sheet
          .locator(".dsc-size")
          .getByRole("button", { name: locale === "cs" ? "Střední" : "Medium", exact: true })
          .waitFor();
        assert.equal(await sheet.locator(".dse-coins").count(), 0);
        assert.equal(await sheet.locator(".dse-backpack").count(), 0);
        // Sheet and Combat share the hit-point block of the context bar.
        const health = await sheet.locator(".dsc-health").evaluate((node) => {
          const r = node.getBoundingClientRect();
          return [r.x, r.width, r.height];
        });
        await sheet.locator("#dnd-tab-combat").click();
        assert.deepEqual(
          await sheet.locator(".dsc-health").evaluate((node) => {
            const r = node.getBoundingClientRect();
            return [r.x, r.width, r.height];
          }),
          health,
        );
        assert.equal(await sheet.locator(".dsc-combat-ability").count(), 6);
        assert.equal(await sheet.locator(".dsc-combat-ability .dse-number").count(), 0);
        // Reach comes from the Engine: the rules profile's melee reach.
        const attacks = sheet.locator(".dsc-attack-table");
        assert.ok(
          (await attacks.locator("thead").textContent())?.includes(
            locale === "cs" ? "Dosah" : "Range",
          ),
        );
        assert.equal(
          await attacks
            .locator("tbody tr")
            .filter({ hasText: "Longsword" })
            .locator("td")
            .nth(2)
            .textContent(),
          "5 ft",
        );
        await sheet.getByRole("checkbox", { name: text.inspiration, exact: true }).uncheck();
        await status.filter({ hasText: text.saved }).waitFor();
        assert.equal((await read()).state.inputs.play.inspiration, false);
        await sheet.locator(control("vitals/current-hp")).fill("4");
        await status.filter({ hasText: text.saved }).waitFor();
        assert.equal((await read()).state.inputs.play.hp, 4);
        for (const tab of ["sheet", "combat", "equipment"]) {
          await sheet.locator("#dnd-tab-" + tab).click();
          await page.screenshot({
            path: resolve(f.output, "compact-final-" + tab + "-" + locale + ".png"),
            fullPage: true,
          });
        }
        const frames: {
          height: number;
          width: number;
          retained: string;
          content: number;
          tab: string;
        }[] = [];
        // Full-page screenshots can temporarily resize the viewport. Measure the
        // settled layout after visiting each tab at the restored viewport size.
        for (const tab of ["sheet", "combat", "equipment", "tools"]) {
          await sheet.locator("#dnd-tab-" + tab).click();
          await page.evaluate(
            () =>
              new Promise<void>((done) =>
                requestAnimationFrame(() => requestAnimationFrame(() => done())),
              ),
          );
        }
        for (const tab of ["sheet", "combat", "equipment", "tools"]) {
          await sheet.locator("#dnd-tab-" + tab).click();
          await page.evaluate(
            () =>
              new Promise<void>((done) =>
                requestAnimationFrame(() => requestAnimationFrame(() => done())),
              ),
          );
          frames.push(
            await sheet.locator(".dnd-sheet-shell").evaluate(
              (node, tab) => ({
                height: node.getBoundingClientRect().height,
                width: node.getBoundingClientRect().width,
                retained: (node as HTMLElement).style.getPropertyValue("--dsc-content-height"),
                content: node.querySelector(".dnd-sheet-panel")!.getBoundingClientRect().height,
                tab,
              }),
              tab,
            ),
          );
        }
        assert.ok(
          Math.max(...frames.map((frame) => frame.height)) -
            Math.min(...frames.map((frame) => frame.height)) <=
            1,
          "Visited tabs keep their outer frame: " + JSON.stringify(frames),
        );
        await sheet.locator("#dnd-tab-equipment").click();
        assert.equal(await sheet.getByLabel("GP", { exact: true }).inputValue(), "4");
        // The Engine converts the coins with the rules profile's coin values.
        const worth = sheet.locator(".dsc-worth .dsc-cell-value");
        assert.equal(await worth.textContent(), locale === "cs" ? "55,71 gp" : "55.71 gp");
        await sheet.getByLabel("EP", { exact: true }).fill("17");
        await status.filter({ hasText: text.saved }).waitFor();
        await worth.filter({ hasText: locale === "cs" ? "62,71 gp" : "62.71 gp" }).waitFor();
        // The body figure opens in a window from the Worn and held list; a place lists its items.
        await sheet.locator(control("placement/open")).click();
        assert.equal(await sheet.getByRole("dialog").locator(".dsc-body-slot").count(), 11);
        await sheet.locator(control("figure/body")).click();
        await page.screenshot({ path: resolve(f.output, "compact-figure-" + locale + ".png") });
        await sheet.locator(control("placement/stow/armor")).click();
        await status.filter({ hasText: text.saved }).waitFor();
        assert.equal((await read()).state.inputs.play.inventory[0].location, "carried");
        await sheet.locator(control("placement/choose/armor")).click();
        await status.filter({ hasText: text.saved }).waitFor();
        assert.deepEqual((await read()).state.inputs.play.inventory[0], input.play.inventory[0]);
        await sheet
          .getByRole("dialog")
          .getByRole("button", { name: text.close, exact: true })
          .click();
        await page.waitForFunction(
          () => document.activeElement?.getAttribute("data-focus-key") === "placement/open",
        );
        await sheet.locator(control("storage/open/pouch")).click();
        let dialog = sheet.getByRole("dialog");
        await page.screenshot({ path: resolve(f.output, "compact-backpack-" + locale + ".png") });
        await dialog.getByLabel(text.search, { exact: true }).fill("dagger");
        await dialog.getByLabel(text.sort, { exact: true }).selectOption("quantity");
        await dialog.getByRole("button", { name: text.add, exact: true }).click();
        await dialog.getByLabel(text.find, { exact: true }).fill("dagger");
        await dialog.getByRole("button", { name: text.addDagger, exact: true }).click();
        await dialog.getByLabel(text.addTo, { exact: true }).selectOption("dagger");
        await dialog.getByRole("button", { name: text.selected, exact: true }).click();
        await status.filter({ hasText: text.saved }).waitFor();
        assert.equal(await dialog.getByLabel(text.search, { exact: true }).inputValue(), "dagger");
        assert.equal(await dialog.getByLabel(text.sort, { exact: true }).inputValue(), "quantity");
        let current = await read();
        assert.equal(current.state.inputs.play.inventory.length, input.play.inventory.length);
        assert.deepEqual(current.state.inputs.play.inventory[3], {
          ...input.play.inventory[3],
          quantity: 3,
        });
        assert.equal(current.state.inputs.play.currency.ep, 17);
        await dialog.getByRole("button", { name: text.add, exact: true }).click();
        await dialog.getByLabel(text.find, { exact: true }).fill("dagger");
        await dialog.getByRole("button", { name: text.addDagger, exact: true }).click();
        await dialog.getByRole("button", { name: text.selected, exact: true }).click();
        await status.filter({ hasText: text.saved }).waitFor();
        current = await read();
        assert.equal(current.state.inputs.play.inventory.length, input.play.inventory.length + 1);
        assert.equal(current.state.inputs.play.inventory[5].containerId, "pouch");
        assert.notEqual(current.state.inputs.play.inventory[5].id, "dagger");
        await dialog.getByRole("button", { name: text.add, exact: true }).click();
        await dialog.getByRole("button", { name: text.close, exact: true }).click();
        assert.equal(await dialog.getByLabel(text.search, { exact: true }).inputValue(), "dagger");
        // Native close is queued. Deliver it after the user focuses a different
        // control so cleanup must retain that focus instead of stealing it back.
        await dialog.evaluate((node) => {
          node.addEventListener(
            "close",
            (event) => {
              event.stopImmediatePropagation();
              node.setAttribute("data-test-close-pending", "");
              const release = (event: FocusEvent) => {
                if (!(event.target instanceof HTMLElement) || event.target.id !== "dnd-tab-sheet")
                  return;
                document.removeEventListener("focusin", release);
                node.dispatchEvent(new Event("close"));
              };
              document.addEventListener("focusin", release);
            },
            { once: true, capture: true },
          );
        });
        await dialog.getByRole("button", { name: text.close, exact: true }).click();
        await sheet.locator("dialog[data-test-close-pending]").waitFor({ state: "attached" });
        for (const width of [1360, 1024, 390, 320]) {
          await page.setViewportSize({ width, height: 1000 });
          await page.evaluate((width) => {
            document.documentElement.style.fontSize = width < 500 ? "200%" : "";
            document.documentElement.dataset.theme =
              width === 1024 || width === 320 ? "moonlit" : "classic";
          }, width);
          const navigation = sheet.locator(".dnd-sheet-tabs");
          await page.waitForFunction(() => {
            const nav = document.querySelector(".addon-dnd-character .dnd-sheet-tabs")!;
            return (
              nav.getAttribute("aria-orientation") ===
              (getComputedStyle(nav).flexDirection === "column" ? "vertical" : "horizontal")
            );
          });
          const labels = await navigation.getByRole("tab").evaluateAll((tabs) =>
            tabs.map((tab) => {
              const walker = document.createTreeWalker(tab, NodeFilter.SHOW_TEXT);
              const lines = [];
              for (let node = walker.nextNode(); node; node = walker.nextNode()) {
                if (!node.textContent?.trim()) continue;
                const range = document.createRange();
                range.selectNodeContents(node);
                lines.push(...range.getClientRects());
              }
              const box = tab.getBoundingClientRect();
              return {
                label: tab.textContent,
                lines: lines.length,
                fits: lines.every((line) => line.left >= box.left && line.right <= box.right),
              };
            }),
          );
          assert.ok(
            labels.every((label) => label.lines === 1 && label.fits),
            JSON.stringify({ width, locale, labels }),
          );
          await sheet.locator("#dnd-tab-sheet").focus();
          await sheet.locator("dialog.character-dialog").waitFor({ state: "detached" });
          await page.keyboard.press(
            (await navigation.getAttribute("aria-orientation")) === "vertical"
              ? "ArrowDown"
              : "ArrowRight",
          );
          assert.equal(
            await sheet.locator("#dnd-tab-combat").getAttribute("aria-selected"),
            "true",
            JSON.stringify({
              locale,
              width,
              focus: await page.evaluate(() => document.activeElement?.outerHTML),
              orientation: await navigation.getAttribute("aria-orientation"),
            }),
          );
          assert.equal(
            await sheet
              .locator("#dnd-tab-combat")
              .evaluate((node) => node === document.activeElement),
            true,
          );
          if (width === 320)
            await navigation.screenshot({
              path: resolve(f.output, "compact-tabs-phone-" + locale + ".png"),
            });
          for (const tab of ["sheet", "combat", "equipment", "builder"]) {
            await sheet.locator("#dnd-tab-" + tab).click();
            // Name the elements that stick out: installed runs upload no traces,
            // and the probe must stay free of page text (private compendium).
            const probe = await page.evaluate(() => {
              const bad: unknown[] = [];
              const walk = (root: Document | ShadowRoot) => {
                for (const el of root.querySelectorAll("*")) {
                  if (el.shadowRoot) walk(el.shadowRoot);
                  const r = el.getBoundingClientRect();
                  if (r.right > innerWidth + 1 && r.width > 0)
                    bad.push({
                      tag: el.tagName,
                      cls: String((el as HTMLElement).className).slice(0, 100),
                      right: Math.round(r.right),
                      width: Math.round(r.width),
                    });
                }
              };
              walk(document);
              return {
                ok: document.documentElement.scrollWidth <= innerWidth,
                scrollWidth: document.documentElement.scrollWidth,
                innerWidth,
                bad: bad.slice(0, 10),
              };
            });
            assert.equal(
              probe.ok,
              true,
              locale + " " + width + " " + tab + " " + JSON.stringify(probe),
            );
            if (width === 320)
              await page.screenshot({
                path: resolve(f.output, "compact-final-" + tab + "-phone-" + locale + ".png"),
                fullPage: true,
              });
          }
        }
        await page.reload();
        await page.locator("#character-view-addons").click();
        await sheet.locator("#dnd-tab-equipment").click();
        assert.equal(await sheet.getByLabel("EP", { exact: true }).inputValue(), "17");
        assert.deepEqual((await read()).state.inputs, current.state.inputs);
      },
    );
}
