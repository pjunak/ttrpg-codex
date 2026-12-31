import { required } from "./fixture-types.mts";
import type { APIRequestContext } from "playwright";
import type { AddressInfo } from "node:net";
import type { ChildProcessByStdio } from "node:child_process";
import type { Readable } from "node:stream";
import assert from "node:assert/strict";
import { before, after, test } from "node:test";
import { mkdir, mkdtemp, rm, readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { resolve, relative, isAbsolute } from "node:path";
import { createServer } from "node:net";
import { execFile, spawn } from "node:child_process";
import { promisify } from "node:util";
import { once } from "node:events";
import { setTimeout as sleep } from "node:timers/promises";
import { createHash } from "node:crypto";
import { request as playwrightRequest } from "playwright";
import {
  consumedRange,
  jsonResponse,
  installReviewedPackage,
  unpack,
  zip,
  enableAllRuleSources,
} from "./installed-graph-fixture.mts";

const paths = [
  process.env.CODEX_ENGINE_ZIP,
  process.env.CODEX_SHEETS_ZIP,
  process.env.CODEX_COMPENDIUM_ZIP,
];
const enabled = paths.every(Boolean);
const root = fileURLToPath(new URL("../../../", import.meta.url));
const output = resolve(root, "frontend/test-results/installed-rules");
let directory: string,
  host: ChildProcessByStdio<null, Readable, Readable>,
  admin: APIRequestContext,
  csrf: string,
  base: string,
  engine: Buffer,
  sheets: Buffer,
  compendium: Buffer,
  hostOutput = "";
before(async () => {
  if (!enabled) return;
  [engine, sheets, compendium] = await Promise.all(
    paths.map((path) => readFile(resolve(required(path)))),
  );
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
        CODEX_DM_PASSWORD: "local-rules-dm",
        CODEX_PLAYER_PASSWORD: "local-rules-player",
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
  admin = await playwrightRequest.newContext({ baseURL: `http://127.0.0.1:${port}` });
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
    await jsonResponse(await admin.post("/api/login", { data: { password: "local-rules-dm" } }))
  ).csrfToken;
  await installReviewedPackage(admin, csrf, "dnd-engine", engine, []);
  await installReviewedPackage(admin, csrf, "dnd-sheets", sheets, []);
  const state = await jsonResponse(await admin.get("/api/admin/addons/dnd-sheets"));
  base = `/api/addons/dnd-sheets/generations/${state.state.activeGenerationId}/services`;
});
after(async () => {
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

async function call(method: string, params: unknown) {
  const headers = { "X-Codex-CSRF": csrf };
  const connection = await jsonResponse(
    await admin.post(`${base}/connect`, {
      headers,
      data: {
        contractVersion: "addon-service-connect.v1",
        contract: "dnd5e.rules-engine",
        // The range Sheets declares, whichever release is installed.
        range: consumedRange(sheets, "dnd5e.rules-engine"),
        cardinality: "one",
      },
    }),
  );
  assert.equal(connection.providers.length, 1, JSON.stringify(connection));
  const target = connection.providers[0];
  return callProvider(method, params, target);
}

async function callProvider(
  method: string,
  params: unknown,
  target: { addonId: string; contractVersion: string; generation: string; bindingRevision: number },
) {
  return (
    await jsonResponse(
      await admin.post(`${base}/call`, {
        headers: { "X-Codex-CSRF": csrf },
        data: {
          contractVersion: "addon-service-call.v1",
          contract: "dnd5e.rules-engine",
          providerAddonId: target.addonId,
          providerVersion: target.contractVersion,
          providerGeneration: target.generation,
          bindingRevision: target.bindingRevision,
          method,
          params,
          deadlineMs: 30000,
        },
      }),
    )
  ).result;
}
function inputs(classId = "wizard", level = 5) {
  return {
    build: {
      method: "array",
      baseScores: { STR: 15, DEX: 13, CON: 14, INT: 12, WIS: 10, CHA: 8 },
      rolls: [],
      species: "dwarf",
      lineage: "",
      background: "soldier",
      levels: Array.from({ length: level }, (_, i) => ({ id: `level-${i + 1}`, classId })),
      subclasses: {},
      choices: [],
      spells: {
        cantrips: {},
        spellbook: {},
        grantChoices: {},
        castingAbilities: {},
        swaps: [],
        acquisitions: [],
      },
    },
    play: {
      hp: 0,
      temporaryHp: 0,
      inventory: [],
      currency: {},
      resourceUses: {},
      activeFeatures: {},
      preparedSpells: {},
      rolls: [],
      asOf: "2026-09-11T00:00:00Z",
    },
    grants: [],
  };
}
const evaluate = (value = inputs()) =>
  call("evaluate-character", { contractVersion: "rules-character.v3", inputs: value });

void test(
  "installed engine reports missing rules and never invents a validated character",
  { skip: !enabled },
  async () => {
    const context = await call("context", {});
    assert.equal(context.available, false);
    assert.equal(context.status, "missing");
    await assert.rejects(() => evaluate());
  },
);

void test(
  "installed sources evaluate every class with bounded projections and explicit incomplete choices",
  { skip: !enabled },
  async () => {
    await installReviewedPackage(admin, csrf, "dnd-5-5e-srd", compendium, []);
    await enableAllRuleSources(admin, csrf);
    const context = await call("context", {});
    assert.equal(context.available, true, JSON.stringify(context));
    const classes = await call("query-records", {
      contractVersion: "rules-engine-query.v1",
      kind: "class",
      limit: 200,
    });
    assert.ok(classes.records.length >= 12);
    for (const record of classes.records)
      for (const level of [1, 5, 20]) {
        const result = await evaluate(inputs(record.id, level)).catch((error) => {
            throw new Error(`${record.id} at level ${level}`, { cause: error });
          }),
          evaluation = result.evaluation;
        assert.equal(result.identity.providerGeneration, context.identity.providerGeneration);
        assert.ok(evaluation.sheet.derived.maxHp > 0, record.id);
        assert.equal(evaluation.sheet.totalLevel, level);
        assert.ok(
          evaluation.sheet.resources.some(
            (resource: Record<string, unknown>) => resource.kind === "hitdice",
          ),
          record.id,
        );
        assert.equal(evaluation.ready, false, "incomplete build was silently accepted");
        assert.ok(
          evaluation.issues.some((issue: { severity: string }) => issue.severity === "blocker"),
        );
        const snapshot = {
          inputs: evaluation.inputs,
          projection: {
            sheet: evaluation.sheet,
            explanations: evaluation.explanations,
            evidence: evaluation.evidence,
            issues: evaluation.issues,
          },
          rules: result.identity,
        };
        assert.ok(
          Buffer.byteLength(JSON.stringify(snapshot)) < 250000,
          `${record.id} level ${level} snapshot exceeds storage limit`,
        );
      }
    const result = await evaluate();
    assert.equal(result.evaluation.sheet.derived.maxHp, 37);
    assert.deepEqual(result.evaluation.sheet.spellcasting.slots, [4, 3, 2]);
    assert.ok(
      result.evaluation.plan.creationAbilityChoices.some(
        (choice: { id: string }) => choice.id === "bgasi",
      ),
    );
  },
);

void test(
  "a character knows languages and Sacred Weapon affects the chosen weapon only",
  { skip: !enabled },
  async () => {
    const paladin = inputs("paladin", 3);
    const weapon = (id: string, ref: string) => ({
      id,
      name: ref,
      reference: { kind: "weapon", id: ref },
      quantity: 1,
      location: "equipped",
      attuned: false,
      acquisition: "",
      notes: "",
    });
    const key = "feature:oath-of-devotion-sacred-weapon:sacred-weapon#";
    const build = {
      ...paladin.build,
      baseScores: { STR: 15, DEX: 10, CON: 13, INT: 8, WIS: 12, CHA: 14 },
      subclasses: { paladin: "oath-of-devotion" },
      choices: ["elvish", "orc"].map((language, slot) => ({
        id: "origin:languages",
        slot,
        value: language,
      })),
    };
    const sheetWith = async (activeFeatures: Record<string, boolean>) =>
      (
        await call("evaluate-character", {
          contractVersion: "rules-character.v3",
          inputs: {
            ...paladin,
            build,
            play: {
              ...paladin.play,
              activeFeatures,
              inventory: [weapon("blade", "shortsword"), weapon("stick", "club")],
            },
          },
        })
      ).evaluation.sheet;
    const plain = await sheetWith({});
    assert.deepEqual(plain.languages, ["common", "elvish", "orc"]);
    const offered = plain.activations.filter((row: { key: string }) => row.key.startsWith(key));
    assert.deepEqual(
      offered.map((row: { key: string; name: string }) => [row.key, row.name]),
      [
        [key + "blade", "Sacred Weapon: shortsword"],
        [key + "stick", "Sacred Weapon: club"],
      ],
    );
    const bonus = (sheet: typeof plain, itemId: string) =>
      sheet.weapons.find((row: { itemId: string }) => row.itemId === itemId).attackBonus;
    const blessed = await sheetWith({ [key + "blade"]: true });
    assert.equal(bonus(blessed, "blade") - bonus(plain, "blade"), 2);
    assert.equal(bonus(blessed, "stick"), bonus(plain, "stick"));
  },
);

void test(
  "named magic items count with what the open rules can express",
  { skip: !enabled },
  async () => {
    const fighter = inputs("fighter", 1);
    const item = (id: string, attuned: boolean, baseItemId?: string) => ({
      id,
      name: id,
      reference: { kind: "magic-item", id },
      quantity: 1,
      location: "equipped",
      attuned,
      acquisition: "",
      notes: "",
      ...(baseItemId ? { baseItemId } : {}),
    });
    const { evaluation } = await call("evaluate-character", {
      contractVersion: "rules-character.v3",
      inputs: {
        ...fighter,
        play: {
          ...fighter.play,
          inventory: [
            item("berserker-axe", true, "battleaxe"),
            item("dwarven-plate", false, "plate-armor"),
            item("gauntlets-of-ogre-power", true),
          ],
        },
      },
    });
    const about = (severity: string) =>
      evaluation.issues
        .filter((issue: { severity: string }) => issue.severity === severity)
        .map((issue: { id: string }) => issue.id)
        .filter((id: string) => id.startsWith("item-"));
    assert.deepEqual(about("blocker"), []);
    assert.deepEqual(about("info").sort(), [
      "item-mechanics:berserker-axe",
      "item-mechanics:dwarven-plate",
    ]);
    const { sheet } = evaluation;
    assert.equal(sheet.abilities.STR.score, 19);
    assert.equal(sheet.derived.armorClass, 20);
    const axe = sheet.weapons.find((row: { itemId: string }) => row.itemId === "berserker-axe");
    assert.equal(axe.attackBonus, 4 + 2 + 1);
  },
);

void test(
  "a missing rules record reaches the companion as a missing resource",
  { skip: !enabled },
  async () => {
    const headers = { "X-Codex-CSRF": csrf };
    const contract = "dnd5e.rules-engine";
    const connection = await jsonResponse(
      await admin.post("/api/services/connect", {
        headers,
        data: { contractVersion: "client-service-connect.v1", contract, range: "^6.1.0" },
      }),
    );
    const provider = required(connection.providers[0]);
    const response = await admin.post("/api/services/call", {
      headers,
      data: {
        contractVersion: "client-service-call.v1",
        contract,
        providerAddonId: provider.addonId,
        providerVersion: provider.contractVersion,
        providerGeneration: provider.generation,
        method: "get-record",
        params: { contractVersion: "rules-engine-get.v1", kind: "spell", id: "no-such-spell" },
        deadlineMs: 3000,
      },
    });
    assert.equal(response.status(), 404, await response.text());
    assert.equal((await response.json()).error.kind, "NOT_FOUND");
  },
);

void test(
  "installed engine refreshes changed content and recovers after provider loss",
  { skip: !enabled },
  async () => {
    const before = await evaluate();
    await installReviewedPackage(admin, csrf, "dnd-5-5e-srd", changedCompendium(compendium), []);
    const changed = await evaluate();
    assert.notEqual(changed.identity.providerGeneration, before.identity.providerGeneration);
    assert.notEqual(changed.identity.contentRevision, before.identity.contentRevision);
    assert.equal(changed.evaluation.sheet.derived.maxHp, 49);
    for (const id of ["dnd-sheets", "dnd-engine", "dnd-5-5e-srd"]) {
      const state = await jsonResponse(await admin.get(`/api/admin/addons/${id}`));
      await jsonResponse(
        await admin.post(`/api/admin/addons/${id}/disable`, {
          headers: { "X-Codex-CSRF": csrf },
          data: { expectedStateRevision: state.state.revision },
        }),
      );
    }
    await installReviewedPackage(admin, csrf, "dnd-engine", engine, []);
    await installReviewedPackage(admin, csrf, "dnd-sheets", sheets, []);
    assert.equal((await call("context", {})).available, false);
    await assert.rejects(() => evaluate());
    await installReviewedPackage(admin, csrf, "dnd-5-5e-srd", compendium, []);
    assert.deepEqual(await evaluate(), before);
  },
);

function changedCompendium(archive: Buffer) {
  const files = unpack(archive);
  const manifest = JSON.parse(files["addon.json"].toString());
  manifest.version = "3.0.1";
  manifest.content[0].revision = "installed-rules-fixture-2";
  files["addon.json"] = JSON.stringify(manifest);
  const recordPath = "data/srd/classes/wizard.json",
    record = JSON.parse(files[recordPath].toString());
  assert.equal(record.hitDie, "d6");
  record.hitDie = "d10";
  files[recordPath] = JSON.stringify(record);
  delete files["checksums.json"];
  files["checksums.json"] = JSON.stringify({
    algorithm: "sha256",
    files: Object.fromEntries(
      Object.entries(files).map(([name, body]) => [
        name,
        createHash("sha256").update(body).digest("hex"),
      ]),
    ),
  });
  return zip(files);
}
