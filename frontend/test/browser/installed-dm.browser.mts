import { exerciseSchemaUpgrade } from "./installed-schema-upgrade-fixture.mts";
import { exercisePackageCleanup } from "./installed-cleanup-fixture.mts";
import { exerciseRecordPanels } from "./installed-record-panels-fixture.mts";
import { required } from "./fixture-types.mts";
import { trackBrowserContext } from "./browser-diagnostics.mts";
import type { APIRequestContext, Browser, Page } from "playwright";
import type { TestContext } from "node:test";
import type { AddressInfo } from "node:net";
import type { ChildProcessByStdio } from "node:child_process";
import type { Readable } from "node:stream";
import type { FixtureCollection, FixtureRecord } from "./fixture-types.mts";
import { exerciseAddonManager } from "./installed-addon-manager-fixture.mts";
import { exerciseConfiguration } from "./installed-configuration-fixture.mts";
import { exerciseDisable } from "./installed-disable-fixture.mts";
import { exerciseUninstall } from "./installed-uninstall-fixture.mts";
import {
  exerciseSettings,
  exerciseSettingsFailure,
  exerciseSettingsCardStability,
} from "./installed-settings-fixture.mts";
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
import { installDmPackage } from "./installed-dm-fixture.mts";
import { unloadBlocked, attemptNavigation } from "./installed-navigation-fixture.mts";
import { openInPlace } from "./app-address.mts";

const root = fileURLToPath(new URL("../../../", import.meta.url));
const output = resolve(root, "frontend/test-results/installed-dm");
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
  const portProbe = createServer();
  portProbe.listen(0, "127.0.0.1");
  await once(portProbe, "listening");
  const port = (portProbe.address() as AddressInfo).port;
  await new Promise((resolve) => portProbe.close(resolve));
  origin = `http://127.0.0.1:${port}`;
  // This suite explicitly exercises manually retained packages and reviewed cleanup.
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
        CODEX_ADDON_AUTO_CLEANUP: "false",
        CODEX_DM_PASSWORD: "local-graph-fixture-dm",
        CODEX_PLAYER_PASSWORD: "local-graph-fixture-player",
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
      /* Host startup. */
    }
    if (host.exitCode !== null) break;
    await sleep(100);
  }
  assert.ok(ready, hostOutput);
  csrf = (
    await jsonResponse(
      await admin.post("/api/login", { data: { password: "local-graph-fixture-dm" } }),
    )
  ).csrfToken;
  await jsonResponse(
    await admin.post("/api/campaign/transactions", {
      headers: { "X-Codex-CSRF": csrf },
      data: {
        contractVersion: "campaign-mutation.v1",
        mutations: [
          {
            operation: "put",
            collection: "events",
            key: "arrival",
            expectedRevision: 0,
            value: {
              id: "arrival",
              name: "Arrival",
              short: "At the northern gate.",
              sitting: 1,
              order: 1,
              visibility: "public",
            },
          },
          {
            operation: "put",
            collection: "events",
            key: "dinner",
            expectedRevision: 0,
            value: { id: "dinner", name: "Dinner", sitting: 1, order: 2, visibility: "public" },
          },
          {
            operation: "put",
            collection: "events",
            key: "secret-event",
            expectedRevision: 0,
            value: {
              id: "secret-event",
              name: "Hidden meeting",
              sitting: 1,
              order: 3,
              visibility: "dm",
            },
          },
        ],
      },
    }),
  );
  await jsonResponse(
    await admin.post("/api/media/world-map/main", {
      headers: {
        "X-Codex-CSRF": csrf,
        "Content-Type": "image/svg+xml",
        "X-Codex-Filename": "fixture-map.svg",
      },
      data: Buffer.from(
        '<svg xmlns="http://www.w3.org/2000/svg" width="800" height="600"><rect width="800" height="600" fill="#252018"/></svg>',
      ),
    }),
  );
  browser = await chromium.launch({ headless: true });
});

async function disable(id: string) {
  const snapshot = await jsonResponse(await admin.get(`/api/admin/addons/${id}`));
  return jsonResponse(
    await admin.post(`/api/admin/addons/${id}/disable`, {
      headers: { "X-Codex-CSRF": csrf },
      data: { expectedStateRevision: snapshot.state.revision },
    }),
  );
}
async function open(t: TestContext, role = "dm", mobile = false) {
  const context = await browser.newContext({
    baseURL: origin,
    viewport: mobile ? { width: 390, height: 844 } : { width: 1440, height: 1000 },
    isMobile: mobile,
    hasTouch: mobile,
    reducedMotion: "reduce",
  });
  await trackBrowserContext(t, context);
  if (role)
    await jsonResponse(
      await context.request.post("/api/login", {
        data: { password: `local-graph-fixture-${role}` },
      }),
    );
  await context.addInitScript(() => {
    if (window === window.top && !localStorage.getItem("codex_lang")!)
      localStorage.setItem("codex_lang", "en");
  });
  const page = await context.newPage();
  await page.goto("/dm");
  await page.locator("#dm-page-title").waitFor();
  return page;
}
/** The player preview opens from Settings → Server access. */
async function playerPreviewButton(page: Page) {
  await page.evaluate(() => {
    window.dispatchEvent(
      new CustomEvent("codex-navigate", { cancelable: true, detail: { href: "/settings/access" } }),
    );
  });
  const button = page
    .locator("codex-credential-settings")
    .getByRole("button", { name: "View as player", exact: true });
  await button.waitFor();
  return button;
}
function slotRoot(page: Page) {
  return page.locator("[data-dm-dashboard-slot]");
}

void test(`installed rule details preserve drafts, keyboard focus and generation lifetime`, async (t) => {
  const id = "rule-details";
  await installDmPackage(admin, csrf, { id, edits: true, ruleDetails: true });
  t.after(() => disable(id));
  const page = await open(t, "dm"),
    surface = slotRoot(page);
  await surface.getByLabel("Fixture notes").fill("Draft survives rule inspection");
  const trigger = surface.getByRole("button", { name: "Inspect saved rule", exact: true });
  await trigger.focus();
  await trigger.press("Enter");
  const dialog = page.getByRole("dialog", { name: "Synthetic total", exact: true });
  await dialog.waitFor();
  assert.match(await dialog.innerText(), /10 \+ 2/);
  assert.match(await dialog.innerText(), /Saved explanations remain visible/);
  await page.keyboard.press("Escape");
  await dialog.waitFor({ state: "hidden" });
  for (
    let attempt = 0;
    attempt < 50 && !(await trigger.evaluate((element) => element === document.activeElement));
    attempt++
  )
    await sleep(20);
  assert.equal(
    await trigger.evaluate((element) => element === document.activeElement),
    true,
    JSON.stringify(
      await trigger.evaluate(() => ({
        active: document.activeElement?.outerHTML,
        focused: document.hasFocus(),
      })),
    ),
  );
  assert.equal(
    await surface.getByLabel("Fixture notes").inputValue(),
    "Draft survives rule inspection",
  );
  assert.equal(await unloadBlocked(page), true);
  await trigger.press("Space");
  await dialog.waitFor();
  await disable(id);
  await dialog.waitFor({ state: "detached" });
});

void test("DM panel preserves the fallback cards and its tool links on desktop and phone", async (t) => {
  const id = "dm-fallback";
  await installDmPackage(admin, csrf, { id, slot: false });
  t.after(() => disable(id));
  for (const mobile of [false, true]) {
    const page = await open(t, "dm", mobile);
    await page.locator(`[data-addon-health="${id}"]`).waitFor();
    if (mobile) await page.locator("[data-menu-toggle]").click();
    // The pinned sidebar footer keeps the DM link on screen without scrolling the navigation.
    assert.equal(
      await page.locator('.sidebar-footer a[href="/dm"]').evaluate((link) => {
        const box = link.getBoundingClientRect();
        const bar = document.querySelector(".mobile-navigation")!;
        const limit =
          getComputedStyle(bar).display === "none" ? innerHeight : bar.getBoundingClientRect().top;
        return box.top >= 0 && box.bottom <= limit;
      }),
      true,
    );
    if (mobile) await page.keyboard.press("Escape");
    assert.equal(
      await page.locator('[data-dm-collection="history"]').count(),
      0,
      "pages without hidden entries are left out",
    );
    assert.match(
      await page.locator('[data-dm-collection="events"] summary').textContent().then(required),
      /Events\s*1/u,
    );
    const tool = page.locator(".dm-panel").getByRole("link", { name: /Fixture planner/ });
    await tool.waitFor();
    const style = await page.locator("#dm-page-title").evaluate((element) => ({
      color: getComputedStyle(element).color,
      font: getComputedStyle(element).fontFamily,
    }));
    assert.equal(style.color, "rgb(200, 160, 64)");
    assert.match(style.font, /Cinzel/u);
    assert.equal(
      await page.locator(".dm-actions > a").evaluate((element) => getComputedStyle(element).color),
      "rgb(200, 160, 64)",
    );
    assert.equal(
      await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
      true,
    );
    await page.screenshot({
      path: resolve(output, mobile ? "fallback-phone.png" : "fallback-desktop.png"),
      fullPage: true,
    });
    await tool.click();
    await page.getByRole("heading", { name: "Fixture planner page" }).waitFor();
    await page.goto("/dm");
    await page.locator('[data-dm-collection="events"] summary').click();
    await page.locator('[data-dm-collection="events"] li a').click();
    await page.waitForURL("**/events/secret-event");
  }
  const dm = await open(t);
  const campaign = await jsonResponse(await admin.get("/api/campaign"));
  const hidden = campaign.collections
    .find((collection: FixtureCollection) => collection.name === "events")!
    .records.find((record: FixtureRecord) => record.key === "secret-event");
  await jsonResponse(
    await admin.post("/api/campaign/transactions", {
      headers: { "X-Codex-CSRF": csrf },
      data: {
        contractVersion: "campaign-mutation.v1",
        mutations: [
          {
            operation: "put",
            collection: "events",
            key: hidden.key,
            expectedRevision: hidden.revision,
            value: { ...hidden.value, visibility: "public" },
          },
        ],
      },
    }),
  );
  await dm.locator('[data-dm-collection="events"]').waitFor({ state: "detached" });
  await dm.evaluate(() => localStorage.setItem("codex_lang", "cs"));
  await dm.reload();
  await dm.getByRole("heading", { name: "Skryté záznamy" }).waitFor();
  await dm.evaluate(() => localStorage.setItem("codex_lang", "en"));
  await dm.reload();
  for (const role of ["player", ""]) {
    const page = await open(t, role);
    await page.getByText("This page is available only in DM view.").waitFor();
    assert.equal(
      await page
        .locator("[data-dm-dashboard-slot], codex-hidden-entries, [data-addon-health]")
        .count(),
      0,
    );
  }
});

void test(`installed DM dashboard mounts only in the DM route and cleans up on replacement and disable`, async (t) => {
  const id = "dm-dashboard";
  await installDmPackage(admin, csrf, { id });
  t.after(() => disable(id));
  const page = await open(t, "dm"),
    slot = slotRoot(page);
  await slot.getByRole("heading", { name: "Fixture DM workspace 1.0.0" }).waitFor();
  assert.deepEqual(
    JSON.parse(await slot.getByLabel("Fixture context").textContent().then(required)),
    { contractVersion: "dm-dashboard-context.v1", locale: "en" },
  );
  assert.equal(
    await page
      .locator("codex-dm-dashboard")
      .evaluate((element: HTMLElement & { degraded: boolean }) => element.degraded),
    false,
    JSON.stringify(
      await page
        .locator("codex-app")
        .evaluate((element: HTMLElement & { addonState: unknown }) => element.addonState),
    ),
  );
  // A mounted dashboard links its own tools; the host sections stay below it.
  await page.locator("#dm-tools-title").waitFor({ state: "detached" });
  await page.getByRole("heading", { name: "Hidden entries", exact: true }).waitFor();
  await page.locator(`[data-addon-health="${id}"]`).waitFor();
  await slot.getByLabel("Fixture notes").fill("Keep these notes");
  const campaign = await jsonResponse(await admin.get("/api/campaign"));
  const event = campaign.collections
    .find((collection: FixtureCollection) => collection.name === "events")!
    .records.find((record: FixtureRecord) => record.key === "arrival");
  await jsonResponse(
    await admin.post("/api/campaign/transactions", {
      headers: { "X-Codex-CSRF": csrf },
      data: {
        contractVersion: "campaign-mutation.v1",
        mutations: [
          {
            operation: "put",
            collection: "events",
            key: event.key,
            expectedRevision: event.revision,
            value: { ...event.value, short: `Changed ${event.revision}` },
          },
        ],
      },
    }),
  );
  await page.waitForFunction(
    (revision) =>
      document
        .querySelector("codex-dm-dashboard")!
        .campaign.collections.find((collection) => collection.name === "events")!
        .records.find((record) => record.key === "arrival")!.revision > revision,
    event.revision,
  );
  assert.equal(await slot.getByLabel("Fixture notes").inputValue(), "Keep these notes");
  const player = await open(t, "player");
  assert.equal(await player.locator("[data-dm-dashboard-slot]").count(), 0);
  await page.goto("/");
  assert.equal(await page.locator(`[data-addon-slot] [data-addon-id="${id}"]`).count(), 0);
  await page.goto(`/addons/${id}/planner?item=first`);
  const route = page.locator("[data-addon-route-outlet]");
  await route.getByRole("heading", { name: "Fixture planner page" }).waitFor();
  await route.getByLabel("Fixture notes").fill("Keep this draft");
  assert.deepEqual(
    JSON.parse(await route.getByLabel("Fixture context").textContent().then(required)),
    { contractVersion: "addon-route-context.v1", locale: "en", query: [["item", "first"]] },
  );
  await openInPlace(page, `/addons/${id}/planner?item=second&item=third`);
  await route.getByLabel("Fixture context").filter({ hasText: "second" }).waitFor();
  assert.deepEqual(
    JSON.parse(await route.getByLabel("Fixture context").textContent().then(required)).query,
    [
      ["item", "second"],
      ["item", "third"],
    ],
  );
  assert.equal(await route.getByLabel("Fixture notes").inputValue(), "Keep this draft");
  await page.goto("/dm");
  await slotRoot(page).getByRole("heading", { name: "Fixture DM workspace 1.0.0" }).waitFor();
  await installDmPackage(admin, csrf, { id, version: "1.0.1" });
  await slotRoot(page).getByRole("heading", { name: "Fixture DM workspace 1.0.1" }).waitFor();
  await disable(id);
  await page.locator(`[data-addon-health="${id}"]`).waitFor({ state: "detached" });
  assert.equal(await page.locator(`[data-dm-dashboard-slot] [data-addon-id="${id}"]`).count(), 0);
});

void test("failed dashboard rendering and activation retain useful DM fallback and retry", async (t) => {
  const id = "dm-failed";
  await installDmPackage(admin, csrf, { id, failure: "mount" });
  t.after(() => disable(id));
  const page = await open(t);
  await page.locator('.dm-panel [role="alert"]').waitFor();
  await page
    .locator(".dm-panel")
    .getByRole("link", { name: /Fixture planner/ })
    .waitFor();
  assert.equal(
    await page
      .locator(".dm-panel")
      .textContent()
      .then(required)
      .then((text) => text.includes("Private fixture")),
    false,
  );
  await page.getByRole("button", { name: "Reload add-on tools" }).click();
  await page.locator('.dm-panel [role="alert"]').waitFor();
  await installDmPackage(admin, csrf, { id, version: "1.0.1", failure: "activation" });
  await page.locator(`[data-addon-health="${id}"] .failed`).waitFor();
  assert.equal(
    await page
      .locator(".dm-panel")
      .getByRole("link", { name: /Fixture planner/ })
      .count(),
    0,
  );
  await page.getByRole("heading", { name: "Hidden entries", exact: true }).waitFor();
  await installDmPackage(admin, csrf, { id: "dm-healthy" });
  t.after(() => disable("dm-healthy"));
  await slotRoot(page).getByRole("heading", { name: "Fixture DM workspace 1.0.0" }).waitFor();
  await page.locator(`[data-addon-health="${id}"] .failed`).waitFor();
  await installDmPackage(admin, csrf, { id, version: "1.0.2" });
  await slotRoot(page).getByRole("heading", { name: "Fixture DM workspace 1.0.2" }).waitFor();
  await page.locator("#dm-tools-title").waitFor({ state: "detached" });
});

void test(`installed edit state protects navigation and expires with its mounted view`, async (t) => {
  const id = "dm-edits";
  await installDmPackage(admin, csrf, { id, slot: false, edits: true });
  t.after(() => disable(id));
  const page = await open(t),
    hash = `/addons/${id}/planner`;
  page.setDefaultTimeout(10_000);
  await page.goto(hash);
  const root = page.locator("[data-addon-route-outlet]");
  const surface = root;
  await surface.getByLabel("Fixture notes").fill("Keep this draft");
  await page.waitForFunction(() => {
    const event = new Event("beforeunload", { cancelable: true });
    window.dispatchEvent(event);
    return event.defaultPrevented;
  });
  await attemptNavigation(page, "/timeline");
  await page.waitForURL(`**${hash}`);
  assert.equal(await surface.getByLabel("Fixture notes").inputValue(), "Keep this draft");
  // Query retention is explicit; this fixture does not opt in.
  await attemptNavigation(page, `${hash}?item=another`);
  await page.waitForURL(`**${hash}`);
  await surface.getByLabel("Fixture notes").fill("");
  await page.waitForFunction(() => {
    const event = new Event("beforeunload", { cancelable: true });
    window.dispatchEvent(event);
    return !event.defaultPrevented;
  });
  await page.evaluate(() => {
    window.dispatchEvent(
      new CustomEvent("codex-navigate", { cancelable: true, detail: { href: "/timeline" } }),
    );
  });
  await page.locator(".tl-shell").waitFor();
  assert.equal(await unloadBlocked(page), false);
  await page.goto(hash);
  await surface.getByLabel("Fixture notes").fill("Retire this generation");
  await page.waitForFunction(() => {
    const event = new Event("beforeunload", { cancelable: true });
    window.dispatchEvent(event);
    return event.defaultPrevented;
  });
  await disable(id);
  await page.locator("[data-addon-route-outlet] input").waitFor({ state: "detached" });
  assert.equal(await unloadBlocked(page), false);
});

void test(`installed subscriptions refresh only their package and stop on abort`, async (t) => {
  const id = "live",
    other = "live-other";
  await installDmPackage(admin, csrf, { id, live: true });
  t.after(() => disable(id));
  await installDmPackage(admin, csrf, { id: other, slot: false, live: true });
  t.after(() => disable(other));
  const page = await open(t),
    slot = slotRoot(page),
    output = slot.getByLabel("Data changes");
  await output.waitFor();
  const write = async (addonId: string, expectedRevision: number) => {
    const generation = (await jsonResponse(await admin.get(`/api/admin/addons/${addonId}`))).state
      .activeGenerationId;
    await jsonResponse(
      await admin.post(`/api/addons/${addonId}/generations/${generation}/data/transactions`, {
        headers: { "X-Codex-CSRF": csrf },
        data: {
          contractVersion: "addon-data-transaction.v1",
          mutations: [
            {
              operation: "put",
              kind: "collection",
              dataId: "notes",
              key: "note",
              expectedRevision,
              value: { text: "Changed elsewhere" },
            },
          ],
        },
      }),
    );
  };
  await write(other, 0);
  await write(id, 0);
  await output.filter({ hasText: "notes" }).waitFor();
  assert.deepEqual(
    JSON.parse(await output.textContent().then(required)).filter(
      (change: { reason: string }) => change.reason === "changed",
    ),
    [{ reason: "changed", kind: "collection", dataId: "notes" }],
  );
  await slot.getByRole("button", { name: "Stop changes", exact: true }).click();
  const before = await output.textContent().then(required);
  await write(id, 1);
  await page.waitForTimeout(250);
  assert.equal(await output.textContent().then(required), before);
});

void test("player preview opens in a separate tab with player data, media and live updates while the DM remains signed in", async (t) => {
  await jsonResponse(
    await admin.post("/api/campaign/transactions", {
      headers: { "X-Codex-CSRF": csrf },
      data: {
        contractVersion: "campaign-mutation.v1",
        mutations: [
          {
            operation: "put",
            collection: "characters",
            key: "preview-visible",
            expectedRevision: 0,
            value: { id: "preview-visible", name: "Preview visible hero", visibility: "public" },
          },
          {
            operation: "put",
            collection: "characters",
            key: "preview-hidden",
            expectedRevision: 0,
            value: { id: "preview-hidden", name: "Preview hidden hero", visibility: "dm" },
          },
        ],
      },
    }),
  );
  const upload = async (key: string) =>
    jsonResponse(
      await admin.post(`/api/media/character-portrait/${key}`, {
        headers: {
          "X-Codex-CSRF": csrf,
          "Content-Type": "image/svg+xml",
          "X-Codex-Filename": "portrait.svg",
        },
        data: Buffer.from(
          '<svg xmlns="http://www.w3.org/2000/svg" width="32" height="32"><rect width="32" height="32" fill="#c8a040"/></svg>',
        ),
      }),
    );
  const portrait = await upload("preview-visible"),
    hiddenPortrait = await upload("preview-hidden");
  await jsonResponse(
    await admin.post("/api/campaign/transactions", {
      headers: { "X-Codex-CSRF": csrf },
      data: {
        contractVersion: "campaign-mutation.v1",
        mutations: [
          {
            operation: "put",
            collection: "characters",
            key: "preview-visible",
            expectedRevision: 1,
            value: {
              id: "preview-visible",
              name: "Preview visible hero",
              portrait: portrait.url,
              visibility: "public",
            },
          },
        ],
      },
    }),
  );
  for (const mobile of [false, true]) {
    const dm = await open(t, "dm", mobile),
      context = dm.context();
    const original = await jsonResponse(await context.request.get("/api/auth"));
    assert.equal(
      await dm.locator(".sidebar-footer").getByRole("button", { name: "View as player" }).count(),
      0,
    );
    const button = await playerPreviewButton(dm);
    const opened = context.waitForEvent("page");
    await button.click();
    const preview = await opened;
    await preview
      .locator(".player-preview-notice")
      .filter({ hasText: "Your DM tab remains signed in." })
      .waitFor();
    assert.equal(await preview.evaluate(() => window.opener === null), true);
    assert.match(preview.url(), /\/#player-preview$/u);
    const token = await preview.evaluate(() => sessionStorage.getItem("codex_player_preview"));
    const headers = { "X-Codex-Player-Preview": required(token) };
    const player = await jsonResponse(await context.request.get("/api/auth", { headers }));
    assert.equal(player.role, "player");
    assert.notEqual(player.csrfToken, original.csrfToken);
    assert.deepEqual(await jsonResponse(await context.request.get("/api/auth")), original);
    assert.equal(await dm.locator("#credentials-title").count(), 1);
    assert.equal(await preview.locator('.sidebar-footer > a[href="/dm"]').count(), 0);
    assert.equal(await preview.locator('.account-panel input[name="password"]').count(), 0);
    await preview.evaluate(() => {
      window.dispatchEvent(
        new CustomEvent("codex-navigate", {
          cancelable: true,
          detail: { href: "/characters/preview-visible" },
        }),
      );
    });
    await preview.getByRole("heading", { name: "Preview visible hero", exact: true }).waitFor();
    const image = preview.locator(`img[src^="${portrait.url}?"]`).first();
    await image.waitFor();
    await preview.waitForFunction(() =>
      [...document.images].some(
        (image) =>
          image.src.includes("playerPreviewToken=") && image.complete && image.naturalWidth > 0,
      ),
    );
    assert.equal((await context.request.get(hiddenPortrait.url)).status(), 200);
    assert.equal(
      (await context.request.get(`${hiddenPortrait.url}?playerPreviewToken=${token}`)).status(),
      404,
    );
    assert.equal((await context.request.get("/api/backup", { headers })).status(), 403);
    assert.equal(
      (await context.request.get("/api/admin/addons/dm-dashboard", { headers })).status(),
      403,
    );
    const campaign = await jsonResponse(await context.request.get("/api/campaign", { headers }));
    assert.equal(
      campaign.collections
        .find((collection: FixtureCollection) => collection.name === "characters")
        .records.some((record: FixtureRecord) => record.key === "preview-hidden"),
      false,
    );
    const hello = await preview.evaluate(async () => {
      const response = await fetch(
        `/api/events?playerPreviewToken=${sessionStorage.getItem("codex_player_preview")}`,
      );
      const reader = response.body!.getReader();
      const { value } = await reader.read();
      await reader.cancel();
      return new TextDecoder().decode(value);
    });
    assert.match(hello, /"audience":"public"/u);
    const current = (await jsonResponse(await admin.get("/api/campaign"))).collections
      .find((collection: FixtureCollection) => collection.name === "characters")
      .records.find((record: FixtureRecord) => record.key === "preview-visible");
    const nextName = mobile ? "Preview visible phone update" : "Preview visible desktop update";
    await jsonResponse(
      await admin.post("/api/campaign/transactions", {
        headers: { "X-Codex-CSRF": csrf },
        data: {
          contractVersion: "campaign-mutation.v1",
          mutations: [
            {
              operation: "put",
              collection: "characters",
              key: current.key,
              expectedRevision: current.revision,
              value: { ...current.value, name: nextName },
            },
          ],
        },
      }),
    );
    await preview.getByRole("heading", { name: nextName, exact: true }).waitFor();
    await preview.goto("/characters/preview-visible");
    await preview.getByRole("heading", { name: nextName, exact: true }).waitFor();
    assert.match(preview.url(), /\/characters\/preview-visible#player-preview$/u);
    await preview.reload();
    await preview.getByRole("heading", { name: nextName, exact: true }).waitFor();
    await preview.screenshot({
      path: resolve(output, mobile ? "player-preview-phone.png" : "player-preview-desktop.png"),
      fullPage: true,
    });
    assert.equal(
      await preview.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
      true,
    );
    const closed = preview.waitForEvent("close");
    await preview
      .locator(".player-preview-notice")
      .getByRole("button", { name: "Close player preview", exact: true })
      .click();
    await closed;
    assert.equal((await context.request.get("/api/auth", { headers })).status(), 401);
    assert.deepEqual(await jsonResponse(await context.request.get("/api/auth")), original);
    const latest = (await jsonResponse(await admin.get("/api/campaign"))).collections
      .find((collection: FixtureCollection) => collection.name === "characters")
      .records.find((record: FixtureRecord) => record.key === "preview-visible");
    await jsonResponse(
      await admin.post("/api/campaign/transactions", {
        headers: { "X-Codex-CSRF": csrf },
        data: {
          contractVersion: "campaign-mutation.v1",
          mutations: [
            {
              operation: "put",
              collection: "characters",
              key: latest.key,
              expectedRevision: latest.revision,
              value: { ...latest.value, name: "Preview visible hero" },
            },
          ],
        },
      }),
    );
  }
});

void test("player preview fails closed after missing storage or DM logout and reports blocked pop-ups", async (t) => {
  const dm = await open(t),
    context = dm.context();
  const blank = await context.newPage();
  await blank.goto("/dm#player-preview");
  await blank
    .locator(".player-preview-notice")
    .filter({ hasText: "unavailable or expired" })
    .waitFor();
  assert.equal(await blank.locator("codex-hidden-entries").count(), 0);
  assert.equal(await blank.locator('.account-panel input[name="password"]').count(), 0);
  await blank.close();
  await dm.evaluate(() => {
    window.savedOpen = window.open;
    window.open = () => null;
  });
  const button = await playerPreviewButton(dm);
  await button.click();
  await dm.getByRole("alert").filter({ hasText: "Allow pop-ups" }).waitFor();
  await dm.evaluate(() => {
    window.open = window.savedOpen;
  });
  const opened = context.waitForEvent("page");
  await button.click();
  const preview = await opened;
  await preview
    .locator(".player-preview-notice")
    .filter({ hasText: "Your DM tab remains signed in." })
    .waitFor();
  await jsonResponse(await context.request.post("/api/logout"));
  await preview.reload();
  await preview
    .locator(".player-preview-notice")
    .filter({ hasText: "unavailable or expired" })
    .waitFor();
  assert.equal(await preview.locator('.sidebar-footer > a[href="/dm"]').count(), 0);
  assert.equal(await preview.locator('.account-panel input[name="password"]').count(), 0);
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

void test(`installed route reference catalogs respect grants and player visibility`, async (t) => {
  const id = "reference",
    secret = "private";
  await jsonResponse(
    await admin.post("/api/campaign/transactions", {
      headers: { "X-Codex-CSRF": csrf },
      data: {
        contractVersion: "campaign-mutation.v1",
        mutations: [
          {
            operation: "put",
            collection: "events",
            key: secret,
            expectedRevision: 0,
            value: { id: secret, name: "Private reference event", visibility: "dm" },
          },
        ],
      },
    }),
  );
  await installDmPackage(admin, csrf, { id, slot: false, references: true });
  t.after(() => disable(id));
  for (const role of ["dm", "player"]) {
    const page = await open(t, role);
    await page.goto(`/addons/${id}/planner`);
    const route = page.locator("[data-addon-route-outlet]");
    const context = route.getByLabel("Fixture context");
    await context.filter({ hasText: '"ready":true' }).waitFor();
    const catalog = JSON.parse(await context.textContent().then(required)).recordReferences;
    assert.ok(catalog.records.some((record: { id: string }) => record.id === "arrival"));
    assert.equal(
      catalog.records.some((record: { id: string }) => record.id === secret),
      role === "dm",
    );
    assert.ok(
      catalog.records.every(
        (record: { collection: string }) =>
          record.collection === "events" &&
          Object.keys(record).sort().join(",") === "collection,href,id,label",
      ),
    );
    await route.getByLabel("Fixture notes").fill("Retain mounted draft");
    if (role === "dm") {
      const campaign = await jsonResponse(await admin.get("/api/campaign"));
      const event = campaign.collections
        .find((collection: FixtureCollection) => collection.name === "events")
        .records.find((record: FixtureRecord) => record.key === secret);
      await jsonResponse(
        await admin.post("/api/campaign/transactions", {
          headers: { "X-Codex-CSRF": csrf },
          data: {
            contractVersion: "campaign-mutation.v1",
            mutations: [
              {
                operation: "put",
                collection: "events",
                key: secret,
                expectedRevision: event.revision,
                value: { ...event.value, name: "Updated private reference" },
              },
            ],
          },
        }),
      );
      await context.filter({ hasText: "Updated private reference" }).waitFor();
      assert.equal(await route.getByLabel("Fixture notes").inputValue(), "Retain mounted draft");
    }
  }
});

for (const mobile of [false, true])
  void test(`add-on manager completes package review, update and rollback on ${mobile ? "phone" : "desktop"}`, async (t) => {
    await exerciseAddonManager({ t, open, admin, csrf, output, mobile });
  });

for (const mobile of [false, true])
  void test(`contributed settings save and protect drafts on ${mobile ? "phone" : "desktop"}`, async (t) => {
    await exerciseSettings({ t, open, admin, csrf, output, mobile });
  });

void test("contributed settings retry preserves other panels", async (t) => {
  await exerciseSettingsFailure({ t, open, admin, csrf, output, mobile: false });
});

void test("contributed settings cards stay stable when another add-on changes panel order", async (t) => {
  await exerciseSettingsCardStability({ t, open, admin, csrf, output, mobile: false });
});

for (const mobile of [false, true])
  void test(`saved-data schema review preserves values and resolves lost responses on ${mobile ? "Czech phone" : "English desktop"}`, async (t) => {
    await exerciseSchemaUpgrade({ t, open, admin, csrf, output, mobile });
  });

for (const mobile of [false, true])
  void test(`disable reviews dependencies and preserves optional add-ons on ${mobile ? "Czech phone" : "English desktop"}`, async (t) => {
    await exerciseDisable({ t, open, admin, csrf, output, mobile });
  });

for (const mobile of [false, true])
  void test(`uninstall reviews dependencies and preserves records through reinstall on ${mobile ? "phone" : "desktop"}`, async (t) => {
    await exerciseUninstall({ t, open, admin, csrf, output, mobile });
  });

for (const mobile of [false, true])
  void test(`sourcebook and provider configuration is reviewed and revision guarded on ${mobile ? "phone" : "desktop"}`, async (t) => {
    await exerciseConfiguration({ t, open, admin, csrf, output, mobile });
  });

void test("installed record panels preserve separate saves and role-visible map context", async (t) => {
  await exerciseRecordPanels({ t, open, admin, csrf });
});

for (const mobile of [false, true])
  void test(`saved package cleanup protects recovery and handles lost responses on ${mobile ? "phone" : "desktop"}`, async (t) => {
    await exercisePackageCleanup({ t, open, admin, csrf, output, mobile });
  });
