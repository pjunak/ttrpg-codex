import type {} from "./ui-controls-fixture-api.ts";
import assert from "node:assert/strict";
import { before, after, test, type TestContext } from "node:test";
import { fileURLToPath } from "node:url";
import type { AddressInfo } from "node:net";
import { mkdir } from "node:fs/promises";
import { chromium, type Browser } from "playwright";
import { createServer, type ViteDevServer } from "vite";
import { AxeBuilder } from "@axe-core/playwright";
import { trackBrowserContext } from "./browser-diagnostics.mts";
let browser: Browser, server: ViteDevServer, origin: string;
before(async () => {
  server = await createServer({
    root: fileURLToPath(new URL("../../", import.meta.url)),
    configFile: false,
    logLevel: "error",
    cacheDir: fileURLToPath(new URL("../../node_modules/.vite-ui-tests", import.meta.url)),
    server: { host: "127.0.0.1", port: 0 },
  });
  await server.listen();
  origin = "http://127.0.0.1:" + (server.httpServer!.address() as AddressInfo).port;
  browser = await chromium.launch({ headless: true });
});
after(async () => {
  await browser?.close();
  await server?.close();
});
async function fixture(t: TestContext, width = 1100) {
  const context = await browser.newContext({
    viewport: { width, height: 900 },
    locale: "en-US",
    hasTouch: width < 768,
    isMobile: width < 768,
  });
  const page = await context.newPage(),
    errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  page.setDefaultTimeout(5000);
  await trackBrowserContext(t, context, () => assert.deepEqual(errors, []));
  await page.goto(origin + "/test/browser/ui-controls-fixture.html");
  await page.waitForFunction(() => window.uiControlsFixture !== undefined);
  return page;
}
for (const width of [1100, 320])
  void test(`shared controls meet automated accessibility checks at ${width}px`, async (t) => {
    const page = await fixture(t, width);
    const assertAccessible = async () => {
      const result = await new AxeBuilder({ page })
        .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"])
        .analyze();
      assert.deepEqual(result.violations, [], JSON.stringify(result.violations, null, 2));
    };
    await assertAccessible();
    await page.getByRole("combobox", { name: "Origin", exact: true }).click();
    await assertAccessible();
    await page.keyboard.press("Escape");
    await page.getByRole("button", { name: "Open dialog", exact: true }).click();
    await assertAccessible();
  });
void test("chip picker mirrors a native multiple select for forms, keyboard and reset", async (t) => {
  const page = await fixture(t),
    picker = page.getByRole("combobox", { name: "Companions", exact: true });
  const values = () =>
    page
      .locator("[name=companions]")
      .evaluate((node: HTMLSelectElement) =>
        [...node.selectedOptions].map((option) => option.value),
      );
  assert.deepEqual(await values(), ["hound"]);
  await picker.click();
  assert.deepEqual(
    await page.getByRole("listbox").getByRole("option").allTextContents(),
    ["Cat", "Owl"],
    "disabled and chosen options are not offered",
  );
  await picker.press("Enter");
  assert.deepEqual(await values(), ["hound"], "Enter adds nothing until an option is highlighted");
  await picker.fill("ow");
  await picker.press("ArrowDown");
  await picker.press("Enter");
  assert.deepEqual(await values(), ["hound", "owl"]);
  assert.equal(await picker.inputValue(), "");
  await page.getByRole("button", { name: "Remove Hound", exact: true }).click();
  assert.deepEqual(await values(), ["owl"]);
  await picker.press("Backspace");
  assert.deepEqual(await values(), []);
  assert.equal(await page.evaluate(() => window.uiControlsFixture.chipChanges), 3);
  await picker.press("Escape");
  await page.getByRole("button", { name: "Reset companions", exact: true }).click();
  await page.locator(".ui-chip").filter({ hasText: "Hound" }).waitFor();
  await page.locator("[name=companions]").evaluate((node: HTMLSelectElement) => {
    node.disabled = true;
  });
  await page.locator(".ui-chip-remove:disabled").waitFor();
  assert.equal(await picker.isDisabled(), true);
});

void test("controls follow the document language and keep option labels literal", async (t) => {
  const page = await fixture(t);
  await page.locator("[name=companions]").evaluate((node: HTMLSelectElement) => {
    node.append(new Option("Fang $& $1", "fang", true, true));
  });
  await page.getByRole("button", { name: "Remove Fang $& $1", exact: true }).waitFor();
  await page.evaluate(() => {
    document.documentElement.lang = "cs";
  });
  await page.getByRole("button", { name: "Odebrat Hound", exact: true }).waitFor();
  assert.equal(
    await page
      .getByRole("combobox", { name: "Companions", exact: true })
      .getAttribute("placeholder"),
    "Přidat…",
  );
});

void test("context menus nest, filter and return focus with the keyboard", async (t) => {
  const page = await fixture(t),
    target = page.getByRole("button", { name: "Menu target", exact: true });
  await target.click({ button: "right" });
  const menu = page.getByRole("menu", { name: "Menu target" });
  await menu.waitFor();
  assert.equal(
    await page.evaluate(() => document.activeElement?.textContent),
    "1First",
    "the first available row takes focus",
  );
  await page.keyboard.press("ArrowDown");
  assert.match(
    (await page.evaluate(() => document.activeElement?.textContent)) ?? "",
    /Places/,
    "disabled rows are skipped",
  );
  await page.keyboard.press("ArrowRight");
  const places = page.getByRole("menu", { name: "Places" });
  await places.waitFor();
  const scan = await new AxeBuilder({ page })
    .include(".ui-menu")
    .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"])
    .analyze();
  assert.deepEqual(scan.violations, [], JSON.stringify(scan.violations, null, 2));
  assert.equal(
    await places.getByRole("menuitemcheckbox", { name: /Keep/ }).getAttribute("aria-checked"),
    "true",
  );
  await page.keyboard.type("har");
  assert.equal(await places.getByRole("menuitemcheckbox").filter({ visible: true }).count(), 1);
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("ArrowLeft");
  await page.keyboard.press("ArrowRight");
  await page.keyboard.press("Escape");
  assert.equal(await places.count(), 0, "Escape closes only the submenu");
  await page.keyboard.press("Escape");
  assert.equal(await menu.count(), 0);
  assert.equal(await target.evaluate((node) => node === document.activeElement), true);
  await target.click({ button: "right" });
  await page.getByRole("menuitem", { name: /Places/ }).click();
  await page.getByRole("menuitemcheckbox", { name: /Bridge/ }).click();
  assert.deepEqual(await page.evaluate(() => window.uiControlsFixture.menuRuns), ["Bridge"]);
  assert.equal(await page.locator(".ui-menu").count(), 0);
});

void test("combo separates editing from native selection and skips disabled choices", async (t) => {
  const page = await fixture(t),
    combo = page.getByRole("combobox", { name: "Origin", exact: true });
  assert.equal(await combo.inputValue(), "", "the empty choice reads as the placeholder");
  assert.equal(await combo.getAttribute("placeholder"), "Choose…");
  await combo.fill("alf");
  assert.equal(await page.getByRole("listbox").getByRole("option").count(), 1);
  assert.equal(await page.locator("[name=origin]").inputValue(), "");
  await combo.press("ArrowDown");
  await combo.press("Enter");
  assert.equal(await page.locator("[name=origin]").inputValue(), "a");
  assert.equal(await combo.inputValue(), "Álfheim");
  assert.equal(await page.evaluate(() => window.uiControlsFixture.changes), 1);
  await combo.click();
  assert.equal(
    await page.getByRole("option", { name: "Choose…" }).count(),
    0,
    "a required field never offers its placeholder",
  );
  await combo.press("ArrowDown");
  await combo.press("ArrowDown");
  assert.equal(await page.locator(".ui-active").getAttribute("aria-label"), "Dwarf");
  await combo.press("Escape");
  assert.equal(await combo.inputValue(), "Álfheim");
  await combo.fill("not an origin");
  await combo.press("Tab");
  assert.equal(await combo.inputValue(), "Álfheim");
  await page.getByLabel("Notes", { exact: true }).fill("Authored notes");
  await page.getByRole("button", { name: "Apply filters", exact: true }).click();
  assert.equal((await page.evaluate(() => window.uiControlsFixture.submissions))[0]?.origin, "a");
});
void test("combo describes only the highlighted option and offers the empty choice to clear", async (t) => {
  const page = await fixture(t),
    combo = page.getByRole("combobox", { name: "Origin", exact: true }),
    details = page.locator(".ui-popup:popover-open .ui-option-details");
  await combo.click();
  assert.equal(await details.isVisible(), true);
  assert.equal(await details.textContent(), "Highlight an option to read its description.");
  const dwarf = page.getByRole("option", { name: "Dwarf", exact: true });
  assert.equal(await dwarf.textContent().then((text) => text?.includes("Mountain home")), true);
  assert.equal(await dwarf.getByText("Mountain home").isVisible(), false, "rows stay one line");
  await dwarf.hover();
  assert.equal(await details.locator("strong").textContent(), "Dwarf");
  assert.equal(await details.locator("p").textContent(), "Mountain home");
  await page.getByRole("option", { name: "Elf", exact: true }).hover();
  assert.equal(await details.locator("strong").textContent(), "Elf");
  assert.equal(await details.locator("p").textContent(), "");
  await page.getByRole("option", { name: "Elf", exact: true }).click();
  await page.evaluate(() => {
    document.querySelector<HTMLSelectElement>("[name=origin]")!.required = false;
  });
  await combo.click();
  const clear = page.getByRole("option", { name: "Choose…", exact: true });
  assert.equal(await clear.evaluate((node) => node.classList.contains("ui-option-clear")), true);
  await clear.click();
  assert.equal(await page.locator("[name=origin]").inputValue(), "");
  assert.equal(await combo.inputValue(), "");
});
void test("required, form reset and disabled state retain native semantics and focus", async (t) => {
  const page = await fixture(t),
    combo = page.getByRole("combobox", { name: "Origin", exact: true });
  await page.getByRole("button", { name: "Apply filters", exact: true }).click();
  assert.equal(await combo.evaluate((node) => node === document.activeElement), true);
  assert.equal(await combo.getAttribute("aria-invalid"), "true");
  await combo.fill("Dwarf");
  await combo.press("ArrowDown");
  await combo.press("Enter");
  assert.equal(await combo.getAttribute("aria-invalid"), null);
  await page.getByRole("button", { name: "Reset", exact: true }).click();
  await page.waitForFunction(
    () => document.querySelector<HTMLInputElement>("[role=combobox]")?.value === "",
  );
  assert.equal(await combo.getAttribute("placeholder"), "Choose…");
  await page.evaluate(() => window.uiControlsFixture.disabled(true));
  assert.equal(await combo.isDisabled(), true);
  await page.evaluate(() => window.uiControlsFixture.disabled(false));
  await combo.click();
  await page.evaluate(() => window.uiControlsFixture.disabled(true));
  assert.equal(await page.locator(".ui-popup:popover-open").count(), 0);
});
void test("disabled joined choices fade their labels and keep the native radios hidden", async (t) => {
  const page = await fixture(t),
    pace = page.locator("#pace");
  await pace.evaluate((node: HTMLFieldSetElement) => (node.disabled = true));
  assert.equal(await page.getByRole("radio", { name: "Slow", exact: true }).isDisabled(), true);
  const styles = await pace
    .locator("label")
    .evaluateAll((labels) =>
      labels.map((label) => [
        getComputedStyle(label).opacity,
        getComputedStyle(label.querySelector("input")!).opacity,
      ]),
    );
  assert.deepEqual(styles, [
    ["0.55", "0"],
    ["0.55", "0"],
  ]);
});
void test("search publishes complete IME input once and clear preserves focus", async (t) => {
  const page = await fixture(t),
    search = page.getByRole("searchbox", { name: "Search records", exact: true });
  await search.evaluate((node) => {
    const input = node as HTMLInputElement;
    input.dispatchEvent(new CompositionEvent("compositionstart", { bubbles: true }));
    input.value = "roz";
    input.dispatchEvent(new InputEvent("input", { bubbles: true, isComposing: true }));
  });
  assert.deepEqual(await page.evaluate(() => window.uiControlsFixture.queries), []);
  await search.evaluate((node) => {
    const input = node as HTMLInputElement;
    input.value = "rozhovor";
    input.dispatchEvent(new CompositionEvent("compositionend", { bubbles: true }));
    input.dispatchEvent(new InputEvent("input", { bubbles: true }));
  });
  assert.deepEqual(await page.evaluate(() => window.uiControlsFixture.queries), ["rozhovor"]);
  await page.getByRole("button", { name: "Clear search", exact: true }).click();
  assert.deepEqual(await page.evaluate(() => window.uiControlsFixture.queries), ["rozhovor", ""]);
  assert.equal(await search.evaluate((node) => node === document.activeElement), true);
});
void test("large options are bounded, loading cannot commit, live refresh and disposal restore native control", async (t) => {
  const page = await fixture(t),
    combo = page.getByRole("combobox", { name: "Origin", exact: true });
  await page.evaluate(() => window.uiControlsFixture.options(500));
  await combo.click();
  assert.equal(await page.getByRole("listbox").getByRole("option").count(), 100);
  await combo.fill("Option 499");
  assert.equal(await page.getByRole("listbox").getByRole("option").count(), 1);
  await combo.press("ArrowDown");
  await page.evaluate(() => window.uiControlsFixture.state("loading"));
  await combo.press("Enter");
  assert.equal(await page.locator("[name=origin]").inputValue(), "0");
  assert.equal(await combo.getAttribute("aria-busy"), "true");
  await page.evaluate(() => {
    window.uiControlsFixture.state("");
    window.uiControlsFixture.value("499");
  });
  await combo.press("Escape");
  assert.equal(await combo.inputValue(), "Option 499");
  await combo.click();
  await page.evaluate(() => window.uiControlsFixture.dispose());
  assert.equal(await page.locator(".ui-popup").count(), 0);
  assert.equal(await page.locator("[name=origin]").isVisible(), true);
  await page.evaluate(() => {
    window.uiControlsFixture.reattach();
    window.uiControlsFixture.abort();
  }); // old generation cannot dispose a new mount
  assert.equal(await page.locator(".ui-combobox").count(), 2);
  await page.evaluate(() => window.uiControlsFixture.dispose());
});
void test("modal Escape closes a combo before its dialog and tabs share keyboard navigation", async (t) => {
  const page = await fixture(t);
  await page.getByRole("button", { name: "Open dialog", exact: true }).click();
  const combo = page.getByRole("combobox", { name: "Nested choice", exact: true });
  await combo.click();
  await combo.press("Escape");
  assert.equal(await page.getByRole("dialog").count(), 1);
  await combo.press("Tab");
  assert.equal(
    await page
      .getByRole("button", { name: "Close", exact: true })
      .evaluate((node) => node === document.activeElement),
    true,
  );
  await page.keyboard.press("Tab");
  assert.equal(await combo.evaluate((node) => node === document.activeElement), true);
  await combo.press("Escape");
  assert.equal(await page.getByRole("dialog").count(), 0);
  assert.equal(
    await page
      .getByRole("button", { name: "Open dialog", exact: true })
      .evaluate((node) => node === document.activeElement),
    true,
  );
  await page.getByRole("tab", { name: "First view", exact: true }).focus();
  await page.keyboard.press("End");
  assert.equal(
    await page.getByRole("tab", { name: "Second view", exact: true }).getAttribute("aria-selected"),
    "true",
  );
  await page.getByRole("button", { name: "Saving…", exact: true }).click();
  assert.equal(await page.evaluate(() => window.uiControlsFixture.pendingClicks), 0);
});
void test("SDK session disposal removes lent UI without erasing authored values", async (t) => {
  const page = await fixture(t);
  await page.getByLabel("Notes", { exact: true }).fill("Keep this value");
  await page.evaluate(async () => {
    const dispose = await window.uiControlsFixture.sdk();
    const input = document.querySelector<HTMLInputElement>("[role=combobox]")!;
    input.click();
    dispose();
  });
  assert.equal(await page.locator(".ui-popup").count(), 0);
  assert.equal(await page.locator("[name=notes]").inputValue(), "Keep this value");
});
for (const theme of ["classic", "moonlit"])
  for (const locale of ["en", "cs"])
    void test("shared controls reflow and preserve edits: " + theme + " " + locale, async (t) => {
      const page = await fixture(t, 320);
      await page.evaluate(
        ({ theme, locale }) => {
          window.uiControlsFixture.theme(theme);
          window.uiControlsFixture.locale(locale);
        },
        { theme, locale },
      );
      await page.getByLabel("Notes", { exact: true }).fill("Unsaved text");
      const combo = page.getByRole("combobox", { name: "Origin", exact: true });
      await combo.fill("dwarf");
      await combo.press("ArrowDown");
      const popup = await page.locator(".ui-popup:popover-open").boundingBox();
      assert.ok(
        popup && popup.x >= 0 && popup.x + popup.width <= 320 && popup.y + popup.height <= 900,
      );
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= 320), true);
      await page.evaluate(() => (document.documentElement.style.fontSize = "200%"));
      await combo.press("Escape");
      assert.equal(await page.getByLabel("Notes", { exact: true }).inputValue(), "Unsaved text");
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= 320), true);
      if (process.env.CODEX_UI_SCREENSHOTS === "1") {
        const directory = fileURLToPath(new URL("../../../docs/plans/", import.meta.url));
        await mkdir(directory, { recursive: true });
        await page.screenshot({
          path: directory + "ui-controls-" + theme + "-" + locale + ".png",
          fullPage: true,
        });
      }
    });

void test("option labels stay inert, duplicate labels keep distinct identities and composition never commits", async (t) => {
  const page = await fixture(t),
    combo = page.getByRole("combobox", { name: "Origin", exact: true });
  await page.evaluate(() => {
    const select = document.querySelector<HTMLSelectElement>("[name=origin]")!;
    select.replaceChildren(
      new Option("Same", "one"),
      new Option("Same", "two"),
      new Option("<img src=x onerror=alert(1)>", "markup"),
    );
    window.uiControlsFixture.refresh();
  });
  await combo.click();
  assert.equal(await page.getByRole("listbox").locator("img").count(), 0);
  await combo.fill("Same");
  assert.match(await page.getByRole("listbox").innerText(), /one[\s\S]*two/);
  await combo.press("ArrowDown");
  await combo.press("ArrowDown");
  await combo.press("Enter");
  assert.equal(await page.locator("[name=origin]").inputValue(), "two");
  await combo.evaluate((node) => {
    const input = node as HTMLInputElement;
    input.dispatchEvent(new CompositionEvent("compositionstart", { bubbles: true }));
    input.value = "Same";
    input.dispatchEvent(new InputEvent("input", { bubbles: true, isComposing: true }));
    input.dispatchEvent(
      new KeyboardEvent("keydown", { bubbles: true, key: "Enter", isComposing: true }),
    );
  });
  assert.equal(await page.locator("[name=origin]").inputValue(), "two");
  assert.equal(await page.evaluate(() => window.uiControlsFixture.changes), 1);
  await combo.evaluate((node) =>
    node.dispatchEvent(new CompositionEvent("compositionend", { bubbles: true })),
  );
  await combo.press("Escape");
  assert.equal(await combo.inputValue(), "Same");
});
void test("theme changes, forced colors and abort keep focus and dispose popups", async (t) => {
  const page = await fixture(t),
    combo = page.getByRole("combobox", { name: "Origin", exact: true });
  await combo.fill("Dwarf");
  await combo.press("ArrowDown");
  await page.evaluate(() => window.uiControlsFixture.theme("moonlit"));
  assert.equal(await combo.inputValue(), "Dwarf");
  assert.equal(await combo.evaluate((node) => node === document.activeElement), true);
  await page.emulateMedia({ forcedColors: "active", reducedMotion: "reduce" });
  assert.notEqual(await combo.evaluate((node) => getComputedStyle(node).outlineStyle), "none");
  await page.evaluate(() => window.uiControlsFixture.abort());
  assert.equal(await page.locator(".ui-popup").count(), 0);
  assert.equal(await page.locator("[name=origin]").isVisible(), true);
});
void test("reduced motion applies text enlargement and control changes immediately", async (t) => {
  const page = await fixture(t, 390);
  await page.emulateMedia({ reducedMotion: "reduce" });
  const state = await page.evaluate(() => {
    const search = document.querySelector<HTMLInputElement>("[name=query]")!;
    const button = document.querySelector<HTMLButtonElement>("[data-ui-variant=primary]")!;
    button.style.transition = "transform 1s";
    const before = {
      font: getComputedStyle(search).fontSize,
      transform: getComputedStyle(button).transform,
    };
    document.documentElement.style.fontSize = "200%";
    button.style.transform = "translateX(2px)";
    return {
      before,
      font: getComputedStyle(search).fontSize,
      transform: getComputedStyle(button).transform,
      transitions: document
        .getAnimations()
        .filter((animation) => animation instanceof CSSTransition).length,
    };
  });
  assert.equal(state.before.transform, "none");
  assert.equal(parseFloat(state.font), parseFloat(state.before.font) * 2);
  assert.equal(state.transform, "matrix(1, 0, 0, 1, 2, 0)");
  assert.equal(state.transitions, 0);
});

void test("semantic skin colors maintain readable fields, focus and primary actions", async (t) => {
  const page = await fixture(t);
  const contrast = (a: number[], b: number[]) => {
    const luminance = (rgb: number[]) =>
      rgb
        .map((value) => value / 255)
        .map((value) => (value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4))
        .reduce((total, value, index) => total + value * [0.2126, 0.7152, 0.0722][index]!, 0);
    const x = luminance(a),
      y = luminance(b);
    return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05);
  };
  for (const theme of ["classic", "moonlit"])
    for (const tone of ["", "paper"]) {
      const colors = await page.evaluate(
        ({ theme, tone }) => {
          window.uiControlsFixture.theme(theme);
          document.querySelector<HTMLElement>("#fixture")!.dataset["uiTone"] = tone;
          const control = document.querySelector<HTMLElement>("[name=query]")!,
            button = document.querySelector<HTMLElement>("[data-ui-variant=primary]")!;
          const rgb = (value: string) =>
              value
                .match(/[\d.]+/g)!
                .slice(0, 3)
                .map(Number),
            c = getComputedStyle(control),
            b = getComputedStyle(button);
          return {
            text: rgb(c.color),
            field: rgb(c.backgroundColor),
            border: rgb(c.borderTopColor),
            buttonText: rgb(b.color),
            button: rgb(b.backgroundColor),
          };
        },
        { theme, tone },
      );
      assert.ok(contrast(colors.text, colors.field) >= 4.5, theme + " " + tone + " field text");
      assert.ok(contrast(colors.border, colors.field) >= 3, theme + " " + tone + " boundary");
      assert.ok(
        contrast(colors.buttonText, colors.button) >= 4.5,
        theme + " " + tone + " action text",
      );
    }
});

void test("live field replacement reconnects descriptions, validation and checkbox targets", async (t) => {
  const page = await fixture(t, 390);
  await page.getByLabel("Notes", { exact: true }).evaluate((node) => {
    const replacement = document.createElement("input");
    replacement.name = "notes";
    replacement.required = true;
    node.replaceWith(replacement);
  });
  const notes = page.getByLabel("Notes", { exact: true });
  await page.waitForFunction(
    () =>
      document.querySelector<HTMLInputElement>("[name=notes]")?.getAttribute("aria-describedby") !==
      null,
  );
  assert.match((await notes.getAttribute("aria-describedby")) ?? "", /codex-field-help-/);
  await notes.evaluate((node) => (node as HTMLInputElement).reportValidity());
  assert.equal(await notes.getAttribute("aria-invalid"), "true");
  await notes.fill("Replacement stays validated");
  assert.equal(await notes.getAttribute("aria-invalid"), null);
  const label = page.getByRole("checkbox", { name: "One", exact: true }).locator("..");
  assert.ok((await label.boundingBox())!.height >= 44);
  await label.click();
  assert.equal(await page.getByRole("checkbox", { name: "One", exact: true }).isChecked(), true);
  await page.evaluate(() => window.uiControlsFixture.dispose());
  assert.equal(await page.locator("[name=notes]").getAttribute("aria-describedby"), null);
});

void test("disabled active options and retired search enhancement cannot keep stale interaction", async (t) => {
  const page = await fixture(t),
    combo = page.getByRole("combobox", { name: "Origin", exact: true });
  await combo.fill("Dwarf");
  await combo.press("ArrowDown");
  await page.evaluate(() => {
    document.querySelector<HTMLOptionElement>("[name=origin] option[value=d]")!.disabled = true;
  });
  await page.waitForFunction(
    () => document.querySelector("[role=combobox]")?.getAttribute("aria-activedescendant") === null,
  );
  await combo.press("Enter");
  assert.equal(await page.locator("[name=origin]").inputValue(), "");
  await combo.press("Escape");
  const search = page.getByRole("searchbox", { name: "Search records", exact: true });
  await search.fill("settled");
  await search.evaluate((node) => node.removeAttribute("data-ui"));
  await page
    .getByRole("button", { name: "Clear search", exact: true })
    .waitFor({ state: "detached" });
  await search.fill("native only");
  assert.deepEqual(await page.evaluate(() => window.uiControlsFixture.queries), ["settled"]);
});

void test("search respects inherited disabled state and explicit programmatic reset", async (t) => {
  const page = await fixture(t, 320),
    search = page.getByRole("searchbox", { name: "Search records", exact: true });
  await search.fill("first");
  const clear = page.getByRole("button", { name: "Clear search", exact: true });
  const bounds = await clear.boundingBox();
  assert.ok(bounds && bounds.width >= 44 && bounds.x + bounds.width <= 320);
  await page.evaluate(() => {
    const input = document.querySelector<HTMLInputElement>("[name=query]")!;
    input.value = "owner value";
    window.uiControlsFixture.refresh();
  });
  await search.fill("first");
  assert.deepEqual(await page.evaluate(() => window.uiControlsFixture.queries), ["first", "first"]);
  await page.evaluate(() => {
    const field = document.querySelector("[data-ui-key=search]")!,
      fieldset = document.createElement("fieldset");
    fieldset.disabled = true;
    field.before(fieldset);
    fieldset.append(field);
  });
  await page.waitForFunction(
    () => document.querySelector<HTMLButtonElement>(".ui-search-clear")?.disabled === true,
  );
  assert.equal(await clear.isDisabled(), true);
  await page.getByText("Origin", { exact: true }).click();
  assert.equal(
    await page
      .getByRole("combobox", { name: "Origin", exact: true })
      .evaluate((node) => node === document.activeElement),
    true,
  );
});

void test("enhanced [data-ui-icon] slots follow active icon styles and restore fallback text on disposal", async (t) => {
  const page = await fixture(t);
  const slot = page.locator("#icon-slot");
  await slot.locator("svg.ui-icon[data-ui-generated]").waitFor();
  assert.equal(await slot.isVisible(), true);
  const medievalMarkup = await slot.innerHTML();
  await page.evaluate(() => window.uiControlsFixture.iconStyle("scifi"));
  const scifiMarkup = await slot.innerHTML();
  assert.notEqual(scifiMarkup, medievalMarkup);
  await page.evaluate(() => {
    document.querySelector<HTMLElement>("#icon-slot")!.dataset["uiIcon"] = "monster";
  });
  await page.waitForFunction(
    (previous) => document.querySelector("#icon-slot")!.innerHTML !== previous,
    scifiMarkup,
  );
  await page.evaluate(() => {
    window.uiControlsFixture.iconStyle("medieval");
    window.uiControlsFixture.dispose();
  });
  assert.equal(await slot.textContent(), "*");
});
