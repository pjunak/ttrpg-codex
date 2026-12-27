import assert from "node:assert/strict";
import { after, before, test, type TestContext } from "node:test";
import { AxeBuilder } from "@axe-core/playwright";
import { chromium, type Browser, type Page } from "playwright";
import { trackBrowserContext } from "./browser-diagnostics.mts";
import { required } from "./fixture-types.mts";
import { jsonResponse } from "./installed-graph-fixture.mts";
import {
  buildRealHost,
  removeRecord,
  startRealHost,
  storeRecord,
  storeRecords,
  storedRecord,
  type RealHost,
  type RealHostBuild,
} from "./real-host.mts";
import { editEntry, menuEntry, recordAction } from "./record-actions.mts";

// The players' notebook, entry history and the short create form, through the
// real app and its own real host.
let build: RealHostBuild;
let browser: Browser;
before(async () => {
  build = await buildRealHost("notebook");
  browser = await chromium.launch({ headless: true });
});
after(async () => {
  await browser?.close();
  await build?.remove();
});

const seed = [
  {
    collection: "characters",
    key: "ryn",
    value: { name: "Ryn", description: "First text", visibility: "public" },
  },
  { collection: "characters", key: "ada", value: { name: "Ada", visibility: "dm" } },
  {
    collection: "mysteries",
    key: "cult",
    value: { name: "Who leads the cult?", visibility: "public" },
  },
];

async function table(t: TestContext) {
  const host = await startRealHost(build);
  const closers: (() => Promise<void>)[] = [];
  t.after(async () => {
    for (const close of closers) await close().catch(() => undefined);
    await host.stop();
  });
  await storeRecords(host, seed);
  return {
    host,
    open: async (
      role: "dm" | "player" | "",
      route: string,
      options: { mobile?: boolean; locale?: string } = {},
    ): Promise<Page> => {
      const context = await browser.newContext({
        baseURL: host.origin,
        reducedMotion: "reduce",
        viewport: options.mobile ? { width: 390, height: 844 } : { width: 1440, height: 1000 },
      });
      const errors: string[] = [];
      closers.push(await trackBrowserContext(t, context, () => assert.deepEqual(errors, [])));
      if (role)
        await jsonResponse(
          await context.request.post("/api/login", { data: { password: host.password(role) } }),
        );
      if (options.locale)
        await context.addInitScript(
          (locale) => localStorage.setItem("codex_lang", locale),
          options.locale,
        );
      const page = await context.newPage();
      page.setDefaultTimeout(10_000);
      page.on("pageerror", (error) => errors.push(error.message));
      await page.goto(route);
      return page;
    },
  };
}

async function stored(host: RealHost, collection: string, key: string) {
  return required(await storedRecord(host, collection, key)).value as Record<string, unknown>;
}
const line = (page: Page, label: string) => page.getByRole("textbox", { name: label, exact: true });
const actions = (page: Page, text: string) =>
  page.getByRole("button", { name: `Actions for “${text}”`, exact: true });

void test("a player asks, answers and turns a question into a mystery with one line each", async (t) => {
  const { host, open } = await table(t);
  const page = await open("player", "/characters/ryn");
  await line(page, "Ask a question…").fill("Who hired Ryn?");
  await line(page, "Ask a question…").press("Enter");
  await actions(page, "Who hired Ryn?").waitFor();
  assert.equal(await line(page, "Ask a question…").inputValue(), "", "ready for the next one");
  await line(page, "Ask a question…").fill("Where is the ring?");
  await line(page, "Ask a question…").press("Enter");
  await actions(page, "Where is the ring?").waitFor();

  const first = page.locator(".notebook-note").filter({ hasText: "Who hired Ryn?" });
  await first.getByRole("button", { name: "Answer", exact: true }).click();
  await line(page, "Answer").fill("The harbour master");
  await line(page, "Answer").press("Enter");
  await first.getByText("The harbour master", { exact: true }).waitFor();
  assert.deepEqual((await stored(host, "characters", "ryn")).questions, [
    { text: "Who hired Ryn?", answer: "The harbour master" },
    { text: "Where is the ring?", answer: "" },
  ]);

  await actions(page, "Where is the ring?").click();
  await menuEntry(page, "Turn into a mystery").click();
  await page.waitForURL(/\/mysteries\/where-is-the-ring/);
  await page.getByRole("heading", { level: 1, name: "Where is the ring?" }).waitFor();
  await page.locator(".notebook-clues").getByRole("link", { name: "Ryn", exact: true }).waitFor();
  assert.equal(((await stored(host, "characters", "ryn")).questions as unknown[]).length, 1);
});

void test("two people add notes to one mystery without losing either", async (t) => {
  const { host, open } = await table(t);
  const page = await open("player", "/mysteries/cult");
  await line(page, "Add a theory…").waitFor();
  // The page still holds the older version when the player presses Enter.
  await page.route("**/api/events*", (route) => route.abort());
  await storeRecord(host, "mysteries", "cult", {
    name: "Who leads the cult?",
    visibility: "public",
    questions: [{ text: "Written by the DM?", answer: "" }],
  });
  await line(page, "Add a theory…").fill("The mayor");
  await line(page, "Add a theory…").press("Enter");
  await actions(page, "The mayor").waitFor();
  const cult = await stored(host, "mysteries", "cult");
  assert.equal((cult.theories as { text: string }[])[0]?.text, "The mayor");
  assert.equal((cult.questions as { text: string }[])[0]?.text, "Written by the DM?");
});

void test("clues support a theory until switched, and an accepted theory solves the mystery", async (t) => {
  const { host, open } = await table(t);
  const page = await open("player", "/mysteries/cult");
  await line(page, "Add a theory…").fill("The mayor");
  await line(page, "Add a theory…").press("Enter");
  await actions(page, "The mayor").waitFor();

  await page.goto("/characters/ryn");
  await page.locator(".record-toolbar [data-record-menu]").click();
  await menuEntry(page, "Use as clue").click();
  await menuEntry(page, "Who leads the cult?").click();
  await menuEntry(page, "The mayor").click();
  const dialog = page.getByRole("dialog", { name: "Clue for “The mayor”", exact: true });
  await dialog.getByRole("textbox").fill("Was seen at his house");
  await dialog.getByRole("textbox").press("Enter");
  await dialog.waitFor({ state: "detached" });
  await page.getByText("Clue in mysteries", { exact: true }).waitFor();

  await page.goto("/mysteries/cult");
  await actions(page, "Was seen at his house").click();
  await menuEntry(page, "Counts against the theory").click();
  await page.locator(".is-against").getByText("Against", { exact: true }).waitFor();
  assert.equal(await page.locator(".mystery-badge").first().textContent(), "Unsolved");
  await actions(page, "The mayor").click();
  await menuEntry(page, "Accept – this is the answer").click();
  await page.locator(".mystery-badge.is-solved").first().waitFor();
  const cult = await stored(host, "mysteries", "cult");
  assert.deepEqual(
    (cult.clues as Record<string, unknown>[]).map(({ id: _id, theory: _theory, ...clue }) => clue),
    [{ text: "Was seen at his house", against: true, collection: "characters", key: "ryn" }],
  );
});

void test("notes stay when saving fails, and Escape gives up", async (t) => {
  const { host, open } = await table(t);
  const page = await open("player", "/characters/ryn");
  await page.route(
    "**/api/campaign/transactions",
    (route) =>
      route.fulfill({
        status: 503,
        contentType: "application/json",
        body: JSON.stringify({ error: { kind: "CAMPAIGN_UNAVAILABLE", message: "unavailable" } }),
      }),
    { times: 1 },
  );
  await line(page, "Ask a question…").fill("Kept?");
  await line(page, "Ask a question…").press("Enter");
  await page.locator(".note-line").getByRole("alert").waitFor();
  assert.equal(await line(page, "Ask a question…").inputValue(), "Kept?");
  await line(page, "Ask a question…").press("Shift+Enter");
  assert.equal(await line(page, "Ask a question…").inputValue(), "Kept?\n");
  await line(page, "Ask a question…").press("Escape");
  assert.equal(await line(page, "Ask a question…").inputValue(), "");
  assert.equal((await stored(host, "characters", "ryn")).questions, undefined);
});

void test("history shows what a player changed and puts an earlier version back", async (t) => {
  const { host, open } = await table(t);
  const dm = await open("dm", "/characters/ryn");
  await storeRecord(host, "characters", "ryn", {
    name: "Ryn",
    description: "Second text",
    visibility: "public",
  });
  const player = await open("player", "/characters/ryn");
  await line(player, "Ask a question…").fill("Who hired Ryn?");
  await line(player, "Ask a question…").press("Enter");
  await actions(player, "Who hired Ryn?").waitFor();

  await dm.reload();
  await recordAction(dm, "History", "More");
  const history = dm.getByRole("dialog", { name: "History of Ryn", exact: true });
  const items = history.locator(".history-list > li");
  assert.match((await items.first().textContent()) ?? "", /Changed: Questions\s*Player/);
  await items.nth(1).locator("summary").click();
  assert.equal(await items.nth(1).locator(".is-removed").innerText(), "Before:\nFirst text");
  assert.equal(await items.nth(1).locator(".is-added").innerText(), "After:\nSecond text");
  await items.nth(2).getByRole("button", { name: "Restore", exact: true }).click();
  await history.waitFor({ state: "detached" });
  await dm.locator(".character-wiki").getByText("First text", { exact: true }).waitFor();
  assert.equal((await stored(host, "characters", "ryn")).description, "First text");
});

void test("a deleted entry can be brought back, and players see only what players deleted", async (t) => {
  const { host, open } = await table(t);
  await storeRecord(host, "characters", "gone", { name: "Gone", visibility: "public" });
  await removeRecord(host, "characters", "gone");
  const player = await open("player", "/characters/ryn");
  player.once("dialog", (dialog) => void dialog.accept());
  await editEntry(player);
  await player.getByRole("button", { name: "Delete", exact: true }).click();
  await player.waitForURL(/\/characters$/);
  await player.getByRole("button", { name: "Recently deleted", exact: true }).click();
  const dialog = player.getByRole("dialog", { name: "Recently deleted", exact: true });
  await dialog.getByText("Ryn", { exact: true }).waitFor();
  assert.equal(await dialog.getByText("Gone", { exact: true }).count(), 0);
  await dialog.getByRole("button", { name: "Restore", exact: true }).click();
  await player.waitForURL(/\/characters\/ryn$/);
  await player.getByText("First text", { exact: true }).waitFor();
});

void test("a new entry asks for its name, title and description, and a card's menu edits it", async (t) => {
  const { open } = await table(t);
  const page = await open("player", "/characters");
  await page.getByRole("button", { name: "Add character", exact: true }).click();
  const form = page.locator("form.record-editor");
  await form.locator('[name="name"]').waitFor();
  assert.equal(await form.locator('[name="title"]').isVisible(), true);
  assert.equal(await form.locator('[name="species"]').isVisible(), false);
  await form.getByText("More details", { exact: true }).click();
  assert.equal(await form.locator('[name="species"]').isVisible(), true);
  await form.locator('[name="name"]').fill("Newcomer");
  await form.locator('[name="species"]').fill("Elf");
  await form.getByRole("button", { name: "Save entry", exact: true }).click();
  await page.getByRole("heading", { level: 1, name: "Newcomer" }).waitFor();
  await page.goto("/characters");
  await editEntry(page, "/characters/ryn");
  await page.waitForURL(/\/characters\/ryn\/edit\?return=%2Fcharacters$/);
});

for (const mobile of [false, true])
  for (const locale of ["en", "cs"])
    void test(`the notebook is readable and accessible (${mobile ? "phone" : "desktop"}, ${locale})`, async (t) => {
      const { host, open } = await table(t);
      await storeRecord(host, "mysteries", "cult", {
        name: "Who leads the cult?",
        visibility: "public",
        description: "Hoods in the mill.",
        questions: [
          { text: "Since when?", answer: "" },
          { text: "How many are they?", answer: "Nine" },
        ],
        theories: [
          { id: "a", text: "The mayor", state: "accepted" },
          { id: "b", text: "The baker", state: "ruledOut" },
          { id: "c", text: "The miller", state: "" },
        ],
        clues: [
          { id: "1", text: "Key to the mill", theory: "a", collection: "characters", key: "ryn" },
          { id: "2", text: "Was away", theory: "a", against: true },
          { id: "3", text: "A torn letter" },
        ],
      });
      const page = await open("player", "/mysteries/cult", { mobile, locale });
      await page.locator(".notebook-theory").nth(2).waitFor();
      assert.equal(
        await page.evaluate(() => document.documentElement.scrollWidth > innerWidth),
        false,
      );
      const { violations } = await new AxeBuilder({ page }).include("codex-notebook").analyze();
      assert.deepEqual(
        violations.map(({ id, nodes }) => [id, nodes.map(({ html }) => html)]),
        [],
      );
      if (process.env["CODEX_UI_SCREENSHOTS"] === "1") {
        const output = new URL("../../../docs/plans/", import.meta.url);
        const shot = async (name: string) =>
          page.screenshot({
            path: new URL(
              `notebook-${name}-${mobile ? "phone" : "desktop"}-${locale}.png`,
              output,
            ).pathname.slice(1),
            fullPage: true,
          });
        await shot("mystery");
        await page.locator(".record-toolbar [data-record-menu]").click();
        await shot("menu");
        await page.keyboard.press("Escape");
        await page.goto("/mysteries");
        await page.locator(".notebook-note").first().waitFor();
        await shot("mysteries");
        await page.goto("/characters/ryn");
        await page.locator("codex-notebook .note-line").first().waitFor();
        await shot("character");
        await page.goto("/graph/mysteries");
        await page.locator(".cm-filters > summary").click();
        await shot("mind-palace");
      }
      const visitor = await open("", "/mysteries/cult", { mobile, locale });
      await visitor.locator(".notebook-theory").nth(2).waitFor();
      assert.equal(await visitor.locator(".note-line, .note-menu, .notebook-add").count(), 0);
    });
