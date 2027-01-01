import { isRecord } from "../core/boundary.js";
import { campaignCollection, type CampaignDataset } from "../core/campaign-data.js";
import {
  graphColor,
  graphTones,
  graphSearch,
  projectRelationshipGraph,
  type CampaignGraph,
  type GraphEdge,
  type GraphNode,
} from "./campaign-graph.js";
import {
  mysterySolved,
  notebookClues,
  notebookQuestions,
  notebookText,
  notebookTheories,
  relatedMysteries,
} from "./campaign-notebook.js";
import { recordValue, stringList, text } from "./campaign-projection.js";

export type GraphMode = "factions" | "relationships" | "mysteries";
export const graphModes: readonly GraphMode[] = ["factions", "relationships", "mysteries"];
export const graphNodeKey = (kind: GraphNode["kind"], key: string): string =>
  JSON.stringify([kind, key]);
/** What a mystery's card says: its accepted theory, or else its first open question. */
const mysteryHint = (value: Record<string, unknown>): string =>
  notebookTheories(value).find(({ state }) => state === "accepted")?.text ??
  notebookQuestions(value).find(({ answer }) => answer === "")?.text ??
  "";
const card = (
  kind: GraphNode["kind"],
  key: string,
  value: Record<string, unknown>,
  route: string,
  nodeColor: string,
): GraphNode => ({
  kind,
  key: graphNodeKey(kind, key),
  recordKey: key,
  name: text(value["name"]) || key,
  route: `/${route}/${encodeURIComponent(key)}`,
  color: nodeColor,
  faction: "",
  factionName: "",
  badge: "",
  status: "",
  statusLabel: "",
  statusIcon: "",
  statusColor: "",
  count: 0,
  commonTypes: "",
  search: graphSearch(
    [
      text(value["name"]),
      text(value["description"]),
      notebookText(value),
      ...stringList(value["tags"]),
    ].join(" "),
  ),
});
const link = (
  type: string,
  source: string,
  target: string,
  color: string,
  style: GraphEdge["style"],
  width: number,
): GraphEdge => ({
  key: JSON.stringify([type, source, target]),
  source,
  target,
  type,
  label: "",
  color,
  style,
  width,
});

/** All joins use the role-projected snapshot and collection-qualified identities. */
export function projectCampaignGraph(campaign: CampaignDataset, mode: GraphMode): CampaignGraph {
  const relationships = projectRelationshipGraph(campaign);
  if (mode === "relationships") return relationships;
  const characters = relationships.nodes.map((node) => ({
    ...node,
    key: graphNodeKey("character", node.key),
  }));
  const characterById = new Map(characters.map((node) => [node.recordKey, node]));
  if (mode === "mysteries") {
    const edges: GraphEdge[] = [],
      involved = new Map<string, GraphNode>();
    const mysteries = campaignCollection(campaign, "mysteries").records.map((record) => {
      const value = recordValue(record),
        hint = mysteryHint(value);
      const mystery = {
        ...card("mystery", record.key, value, "mysteries", graphTones.mystery),
        hint,
        solved: mysterySolved(value),
      };
      const people = notebookClues(value).flatMap((clue) =>
        clue.collection === "characters" ? [clue.key] : [],
      );
      for (const id of new Set(people)) {
        const character = characterById.get(id);
        if (!character) continue;
        edges.push(
          link("mysteryLink", mystery.key, character.key, graphTones.mystery, "dotted", 1.5),
        );
        const previous = involved.get(id);
        involved.set(id, {
          ...character,
          count: (previous?.count ?? 0) + 1,
          hint: previous?.hint ?? (hint || mystery.name),
        });
      }
      for (const other of relatedMysteries(campaign, record.key))
        // Each pair is drawn once, whichever side holds the link.
        if (record.key < other.key)
          edges.push(
            link(
              "relatedMystery",
              mystery.key,
              graphNodeKey("mystery", other.key),
              graphTones.mystery,
              "dashed",
              1.5,
            ),
          );
      return mystery;
    });
    return {
      nodes: [...mysteries, ...characters.flatMap((node) => involved.get(node.recordKey) ?? [])],
      edges,
    };
  }
  const factions = campaignCollection(campaign, "factions").records;
  const factionColors = new Map(
    factions.map((record) => [
      record.key,
      graphColor(recordValue(record)["color"], graphTones.unset),
    ]),
  );
  const hubs = factions
    .filter((record) => record.key !== "neutral" && record.key !== "party")
    .map((record) => {
      const value = recordValue(record),
        nodeColor = factionColors.get(record.key)!;
      return {
        ...card("faction", record.key, value, "factions", nodeColor),
        faction: record.key,
        factionName: text(value["name"]) || record.key,
        badge: text(value["badge"]),
        count: characters.filter((node) => node.faction === record.key).length,
        glow: nodeColor,
      };
    });
  const hubByFaction = new Map(hubs.map((node) => [node.faction, node]));
  const locations = new Map(
    campaignCollection(campaign, "locations").records.map((record) => [
      record.key,
      recordValue(record),
    ]),
  );
  const usedLocations = new Map<string, GraphNode>(),
    factionLocations = new Map<string, Set<string>>();
  const commands = relationships.edges.filter((edge) => edge.type === "commands");
  const edges = relationships.edges
    .filter((edge) => ["commands", "negotiates", "ally"].includes(edge.type))
    .map((edge) => ({
      ...edge,
      key: JSON.stringify(["relationship", edge.key]),
      source: graphNodeKey("character", edge.source),
      target: graphNodeKey("character", edge.target),
    }));
  const records = new Map(
    campaignCollection(campaign, "characters").records.map((record) => [
      record.key,
      recordValue(record),
    ]),
  );
  const nodes = characters.map((character) => {
    const value = records.get(character.recordKey)!,
      hub = hubByFaction.get(character.faction);
    const incoming = commands.filter((edge) => edge.target === character.recordKey);
    if (
      hub &&
      !incoming.some((edge) => characterById.get(edge.source)?.faction === character.faction)
    )
      edges.push(link("member", hub.key, character.key, hub.color, "dashed", 1.5));
    const roles = Array.isArray(value["locationRoles"])
      ? value["locationRoles"].filter(isRecord).map((role) => text(role["locationId"]))
      : [];
    if (character.faction)
      for (const id of new Set([text(value["location"]), ...roles])) {
        const location = locations.get(id);
        if (!location) continue;
        usedLocations.set(id, card("location", id, location, "locations", graphTones.place));
        const ids = factionLocations.get(character.faction) ?? new Set<string>();
        ids.add(id);
        factionLocations.set(character.faction, ids);
      }
    return {
      ...character,
      commandCount: commands.filter((edge) => edge.source === character.recordKey).length,
      commander: characterById.get(incoming[0]?.source ?? "")?.name ?? "",
      glow: factionColors.get(character.faction) ?? "",
    };
  });
  for (const [faction, ids] of factionLocations) {
    const hub = hubByFaction.get(faction);
    if (!hub) continue;
    for (const id of ids)
      edges.push(
        link("located_at", hub.key, graphNodeKey("location", id), graphTones.place, "dotted", 2),
      );
  }
  return { nodes: [...hubs, ...nodes, ...usedLocations.values()], edges };
}

/** Per-browser view preferences for one graph mode; never campaign data. */
export function graphPreferenceKeys(mode: GraphMode | `addon:${string}:${string}`) {
  return {
    positions: `codex-graph:${mode}:positions`,
    filters: `codex-graph:${mode}:filters`,
    factions: `codex-graph:${mode}:hidden-factions`,
  };
}
