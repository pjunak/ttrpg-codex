import type { APIRequestContext, Browser, Page } from "playwright";
import type { TestContext } from "node:test";
import type { AddressInfo } from "node:net";
import type { ChildProcessByStdio } from "node:child_process";
import type { Readable } from "node:stream";
import type { FixtureCollection, FixtureRecord } from "./fixture-types.mts";
import assert from "node:assert/strict";
import { before, after, test } from "node:test";
import { mkdir, mkdtemp, rm } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { resolve, relative, isAbsolute } from "node:path";
import { createServer } from "node:net";
import { execFile, spawn } from "node:child_process";
import { promisify } from "node:util";
import { once } from "node:events";
import { setTimeout as sleep } from "node:timers/promises";
import { chromium, request as playwrightRequest } from "playwright";
import { jsonResponse } from "./installed-graph-fixture.mts";
import { holdCoreWrite } from "./core-write-lifetime-fixture.mts";
import { trackBrowserContext } from "./browser-diagnostics.mts";
import { changeAudience, editEntry, editWiki, menuEntry } from "./record-actions.mts";
import { openInPlace, pageAddress } from "./app-address.mts";
type LifetimeApp = HTMLElement & {
  busy: boolean;
  recordSaved: string;
};

declare global {
  interface Window {
    coreDeleteReply: { calls: number; ok?: boolean };
    recordConflictReads: { holding: boolean; started: boolean; release: () => void };
  }
}

const root = fileURLToPath(new URL("../../../", import.meta.url));
const output = resolve(root, "frontend/test-results/record-workflows");
let directory: string,
  host: ChildProcessByStdio<null, Readable, Readable>,
  browser: Browser,
  admin: APIRequestContext,
  csrf: string,
  origin: string,
  hostOutput = "";
before(async () => {
  await mkdir(output, { recursive: true });
  directory = await mkdtemp(resolve(output, "host-"));
  const binary = resolve(directory, process.platform === "win32" ? "codex.exe" : "codex");
  await promisify(execFile)("go", ["build", "-o", binary, "./cmd/codex"], {
    cwd: root,
    windowsHide: true,
    timeout: 120_000,
  });
  const probe = createServer();
  probe.listen(0, "127.0.0.1");
  await once(probe, "listening");
  const port = (probe.address() as AddressInfo).port;
  await new Promise((resolve) => probe.close(resolve));
  origin = `http://127.0.0.1:${port}`;
  host = spawn(
    binary,
    [
      "-listen",
      `127.0.0.1:${port}`,
      "-data-dir",
      resolve(directory, "data"),
      "-web-dir",
      resolve(root, "frontend/dist"),
    ],
    {
      cwd: root,
      windowsHide: true,
      env: {
        ...process.env,
        CODEX_DM_PASSWORD: "local-record-workflows-dm",
        CODEX_PLAYER_PASSWORD: "local-record-workflows-player",
        CODEX_VAULT_DIR: resolve(root, "examples/vault"),
      },
      stdio: ["ignore", "pipe", "pipe"],
    },
  );
  host.stdout.on("data", (chunk) => {
    hostOutput += chunk;
  });
  host.stderr.on("data", (chunk) => {
    hostOutput += chunk;
  });
  admin = await playwrightRequest.newContext({ baseURL: origin });
  let ready = false;
  for (let i = 0; i < 100; i++) {
    try {
      if ((await admin.get("/api/health")).ok()) {
        ready = true;
        break;
      }
    } catch {
      /* Startup. */
    }
    if (host.exitCode !== null) break;
    await sleep(100);
  }
  assert.ok(ready, hostOutput);
  csrf = (
    await jsonResponse(
      await admin.post("/api/login", { data: { password: "local-record-workflows-dm" } }),
    )
  ).csrfToken;
  browser = await chromium.launch({ headless: true });
});
after(async () => {
  await browser?.close();
  await admin?.dispose();
  if (host && host.exitCode === null) {
    const closed = once(host, "close");
    host.kill();
    await closed;
  }
  if (directory) {
    const child = relative(output, directory);
    assert.ok(child && !child.startsWith("..") && !isAbsolute(child));
    await rm(directory, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
  }
});

async function open(
  t: TestContext,
  role?: string,
  mobile = false,
  fallbackFonts = false,
  preparePage?: (page: Page) => Promise<void>,
) {
  const context = await browser.newContext({
    baseURL: origin,
    locale: "en-US",
    reducedMotion: "reduce",
    viewport: mobile ? { width: 390, height: 844 } : { width: 1440, height: 1000 },
  });
  const errors: string[] = [];
  await trackBrowserContext(t, context, () => assert.deepEqual(errors, []));
  const auth = role
    ? await jsonResponse(
        await context.request.post("/api/login", {
          data: { password: `local-record-workflows-${role}` },
        }),
      )
    : undefined;
  if (fallbackFonts) await context.route("**/*.woff2", (route) => route.abort());
  const page = await context.newPage();
  await preparePage?.(page);
  page.setDefaultTimeout(12_000);
  page.on("pageerror", (error) => errors.push(error.message));
  await page.goto("/");
  await page.locator(".session-section").waitFor();
  return { page, client: context.request, token: auth?.csrfToken };
}
async function assertViewportReflow(page: Page, subject: string, width: number) {
  const layout = await page.evaluate(() => ({
    viewport: innerWidth,
    width: document.documentElement.scrollWidth,
    overflow: [...document.querySelectorAll("body *")]
      .filter((element) => element.getBoundingClientRect().right > innerWidth)
      .map((element) => ({
        tag: element.tagName,
        class: element.className,
        text: element.textContent?.slice(0, 60),
      }))
      .slice(-8),
  }));
  assert.equal(layout.viewport, width);
  assert.ok(
    layout.width <= width,
    subject + " reflows at " + width + " CSS pixels: " + JSON.stringify(layout),
  );
}

async function put(
  client: APIRequestContext,
  token: string,
  key: string,
  value: Record<string, unknown>,
  revision = 0,
  collection = "locations",
) {
  return jsonResponse(
    await client.post("/api/campaign/transactions", {
      headers: { "X-Codex-CSRF": token },
      data: {
        contractVersion: "campaign-mutation.v1",
        mutations: [
          {
            operation: "put",
            collection,
            key,
            expectedRevision: revision,
            value: { id: key, ...value },
          },
        ],
      },
    }),
  );
}
async function record(key: string, name = "locations") {
  const data = await jsonResponse(await admin.get("/api/campaign"));
  return data.collections
    .find((collection: FixtureCollection) => collection.name === name)
    .records.find((record: FixtureRecord) => record.key === key);
}

for (const scenario of [
  { phase: "headers", outcome: "success", mobile: false },
  { phase: "headers", outcome: "failure", mobile: false },
  { phase: "body", outcome: "success", mobile: true },
] as const) {
  void test(`cancelled core saves release held ${scenario.phase} ${scenario.outcome} before a fresh ${scenario.mobile ? "phone" : "desktop"} save`, async (t) => {
    const key = `write-lifetime-${scenario.phase}-${scenario.outcome}`;
    await put(admin, csrf, key, { name: "Original place", description: "Keep these notes" });
    const { page } = await open(t, "dm", scenario.mobile);
    await page.goto(`/locations/${key}/edit`);
    await page.getByLabel("Name", { exact: true }).fill("Interrupted save");
    const first = await holdCoreWrite(
      page,
      "/api/campaign/transactions",
      scenario.phase,
      scenario.outcome,
    );
    const secondRelease = Promise.withResolvers<void>();
    try {
      await page.getByRole("button", { name: "Save entry", exact: true }).last().click();
      await first.started();
      assert.equal((await record(key)).value.name, "Interrupted save");
      assert.equal((await record(key)).revision, 2);
      const app = await page.$("codex-app");
      assert.ok(app);
      await app.evaluate((node) => node.remove());
      const connected = page.waitForRequest((request) => request.url().endsWith("/api/auth"));
      await app.evaluate((node) => document.body.append(node));
      await connected;
      await page.getByLabel("Name", { exact: true }).waitFor();
      assert.equal(await page.getByLabel("Name", { exact: true }).inputValue(), "Interrupted save");
      await page.route("**/api/campaign/transactions", async (route) => {
        await secondRelease.promise;
        await route.continue();
      });
      await page.getByLabel("Name", { exact: true }).fill("Fresh confirmed save");
      const freshWrite = page.waitForRequest((request) =>
        request.url().endsWith("/api/campaign/transactions"),
      );
      await page.getByRole("button", { name: "Save entry", exact: true }).last().click();
      await freshWrite;
      await first.release();
      assert.equal(await app.evaluate((node) => (node as LifetimeApp).busy), true);
      assert.equal(await app.evaluate((node) => (node as LifetimeApp).recordSaved), "");
      assert.equal(pageAddress(page.url()), `/locations/${key}/edit`);
      assert.equal(await page.locator(".application-alert").count(), 0);
      assert.equal(await page.locator(".record-save-confirmation").count(), 0);
      secondRelease.resolve();
      await page.getByRole("heading", { name: "Fresh confirmed save", exact: true }).waitFor();
      assert.equal((await record(key)).revision, 3);
      assert.equal((await record(key)).value.description, "Keep these notes");
      assert.equal(await page.evaluate(() => window.coreWriteHold.calls), 2);
    } finally {
      secondRelease.resolve();
      await first.release();
    }
  });
}

void test("detaching during core save readback cannot publish an obsolete completion", async (t) => {
  const key = "write-lifetime-readback";
  await put(admin, csrf, key, { name: "Before readback" });
  const { page } = await open(t, "dm");
  await page.goto(`/locations/${key}/edit`);
  await page.getByLabel("Name", { exact: true }).fill("Saved before disconnect");
  const readback = await holdCoreWrite(page, "/api/campaign", "body");
  const app = await page.$("codex-app");
  assert.ok(app);
  try {
    await page.getByRole("button", { name: "Save entry", exact: true }).last().click();
    await readback.started();
    assert.equal((await record(key)).value.name, "Saved before disconnect");
    await app.evaluate((node) => node.remove());
    await readback.release();
    assert.equal(await app.evaluate((node) => (node as LifetimeApp).recordSaved), "");
    assert.equal(pageAddress(page.url()), `/locations/${key}/edit`);
    await app.evaluate((node) => document.body.append(node));
    await page.getByLabel("Name", { exact: true }).waitFor();
    assert.equal(
      await page.getByLabel("Name", { exact: true }).inputValue(),
      "Saved before disconnect",
    );
    assert.equal((await record(key)).revision, 2);
  } finally {
    await readback.release();
  }
});

void test("an interrupted core deletion stays deleted without changing a newer route", async (t) => {
  const key = "write-lifetime-delete";
  await put(admin, csrf, key, { name: "Delete this place" });
  const { page } = await open(t, "dm");
  await page.goto(`/locations/${key}`);
  await page.getByRole("heading", { name: "Delete this place", exact: true }).waitFor();
  const receipt = await holdCoreWrite(page, "/api/campaign/transactions", "headers");
  const app = await page.$("codex-app");
  assert.ok(app);
  try {
    await page.locator("codex-record-page").evaluate((node, key) => {
      window.coreDeleteReply = { calls: 0 };
      node.dispatchEvent(
        new CustomEvent("campaign-write", {
          detail: {
            kind: "record-delete",
            detail: { collection: "locations", key, expectedRevision: 1 },
            ready: () => true,
            respond: (result: { ok: boolean }) => {
              window.coreDeleteReply.calls++;
              window.coreDeleteReply.ok = result.ok;
            },
          },
          bubbles: true,
          cancelable: true,
        }),
      );
    }, key);
    await receipt.started();
    assert.equal(await record(key), undefined);
    await app.evaluate((node) => node.remove());
    // The address moves on while the app is detached; it shows it on return.
    await page.evaluate(() => history.pushState(null, "", "/characters"));
    await app.evaluate((node) => document.body.append(node));
    await page.locator(".collection-page").waitFor();
    await receipt.release();
    assert.equal(pageAddress(page.url()), "/characters");
    assert.deepEqual(await page.evaluate(() => window.coreDeleteReply), { calls: 1, ok: false });
    assert.equal(await page.evaluate(() => window.coreWriteHold.calls), 1);
    assert.equal(await record(key), undefined);
    assert.equal(await page.locator(".application-alert").count(), 0);
  } finally {
    await receipt.release();
  }
});

for (const scenario of [
  { role: "dm", mobile: false, stale: false },
  { role: "dm", mobile: true, stale: true },
  { role: "player", mobile: true, stale: false },
])
  void test(`expired ${scenario.role} sessions recover core drafts without replay (${scenario.mobile ? "phone" : "desktop"}, stale=${scenario.stale})`, async (t) => {
    const key = `session-recovery-${scenario.role}-${scenario.mobile}`;
    const value = {
      name: "Session recovery place",
      description: "Saved description",
      visibility: scenario.role === "dm" ? "dm" : "public",
    };
    await put(admin, csrf, key, value);
    const editing = await open(t, scenario.role, scenario.mobile);
    await editing.page.goto("/locations/" + key);
    await editing.page.getByRole("button", { name: "Edit", exact: true }).click();
    const name = editing.page.getByLabel("Name", { exact: true });
    await name.fill("Unsaved recovery name");
    let writes = 0;
    editing.page.on("request", (request) => {
      if (
        request.method() === "POST" &&
        new URL(request.url()).pathname === "/api/campaign/transactions"
      )
        writes++;
    });
    await jsonResponse(await editing.client.post("/api/logout"));
    await editing.page.getByRole("button", { name: "Save entry", exact: true }).last().click();
    const recovery = editing.page.locator(".session-recovery");
    await recovery.waitFor();
    assert.equal(await name.inputValue(), "Unsaved recovery name");
    assert.equal((await record(key)).value.name, value.name);
    assert.equal(writes, 1);
    assert.ok(
      await editing.page.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
    );
    await recovery.screenshot({
      path: resolve(output, `session-recovery-${scenario.role}-${scenario.mobile}.png`),
    });
    const password = recovery.getByLabel("DM or player password", { exact: true });
    await password.fill("incorrect-local-password");
    await recovery.getByRole("button", { name: "Resume editing", exact: true }).click();
    await recovery
      .getByRole("alert")
      .filter({ hasText: "Sign-in could not be confirmed" })
      .waitFor();
    const wrongRole = scenario.role === "dm" ? "player" : "dm";
    await password.fill("local-record-workflows-" + wrongRole);
    await recovery.getByRole("button", { name: "Resume editing", exact: true }).click();
    await recovery.getByRole("alert").filter({ hasText: "same role" }).waitFor();
    assert.equal(await name.inputValue(), "Unsaved recovery name");
    if (scenario.stale)
      await put(
        admin,
        csrf,
        key,
        { ...value, name: "Changed while signed out" },
        (await record(key)).revision,
      );
    await password.fill("local-record-workflows-" + scenario.role);
    await recovery.getByRole("button", { name: "Resume editing", exact: true }).click();
    await recovery.waitFor({ state: "detached" });
    const save = editing.page.getByRole("button", { name: "Save entry", exact: true }).last();
    await editing.page.getByRole("status").filter({ hasText: "Signed in again" }).waitFor();
    await editing.page.waitForFunction(() => document.activeElement?.id === "campaign-content");
    assert.equal(await name.inputValue(), "Unsaved recovery name");
    assert.equal(writes, 1, "reauthentication must not replay the failed save");
    await save.click();
    if (scenario.stale) {
      await editing.page.getByRole("alert").filter({ hasText: "changed" }).waitFor();
      assert.equal(await name.inputValue(), "Unsaved recovery name");
      assert.equal((await record(key)).value.name, "Changed while signed out");
    } else {
      await editing.page
        .getByRole("heading", { name: "Unsaved recovery name", exact: true })
        .waitFor();
      assert.equal((await record(key)).value.name, "Unsaved recovery name");
      assert.equal(writes, 2);
    }
  });

void test("live session loss preserves a private core draft before any save attempt", async (t) => {
  const key = "session-live-private";
  await put(admin, csrf, key, { name: "Private session place", visibility: "dm" });
  const editing = await open(t, "dm", true);
  await editing.page.goto("/locations/" + key);
  await editing.page.getByRole("button", { name: "Edit", exact: true }).click();
  const name = editing.page.getByLabel("Name", { exact: true });
  await name.fill("Unsaved after live loss");
  await jsonResponse(await editing.client.post("/api/logout"));
  await put(admin, csrf, "session-live-signal", {
    name: "Public live signal",
    visibility: "public",
  });
  await editing.page.locator(".session-recovery").waitFor();
  assert.equal(await name.inputValue(), "Unsaved after live loss");
  assert.equal((await record(key)).value.name, "Private session place");
});

void test("the DM reveals several hidden entries in one save", async (t) => {
  await put(admin, csrf, "crowd-smith", { name: "Crowd smith", visibility: "dm" }, 0, "characters");
  await put(admin, csrf, "crowd-spy", { name: "Crowd spy", visibility: "dm" }, 0, "characters");
  await put(admin, csrf, "crowd-mill", { name: "Crowd mill", visibility: "dm" });
  const dm = await open(t, "dm"),
    player = await open(t, "player");
  const playerData = async () =>
    JSON.stringify(await jsonResponse(await player.client.get("/api/campaign")));
  await dm.page.goto("/dm");
  const list = dm.page.locator("codex-hidden-entries"),
    group = (id: string) => list.locator(`[data-dm-collection="${id}"]`);
  const reveal = list.getByRole("button", { name: /^Reveal/u });
  await group("characters").locator("summary").click();
  await group("locations").locator("summary").click();
  assert.equal(await reveal.isDisabled(), true);
  await group("characters").getByRole("checkbox", { name: "Crowd smith", exact: true }).check();
  await group("locations").getByRole("checkbox", { name: "Crowd mill", exact: true }).check();
  // An entry saved meanwhile is revealed as it is now, not as the list first showed it.
  const mill = await record("crowd-mill");
  await put(
    admin,
    csrf,
    "crowd-mill",
    { ...mill.value, description: "Grinds at night" },
    mill.revision,
  );
  await dm.page.waitForFunction(
    (revision) =>
      document
        .querySelector<any>("codex-hidden-entries")
        ?.campaign.collections.find((item: any) => item.name === "locations")
        .records.find((item: any) => item.key === "crowd-mill")?.revision > revision,
    mill.revision,
  );
  if (process.env["CODEX_UI_SCREENSHOTS"] === "1")
    for (const width of [390, 1440]) {
      await dm.page.setViewportSize({ width, height: 844 });
      await dm.page.screenshot({ path: resolve(output, `reveal-${width}.png`), fullPage: true });
    }
  await dm.page.getByRole("button", { name: "Reveal 2 entries to players", exact: true }).click();
  await list.getByText("Players can see 2 more entries now.", { exact: true }).waitFor();
  assert.equal(await group("characters").getByText("Crowd smith", { exact: true }).count(), 0);
  assert.equal(await group("characters").getByText("Crowd spy", { exact: true }).count(), 1);
  assert.equal(await reveal.isDisabled(), true);
  assert.equal((await record("crowd-mill")).value.description, "Grinds at night");
  const visible = await playerData();
  assert.match(visible, /Crowd smith/u);
  assert.match(visible, /Crowd mill/u);
  assert.doesNotMatch(visible, /Crowd spy/u);
});
void test("revealing a record shows it, its links and its companion to players at once", async (t) => {
  await put(
    admin,
    csrf,
    "reveal-baron",
    { name: "Hidden Baron", description: "Rules from the shadows", visibility: "dm" },
    0,
    "characters",
  );
  await put(
    admin,
    csrf,
    "reveal-wolf",
    { name: "Baron's wolf", ownerType: "character", ownerId: "reveal-baron" },
    0,
    "companions",
  );
  await put(admin, csrf, "reveal-town", {
    name: "Reveal town",
    description: "Ruled by [[a cloaked man|characters:reveal-baron]].",
    characters: ["reveal-baron"],
  });
  const dm = await open(t, "dm"),
    player = await open(t, "player");
  const playerData = async () =>
    JSON.stringify(await jsonResponse(await player.client.get("/api/campaign")));
  await player.page.goto("/locations/reveal-town");
  const town = player.page.locator(".campaign-markdown");
  await town.getByText("Ruled by a cloaked man.", { exact: true }).waitFor();
  assert.equal(await town.locator(".wiki-link, .wiki-link-missing").count(), 0);
  assert.equal(await player.page.locator("codex-record-audience").count(), 0);
  assert.doesNotMatch(await playerData(), /reveal-baron|reveal-wolf|Hidden Baron/u);

  await dm.page.goto("/characters/reveal-baron");
  await dm.page.getByTitle("Only you see this entry", { exact: true }).waitFor();
  await changeAudience(dm.page, "Reveal to players");
  await dm.page.getByText("Players can see it now.", { exact: true }).waitFor();
  await dm.page.getByTitle("Players see this entry", { exact: true }).waitFor();
  // The open player page follows without a reload.
  await town.getByRole("link", { name: "a cloaked man", exact: true }).click();
  await player.page.getByRole("heading", { name: "Hidden Baron", exact: true }).waitFor();
  assert.match(await playerData(), /reveal-wolf/u);

  await changeAudience(dm.page, "Hide from players");
  await player.page.getByRole("heading", { name: "Entry not found", exact: true }).waitFor();
  assert.doesNotMatch(await playerData(), /reveal-baron|reveal-wolf|Hidden Baron/u);
});

void test("the DM's new entries start hidden and open their Obsidian note", async (t) => {
  const dm = await open(t, "dm");
  await dm.page.goto("/settings/preparation");
  const panel = dm.page.locator("codex-preparation-settings");
  assert.equal(await panel.getByRole("radio", { name: "Hidden", exact: true }).isChecked(), true);
  await panel.getByLabel("Obsidian vault name", { exact: true }).fill("My notes");
  await panel.getByRole("button", { name: "Save", exact: true }).click();
  await panel.getByRole("button", { name: "Save", exact: true }).waitFor();
  await dm.page.waitForFunction(() => !document.querySelector<any>("codex-app")?.busy);

  await dm.page.goto("/create/locations");
  await dm.page.getByRole("textbox", { name: "Name", exact: true }).fill("Prepared keep");
  assert.equal(await dm.page.getByRole("radio", { name: "Hidden", exact: true }).isChecked(), true);
  await dm.page.getByRole("button", { name: "Save entry", exact: true }).click();
  await dm.page.getByTitle("Only you see this entry", { exact: true }).waitFor();
  const key = new URL(dm.page.url()).pathname.split("/").at(-1)!;
  const note = new URL(
    (await dm.page.getByRole("link", { name: "Obsidian", exact: true }).getAttribute("href"))!,
  );
  assert.equal(note.searchParams.get("vault"), "My notes");
  assert.equal(note.searchParams.get("query"), `["site":"locations/${key}"]`);

  // Joining the party settles visibility, so the form stops offering it.
  await dm.page.goto("/create/characters");
  await dm.page.getByText("More details", { exact: true }).click();
  await dm.page.locator('select[name="faction"]').selectOption("party");
  await dm.page.getByText("Party characters are always visible", { exact: true }).waitFor();
  assert.equal(await dm.page.locator('input[name="visibility"]').count(), 0);
  await dm.page.locator('select[name="faction"]').selectOption("neutral");
  assert.equal(await dm.page.getByRole("radio", { name: "Hidden", exact: true }).isChecked(), true);

  // An event records what happened at the table, so it starts visible.
  await dm.page.goto("/create/events");
  assert.equal(
    await dm.page.getByRole("radio", { name: "Visible", exact: true }).isChecked(),
    true,
  );

  // A player creates for everyone and never learns about the vault.
  const player = await open(t, "player", true);
  assert.doesNotMatch(
    JSON.stringify(await jsonResponse(await player.client.get("/api/campaign"))),
    /My notes/u,
  );
  await player.page.goto("/create/locations");
  await player.page.getByRole("textbox", { name: "Name", exact: true }).fill("Open camp");
  await player.page.getByRole("button", { name: "Save entry", exact: true }).click();
  await player.page.getByRole("heading", { name: "Open camp", exact: true }).waitFor();
  assert.equal(await player.page.getByRole("link", { name: "Obsidian", exact: true }).count(), 0);

  for (const width of [390, 1440]) {
    await dm.page.setViewportSize({ width, height: 844 });
    for (const [name, href] of [
      ["preparation", "/settings/preparation"],
      ["prepared", `/locations/${key}`],
    ] as const) {
      dm.page.once("dialog", (dialog) => void dialog.accept());
      await dm.page.goto(href);
      await dm.page.locator("codex-preparation-settings, .record-toolbar").first().waitFor();
      assert.equal(
        await dm.page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth),
        false,
      );
      if (process.env["CODEX_UI_SCREENSHOTS"] === "1")
        await dm.page.screenshot({ path: resolve(output, `${name}-${width}.png`) });
    }
  }
});

async function connectVault(page: Page, source: string) {
  await page.goto("/settings/preparation");
  const panel = page.locator("codex-preparation-settings");
  await panel.getByRole("radio", { name: source, exact: true }).check();
  return {
    panel,
    save: async () => {
      await panel.getByText("Notes found: 4.").waitFor();
      await panel.getByRole("button", { name: "Save", exact: true }).click();
      await page.waitForFunction(
        () =>
          !document.querySelector<any>("codex-app")?.busy &&
          document.querySelector<any>("codex-preparation-settings")?.dirty === false,
      );
    },
  };
}

void test("the DM starts entries from notes in the server's vault, without their secrets", async (t) => {
  const dm = await open(t, "dm");
  const { panel, save } = await connectVault(dm.page, "On the server");
  await panel.getByText("Characters: 1 · Locations: 1 · Factions: 1").waitFor();
  assert.equal(await panel.getByLabel("Recognise notes by").inputValue(), "type");
  await save();

  await dm.page.goto("/create/locations");
  await dm.page.getByRole("button", { name: "Fill from an Obsidian note", exact: true }).click();
  await dm.page.getByRole("button", { name: /^Harrow Ford/u }).click();
  await dm.page.getByRole("button", { name: "Fill in the form", exact: true }).click();
  assert.equal(
    await dm.page.getByRole("textbox", { name: "Name", exact: true }).inputValue(),
    "Harrow Ford",
  );
  assert.equal(
    await dm.page.getByRole("textbox", { name: "Kind", exact: true }).inputValue(),
    "village",
  );
  await dm.page.getByRole("button", { name: "Save entry", exact: true }).click();
  await dm.page.getByTitle("Only you see this entry", { exact: true }).waitFor();
  const place = new URL(dm.page.url()).pathname.split("/").at(-1)!;
  // The site remembers the note, so its text opens beneath the entry.
  const noted = dm.page.locator(".vault-note");
  await noted.locator("summary").click();
  await noted.getByText("Places/Harrow Ford.md", { exact: true }).waitFor();
  await noted.getByText("The boats are sunk by the Salt Guild").waitFor();
  await noted.getByRole("button", { name: "Unlink this note", exact: true }).click();
  await noted.getByText("Places/Harrow Ford.md has the same name.").waitFor();
  await noted.getByText(`site: locations/${place}`, { exact: true }).waitFor();
  await noted.getByRole("button", { name: "Link this note", exact: true }).click();
  await noted.getByText("The boats are sunk by the Salt Guild").waitFor();
  const saved = await record(place);
  assert.match(String(saved.value.description), /only crossing/u);
  assert.doesNotMatch(JSON.stringify(saved.value), /sunk|insurance|Secrets/u);

  await dm.page.goto("/create/characters");
  await dm.page.getByRole("button", { name: "Fill from an Obsidian note", exact: true }).click();
  const picker = dm.page.locator("codex-vault-picker");
  // Every note, nested by folder; a search opens the folders that hold a match.
  await picker.getByRole("checkbox", { name: "Show all notes", exact: true }).check();
  const folder = picker.locator(".collection-branch > summary", { hasText: "People" });
  await picker.getByRole("button", { name: "Close all groups", exact: true }).click();
  assert.equal(await picker.getByRole("button", { name: /^Mara Voss/u }).count(), 0);
  await folder.click();
  await picker.getByRole("button", { name: /^Mara Voss/u }).waitFor();
  await folder.click();
  await picker.getByRole("searchbox").fill("ferry keeper");
  await picker.getByText("1 of 4 entries", { exact: true }).waitFor();
  await picker.getByRole("button", { name: /^Mara Voss/u }).click();
  // The search is still there after looking at a note.
  await picker.getByRole("button", { name: "Back to notes", exact: true }).click();
  assert.equal(await picker.getByRole("searchbox").inputValue(), "ferry keeper");
  await picker.getByRole("button", { name: /^Mara Voss/u }).click();
  const box = (name: RegExp) => picker.getByRole("checkbox", { name });
  assert.equal(await box(/^Beginning of the note/u).isChecked(), true);
  for (const name of [/^Boxed text/u, /^Secrets \(DM\)/u, /^If the party finds out/u])
    assert.equal(await box(name).isChecked(), false);
  assert.equal(await box(/^Faction: Salt Guild/u).isDisabled(), true);
  await box(/^Looks/u).uncheck();
  await picker.getByRole("radio", { name: "mara-voss.svg", exact: true }).check();
  if (process.env["CODEX_UI_SCREENSHOTS"] === "1")
    await dm.page.screenshot({ path: resolve(output, "vault-review.png"), fullPage: true });
  await picker.getByRole("button", { name: "Fill in the form", exact: true }).click();
  await dm.page.getByRole("button", { name: "Save entry", exact: true }).click();
  await dm.page.getByTitle("Only you see this entry", { exact: true }).waitFor();
  const key = new URL(dm.page.url()).pathname.split("/").at(-1)!;
  const { value } = await record(key, "characters");
  assert.equal(value.name, "Mara Voss");
  assert.equal(value.title, "Ferry keeper");
  assert.equal(value.location, place);
  assert.equal(value.visibility, "dm");
  assert.ok(String(value.description).includes(`[[the ford|locations:${place}]]`));
  assert.match(
    String(value.description),
    /She lost two fingers to a mooring rope\.[^]*She has not left the river in twenty years\./u,
  );
  assert.match(String(value.portrait), /^\/api\/media\//u);
  assert.doesNotMatch(
    JSON.stringify(value),
    /strongroom|smugglers|free crossing|oilskin|Voice|informant/u,
  );

  const player = await open(t, "player");
  assert.equal((await player.client.get("/api/vault")).status(), 403);
  assert.equal(
    (await player.client.get("/api/vault/file?path=People%2FMara%20Voss.md")).status(),
    403,
  );
  assert.doesNotMatch(
    JSON.stringify(await jsonResponse(await player.client.get("/api/campaign"))),
    /Mara Voss|Harrow Ford|vaultReading|vaultNotes/u,
  );

  for (const width of [390, 1440]) {
    await dm.page.setViewportSize({ width, height: 844 });
    for (const [name, href, ready] of [
      ["vault-setup", "/settings/preparation", ".vault-kinds select"],
      ["vault-picker", "/create/characters", ".vault-picker-open"],
      ["vault-note", `/characters/${key}`, ".vault-note"],
    ] as const) {
      dm.page.once("dialog", (dialog) => void dialog.accept());
      await dm.page.goto(href);
      await dm.page.locator(ready).first().waitFor();
      if (name === "vault-picker") {
        await dm.page.locator(ready).click();
        await dm.page.getByRole("button", { name: /^Mara Voss/u }).click();
        await dm.page.locator(".vault-pieces").waitFor();
      }
      if (name === "vault-note") {
        await dm.page.locator(".vault-note > summary").click();
        await dm.page.getByText("People/Mara Voss.md", { exact: true }).waitFor();
      }
      assert.equal(
        await dm.page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth),
        false,
        `${name} at ${width}`,
      );
      if (process.env["CODEX_UI_SCREENSHOTS"] === "1")
        await dm.page.screenshot({ path: resolve(output, `${name}-${width}.png`), fullPage: true });
    }
  }
});

void test("the DM creates several hidden entries from notes at once", async (t) => {
  const forget = async () => {
    // Earlier tests may have made entries of the same notes.
    const { collections } = await jsonResponse(await admin.get("/api/campaign"));
    const named = collections
      .filter(({ name }: any) => ["characters", "locations", "factions"].includes(name))
      .flatMap(({ name, records }: any) =>
        records
          .filter(({ value }: any) =>
            ["Mara Voss", "Harrow Ford", "Salt Guild"].includes(value.name),
          )
          .map(({ key, revision }: any) => ({
            operation: "delete",
            collection: name,
            key,
            expectedRevision: revision,
          })),
      );
    for (const mutation of named)
      await jsonResponse(
        await admin.post("/api/campaign/transactions", {
          headers: { "X-Codex-CSRF": csrf },
          data: { contractVersion: "campaign-mutation.v1", mutations: [mutation] },
        }),
      );
  };
  await forget();
  await put(admin, csrf, "namesake", { name: "Salt Guild", visibility: "public" }, 0, "factions");
  const dm = await open(t, "dm");
  const { panel, save } = await connectVault(dm.page, "On the server");
  await panel.getByText("Characters: 1 · Locations: 1 · Factions: 1").waitFor();
  await save();

  await dm.page.goto("/dm");
  const batch = dm.page.locator("codex-vault-batch");
  const start = batch.getByRole("button", { name: "From Obsidian notes", exact: true });
  const shoot = async (name: string) => {
    for (const width of [390, 1440]) {
      await dm.page.setViewportSize({ width, height: 844 });
      assert.equal(
        await dm.page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth),
        false,
        `${name} at ${width}`,
      );
      if (process.env["CODEX_UI_SCREENSHOTS"] === "1")
        await dm.page.screenshot({ path: resolve(output, `${name}-${width}.png`), fullPage: true });
    }
  };
  await start.click();
  await batch.getByRole("button", { name: "Tick all 3 listed notes", exact: true }).click();
  await shoot("vault-batch-pick");
  await batch.getByRole("button", { name: "Check 3 entries", exact: true }).click();
  const row = (name: string) =>
    batch.locator(".vault-batch > li").filter({
      has: dm.page.locator(".vault-batch-pick strong").getByText(name, { exact: true }),
    });
  // One whose name is taken starts left out, and the secret parts are not used.
  await row("Salt Guild").getByText("An entry with this name already exists.").waitFor();
  assert.equal(
    await row("Salt Guild").getByRole("checkbox", { name: "Salt Guild" }).isChecked(),
    false,
  );
  await row("Mara Voss").locator("summary").click();
  assert.equal(
    await row("Mara Voss")
      .getByRole("checkbox", { name: /^Secrets \(DM\)/u })
      .isChecked(),
    false,
  );
  await row("Mara Voss")
    .getByRole("checkbox", { name: /^Looks/u })
    .uncheck();
  await row("Mara Voss").getByText("Current location: Harrow Ford", { exact: true }).waitFor();
  await shoot("vault-batch-review");
  await batch.getByRole("button", { name: "Create 2 hidden entries", exact: true }).click();
  await batch.getByText("2 hidden entries were created.", { exact: true }).waitFor();

  const { collections } = await jsonResponse(await admin.get("/api/campaign"));
  const made = (collection: string, name: string) =>
    collections
      .find((item: any) => item.name === collection)
      .records.find(({ value }: any) => value.name === name);
  const ford = made("locations", "Harrow Ford");
  const mara = made("characters", "Mara Voss");
  assert.equal(ford.value.visibility, "dm");
  assert.equal(mara.value.visibility, "dm");
  assert.equal(mara.value.location, ford.key);
  assert.ok(mara.value.description.includes(`[[the ford|locations:${ford.key}]]`));
  assert.doesNotMatch(
    JSON.stringify([mara.value, ford.value]),
    /strongroom|smugglers|oilskin|Voice|insurance/u,
  );
  // The hidden list right below has them, and their notes are known.
  await dm.page
    .locator("codex-hidden-entries")
    .getByText("Mara Voss")
    .waitFor({ state: "attached" });
  await start.click();
  await batch.getByRole("button", { name: "Tick the 1 listed note", exact: true }).waitFor();
  const player = await open(t, "player");
  assert.doesNotMatch(
    JSON.stringify(await jsonResponse(await player.client.get("/api/campaign"))),
    /Mara Voss|Harrow Ford|vaultNotes/u,
  );
});

void test("the DM creates hidden entries from a campaign file after seeing them", async (t) => {
  const dm = await open(t, "dm");
  await dm.page.goto("/dm");
  const file = dm.page.locator("codex-bundle-import");
  await file.getByRole("button", { name: "From a campaign file", exact: true }).click();
  const choose = async (location: string) =>
    file.getByLabel("Campaign file", { exact: true }).setInputFiles({
      name: "bundle.json",
      mimeType: "application/json",
      buffer: Buffer.from(
        JSON.stringify({
          format: "ttrpg-codex-campaign-bundle",
          schemaVersion: 1,
          generatedAt: 0,
          records: {
            characters: [
              {
                ref: "keeper",
                operation: "create",
                record: {
                  name: "Bundle keeper",
                  visibility: "public",
                  description: "<img src=x onerror=alert(1)> Keeps the *gate*.",
                  location: { $ref: location },
                },
              },
            ],
            locations: [
              {
                ref: "gate",
                operation: "create",
                record: { name: "Bundle gate", visibility: "public" },
              },
            ],
            relationships: [
              {
                ref: "duty",
                operation: "create",
                record: {
                  source: { $ref: "keeper" },
                  target: { $ref: "gate" },
                  type: "mission",
                  label: "Guards it",
                  visibility: "public",
                },
              },
            ],
          },
        }),
      ),
    });
  await choose("nowhere");
  await file.getByText(/The file cannot be used: keeper: .*nowhere/u).waitFor();
  await choose("gate");
  const row = file.locator(".vault-batch > li", { hasText: "Bundle keeper" });
  await row.locator("summary").click();
  await row.getByText("Current location: Bundle gate", { exact: true }).waitFor();
  await row.getByText("Keeps the gate.").waitFor();
  assert.equal(await row.locator("img").count(), 0);
  await file
    .locator(".vault-batch > li", { hasText: "Bundle keeper → Bundle gate" })
    .getByText("· Guards it")
    .waitFor();
  for (const width of [390, 1440]) {
    await dm.page.setViewportSize({ width, height: 844 });
    assert.equal(
      await dm.page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth),
      false,
    );
    if (process.env["CODEX_UI_SCREENSHOTS"] === "1")
      await dm.page.screenshot({
        path: resolve(output, `bundle-review-${width}.png`),
        fullPage: true,
      });
  }
  await file.getByRole("button", { name: "Create it all", exact: true }).click();
  await file.getByText("3 entries were saved.", { exact: true }).waitFor();
  const { collections } = await jsonResponse(await admin.get("/api/campaign"));
  const saved = collections
    .flatMap(({ records }: any) => records)
    .filter(({ value }: any) => String(value.name).startsWith("Bundle "));
  assert.deepEqual(
    saved.map(({ value }: any) => value.visibility),
    ["dm", "dm"],
  );
  const player = await open(t, "player");
  assert.equal(
    (
      await player.client.post("/api/campaign/bundles/preview", {
        headers: { "X-Codex-CSRF": csrf },
        data: { contractVersion: "campaign-bundle-preview.v1", document: {} },
      })
    ).status(),
    403,
  );
});

void test("the DM's browser reads a vault folder on this computer and keeps it across visits", async (t) => {
  const dm = await open(t, "dm", false, false, async (page) => {
    // The folder dialog cannot be driven; the browser's private folder is the same kind of handle.
    await page.addInitScript(() => {
      (window as any).showDirectoryPicker = async () => {
        const folder = await navigator.storage.getDirectory();
        const write = async (parent: FileSystemDirectoryHandle, name: string, body: string) => {
          const stream = await (
            await parent.getFileHandle(name, { create: true })
          ).createWritable();
          await stream.write(body);
          await stream.close();
        };
        const people = await folder.getDirectoryHandle("NPCs", { create: true });
        await write(people, "Ada.md", "---\nage: 30\n---\nBrave.\n## Secret\nA spy.\n");
        await write(people, "Bo.md", "Quiet.\n");
        await write(folder, "Notes.md", "x");
        await write(folder, "Plans.md", "y");
        const hidden = await folder.getDirectoryHandle(".obsidian", { create: true });
        await write(hidden, "Hidden.md", "z");
        return folder;
      };
    });
  });
  const { panel, save } = await connectVault(dm.page, "On this computer");
  // An earlier test may have left the campaign on the server's vault.
  const requests: string[] = [];
  dm.page.on("request", (request) => requests.push(new URL(request.url()).pathname));
  await panel.getByRole("button", { name: "Choose folder…", exact: true }).click();
  await panel.getByText("Characters: 2").waitFor();
  assert.equal(await panel.getByLabel("Recognise notes by").inputValue(), "");
  await save();

  await dm.page.goto("/create/characters");
  await dm.page.getByRole("button", { name: "Fill from an Obsidian note", exact: true }).click();
  await dm.page.getByRole("button", { name: /^Ada/u }).click();
  await dm.page.getByRole("button", { name: "Fill in the form", exact: true }).click();
  await dm.page.getByRole("button", { name: "Save entry", exact: true }).click();
  await dm.page.getByTitle("Only you see this entry", { exact: true }).waitFor();
  const { value } = await record(new URL(dm.page.url()).pathname.split("/").at(-1)!, "characters");
  assert.equal(value.age, "30");
  assert.equal(value.description, "Brave.");
  assert.equal(
    requests.some((path) => path.startsWith("/api/vault")),
    false,
  );
});

void test("a new entry stays when its picture cannot be uploaded", async (t) => {
  const dm = await open(t, "dm");
  await dm.page.route("**/api/media/character-portrait/**", (route) => route.abort());
  await dm.page.goto("/create/characters");
  await dm.page.getByRole("textbox", { name: "Name", exact: true }).fill("Faceless");
  await dm.page.getByLabel("Choose portrait", { exact: true }).setInputFiles({
    name: "face.svg",
    mimeType: "image/svg+xml",
    buffer: Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="9" height="9"/>'),
  });
  await dm.page.getByRole("button", { name: "Save entry", exact: true }).click();
  await dm.page.getByText("Entry saved, but its picture could not be uploaded").waitFor();
  const { value } = await record(new URL(dm.page.url()).pathname.split("/").at(-1)!, "characters");
  assert.equal(value.name, "Faceless");
  assert.equal(value.portrait, undefined);
});

void test("a stale reveal is refused and leaves the record hidden", async (t) => {
  await put(admin, csrf, "stale-reveal", { name: "Stale reveal", visibility: "dm" });
  const dm = await open(t, "dm");
  await dm.page.goto("/locations/stale-reveal");
  // The menu acts on the record as it was when the menu opened.
  await dm.page.locator(".record-audience").click();
  await put(
    admin,
    csrf,
    "stale-reveal",
    { name: "Changed elsewhere", visibility: "dm" },
    (await record("stale-reveal")).revision,
  );
  await dm.page.getByRole("heading", { name: "Changed elsewhere", exact: true }).waitFor();
  await menuEntry(dm.page, "Reveal to players").click();
  await dm.page.locator(".record-audience-note").waitFor();
});

for (const mobile of [false, true])
  void test(`an open wiki draft survives revealing the character on ${mobile ? "phone" : "desktop"}`, async (t) => {
    const key = mobile ? "draft-phone" : "draft-desktop";
    await put(
      admin,
      csrf,
      key,
      { name: "Draft keeper", description: "Saved biography", visibility: "dm" },
      0,
      "characters",
    );
    const dm = await open(t, "dm", mobile);
    await dm.page.goto("/characters/" + key);
    await dm.page.getByRole("heading", { name: "Draft keeper", exact: true }).waitFor();
    await editWiki(dm.page);
    const writer = dm.page.locator(".character-wiki codex-markdown-editor");
    await writer
      .getByRole("combobox", { name: "Editor view", exact: true })
      .selectOption("markdown");
    await writer.locator(".writer-source").fill("Unsubmitted draft");
    await changeAudience(dm.page, "Reveal to players");
    await dm.page.getByText("Players can see it now.", { exact: true }).waitFor();
    assert.equal(await writer.locator(".writer-source").inputValue(), "Unsubmitted draft");
    const revealed = await record(key, "characters");
    assert.equal(revealed.value.visibility, "public");
    assert.equal(revealed.value.description, "Saved biography");
    assert.equal(
      await dm.page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth),
      false,
    );
    if (process.env["CODEX_UI_SCREENSHOTS"] === "1")
      await dm.page.screenshot({
        path: resolve(output, `character-${mobile ? "phone" : "desktop"}.png`),
      });
    await dm.page.getByRole("button", { name: "Save text", exact: true }).click();
    await dm.page.getByText("Wiki saved", { exact: true }).waitFor();
    const saved = await record(key, "characters");
    assert.equal(saved.value.description, "Unsubmitted draft");
    assert.equal(saved.value.visibility, "public");
  });

void test("encoded record URLs retain Back and dirty-edit guards", async (t) => {
  await put(admin, csrf, "encoded/gate%2F", { name: "Encoded gate" });
  const dm = await open(t, "dm");
  await dm.page.goto("/locations");
  const before = await dm.page.evaluate(() => history.length);
  await dm.page.goto("/locations/encoded%2Fgate%252F");
  await dm.page.getByRole("heading", { name: "Encoded gate", exact: true }).waitFor();
  assert.equal(await dm.page.evaluate(() => history.length), before + 1);
  await dm.page.goBack();
  await dm.page.getByRole("heading", { name: "Locations", exact: true }).waitFor();
  await dm.page.goto("/locations/encoded%2Fgate%252F");
  await dm.page.getByRole("button", { name: "Edit", exact: true }).click();
  const name = dm.page.locator('form.record-editor input[name="name"]');
  await name.fill("Unsaved edit");
  dm.page.once("dialog", (dialog) => dialog.dismiss());
  assert.equal(await openInPlace(dm.page, "/characters"), false);
  assert.equal(pageAddress(dm.page.url()), "/locations/encoded%2Fgate%252F");
  assert.equal(await name.inputValue(), "Unsaved edit");
  dm.page.once("dialog", (dialog) => dialog.accept());
  assert.equal(await openInPlace(dm.page, "/characters"), true);
  await dm.page.getByRole("heading", { name: "Characters", exact: true }).waitFor();
  assert.equal(pageAddress(dm.page.url()), "/characters");
  // Percent escapes that decode to invalid UTF-8 reach the app, which refuses them.
  for (const href of ["/locations/%E0%A4", "/misto/encoded%2Fgate%252F"]) {
    await dm.page.goto(href);
    await dm.page.getByText("This page is not in the index", { exact: false }).waitFor();
  }
});

void test("another page opens at its top", async (t) => {
  const description = "A long passage.\n\n".repeat(200);
  await put(admin, csrf, "long-read", { name: "Long read", description });
  await put(admin, csrf, "long-sequel", { name: "Long sequel", description });
  const dm = await open(t, "dm", true);
  await dm.page.goto("/locations/long-read");
  await dm.page.getByRole("heading", { name: "Long read", exact: true }).waitFor();
  await dm.page.evaluate(() => window.scrollTo(0, 4_000));
  assert.ok(await dm.page.evaluate(() => window.scrollY > 0));
  await dm.page.evaluate(() => {
    window.dispatchEvent(
      new CustomEvent("codex-navigate", {
        cancelable: true,
        detail: { href: "/locations/long-sequel" },
      }),
    );
  });
  await dm.page.getByRole("heading", { name: "Long sequel", exact: true }).waitFor();
  await dm.page.evaluate(() => new Promise(requestAnimationFrame));
  assert.equal(
    await dm.page.evaluate(() => window.scrollY),
    0,
    "jumps to the top without animating",
  );
});

void test("a new form keeps focus off the text toolbar", async (t) => {
  const dm = await open(t, "dm", true);
  await dm.page.goto("/locations");
  await dm.page.getByRole("button", { name: "Add location", exact: true }).click();
  await dm.page.locator("form.record-editor .writer-inline").first().waitFor();
  assert.equal(
    await dm.page.evaluate(() => document.activeElement?.closest("codex-markdown-editor") ?? null),
    null,
  );
});

void test("saved creation URLs survive sign-in and cancel without creating records", async (t) => {
  const visitor = await open(t);
  await visitor.page.goto("/create/locations");
  await visitor.page
    .locator(".editor-article")
    .getByRole("button", { name: "Sign in", exact: true })
    .click();
  const account = visitor.page.locator(".account-panel");
  await account.locator('input[name="password"]').fill("local-record-workflows-player");
  await account.getByRole("button", { name: "Sign in", exact: true }).click();
  await visitor.page.locator('form.record-editor input[name="name"]').fill("Cancelled location");
  assert.equal(pageAddress(visitor.page.url()), "/create/locations");
  visitor.page.once("dialog", (dialog) => dialog.accept());
  await visitor.page
    .locator("form.record-editor")
    .getByRole("button", { name: "Cancel", exact: true })
    .click();
  await visitor.page.getByRole("heading", { name: "Locations", exact: true }).waitFor();
  const data = await jsonResponse(await admin.get("/api/campaign"));
  assert.equal(JSON.stringify(data).includes("Cancelled location"), false);
});

for (const mobile of [false, true])
  void test(`connected articles support navigation, complete membership and live drafts on ${mobile ? "phone" : "desktop"}`, async (t) => {
    const suffix = mobile ? "phone" : "desktop",
      key = (name: string) => "context-" + suffix + "-" + name;
    await put(admin, csrf, key("world"), { name: "Context world" });
    await put(admin, csrf, key("gate"), {
      name: "Context gate",
      parentId: key("world"),
      connections: [key("world")],
    });
    await put(admin, csrf, key("child"), { name: "Context child", parentId: key("gate") });
    await put(
      admin,
      csrf,
      key("watch"),
      {
        name: "Context watch",
        rankChains: [{ id: "command", name: "Command", ranks: ["Captain"] }],
      },
      0,
      "factions",
    );
    await put(
      admin,
      csrf,
      key("captain"),
      {
        name: "Context captain",
        faction: key("watch"),
        rankChain: "command",
        rank: "Captain",
        location: key("gate"),
        locationRoles: [{ locationId: key("child"), role: "Warden" }],
      },
      0,
      "characters",
    );
    await put(
      admin,
      csrf,
      key("unranked"),
      { name: "Context unranked", faction: key("watch") },
      0,
      "characters",
    );
    await put(
      admin,
      csrf,
      key("secret"),
      { name: "Private context resident", location: key("gate"), visibility: "dm" },
      0,
      "characters",
    );
    await put(
      admin,
      csrf,
      key("event"),
      {
        name: "Context arrival",
        characters: [key("captain")],
        locations: [key("gate")],
        sitting: 1,
      },
      0,
      "events",
    );
    await put(
      admin,
      csrf,
      key("hound"),
      { name: "Context hound", ownerType: "faction", ownerId: key("watch") },
      0,
      "companions",
    );
    await put(
      admin,
      csrf,
      key("raven"),
      { name: "Context raven", ownerType: "character", ownerId: key("captain") },
      0,
      "companions",
    );
    const relationKey =
      "relationship:" +
      Buffer.from(JSON.stringify([key("captain"), key("unranked"), "friend"])).toString(
        "base64url",
      );
    await put(
      admin,
      csrf,
      relationKey,
      { source: key("captain"), target: key("unranked"), type: "friend", label: "Trusts" },
      0,
      "relationships",
    );
    const dm = await open(t, "dm", mobile),
      player = await open(t, "player", mobile);
    await player.page.goto("/events/" + key("event"));
    await player.page
      .locator(".record-facts")
      .getByRole("link", { name: "Context captain", exact: true })
      .click();
    await player.page.getByRole("heading", { name: "Context captain", exact: true }).waitFor();
    await player.page
      .locator('[data-context="companions"]')
      .getByRole("link", { name: "Context raven", exact: true })
      .waitFor();
    await player.page
      .locator('[data-context="events"]')
      .getByRole("link", { name: "Context arrival", exact: true })
      .waitFor();
    await player.page
      .locator(".article-relationship-list")
      .getByRole("link", { name: "Context child", exact: true })
      .waitFor();
    await player.page
      .locator(".article-relationship-list")
      .getByRole("link", { name: "Context unranked", exact: true })
      .waitFor();
    await player.page
      .locator(".record-facts")
      .getByRole("link", { name: "Context watch", exact: true })
      .click();
    const roster = player.page.locator('[data-context="members"]');
    await roster.getByRole("link", { name: "Context captain", exact: true }).waitFor();
    await roster.getByRole("link", { name: "Context unranked", exact: true }).waitFor();
    await player.page
      .locator('[data-context="companions"]')
      .getByRole("link", { name: "Context hound", exact: true })
      .click();
    await player.page
      .locator(".record-facts")
      .getByRole("link", { name: "Context watch", exact: true })
      .waitFor();
    await player.page.goto("/locations/" + key("gate"));
    await player.page
      .locator('[data-context="ancestors"]')
      .getByRole("link", { name: "Context world", exact: true })
      .waitFor();
    await player.page
      .locator('[data-context="children"]')
      .getByRole("link", { name: "Context child", exact: true })
      .waitFor();
    await player.page
      .locator('[data-context="connections"]')
      .getByRole("link", { name: "Context world", exact: true })
      .waitFor();
    await player.page
      .locator('[data-context="residents"]')
      .getByRole("link", { name: "Context captain", exact: true })
      .waitFor();
    assert.equal(
      await player.page.getByText("Private context resident", { exact: true }).count(),
      0,
    );
    await dm.page.goto("/locations/" + key("gate"));
    await dm.page
      .locator('[data-context="residents"]')
      .getByRole("link", { name: "Private context resident", exact: true })
      .waitFor();
    await dm.page.goto("/characters/" + key("captain"));
    await dm.page.getByRole("button", { name: /^Edit Name, / }).click();
    const draft = dm.page.getByRole("textbox", { name: "Name", exact: true });
    await draft.fill("Unsubmitted context name");
    const event = await record(key("event"), "events");
    await put(
      admin,
      csrf,
      key("event"),
      { ...event.value, name: "Refreshed context arrival" },
      event.revision,
      "events",
    );
    await dm.page
      .locator('[data-context="events"]')
      .getByRole("link", { name: "Refreshed context arrival", exact: true })
      .waitFor();
    assert.equal(await draft.inputValue(), "Unsubmitted context name");
    await draft.press("Escape");
    assert.equal((await record(key("captain"), "characters")).value.name, "Context captain");
    if (process.env["CODEX_UI_SCREENSHOTS"] === "1")
      await player.page.screenshot({
        path: resolve(output, `context-${suffix}.png`),
        fullPage: true,
      });
    await player.page.evaluate(() => localStorage.setItem("codex_lang", "cs"));
    await player.page.reload();
    await player.page.getByRole("heading", { name: "Podřízená místa", exact: true }).waitFor();
    assert.equal(
      await player.page.evaluate(() => document.documentElement.scrollWidth > innerWidth),
      false,
    );
  });

for (const mobile of [false, true])
  void test(`related creation preserves associations and return pages on ${mobile ? "phone" : "desktop"}`, async (t) => {
    const suffix = mobile ? "phone" : "desktop",
      source = "creation/" + suffix;
    await put(admin, csrf, source, { name: "Creation source" });
    const dm = await open(t, "dm", mobile);
    for (const [action, name, collection, field] of [
      ["Character here", "Created resident", "characters", "location"],
      ["Event here", "Created event", "events", "locations"],
      ["Sub-location", "Created child", "locations", "parentId"],
    ]) {
      await dm.page.goto("/locations/" + encodeURIComponent(source));
      if (process.env["CODEX_UI_SCREENSHOTS"] === "1" && action === "Character here")
        await dm.page.screenshot({
          path: resolve(output, `creation-actions-${suffix}.png`),
          fullPage: true,
        });
      await dm.page.getByRole("link", { name: action!, exact: true }).click();
      await dm.page.locator('form.record-editor input[name="name"]').fill(name! + " " + suffix);
      await dm.page.getByRole("link", { name: /Back to Creation source/ }).waitFor();
      if (process.env["CODEX_UI_SCREENSHOTS"] === "1" && action === "Character here")
        await dm.page.screenshot({
          path: resolve(output, `creation-form-${suffix}.png`),
          fullPage: true,
        });
      assert.equal(await dm.page.locator('select[name="' + field + '"]').inputValue(), source);
      await dm.page
        .locator("form.record-editor")
        .getByRole("button", { name: "Save entry", exact: true })
        .click();
      await dm.page.getByRole("heading", { name: "Creation source", exact: true }).waitFor();
      assert.equal(pageAddress(dm.page.url()), "/locations/" + encodeURIComponent(source));
      const data = await jsonResponse(await admin.get("/api/campaign"));
      const created = data.collections
        .find((item: FixtureCollection) => item.name === collection)
        .records.find((item: FixtureRecord) => item.value.name === name + " " + suffix);
      assert.ok(created);
      assert.deepEqual(created.value[field!], field === "locations" ? [source] : source);
    }
    await put(
      admin,
      csrf,
      "creation-watch-" + suffix,
      { name: "Private creation watch", visibility: "dm" },
      0,
      "factions",
    );
    await dm.page.goto("/factions/creation-watch-" + suffix);
    await dm.page.getByRole("link", { name: "New faction member", exact: true }).click();
    await dm.page.locator('form.record-editor input[name="name"]').fill("Created member " + suffix);
    assert.equal(
      await dm.page.locator('select[name="faction"]').inputValue(),
      "creation-watch-" + suffix,
    );
    assert.equal(await dm.page.locator('input[name="visibility"]:checked').inputValue(), "dm");
    await dm.page
      .locator("form.record-editor")
      .getByRole("button", { name: "Save entry", exact: true })
      .click();
    await dm.page.getByRole("heading", { name: "Private creation watch", exact: true }).waitFor();
    await dm.page
      .locator('[data-context="members"]')
      .getByRole("link", { name: "Created member " + suffix, exact: true })
      .waitFor();
    await dm.page.goto("/locations/" + encodeURIComponent(source));
    await dm.page.getByRole("link", { name: "Sub-location", exact: true }).click();
    await dm.page.goBack();
    await dm.page.getByRole("heading", { name: "Creation source", exact: true }).waitFor();
    await dm.page.getByRole("link", { name: "Character here", exact: true }).click();
    const name = dm.page.locator('form.record-editor input[name="name"]');
    await name.fill("Kept after source deletion");
    const parent = await record(source);
    await jsonResponse(
      await admin.post("/api/campaign/transactions", {
        headers: { "X-Codex-CSRF": csrf },
        data: {
          contractVersion: "campaign-mutation.v1",
          mutations: [
            {
              operation: "delete",
              collection: "locations",
              key: source,
              expectedRevision: parent.revision,
            },
          ],
        },
      }),
    );
    await dm.page
      .locator('.editor-article [role="alert"]')
      .filter({ hasText: "The starting entry is no longer available." })
      .waitFor();
    await dm.page
      .locator("form.record-editor")
      .getByRole("button", { name: "Save entry", exact: true })
      .click();
    assert.equal(await name.inputValue(), "Kept after source deletion");
    assert.equal(
      JSON.stringify(await jsonResponse(await admin.get("/api/campaign"))).includes(
        "Kept after source deletion",
      ),
      false,
    );
    dm.page.once("dialog", (dialog) => dialog.accept());
    await dm.page
      .locator("form.record-editor")
      .getByRole("button", { name: "Cancel", exact: true })
      .click();
    await dm.page.getByRole("heading", { name: "Locations", exact: true }).waitFor();
    await dm.page.evaluate(() => localStorage.setItem("codex_lang", "cs"));
    await dm.page.reload();
    await dm.page.goto("/factions/creation-watch-" + suffix);
    await dm.page.getByRole("link", { name: "Nový člen frakce", exact: true }).waitFor();
  });

void test("contextual creation retains its source through sign-in", async (t) => {
  await put(admin, csrf, "signin-source", { name: "Sign-in source" });
  const visitor = await open(t);
  await visitor.page.goto("/locations/signin-source");
  await visitor.page.getByRole("link", { name: "Character here", exact: true }).click();
  await visitor.page
    .locator(".editor-article")
    .getByRole("button", { name: "Sign in", exact: true })
    .click();
  const account = visitor.page.locator(".account-panel");
  await account.locator('input[name="password"]').fill("local-record-workflows-player");
  await account.getByRole("button", { name: "Sign in", exact: true }).click();
  await visitor.page.locator('form.record-editor input[name="name"]').waitFor();
  assert.equal(await visitor.page.locator('select[name="location"]').inputValue(), "signin-source");
  await visitor.page
    .locator("form.record-editor")
    .getByRole("button", { name: "Cancel", exact: true })
    .click();
  await visitor.page.getByRole("heading", { name: "Sign-in source", exact: true }).waitFor();
  await visitor.page.goto("/create/character-here/missing-source");
  await visitor.page.getByRole("heading", { name: "Add character", exact: true }).waitFor();
  assert.equal(await visitor.page.locator("form.record-editor").count(), 0);
});

for (const scenario of [
  { language: "en", mobile: false, collection: "locations" },
  { language: "cs", mobile: true, collection: "characters" },
] as const) {
  void test(`remote save conflicts keep drafts before a campaign refresh (${scenario.language}, ${scenario.collection})`, async (t) => {
    const key = "held-record-conflict-" + scenario.language;
    await put(
      admin,
      csrf,
      key,
      { name: "Original record", description: "Original notes" },
      0,
      scenario.collection,
    );
    const dm = await open(t, "dm", scenario.mobile, false, async (page) => {
      await page.addInitScript((language) => {
        localStorage.setItem("codex_lang", language);
        const nativeFetch = window.fetch.bind(window),
          gate = Promise.withResolvers<void>();
        const state: Window["recordConflictReads"] = (window.recordConflictReads = {
          holding: false,
          started: false,
          release: () => gate.resolve(),
        });
        window.fetch = async (input, init) => {
          const url = new URL(input instanceof Request ? input.url : String(input), location.href);
          const response = await nativeFetch(input, init);
          if (url.pathname === "/api/campaign" && state.holding) {
            state.started = true;
            await gate.promise;
          }
          return response;
        };
      }, scenario.language);
    });
    await dm.page.goto(`/${scenario.collection}/${key}/edit`);
    const name = dm.page.locator('form.record-editor input[name="name"]');
    await name.fill("Preserve this draft");
    const opening = await record(key, scenario.collection);
    await dm.page.evaluate(() => {
      window.recordConflictReads.holding = true;
    });
    try {
      await put(
        admin,
        csrf,
        key,
        { ...opening.value, description: "Changed elsewhere" },
        opening.revision,
        scenario.collection,
      );
      const remote = await record(key, scenario.collection);
      await dm.page.waitForFunction(() => window.recordConflictReads.started);
      const reply = dm.page.waitForResponse(
        (response) =>
          new URL(response.url()).pathname === "/api/campaign/transactions" &&
          response.request().method() === "POST",
      );
      await dm.page
        .locator("form.record-editor")
        .getByRole("button", {
          name: scenario.language === "cs" ? "Uložit záznam" : "Save entry",
          exact: true,
        })
        .click();
      assert.equal((await reply).status(), 409);
      t.diagnostic(
        "Real server rejected the opening revision while campaign refresh remained pending.",
      );
      await dm.page
        .getByText(
          scenario.language === "cs"
            ? "Záznam nebo jeho vztahy se změnily."
            : "The entry or its relationships changed.",
          { exact: false },
        )
        .waitFor();
      assert.equal(await name.inputValue(), "Preserve this draft");
      assert.equal(pageAddress(dm.page.url()), `/${scenario.collection}/${key}/edit`);
      const saved = await record(key, scenario.collection);
      assert.equal(saved.revision, opening.revision + 1);
      assert.deepEqual(saved, remote);
    } finally {
      await dm.page.evaluate(() => window.recordConflictReads.release());
    }
  });
}

void test("direct card editing keeps collection views, party return paths and stale drafts", async (t) => {
  await put(admin, csrf, "direct-edit", { name: "Direct editing town" });
  await put(
    admin,
    csrf,
    "direct-party",
    { name: "Direct party member", faction: "party" },
    0,
    "characters",
  );
  const dm = await open(t, "dm");
  const view = "/locations?q=Direct&sort=name";
  await dm.page.goto(view);
  await dm.page
    .getByRole("button", { name: "Actions for Direct editing town", exact: true })
    .waitFor();
  if (process.env["CODEX_UI_SCREENSHOTS"] === "1") {
    await dm.page.setViewportSize({ width: 390, height: 844 });
    await dm.page.screenshot({
      path: resolve(output, "collection-card-edit-phone.png"),
      fullPage: true,
    });
    assert.equal(
      await dm.page.evaluate(() => document.documentElement.scrollWidth > innerWidth),
      false,
    );
    await dm.page.setViewportSize({ width: 1440, height: 1000 });
  }
  const edit = dm.page.getByRole("button", {
    name: "Actions for Direct editing town",
    exact: true,
  });
  await edit.focus();
  await edit.press("Enter");
  await menuEntry(dm.page, "Edit").press("Enter");
  const name = dm.page.locator('form.record-editor input[name="name"]');
  await name.fill("Direct renamed town");
  await dm.page
    .locator("form.record-editor")
    .getByRole("button", { name: "Save entry", exact: true })
    .click();
  await dm.page.getByRole("heading", { name: "Locations", exact: true }).waitFor();
  assert.equal(pageAddress(dm.page.url()), view);
  await editEntry(dm.page, "/locations/direct-edit");
  await name.fill("Stale direct draft");
  const current = await record("direct-edit");
  await put(
    admin,
    csrf,
    "direct-edit",
    { ...current.value, description: "Changed elsewhere" },
    current.revision,
  );
  await dm.page
    .locator("form.record-editor")
    .getByRole("button", { name: "Save entry", exact: true })
    .click();
  await dm.page.getByText("The entry or its relationships changed.", { exact: false }).waitFor();
  assert.equal(await name.inputValue(), "Stale direct draft");
  dm.page.once("dialog", (dialog) => dialog.accept());
  await dm.page
    .locator("form.record-editor")
    .getByRole("button", { name: "Cancel", exact: true })
    .click();
  await dm.page.goto("/party");
  await editEntry(dm.page, "/characters/direct-party");
  await dm.page
    .locator("form.record-editor")
    .getByRole("button", { name: "Cancel", exact: true })
    .click();
  await dm.page.locator("#party-title").waitFor();
  assert.equal(pageAddress(dm.page.url()), "/party");
  assert.equal(
    await dm.page.getByText("The entry or its relationships changed.", { exact: false }).count(),
    0,
  );
  if (process.env["CODEX_UI_SCREENSHOTS"] === "1")
    await dm.page.screenshot({ path: resolve(output, "direct-card-edit.png"), fullPage: true });
});

for (const mobile of [false, true])
  for (const locale of ["en", "cs"])
    for (const theme of ["classic", "moonlit"])
      for (const fonts of ["bundled", "fallback"]) {
        void test(`compact profiles and collection controls work on ${mobile ? "phone" : "desktop"} in ${locale}/${theme} with ${fonts} fonts`, async (t) => {
          const suffix = [mobile ? "phone" : "desktop", locale, theme, fonts].join("-"),
            key = "compact-" + suffix;
          await put(
            admin,
            csrf,
            key,
            { name: "Sparse " + suffix, description: "A clear purpose near the top." },
            0,
            "characters",
          );
          await put(
            admin,
            csrf,
            key + "-rich",
            {
              name: "Rich " + suffix,
              title: "Scout",
              description: "A detailed campaign member.",
              species: "Elf",
              age: 120,
              status: "alive",
              faction: "party",
            },
            0,
            "characters",
          );
          await put(
            admin,
            csrf,
            key + "-faction",
            { name: "Faction " + suffix, description: "Protect the northern road." },
            0,
            "factions",
          );
          const dm = await open(t, "dm", mobile, fonts === "fallback");
          const portrait = Buffer.from(
            await dm.page.evaluate(() => {
              const canvas = document.createElement("canvas");
              canvas.width = 90;
              canvas.height = 120;
              const ctx = canvas.getContext("2d")!;
              ctx.fillStyle = "#729ca5";
              ctx.fillRect(0, 0, 90, 120);
              ctx.fillStyle = "#213e49";
              ctx.fillRect(15, 20, 60, 100);
              return canvas.toDataURL("image/png").split(",")[1]!;
            }),
            "base64",
          );
          const uploaded = await jsonResponse(
            await admin.post("/api/media/character-portrait/" + key + "-rich", {
              headers: {
                "X-Codex-CSRF": csrf,
                "Content-Type": "image/png",
                "X-Codex-Filename": "portrait.png",
              },
              data: portrait,
            }),
          );
          const rich = await record(key + "-rich", "characters");
          await put(
            admin,
            csrf,
            key + "-rich",
            { ...rich.value, portrait: uploaded.url },
            rich.revision,
            "characters",
          );
          const currentAppearance = await record("appearance", "settings");
          await jsonResponse(
            await admin.post("/api/campaign/transactions", {
              headers: { "X-Codex-CSRF": csrf },
              data: {
                contractVersion: "campaign-mutation.v1",
                mutations: [
                  {
                    operation: "put",
                    collection: "settings",
                    key: "appearance",
                    expectedRevision: currentAppearance?.revision ?? 0,
                    value: { theme },
                  },
                ],
              },
            }),
          );
          await dm.page.evaluate((locale) => localStorage.setItem("codex_lang", locale), locale);
          await dm.page.goto("/characters/" + key);
          await dm.page.reload();
          await dm.page.locator("#record-title").waitFor();
          assert.equal(await dm.page.locator("html").getAttribute("data-theme"), theme);
          const mark = await dm.page.locator(".record-portrait-placeholder").boundingBox();
          assert.ok(mark && mark.height <= 48 && mark.width <= 48);
          const overview = await dm.page.locator(".character-wiki").boundingBox();
          assert.ok(
            overview && (!mobile || overview.y < 650),
            "sparse prose is reachable in the first phone screen",
          );
          const extra = dm.page.locator(".character-empty-details");
          assert.equal(await extra.getAttribute("open"), null);
          await extra.locator("summary").focus();
          await dm.page.keyboard.press("Enter");
          await extra
            .getByRole("button", {
              name: locale === "en" ? /^Edit Age, / : /^Upravit: Věk, /,
            })
            .waitFor();
          await extra.locator("summary").click();
          if (process.env["CODEX_UI_SCREENSHOTS"] === "1")
            await dm.page.screenshot({
              path: resolve(output, "compact-profile-" + suffix + ".png"),
            });
          await dm.page.goto("/characters/" + key + "-rich");
          await dm.page.locator(".record-portrait img").waitFor();
          const art = await dm.page.locator(".record-portrait img").boundingBox();
          assert.ok(art && Math.abs(art.width / art.height - 0.75) < 0.02);
          await dm.page.goto("/factions/" + key + "-faction");
          await dm.page.locator("#record-title").waitFor();
          const emblem = await dm.page.locator(".record-portrait-placeholder").boundingBox();
          assert.ok(emblem && emblem.height <= 48);
          await dm.page.goto("/characters?q=" + encodeURIComponent(suffix));
          const list = dm.page.locator("codex-collection-browser");
          const roster = list.locator(".collection-quick");
          await roster.waitFor();
          assert.equal(
            (await roster.locator('[aria-pressed="true"]').textContent())?.trim(),
            locale === "en" ? "All characters" : "Všechny postavy",
          );
          assert.equal(await list.locator("a.record-row").count(), 2);
          await roster
            .getByRole("button", { name: locale === "en" ? "NPCs" : "Cizí postavy", exact: true })
            .click();
          assert.equal(await list.locator("a.record-row").count(), 1);
          await dm.page.reload();
          await list.locator("a.record-row").waitFor();
          assert.equal(await list.locator("a.record-row").count(), 1);
          await roster
            .getByRole("button", {
              name: locale === "en" ? "All characters" : "Všechny postavy",
              exact: true,
            })
            .click();
          await list.locator(".record-row-mark img").waitFor();
          const cardArt = await list.locator(".record-row-mark img").boundingBox();
          assert.ok(cardArt && Math.abs(cardArt.width / cardArt.height - 0.75) < 0.02);
          if (process.env["CODEX_UI_SCREENSHOTS"] === "1")
            await dm.page.screenshot({
              path: resolve(output, "compact-collection-default-" + suffix + ".png"),
            });
          const sort = list.getByRole("combobox", {
            name: locale === "en" ? "Sort by" : "Řadit podle",
            exact: true,
          });
          await sort.selectOption("updatedAt");
          await dm.page.waitForFunction(() => location.search.includes("sort=updatedAt"));
          await dm.page.reload();
          await sort.waitFor();
          assert.equal(await sort.inputValue(), "updatedAt");
          if (process.env["CODEX_UI_SCREENSHOTS"] === "1")
            await dm.page.screenshot({
              path: resolve(output, "compact-collection-" + suffix + ".png"),
            });
          // Page zoom reduces the CSS viewport and changes responsive breakpoints.
          // CSS zoom only magnifies elements and can disappear on full navigation.
          for (const width of [720, 320]) {
            await dm.page.setViewportSize({ width, height: 800 });
            await dm.page.goto("/characters?q=" + encodeURIComponent(suffix));
            await list.locator("a.record-row").first().waitFor();
            await assertViewportReflow(dm.page, "collection", width);
            await dm.page.goto("/characters/" + key);
            await dm.page.locator("#record-title").waitFor();
            await assertViewportReflow(dm.page, "profile", width);
          }
        });
      }

void test("campaign save feedback distinguishes dirty, pending, confirmed and failed edits", async (t) => {
  await put(admin, csrf, "feedback-town", { name: "Feedback town" });
  const dm = await open(t, "dm");
  await dm.page.goto("/locations/feedback-town");
  await dm.page.getByRole("button", { name: "Edit", exact: true }).click();
  await dm.page.getByLabel("Name", { exact: true }).fill("Feedback saved");
  await dm.page
    .locator(".record-form-status")
    .getByText("Unsaved changes", { exact: true })
    .waitFor();
  let release!: () => void;
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  t.after(() => release());
  await dm.page.route("**/api/campaign/transactions", async (route) => {
    await gate;
    await route.continue();
  });
  await dm.page.getByRole("button", { name: "Save entry", exact: true }).last().click();
  await dm.page.locator(".record-form-status").getByText("Saving…", { exact: true }).waitFor();
  assert.equal(await dm.page.locator(".record-save-confirmation").count(), 0);
  assert.ok(await dm.page.getByRole("button", { name: "Cancel", exact: true }).isDisabled());
  release();
  await dm.page.getByRole("heading", { name: "Feedback saved", exact: true }).waitFor();
  const saved = dm.page
    .locator(".record-save-confirmation")
    .getByText("Entry saved to campaign.", { exact: true });
  await saved.waitFor();
  // This context prefers reduced motion, which shortens animations to nothing;
  // the confirmation must still stay readable before it goes.
  await dm.page.waitForTimeout(1000);
  assert.equal(await saved.isVisible(), true);
  await dm.page.unroute("**/api/campaign/transactions");
  await dm.page.getByRole("button", { name: "Edit", exact: true }).click();
  await dm.page.getByLabel("Name", { exact: true }).fill("A later draft");
  assert.equal(await dm.page.locator(".record-save-confirmation").count(), 0);
  const current = await record("feedback-town");
  await put(
    admin,
    csrf,
    "feedback-town",
    { ...current.value, name: "Remote change" },
    current.revision,
  );
  await dm.page.getByRole("button", { name: "Save entry", exact: true }).last().click();
  await dm.page
    .locator(".record-form-status")
    .getByText("Changes not saved. Your draft is kept.", { exact: true })
    .waitFor();
  assert.equal(await dm.page.getByLabel("Name", { exact: true }).inputValue(), "A later draft");
  dm.page.once("dialog", (dialog) => dialog.accept());
  await dm.page.getByRole("button", { name: "Cancel", exact: true }).click();
  assert.equal(await dm.page.locator(".application-alert").count(), 0);
  await dm.page.getByRole("heading", { name: "Remote change", exact: true }).waitFor();
});

void test("empty profile fields keep keyboard focus when saved or cancelled", async (t) => {
  await put(
    admin,
    csrf,
    "focus-character",
    { name: "Focus character", description: "Short overview." },
    0,
    "characters",
  );
  const dm = await open(t, "dm", true);
  await dm.page.goto("/characters/focus-character");
  await dm.page.locator(".character-empty-details > summary").click();
  await dm.page.getByRole("button", { name: /^Edit Age, / }).click();
  const age = dm.page.getByRole("textbox", { name: "Age", exact: true });
  await age.fill("30");
  await age.press("Escape");
  assert.equal(
    await dm.page.evaluate(() => document.activeElement?.getAttribute("data-edit-field")),
    "age",
  );
  assert.equal((await record("focus-character", "characters")).value.age, undefined);
  await dm.page.getByRole("button", { name: /^Edit Age, / }).click();
  await age.fill("31");
  await age.press("Enter");
  await dm.page
    .getByRole("button", { name: /^Edit Age, / })
    .filter({ hasText: "31" })
    .waitFor();
  await dm.page.waitForFunction(
    () => document.activeElement?.getAttribute("data-edit-field") === "age",
  );
  assert.equal(
    await dm.page.locator('.character-empty-details [data-edit-field="age"]').count(),
    0,
  );
});

void test("a rejected inline field save keeps the draft and shows why", async (t) => {
  await put(admin, csrf, "inline-conflict-town", { name: "Inline conflict town" });
  const dm = await open(t, "dm");
  await dm.page.goto("/locations/inline-conflict-town");
  await dm.page.getByRole("button", { name: /^Edit Name, / }).click();
  const draft = dm.page.getByRole("textbox", { name: "Name", exact: true });
  await draft.fill("Inline draft name");
  const current = await record("inline-conflict-town");
  await put(
    admin,
    csrf,
    "inline-conflict-town",
    { ...current.value, name: "Inline remote name" },
    current.revision,
  );
  await draft.press("Enter");
  await dm.page
    .locator(".inline-edit-error")
    .getByText(
      "This field changed elsewhere. Your draft is kept. Review the current value before retrying.",
      { exact: true },
    )
    .waitFor();
  assert.equal(await draft.inputValue(), "Inline draft name");
  assert.equal((await record("inline-conflict-town")).value.name, "Inline remote name");
});

void test("the full form takes no input while it saves and keeps the draft after a failure", async (t) => {
  await put(admin, csrf, "locked-town", { name: "Locked town", region: "North" });
  const dm = await open(t, "dm");
  await dm.page.goto("/locations/locked-town");
  await dm.page.getByRole("button", { name: "Edit", exact: true }).click();
  const name = dm.page.getByLabel("Name", { exact: true });
  const region = dm.page.getByLabel("Region", { exact: true });
  await name.fill("Locked draft");
  let release!: () => void;
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  t.after(() => release());
  await dm.page.route("**/api/campaign/transactions", async (route) => {
    await gate;
    await route.fulfill({
      status: 503,
      contentType: "application/json",
      body: JSON.stringify({
        error: { kind: "CAMPAIGN_UNAVAILABLE", message: "campaign data is unavailable" },
      }),
    });
  });
  await dm.page.getByRole("button", { name: "Save entry", exact: true }).last().click();
  await dm.page.locator(".record-form-status").getByText("Saving…", { exact: true }).waitFor();
  // Anything typed now would be dropped when the editor closes after the save.
  assert.equal(await name.isEditable(), false);
  assert.equal(await region.isEditable(), false);
  release();
  await dm.page
    .locator(".record-form-status")
    .getByText("Changes not saved. Your draft is kept.", { exact: true })
    .waitFor();
  assert.equal(await name.isEditable(), true);
  assert.equal(await name.inputValue(), "Locked draft");
  await region.fill("South");
  assert.equal(await region.inputValue(), "South");
  assert.equal((await record("locked-town")).value.name, "Locked town");
});

void test("a rejected inline draft stays open and editable while another field saves", async (t) => {
  await put(admin, csrf, "kept-draft-town", { name: "Kept draft town", region: "North" });
  const dm = await open(t, "dm");
  await dm.page.goto("/locations/kept-draft-town");
  await dm.page.getByRole("button", { name: /^Edit Name, / }).click();
  const name = dm.page.getByRole("textbox", { name: "Name", exact: true });
  await name.fill("Rejected name draft");
  const current = await record("kept-draft-town");
  await put(
    admin,
    csrf,
    "kept-draft-town",
    { ...current.value, name: "Remote name" },
    current.revision,
  );
  await name.press("Enter");
  const rejected = dm.page
    .locator(".inline-edit-error")
    .getByText(
      "This field changed elsewhere. Your draft is kept. Review the current value before retrying.",
      { exact: true },
    );
  await rejected.waitFor();
  let release!: () => void;
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  t.after(() => release());
  await dm.page.route("**/api/campaign/transactions", async (route) => {
    await gate;
    await route.continue();
  });
  await dm.page.getByRole("button", { name: /^Edit Region, / }).click();
  const region = dm.page.getByRole("textbox", { name: "Region", exact: true });
  await region.fill("South");
  await region.press("Enter");
  await dm.page.locator(".inline-edit-hint").getByText("Saving…", { exact: true }).waitFor();
  assert.equal(await name.inputValue(), "Rejected name draft");
  // Writes run one at a time, so another field's save leaves this draft usable.
  assert.equal(await name.isEditable(), true);
  release();
  await dm.page
    .getByRole("button", { name: /^Edit Region, / })
    .filter({ hasText: "South" })
    .waitFor();
  await rejected.waitFor();
  assert.equal(await name.inputValue(), "Rejected name draft");
  assert.equal(await name.isEditable(), true);
  assert.equal((await record("kept-draft-town")).value.region, "South");
});

void test("the discard prompt follows the interface language", async (t) => {
  await put(admin, csrf, "discard-town", { name: "Discard town" });
  const dm = await open(t, "dm", false, false, async (page) => {
    await page.addInitScript(() => localStorage.setItem("codex_lang", "cs"));
  });
  await dm.page.goto("/locations/discard-town");
  await dm.page.getByRole("button", { name: "Upravit", exact: true }).click();
  await dm.page.locator('form.record-editor input[name="name"]').fill("Neuložený název");
  const prompt = new Promise<string>((resolve) =>
    dm.page.once("dialog", (dialog) => {
      resolve(dialog.message());
      void dialog.dismiss();
    }),
  );
  await dm.page.getByRole("button", { name: "Zrušit", exact: true }).click();
  assert.equal(await prompt, "Zahodit neuložené změny tohoto záznamu?");
  assert.equal(
    await dm.page.locator('form.record-editor input[name="name"]').inputValue(),
    "Neuložený název",
  );
});

void test("one unreadable local draft does not hide the others", async (t) => {
  await put(admin, csrf, "draft-town", { name: "Draft town", description: "Saved text" });
  const current = await record("draft-town");
  const dm = await open(t, "dm");
  await dm.page.evaluate(
    async ({ target, revision }) => {
      const db = await new Promise<IDBDatabase>((resolve, reject) => {
        const request = indexedDB.open("codex-markdown-drafts", 1);
        request.onupgradeneeded = () =>
          request.result
            .createObjectStore("drafts", { keyPath: "id" })
            .createIndex("target", "target");
        request.onsuccess = () => resolve(request.result);
        request.onerror = () => reject(request.error);
      });
      await new Promise<void>((resolve, reject) => {
        const transaction = db.transaction("drafts", "readwrite");
        const store = transaction.objectStore("drafts");
        store.put({
          id: "kept-draft",
          target,
          baseRevision: revision,
          baseValue: "Saved text",
          value: "Recovered text",
          savedAt: Date.now(),
        });
        // An entry this version cannot read, for example from a later one.
        store.put({ id: "unreadable-draft", target, value: 42 });
        transaction.oncomplete = () => resolve();
        transaction.onerror = () => reject(transaction.error);
      });
      db.close();
    },
    {
      target: JSON.stringify(["dm", "locations", "draft-town", "description"]),
      revision: current.revision,
    },
  );
  await dm.page.goto("/locations/draft-town");
  await dm.page.getByRole("button", { name: "Edit", exact: true }).click();
  await dm.page.getByText("Local drafts available (1)", { exact: true }).waitFor();
  assert.equal(
    await dm.page.getByText("Local recovery is unavailable", { exact: false }).count(),
    0,
  );
  await dm.page.getByRole("button", { name: "Cancel", exact: true }).click();
  await dm.page.goto("/locations");
  await dm.page.getByText("Local Markdown drafts (1)", { exact: true }).waitFor();
});

/** Picks a list field's value, whether it shows as a select or, from twelve choices, a searchable combobox. */
async function pick(page: Page, label: string, value: string, text: string) {
  const control = page.getByRole("combobox", { name: label, exact: true });
  if ((await control.evaluate((element) => element.tagName)) === "SELECT")
    await control.selectOption(value);
  else {
    await control.fill(text);
    await page.getByRole("option", { name: text, exact: true }).click();
  }
}

void test("a full-form edit rewrites only changed fields and names one that cannot be saved", async (t) => {
  const stored = {
    name: "Untouched character",
    title: "t".repeat(600),
    tags: ["Order, inner circle", "spy", "Spy"],
    visibility: "public",
  };
  await put(admin, csrf, "untouched-character", stored, 0, "characters");
  await put(admin, csrf, "lost-port", { name: "Lost port" });
  const dm = await open(t, "dm");
  await dm.page.goto("/characters/untouched-character/edit");
  await dm.page.locator('form.record-editor input[name="name"]').fill("Renamed character");
  await dm.page.getByRole("button", { name: "Save entry", exact: true }).last().click();
  await dm.page
    .locator(".record-save-confirmation")
    .getByText("Entry saved to campaign.", { exact: true })
    .waitFor();
  const saved = (await record("untouched-character", "characters")).value;
  assert.equal(saved.name, "Renamed character");
  assert.deepEqual([saved.title, saved.tags], [stored.title, stored.tags]);

  await dm.page.goto("/characters/untouched-character/edit");
  await pick(dm.page, "Current location", "lost-port", "Lost port");
  const port = await record("lost-port");
  await jsonResponse(
    await admin.post("/api/campaign/transactions", {
      headers: { "X-Codex-CSRF": csrf },
      data: {
        contractVersion: "campaign-mutation.v1",
        mutations: [
          {
            operation: "delete",
            collection: "locations",
            key: "lost-port",
            expectedRevision: port.revision,
          },
        ],
      },
    }),
  );
  // The open form keeps its own copy; the save checks the live campaign.
  await dm.page.waitForFunction(() => {
    const app = document.querySelector("codex-app") as unknown as {
      campaignState: {
        state: string;
        campaign?: { collections: { name: string; records: { key: string }[] }[] };
      };
    };
    return (
      app.campaignState.state === "ready" &&
      !app.campaignState.campaign?.collections
        .find((collection) => collection.name === "locations")
        ?.records.some((item) => item.key === "lost-port")
    );
  });
  await dm.page.getByRole("button", { name: "Save entry", exact: true }).last().click();
  await dm.page
    .locator("form.record-editor .save-failure")
    .getByText("Current location contains a value that cannot be saved.", { exact: true })
    .waitFor();
  assert.equal((await record("untouched-character", "characters")).value.location, undefined);
});

void test("an inline save changed again before its readback says that it was saved", async (t) => {
  await put(admin, csrf, "overwritten-town", { name: "Overwritten town" });
  const dm = await open(t, "dm");
  await dm.page.goto("/locations/overwritten-town");
  await dm.page.getByRole("button", { name: /^Edit Name, / }).click();
  const held = await holdCoreWrite(dm.page, "/api/campaign/transactions", "headers");
  const name = dm.page.getByRole("textbox", { name: "Name", exact: true });
  await name.fill("Our name");
  await name.press("Enter");
  await held.started();
  // Our write has committed; another author changes the same field before we read it back.
  const ours = await record("overwritten-town");
  assert.equal(ours.value.name, "Our name");
  await put(admin, csrf, "overwritten-town", { ...ours.value, name: "Their name" }, ours.revision);
  await held.release();
  await dm.page
    .locator(".inline-edit-error")
    .getByText(
      "Your change was saved, but this field changed again elsewhere. Review the current value.",
      { exact: true },
    )
    .waitFor();
  assert.equal((await record("overwritten-town")).value.name, "Their name");
});
