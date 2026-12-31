import type { CampaignDataset } from "../core/campaign-data.js";
import { searchable } from "./campaign-search.js";
import {
  valueLine,
  type CollectionChoice,
  type CollectionFacet,
  type CollectionModel,
} from "./collection-model.js";
import { currentUiLocale, uiCollectionLabel, uiText } from "./ui-localization.js";
import { siteEntries } from "./vault-links.js";
import {
  isTemplate,
  noteLink,
  notePage,
  propertyNames,
  type VaultIndex,
  type VaultNote,
  type VaultPage,
  type VaultReading,
} from "./vault-notes.js";

export interface VaultListItem {
  readonly key: string;
  readonly name: string;
  readonly note: VaultNote;
  /** The note's own short words on what it is, such as a role or a kind. */
  readonly cue: string;
  /** How many other notes link to it from their properties. */
  readonly links: number;
}

/** Properties that Obsidian or the site uses itself. */
const plainProperties: ReadonlySet<string> = new Set([
  "site",
  "alias",
  "aliases",
  "cssclass",
  "cssclasses",
  "publish",
]);
const cueNames = [...propertyNames.characters["title"]!, ...propertyNames.locations["type"]!];
const linkSteps = ["0", "1", "2", "5"] as const;

/**
 * The notes offered for a page, for any page, or every note, with whatever this vault's own
 * folders and properties offer to sort them by. A property counts once two
 * notes share one of its values.
 */
export function vaultCollection(
  campaign: CampaignDataset,
  index: VaultIndex,
  reading: VaultReading,
  page: VaultPage | "recognised" | "all",
): CollectionModel<VaultListItem> {
  const notes = index.notes.filter((note) => {
    if (page === "all") return !isTemplate(note);
    const described = notePage(note, reading);
    return page === "recognised" ? described !== undefined : described === page;
  });
  const links = linkCounts(index);
  const names = sharedProperties(notes);
  const targets = new Map(names.map((name) => [name, propertyTargets(index, notes, name)]));
  const entries = notes.map((note) => {
    const count = links.get(note.path) ?? 0;
    const cue =
      cueNames
        .filter((name) => name !== reading.by)
        .map((name) => note.properties.get(name))
        .find((values) => values !== undefined && values.length > 0)
        ?.map(words)
        .join(", ") ?? "";
    const facets = new Map<string, readonly string[]>([
      ["folder", [note.folder]],
      ["entry", [siteEntries(campaign, index, note).length > 0 ? "yes" : "no"]],
      ["kind", [notePage(note, reading) ?? ""]],
      ["links", [linkSteps.findLast((step) => count >= Number(step))!]],
      ...names.map((name) => {
        const values = (note.properties.get(name) ?? []).map((value) => valueKey(index, value));
        return [`property:${name}`, values.length === 0 ? [""] : [...new Set(values)]] as const;
      }),
    ]);
    return {
      entity: { key: note.path, name: note.name, note, cue, links: count },
      search: searchable([note.path, ...[...note.properties.values()].flat().map(words)].join(" ")),
      facets,
      sorts: new Map<string, string | number>([
        ["name", note.name],
        ["links", count],
      ]),
    };
  });
  const facet = (
    key: string,
    label: string,
    labelOf: (value: string) => string,
    parents?: ReadonlyMap<string, string>,
  ): CollectionFacet => {
    const counts = new Map<string, number>();
    for (const entry of entries)
      for (const value of new Set(
        entry.facets.get(key)!.flatMap((value) => valueLine({ parents } as CollectionFacet, value)),
      ))
        counts.set(value, (counts.get(value) ?? 0) + 1);
    const collator = new Intl.Collator(currentUiLocale(), { numeric: true, sensitivity: "base" });
    return {
      key,
      label,
      multiple: entries.some((entry) => entry.facets.get(key)!.length > 1),
      choices: [...counts]
        .map(([value, count]): CollectionChoice => ({ value, count, label: labelOf(value) }))
        .sort((a, b) => collator.compare(a.label, b.label) || a.value.localeCompare(b.value)),
      ...(parents === undefined || parents.size === 0 ? {} : { parents }),
    };
  };
  return {
    entries,
    sorts: [
      { key: "name", label: uiText("Name") },
      { key: "links", label: uiText("vault.links") },
    ],
    facets: [
      ...(page === "recognised"
        ? [
            facet("kind", uiText("batch.kind"), (value) =>
              uiCollectionLabel(value as VaultPage, "other"),
            ),
          ]
        : []),
      facet("folder", uiText("vault.folder"), (value) => value || "/", folderParents(notes)),
      ...names.map((name) => {
        const { labels, parents } = targets.get(name)!;
        return facet(
          `property:${name}`,
          propertyLabel(name),
          (value) => (value === "" ? uiText("browse.missing") : (labels.get(value) ?? value)),
          parents,
        );
      }),
      facet("links", uiText("vault.links"), (value) =>
        value === "2" ? "2–4" : value === "5" ? "5+" : value,
      ),
      facet("entry", uiText("vault.entry"), (value) =>
        uiText(value === "yes" ? "vault.onSite" : "vault.notOnSite"),
      ),
    ],
  };
}

function words(value: string): string {
  return noteLink(value)?.label ?? value;
}

function propertyLabel(name: string): string {
  const spaced = name.replace(/[_-]+/gu, " ");
  return spaced.slice(0, 1).toLocaleUpperCase() + spaced.slice(1);
}

/** The same value however it is written: a linked note's path, or the folded words. */
function valueKey(index: VaultIndex, value: string): string {
  const link = noteLink(value);
  const note = link === undefined ? undefined : index.note(link.target);
  return note?.path ?? (link?.label ?? value).toLocaleLowerCase();
}

function linkCounts(index: VaultIndex): ReadonlyMap<string, number> {
  const counts = new Map<string, number>();
  for (const note of index.notes) {
    if (isTemplate(note)) continue;
    const linked = new Set(
      [...note.properties.values()].flat().flatMap((value) => {
        const link = noteLink(value);
        return link === undefined ? [] : [index.note(link.target)?.path ?? ""];
      }),
    );
    linked.delete(note.path);
    for (const path of linked) counts.set(path, (counts.get(path) ?? 0) + 1);
  }
  return counts;
}

function sharedProperties(notes: readonly VaultNote[]): readonly string[] {
  const properties = new Map<string, Map<string, number>>();
  for (const { properties: own } of notes)
    for (const [name, values] of own) {
      if (plainProperties.has(name)) continue;
      const counts = properties.get(name) ?? new Map<string, number>();
      for (const value of new Set(values.map((value) => value.toLocaleLowerCase())))
        counts.set(value, (counts.get(value) ?? 0) + 1);
      properties.set(name, counts);
    }
  return [...properties]
    .filter(([, counts]) => {
      const values = [...counts];
      return (
        values.some(([, count]) => count > 1) &&
        !(values.length === 1 && values[0]![1] === notes.length) &&
        values.every(([value]) => value.length <= 100) &&
        // Ages, dates and orders say nothing as groups.
        values.some(([value]) => !/^[\d\s.:/-]+$/u.test(value))
      );
    })
    .map(([name]) => name)
    .sort();
}

/** Names of a property's values, and which linked note lies in which. */
function propertyTargets(index: VaultIndex, notes: readonly VaultNote[], name: string) {
  const labels = new Map<string, string>();
  const parents = new Map<string, string>();
  const visit = (value: string): string => {
    const link = noteLink(value);
    const target = link === undefined ? undefined : index.note(link.target);
    const key = valueKey(index, value);
    if (labels.has(key)) return key;
    labels.set(key, target?.name ?? link?.label ?? value);
    if (target === undefined) return key;
    const above = [name, ...containers(name)]
      .flatMap((property) => target.properties.get(property) ?? [])
      .find((value) => noteLink(value) !== undefined);
    if (above !== undefined) {
      const parent = visit(above);
      if (parent !== key) parents.set(key, parent);
    }
    return key;
  };
  for (const note of notes) note.properties.get(name)?.forEach(visit);
  return { labels, parents };
}

/** Places lie in places, whichever property says so. */
function containers(name: string): readonly string[] {
  const within = propertyNames.locations["parentId"]!;
  return within.includes(name) || propertyNames.characters["location"]!.includes(name)
    ? within
    : [];
}

function folderParents(notes: readonly VaultNote[]): ReadonlyMap<string, string> {
  const parents = new Map<string, string>();
  for (const { folder } of notes)
    for (let path = folder; path.includes("/");) {
      const above = path.slice(0, path.lastIndexOf("/"));
      parents.set(path, above);
      path = above;
    }
  return parents;
}
