import { describe, expect, it, vi } from "vitest";
import { BrowserContributionOutlet } from "../src/addons/contribution-outlet.js";
import { BrowserContributionRegistry } from "../src/addons/browser-sdk.js";
import type {
  BrowserContributionDescriptor,
  BrowserGenerationDescriptor,
} from "../src/addons/generation-manager.js";
import { GenerationScope } from "../src/addons/generation-scope.js";
import type { BrowserContributionEditHandle } from "../src/addons/edit-state.js";

const generationId = "a".repeat(64);

function translateToCzech(registry: BrowserContributionRegistry, id: string, text: string): void {
  vi.spyOn(registry.catalogs, "manifestText").mockImplementation((_addon, key, locale) =>
    locale === "cs" && key === `manifest.contribution.${id}.label` ? text : undefined,
  );
}

describe("BrowserContributionOutlet", () => {
  it("mounts ordered role-visible elements and preserves stable instances", () => {
    const registry = new BrowserContributionRegistry();
    const first = registry.open(
      descriptor("z-tools", contribution("later.panel", 20)),
      new GenerationScope("z-tools@generation"),
    );
    const second = registry.open(
      descriptor("a-tools", contribution("first.panel", 10)),
      new GenerationScope("a-tools@generation"),
    );
    const document = new FakeDocument();
    const root = new FakeElement("div");
    const counts: number[] = [];
    const outlet = new BrowserContributionOutlet({
      document: document as unknown as Document,
      root: root as unknown as HTMLElement,
      registry,
      surface: "slot",
      role: "dm",
      onCountChange: (count) => counts.push(count),
    });

    first.context.ui.bind("later.panel", { kind: "element", tag: "z-tools-panel" });
    second.context.ui.bind("first.panel", { kind: "element", tag: "a-tools-panel" });

    expect(root.hidden).toBe(false);
    expect(root.children.map((child) => child.dataset["addonId"])).toEqual(["a-tools", "z-tools"]);
    const firstWrapper = root.children[0] as FakeElement;
    const element = firstWrapper.children[1] as FakeElement & {
      codexContribution: {
        addon: { id: string };
        signal: AbortSignal;
        edits: BrowserContributionEditHandle;
      };
    };
    expect(element.tagName).toBe("a-tools-panel");
    expect(element.codexContribution.addon.id).toBe("a-tools");
    expect(Object.isFrozen(element.codexContribution)).toBe(true);
    const edits = element.codexContribution.edits;
    edits.set({ dirty: true, saving: false });

    outlet.refresh();
    expect(root.children[0]).toBe(firstWrapper);
    expect(element.codexContribution.edits).toBe(edits);
    expect(registry.edits.state().dirty).toBe(true);
    outlet.dispose();
    edits.set({ dirty: true, saving: true });
    expect(registry.edits.state()).toEqual({ dirty: false, saving: false });
    expect(root.hidden).toBe(true);
    expect(root.children).toEqual([]);
    expect(counts.at(-1)).toBe(0);
  });

  it("refreshes a frozen host-owned context on a stable custom element", () => {
    const registry = new BrowserContributionRegistry();
    translateToCzech(registry, "sheet.section", "Deník postavy");
    const session = registry.open(
      descriptor("dnd-sheets", {
        ...contribution("sheet.section", 10),
        surface: "article-section",
        config: { collection: "characters" },
      }),
      new GenerationScope("dnd-sheets@generation"),
    );
    session.context.ui.bind("sheet.section", { kind: "element", tag: "dnd-character-sheet" });
    const root = new FakeElement("div");
    let revision = 3;
    let locale = "en";
    const outlet = new BrowserContributionOutlet({
      document: new FakeDocument() as unknown as Document,
      root: root as unknown as HTMLElement,
      registry,
      surface: "article-section",
      role: "player",
      locale: () => locale,
      hostContext: () => ({
        kind: "campaign-record",
        collection: "characters",
        key: "ryn",
        revision,
        locale,
        value: { name: "Ryn" },
        canEdit: false,
      }),
    });
    const element = (root.children[0] as FakeElement).children[1] as FakeElement & {
      codexContribution: { host: { revision: number; locale: string; value: { name: string } } };
    };

    expect(element.codexContribution.host.revision).toBe(3);
    expect(element.codexContribution.host.locale).toBe("en");
    expect(Object.isFrozen(element.codexContribution.host)).toBe(true);
    expect(Object.isFrozen(element.codexContribution.host.value)).toBe(true);
    revision = 4;
    outlet.refresh();
    expect(element.codexContribution.host.revision).toBe(4);
    locale = "cs";
    outlet.refresh();
    expect(element.codexContribution.host.locale).toBe("cs");
    expect(
      ((root.children[0] as FakeElement).children[0] as FakeElement).children[0]?.textContent,
    ).toBe("Deník postavy");
    expect((root.children[0] as FakeElement).children[1]).toBe(element);
    outlet.dispose();
  });

  it("labels contributions in the interface locale without a host context", () => {
    const registry = new BrowserContributionRegistry();
    translateToCzech(registry, "overview.panel", "Přehled příprav");
    const session = registry.open(
      descriptor("dm-tools", {
        ...contribution("overview.panel", 10),
        config: {},
      }),
      new GenerationScope("dm-tools@generation"),
    );
    session.context.ui.bind("overview.panel", { kind: "element", tag: "dm-tools-overview" });
    const root = new FakeElement("div");
    // The dashboard slot passes no host context, only the interface locale.
    const outlet = new BrowserContributionOutlet({
      document: new FakeDocument() as unknown as Document,
      root: root as unknown as HTMLElement,
      registry,
      surface: "slot",
      role: "dm",
      locale: () => "cs",
    });
    const wrapper = root.children[0] as FakeElement;
    expect(wrapper.attributes.get("aria-label")).toBe("Přehled příprav");
    expect((wrapper.children[0] as FakeElement).children[0]?.textContent).toBe("Přehled příprav");
    outlet.dispose();
  });

  it("keeps DM-only contributions out of a player outlet", () => {
    const registry = new BrowserContributionRegistry();
    const session = registry.open(
      descriptor("dm-tools", contribution("private.panel", 10, ["dm"])),
      new GenerationScope("dm-tools@generation"),
    );
    session.context.ui.bind("private.panel", { kind: "element", tag: "dm-tools-private" });
    const root = new FakeElement("div");

    new BrowserContributionOutlet({
      document: new FakeDocument() as unknown as Document,
      root: root as unknown as HTMLElement,
      registry,
      surface: "slot",
      role: "player",
    });

    expect(root.hidden).toBe(true);
    expect(root.children).toEqual([]);
  });

  it("mounts only contributions selected by a feature-owned outlet", () => {
    const registry = new BrowserContributionRegistry();
    const first = registry.open(
      descriptor("first-tools", contribution("first.panel", 10)),
      new GenerationScope("first-tools@generation"),
    );
    const second = registry.open(
      descriptor("second-tools", contribution("second.panel", 20)),
      new GenerationScope("second-tools@generation"),
    );
    first.context.ui.bind("first.panel", { kind: "element", tag: "first-tools-panel" });
    second.context.ui.bind("second.panel", { kind: "element", tag: "second-tools-panel" });
    let selected = "first-tools";
    const root = new FakeElement("div");
    const outlet = new BrowserContributionOutlet({
      document: new FakeDocument() as unknown as Document,
      root: root as unknown as HTMLElement,
      registry,
      surface: "slot",
      role: "dm",
      include: (active) => active.addonId === selected,
    });

    expect(root.children.map((child) => child.dataset["addonId"])).toEqual(["first-tools"]);
    selected = "second-tools";
    outlet.refresh();
    expect(root.children.map((child) => child.dataset["addonId"])).toEqual(["second-tools"]);
  });
});

class FakeDocument {
  createElement(tag: string): HTMLElement {
    return new FakeElement(tag) as unknown as HTMLElement;
  }
}

class FakeElement {
  parentNode: FakeElement | null = null;
  insertBefore(node: FakeElement, before: FakeElement | null): void {
    node.remove();
    const index = before === null ? this.children.length : this.children.indexOf(before);
    this.children.splice(index, 0, node);
    node.parentNode = this;
  }
  remove(): void {
    if (this.parentNode)
      this.parentNode.children = this.parentNode.children.filter((node) => node !== this);
    this.parentNode = null;
  }
  readonly dataset: Record<string, string> = {};
  readonly attributes = new Map<string, string>();
  children: FakeElement[] = [];
  className = "";
  hidden = false;
  textContent: string | null = null;

  constructor(readonly tagName: string) {}

  append(...nodes: FakeElement[]): void {
    this.children.push(...nodes);
  }

  replaceChildren(...nodes: FakeElement[]): void {
    this.children = [...nodes];
  }

  setAttribute(name: string, value: string): void {
    this.attributes.set(name, value);
  }
}

function descriptor(
  addonId: string,
  entry: BrowserContributionDescriptor,
): BrowserGenerationDescriptor {
  return {
    addonId,
    addonVersion: "1.0.0",
    generationId,
    entryUrl: `/api/addons/${addonId}/generations/${generationId}/assets/web/index.js`,
    styleUrls: [],
    dependencies: [],
    capabilities: ["ui.contributions"],
    permissions: [],
    contributions: [entry],
  };
}

function contribution(
  id: string,
  order: number,
  roles: BrowserContributionDescriptor["roles"] = [],
): BrowserContributionDescriptor {
  return {
    id,
    surface: "slot",
    label: id,
    roles,
    order,
    requires: ["ui.contributions"],
    config: {},
  };
}

it("keeps recovery visible through a graph gap and clears it when the record or outlet changes", async () => {
  const registry = new BrowserContributionRegistry(),
    root = new FakeElement("div");
  let key: string | undefined = "characters:ryn";
  const outlet = new BrowserContributionOutlet({
    document: new FakeDocument() as unknown as Document,
    root: root as unknown as HTMLElement,
    registry,
    surface: "slot",
    role: "dm",
    compact: true,
    handoffKey: () => key,
    locale: () => "cs",
  });
  const mount = () => {
    const scope = new GenerationScope("test"),
      sdk = registry.open(descriptor("sheets", contribution("sheet", 0)), scope);
    sdk.context.ui.bind("sheet", { kind: "element", tag: "test-sheet" });
    const element = root.children[0]!.children[0] as FakeElement & {
      codexContribution: { edits: BrowserContributionEditHandle };
    };
    return { scope, edits: element.codexContribution.edits };
  };
  const first = mount();
  first.edits.set({ dirty: true, saving: true });
  first.edits.handoff!.checkpoint({ revision: 2, draft: "Ryn" });
  await first.scope.dispose("reload");
  expect(root.children[0]!.textContent).toContain("Neuložené změny");
  expect(registry.edits.state()).toEqual({ dirty: true, saving: false });
  const second = mount();
  second.edits.set({ dirty: false, saving: false });
  outlet.refresh();
  expect(root.children[1]!.textContent).toContain("Neuložené změny");
  expect(second.edits.handoff!.take()).toEqual({ revision: 2, draft: "Ryn" });
  await Promise.resolve();
  expect(root.children).toHaveLength(1);
  expect(registry.edits.state().dirty).toBe(true);
  await second.scope.dispose("updated");
  key = "characters:another";
  outlet.refresh();
  expect(registry.edits.state().dirty).toBe(false);
  const third = mount();
  expect(third.edits.handoff!.take()).toBeUndefined();
  third.edits.set({ dirty: true, saving: false });
  third.edits.handoff!.checkpoint({ draft: "Another" });
  await third.scope.dispose("reload");
  outlet.dispose();
  expect(registry.edits.state()).toEqual({ dirty: false, saving: false });
});
