import { describe, expect, it, vi } from "vitest";
import type {
  ActiveBrowserContribution,
  BrowserContributionRegistry,
} from "../src/addons/browser-sdk.js";
import {
  acceptsWikiReference,
  parseWikiMatches,
  parseWikiPreview,
  requestWikiProvider,
  type WikiRequest,
} from "../src/addons/wiki-links.js";
import { AddonLinksController } from "../src/app/addon-links-controller.js";

const route = active("route", "detail", { path: "library" });
const provider = active("wiki-kind", "links", {
  contractVersion: 1,
  kinds: ["spell"],
  search: true,
});
const request: WikiRequest = {
  contractVersion: "wiki-links.v1",
  operation: "resolve",
  references: [{ label: "Shield", hint: "spell" }],
};
function response() {
  return {
    contractVersion: "wiki-links.v1",
    matches: [
      {
        index: 0,
        target: {
          route: "detail",
          query: [
            ["kind", "spell"],
            ["id", "shield /&?"],
          ],
        },
      },
    ],
  };
}

function active(
  surface: ActiveBrowserContribution["descriptor"]["surface"],
  id: string,
  config: Record<string, unknown>,
): ActiveBrowserContribution {
  return {
    addonId: "reference-fixture",
    generationId: "a".repeat(64),
    signal: new AbortController().signal,
    descriptor: {
      id,
      surface,
      config,
      label: "References",
      roles: ["dm", "player"],
      order: 0,
      requires: [],
    },
    binding:
      surface === "route"
        ? { kind: "element", tag: "fixture-library" }
        : { kind: "model-provider", provide: response },
  };
}
function harness(providers: readonly ActiveBrowserContribution[] = [provider]) {
  let changed = () => {};
  const update = vi.fn();
  const registry = {
    list: (surface: string) => (surface === "route" ? [route] : providers),
    subscribe: (callback: () => void) => {
      changed = callback;
      return () => {
        changed = () => {};
      };
    },
  } as unknown as BrowserContributionRegistry;
  const controller = new AddonLinksController(
    {
      addController: vi.fn(),
      removeController: vi.fn(),
      requestUpdate: update,
      updateComplete: Promise.resolve(true),
    },
    () => ({ registry, role: "player" }),
  );
  controller.hostUpdate();
  return { controller, changed: () => changed(), update };
}
describe("public wiki links", () => {
  it("claims only declared typed hints", () => {
    expect(acceptsWikiReference(provider, { label: "Shield", hint: "spell:shield" })).toBe(true);
    expect(acceptsWikiReference(provider, { label: "Shield", hint: "character" })).toBe(false);
  });
  it("constructs encoded same-generation routes and rejects stale or arbitrary targets", () => {
    expect(parseWikiMatches(response(), provider, [route], request)[0]?.href).toBe(
      "/addons/reference-fixture/library?kind=spell&id=shield+%2F%26%3F",
    );
    for (const routes of [
      [],
      [{ ...route, generationId: "b".repeat(64) }],
      [{ ...route, addonId: "another-addon" }],
    ]) {
      expect(() => parseWikiMatches(response(), provider, routes, request)).toThrow();
    }
    const invalid = response();
    invalid.matches[0]!.target.query = [["id", "\n"]];
    expect(() => parseWikiMatches(invalid, provider, [route], request)).toThrow();
    expect(() =>
      parseWikiMatches({ ...response(), html: "<b>bad</b>" }, provider, [route], request),
    ).toThrow();
    expect(() =>
      parseWikiMatches(
        { ...response(), matches: [...response().matches, ...response().matches] },
        provider,
        [route],
        request,
      ),
    ).toThrow();
  });
  it("bounds search labels and indices", () => {
    const search: WikiRequest = {
      contractVersion: "wiki-links.v1",
      operation: "search",
      query: "shield",
      limit: 20,
    };
    expect(() => parseWikiMatches(response(), provider, [route], search)).toThrow();
    expect(
      parseWikiMatches(
        {
          ...response(),
          matches: response().matches.map((match) => ({ ...match, label: "Shield" })),
        },
        provider,
        [route],
        search,
      ),
    ).toHaveLength(1);
  });
  it("accepts a search hint only in the provider's own kinds", () => {
    const search: WikiRequest = {
      contractVersion: "wiki-links.v1",
      operation: "search",
      query: "shield",
      limit: 20,
    };
    const withHint = (hint: string) => ({
      ...response(),
      matches: response().matches.map((match) => ({ ...match, label: "Shield", hint })),
    });
    expect(parseWikiMatches(withHint("spell:shield"), provider, [route], search)[0]?.hint).toBe(
      "spell:shield",
    );
    for (const hint of ["armor:shield", "spell", "spell:a]b", "spell:a|b"])
      expect(() => parseWikiMatches(withHint(hint), provider, [route], search)).toThrow();
    expect(() => parseWikiMatches(withHint("spell:shield"), provider, [route], request)).toThrow();
  });
  it("ends a callback that ignores its deadline", async () => {
    const stuck = {
      ...provider,
      binding: { kind: "model-provider" as const, provide: () => new Promise(() => {}) },
    };
    expect(
      (await requestWikiProvider(stuck, request, [route], new AbortController().signal, 5)).failed,
    ).toBe(true);
  });
  it("batches rendered references and does not guess between providers", async () => {
    const { controller } = harness([
      provider,
      { ...provider, descriptor: { ...provider.descriptor, id: "second" } },
    ]);
    controller.wiki("Shield", "spell");
    controller.hostUpdated();
    await vi.waitFor(() => expect(controller.wiki("Shield", "spell").status).toBe("missing"));
    controller.hostDisconnected();
  });
  it("invalidates pending results on binding changes and detach", async () => {
    let resolve!: (value: unknown) => void;
    const delayed = {
      ...provider,
      binding: {
        kind: "model-provider" as const,
        provide: () =>
          new Promise((done) => {
            resolve = done;
          }),
      },
    };
    const { controller, changed } = harness([delayed]);
    controller.wiki("Shield", "spell");
    controller.hostUpdated();
    changed();
    resolve(response());
    await new Promise((done) => setTimeout(done, 0));
    expect(controller.wiki("Shield", "spell").status).toBe("loading");
    controller.hostDisconnected();
  });
  it("reads a bounded preview card and rejects anything else", () => {
    const card = {
      title: "Shield",
      kind: "Spell",
      badges: [{ label: "Ritual", tone: "accent" }, { label: "Plain" }],
      tiles: [{ label: "Range", value: "Self", note: "reaction" }],
      steps: [{ label: "1", value: "Rage" }],
      body: "**Hit.** 1d8\n\n- one",
      more: true,
      footnote: "Cost: 50 GP",
    };
    expect(parseWikiPreview({ contractVersion: "wiki-links.v1", preview: card })).toEqual({
      ...card,
      badges: [
        { label: "Ritual", tone: "accent" },
        { label: "Plain", tone: "neutral" },
      ],
      scores: [],
      pairs: [],
    });
    expect(parseWikiPreview({ contractVersion: "wiki-links.v1" })).toBeUndefined();
    for (const preview of [
      { kind: "Spell" },
      { title: "Shield", html: "<b>x</b>" },
      { title: "Line\nbreak" },
      { title: "Shield", badges: [{ label: "Rare", tone: "gold" }] },
      { title: "Shield", tiles: [{ label: "Range" }] },
      { title: "Shield", body: "bell\u0007" },
      { title: "Shield", source: "PHB" },
      { title: "Shield", body: "x".repeat(12_001) },
      { title: "Shield", steps: Array.from({ length: 41 }, () => ({ label: "1", value: "x" })) },
    ])
      expect(() => parseWikiPreview({ contractVersion: "wiki-links.v1", preview })).toThrow();
  });
  it("asks only the resolving provider for a preview, once", async () => {
    const requests: unknown[] = [];
    const previewing = {
      ...provider,
      descriptor: {
        ...provider.descriptor,
        config: { ...provider.descriptor.config, preview: true },
      },
      binding: {
        kind: "model-provider" as const,
        provide: (request: unknown) => {
          requests.push(request);
          return (request as WikiRequest).operation === "preview"
            ? { contractVersion: "wiki-links.v1", preview: { title: "Shield" } }
            : response();
        },
      },
    };
    const { controller } = harness([previewing]);
    const reference = { label: "Shield", hint: "spell" };
    expect(controller.preview(reference).status).toBe("none");
    controller.resolve(reference);
    controller.hostUpdated();
    await vi.waitFor(() => expect(controller.resolve(reference).status).toBe("resolved"));
    expect(controller.preview(reference).status).toBe("loading");
    await vi.waitFor(() =>
      expect(controller.preview(reference)).toEqual({
        status: "ready",
        preview: expect.objectContaining({ title: "Shield", body: "", more: false }),
      }),
    );
    controller.preview(reference);
    expect(requests.filter((request) => (request as WikiRequest).operation === "preview")).toEqual([
      { contractVersion: "wiki-links.v1", operation: "preview", reference },
    ]);
    controller.hostDisconnected();
  });
  it("offers no preview from providers that do not declare one", async () => {
    const { controller } = harness();
    controller.resolve({ label: "Shield", hint: "spell" });
    controller.hostUpdated();
    await vi.waitFor(() =>
      expect(controller.resolve({ label: "Shield", hint: "spell" }).status).toBe("resolved"),
    );
    expect(controller.preview({ label: "Shield", hint: "spell" }).status).toBe("none");
    controller.hostDisconnected();
  });
  it("returns a failed state until an explicit retry", async () => {
    const broken = {
      ...provider,
      binding: {
        kind: "model-provider" as const,
        provide: () => {
          throw Error("Unavailable");
        },
      },
    };
    const { controller } = harness([broken]);
    controller.wiki("Shield", "spell");
    controller.hostUpdated();
    await vi.waitFor(() => expect(controller.failed).toBe(true));
    expect(controller.wiki("Shield", "spell").status).toBe("failed");
    controller.retry();
    expect(controller.wiki("Shield", "spell").status).toBe("loading");
    controller.hostDisconnected();
  });
});
