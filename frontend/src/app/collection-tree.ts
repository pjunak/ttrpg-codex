import {
  valueLine,
  type CollectionFacet,
  type CollectionGroup,
  type CollectionItem,
} from "./collection-model.js";

export interface CollectionBranch<Item extends CollectionItem = CollectionItem> {
  readonly key: string;
  readonly label: string;
  readonly entries: readonly Item[];
  readonly branches: readonly CollectionBranch<Item>[];
  /** Different entries here and in every branch below. */
  readonly count: number;
}

/**
 * Nests a facet's groups by its values' parents. An entry that is itself one
 * of the groups, such as a town among the places it contains, opens its own
 * group. A branch holding nothing but one other branch joins it.
 */
export function collectionTree<Item extends CollectionItem>(
  groups: readonly CollectionGroup<Item>[],
  facet: CollectionFacet,
): readonly CollectionBranch<Item>[] {
  const labels = new Map(facet.choices.map(({ value, label }) => [value, label]));
  const entries = new Map(groups.map((group) => [group.key, group.entries]));
  const order = new Map<string, readonly string[]>();
  for (const { key } of groups) order.set(key, valueLine(facet, key));
  const keys = new Set([...order.values()].flat());
  const children = new Map<string | undefined, string[]>();
  const collator = new Intl.Collator(undefined, { numeric: true, sensitivity: "base" });
  for (const key of keys) {
    // A loop of parents has no top, so its last value stands there.
    const line = [...order.values()].find((values) => values.includes(key))!;
    const parent = line[line.indexOf(key) + 1];
    children.set(parent, [...(children.get(parent) ?? []), key]);
  }
  const own = new Map(
    groups.flatMap((group) =>
      group.entries.filter(({ key }) => keys.has(key)).map((entry) => [entry.key, entry] as const),
    ),
  );
  const build = (parent: string | undefined): readonly CollectionBranch<Item>[] =>
    (children.get(parent) ?? [])
      .toSorted(
        (left, right) =>
          Number(left === "") - Number(right === "") ||
          collator.compare(labels.get(left) ?? left, labels.get(right) ?? right),
      )
      .map((key) => {
        const self = own.get(key);
        const here = [
          ...(self === undefined ? [] : [self]),
          ...(entries.get(key) ?? []).filter((entry) => !own.has(entry.key)),
        ];
        const branches = build(key);
        const above = parent === undefined ? "" : `${labels.get(parent) ?? parent}/`;
        const full = labels.get(key) ?? key;
        const label = above !== "" && full.startsWith(above) ? full.slice(above.length) : full;
        const only = branches.length === 1 ? branches[0]! : undefined;
        if (here.length === 0 && only !== undefined)
          return { ...only, label: `${label} / ${only.label}` };
        return { key, label, entries: here, branches, count: countEntries(here, branches) };
      })
      .filter(({ count }) => count > 0);
  return build(undefined);
}

function countEntries(
  entries: readonly CollectionItem[],
  branches: readonly CollectionBranch[],
): number {
  const keys = new Set<string>();
  const add = (items: readonly CollectionItem[], below: readonly CollectionBranch[]): void => {
    for (const { key } of items) keys.add(key);
    for (const branch of below) add(branch.entries, branch.branches);
  };
  add(entries, branches);
  return keys.size;
}
