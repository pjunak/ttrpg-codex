import { describe, expect, it } from "vitest";
import type {
  CampaignCollectionName,
  CampaignDataset,
  CampaignRecord,
} from "../src/core/campaign-data.js";
import { emptyGraphFilter, graphEdgeGeometry, graphNodeStates } from "../src/app/campaign-graph.js";
import {
  graphNodeKey as key,
  graphPreferenceKeys,
  projectCampaignGraph,
} from "../src/app/campaign-graph-modes.js";

const clues = (...people: string[]) =>
  people.map((id, index) => ({ id: `clue-${index}`, text: "", collection: "characters", key: id }));
const row = (key: string, value: unknown): CampaignRecord => ({ key, value, revision: 1 });
function dataset(
  extra: Partial<Record<CampaignCollectionName, CampaignRecord[]>> = {},
): CampaignDataset {
  const records: Partial<Record<CampaignCollectionName, CampaignRecord[]>> = {
    settings: [],
    characters: [
      row("captain", {
        name: "Captain",
        faction: "watch",
        title: "Commander",
        location: "gate",
        locationRoles: [{ locationId: "gate" }, { locationId: "outpost" }],
      }),
      row("scout", {
        name: "Scout",
        faction: "watch",
        title: "Lookout",
        location: "gate",
      }),
      row("outsider", { name: "Stranger", faction: "guild", location: "gate" }),
      row("party", { name: "Player", faction: "party" }),
      row("neutral", { name: "Traveler", faction: "neutral" }),
    ],
    factions: [
      row("watch", { name: "The Watch", color: "#886633", badge: "icon:fortress" }),
      row("guild", { name: "Guild", color: "#225588" }),
      row("neutral", { name: "Neutral" }),
    ],
    locations: [
      row("gate", { name: "Gate" }),
      row("outpost", { name: "Outpost" }),
      row("unused", { name: "Unused" }),
    ],
    relationships: [
      row("command", { source: "captain", target: "scout", type: "commands" }),
      row("ally", { source: "scout", target: "outsider", type: "ally" }),
      row("excluded", { source: "outsider", target: "party", type: "enemy" }),
      row("hidden-endpoint", { source: "secret", target: "captain", type: "commands" }),
    ],
    mysteries: [
      row("gate", {
        name: "Disappearance",
        clues: clues("captain", "captain", "outsider", "secret"),
        related: ["second"],
        questions: [
          { text: "Where was he?", answer: "An answer is not a preview" },
          { text: "Who opened the gate?", answer: "" },
        ],
      }),
      row("empty", { name: "Unresolved", clues: clues("secret") }),
      row("second", {
        name: "Tracks",
        clues: clues("captain"),
        theories: [{ id: "t", text: "To the mill", state: "accepted" }],
        questions: ["Where do they lead?"],
      }),
    ],
  };
  for (const name of Object.keys(extra) as CampaignCollectionName[])
    records[name] = [...(records[name] ?? []), ...extra[name]!];
  return {
    contractVersion: "campaign-data.v1",
    collections: Object.entries(records).map(([name, records]) => ({
      name: name as CampaignCollectionName,
      shape: name === "factions" ? "keyed" : "list",
      materialized: true,
      revision: 1,
      records,
    })),
  };
}
describe("faction and mystery graph modes", () => {
  it("restores faction hubs, command roots and deduplicated member locations", () => {
    const data = dataset(),
      before = structuredClone(data),
      graph = projectCampaignGraph(data, "factions");
    expect(
      graph.nodes.filter((node) => node.kind === "faction").map((node) => node.recordKey),
    ).toEqual(["watch", "guild"]);
    expect(graph.nodes.find((node) => node.key === key("faction", "watch"))).toMatchObject({
      count: 2,
      color: "#886633",
      glow: "#886633",
    });
    expect(graph.nodes.find((node) => node.key === key("character", "captain"))).toMatchObject({
      title: "Commander",
      commandCount: 1,
      commander: "",
    });
    expect(graph.nodes.find((node) => node.key === key("character", "scout"))).toMatchObject({
      title: "Lookout",
      commander: "Captain",
    });
    expect(graph.edges.filter((edge) => edge.type === "member").map((edge) => edge.target)).toEqual(
      [key("character", "captain"), key("character", "outsider")],
    );
    expect(graph.edges.filter((edge) => edge.type === "located_at")).toHaveLength(3);
    expect(
      graph.nodes.filter((node) => node.kind === "location").map((node) => node.recordKey),
    ).toEqual(["gate", "outpost"]);
    expect(graph.edges.some((edge) => edge.type === "enemy")).toBe(false);
    expect(JSON.stringify(graph)).not.toContain("secret");
    expect(data).toEqual(before);
  });
  it("uses only involved visible characters, preserves question shapes and avoids identity collisions", () => {
    const data = dataset({
      characters: [row("gate", { name: "Gatekeeper" })],
      mysteries: [row("collision", { name: "Collision", clues: clues("gate") })],
    });
    const graph = projectCampaignGraph(data, "mysteries");
    expect(new Set(graph.nodes.map((node) => node.key)).size).toBe(graph.nodes.length);
    expect(graph.nodes.find((node) => node.key === key("character", "captain"))).toMatchObject({
      count: 2,
      hint: "Who opened the gate?",
    });
    expect(graph.nodes.find((node) => node.key === key("mystery", "gate"))).toMatchObject({
      hint: "Who opened the gate?",
      solved: false,
    });
    expect(graph.nodes.find((node) => node.key === key("mystery", "second"))).toMatchObject({
      hint: "To the mill",
      solved: true,
    });
    expect(graph.nodes.find((node) => node.key === key("character", "gate"))?.route).toBe(
      "/characters/gate",
    );
    expect(graph.nodes.find((node) => node.key === key("mystery", "gate"))?.route).toBe(
      "/mysteries/gate",
    );
    expect(graph.edges.filter((edge) => edge.type === "relatedMystery")).toHaveLength(1);
    expect(graph.edges.filter((edge) => edge.type === "mysteryLink")).toHaveLength(4);
    expect(graph.nodes.some((node) => node.recordKey === "scout")).toBe(false);
    expect(JSON.stringify(graph)).not.toMatch(
      /secret|An answer is not a preview|\[object Object\]/,
    );
  });
  it("keeps shared places and mysteries visible until all linked factions are hidden", () => {
    const factions = projectCampaignGraph(dataset(), "factions"),
      mysteries = projectCampaignGraph(dataset(), "mysteries");
    const watchHidden = graphNodeStates(factions, emptyGraphFilter(), new Set(["watch"]));
    expect(watchHidden.get(key("location", "gate"))?.hidden).toBe(false);
    expect(watchHidden.get(key("location", "outpost"))?.hidden).toBe(true);
    expect(watchHidden.get(key("character", "scout"))?.hidden).toBe(true);
    const bothHidden = graphNodeStates(mysteries, emptyGraphFilter(), new Set(["watch", "guild"]));
    expect(bothHidden.get(key("mystery", "gate"))?.hidden).toBe(true);
    expect(bothHidden.get(key("mystery", "empty"))?.hidden).toBe(false);
    expect(
      graphNodeStates(mysteries, emptyGraphFilter(), new Set(["watch"])).get(key("mystery", "gate"))
        ?.hidden,
    ).toBe(false);
  });
  it("separates all mode preferences", () => {
    expect(
      new Set(
        ["factions", "relationships", "mysteries"].flatMap((mode) => {
          const keys = graphPreferenceKeys(mode as "factions" | "relationships" | "mysteries");
          return [keys.positions, keys.filters, keys.factions];
        }),
      ).size,
    ).toBe(9);
    expect(graphPreferenceKeys("relationships").positions).toBe(
      "codex-graph:relationships:positions",
    );
  });
  it("clips faction connections to their rounded pill border", () => {
    const a = { x: 0, y: 0, width: 210, height: 80, pill: true },
      b = { x: 400, y: 240, width: 168, height: 120 };
    const path = graphEdgeGeometry(a, b, 0).path.split(" "),
      x = Number(path[1]),
      y = Number(path[2]);
    expect(Math.hypot(Math.max(0, x - 65), y)).toBeCloseTo(44);
    expect(y / x).toBeCloseTo(0.6);
    const narrow = graphEdgeGeometry({ ...a, width: 52, height: 80 }, b, 0).path.split(" ");
    expect(Math.hypot(Number(narrow[1]), Math.max(0, Number(narrow[2]) - 14))).toBeCloseTo(30);
  });
});
