import {
  campaignCollection,
  type CampaignCollectionName,
  type CampaignDataset,
  type CampaignRecord,
} from "../core/campaign-data.js";
import type { ContextMenuItem } from "../ui/context-menu.js";
import { type CampaignCharacterPatch } from "./campaign-record-editor.js";
import {
  relationshipBaseFor,
  relationshipEditorRowsFor,
  relationshipTypeOptionsFor,
} from "./record-relationships.js";
import { editorFieldsFor, editorOptionsFor } from "./record-fields.js";
import {
  addClue,
  addQuestion,
  createMystery,
  mysterySolved,
  notebookTheories,
  relatedMysteries,
  setRelated,
  type EntryIdentity,
  type NotebookWrite,
} from "./campaign-notebook.js";
import { audienceMenuItem } from "./codex-record-audience.js";
import { vaultHref } from "./campaign-preparation.js";
import { factionRankChains } from "./campaign-structured-editors.js";
import { eventMapParent, hasEventPin, mapCoordinate, mapParent } from "./campaign-map.js";
import { projectEntity, recordValue, stringList, text } from "./campaign-projection.js";
import {
  campaignPages,
  contextualCreateHref,
  eventMapHref,
  locationMapHref,
  recordEditHref,
  recordHref,
  type CampaignPageDefinition,
} from "./routes.js";
import { uiText } from "./ui-localization.js";

/** What the menu may do; the app keeps authority over navigation and writes. */
export interface RecordMenuActions {
  readonly canEdit: boolean;
  /** The DM may also see and keep DM-only relationship visibility. */
  readonly canManageVisibility?: boolean;
  /** The menu belongs to something a click opens, or to the page itself. */
  readonly opens?: boolean;
  /** Where the full form returns to; the entry's own page without it. */
  readonly returnTo?: string | undefined;
  /** Why writes are unavailable right now (an open editor or a save in progress). */
  readonly writeBlocked: string;
  navigate(href: string): void;
  openInNewTab(href: string): void;
  copy(text: string, done: string): void;
  /** Shows how the entry changed. */
  history(entry: EntryIdentity): void;
  /** Asks for one line and saves the note it makes. */
  note(request: MenuNote): void;
  /** Saves a note that needs no text. */
  notebook(write: NotebookWrite, done: string): void;
  patch(
    collection: CampaignCollectionName,
    record: CampaignRecord,
    fields: Readonly<Record<string, unknown>>,
    done: string,
    extra?: Pick<CampaignCharacterPatch, "relationships" | "relationshipBase" | "visibility">,
  ): void;
}

export interface MenuNote {
  readonly title: string;
  readonly label: string;
  readonly optional?: boolean;
  readonly done: string;
  readonly write: (text: string) => NotebookWrite;
}

export interface RecordMenu {
  readonly title: string;
  readonly items: readonly ContextMenuItem[];
}

/**
 * Actions for one record: what players do often on the first level, the rest
 * grouped under Set, Link and More. Built from the current authorized dataset and the
 * editor's field definitions so every write is one the editor also allows.
 */
export function recordContextMenu(
  campaign: CampaignDataset,
  page: CampaignPageDefinition,
  key: string,
  actions: RecordMenuActions,
): RecordMenu | undefined {
  const record = campaignCollection(campaign, page.collection).records.find(
    (item) => item.key === key,
  );
  if (!record) return undefined;
  const entity = projectEntity(campaign, record, page);
  const value = recordValue(record);
  const route = recordHref(page, key);
  const blocked = actions.writeBlocked || false;
  const identity: EntryIdentity = { collection: page.collection, key };
  const rare: ContextMenuItem[] = [
    { label: uiText("menu.openTab"), icon: "copy", run: () => actions.openInNewTab(route) },
    {
      label: uiText("menu.copyLink"),
      icon: "link",
      run: () => actions.copy(new URL(route, location.href).href, uiText("menu.copied")),
    },
    {
      label: uiText("menu.copyWiki"),
      icon: "[[",
      run: () => actions.copy(`[[${entity.name}]]`, uiText("menu.copied")),
    },
  ];
  const open: ContextMenuItem[] = actions.opens
    ? []
    : [{ label: uiText("menu.open"), icon: "external", run: () => actions.navigate(route) }];
  if (!actions.canEdit) return { title: entity.name, items: [...open, ...rare] };
  const vault = actions.canManageVisibility ? vaultHref(campaign, page.collection, key) : undefined;
  const audience =
    actions.canManageVisibility === true
      ? audienceMenuItem(page.collection, record, (visibility, done) =>
          actions.patch(page.collection, record, {}, done, { visibility }),
        )
      : undefined;
  const field = (name: string) =>
    editorFieldsFor(page.collection).find((candidate) => candidate.key === name);
  const save = (fields: Readonly<Record<string, unknown>>, done: string) =>
    actions.patch(page.collection, record, fields, done);

  /** One choice from a field's options, saved immediately. */
  const choose = (name: string, icon: string): ContextMenuItem | undefined => {
    const definition = field(name);
    if (!definition) return undefined;
    const options = editorOptionsFor(campaign, definition, key);
    const currentValue = text(value[name]);
    return {
      label: definition.label,
      icon,
      detail: options.find((option) => option.value === currentValue)?.label ?? "",
      disabled: blocked,
      searchable: options.length > 8,
      children: () => [
        ...(definition.kind === "reference" && name !== "faction"
          ? [
              {
                label: uiText("None"),
                checked: currentValue === "",
                run: () => save({ [name]: "" }, uiText("menu.saved", { "0": definition.label })),
              },
            ]
          : []),
        ...options.map((option) => ({
          label: option.label,
          checked: option.value === currentValue,
          run: () =>
            save({ [name]: option.value }, uiText("menu.saved", { "0": definition.label })),
        })),
      ],
    };
  };
  /** Toggle membership in a multi-value field of this record. */
  const toggle = (name: string, icon: string): ContextMenuItem | undefined => {
    const definition = field(name);
    if (!definition) return undefined;
    const options = editorOptionsFor(campaign, definition, key);
    const selected = new Set(
      definition.kind === "attitudes" ? attitudeIds(value[name]) : stringList(value[name]),
    );
    return {
      label: definition.label,
      icon,
      detail: selected.size ? String(selected.size) : "",
      disabled: blocked,
      searchable: options.length > 8,
      children: () =>
        options.map((option) => ({
          label: option.label,
          checked: selected.has(option.value),
          run: () => {
            const next = new Set(selected);
            if (next.has(option.value)) next.delete(option.value);
            else next.add(option.value);
            save({ [name]: [...next] }, uiText("menu.saved", { "0": definition.label }));
          },
        })),
    };
  };
  /** Add this record to (or remove it from) a reference list on other records. */
  const addTo = (
    collection: CampaignCollectionName,
    listField: string,
    label: string,
    icon: string,
  ): ContextMenuItem => {
    const targetPage = campaignPages.find((candidate) => candidate.collection === collection)!;
    const targets = campaignCollection(campaign, collection).records;
    return {
      label,
      icon,
      disabled: blocked,
      searchable: targets.length > 8,
      children: () =>
        targets
          .map((target) => ({
            target,
            name: projectEntity(campaign, target, targetPage).name,
            members: stringList(recordValue(target)[listField]),
          }))
          .sort((a, b) => a.name.localeCompare(b.name))
          .map(({ target, name, members }) => ({
            label: name,
            checked: members.includes(key),
            run: () =>
              actions.patch(
                collection,
                target,
                {
                  [listField]: members.includes(key)
                    ? members.filter((member) => member !== key)
                    : [...members, key],
                },
                uiText("menu.saved", { "0": name }),
              ),
          })),
    };
  };

  const set: (ContextMenuItem | undefined)[] = [];
  const link: (ContextMenuItem | undefined)[] = [];
  switch (page.collection) {
    case "characters":
      set.push(
        choose("status", "shield"),
        choose("faction", "factions"),
        rankItem(campaign, record, actions),
        choose("location", "locations"),
        value["faction"] === "party"
          ? {
              label: field("attitudes")!.label,
              icon: "heart",
              disabled: uiText("menu.partyAttitudes"),
            }
          : toggle("attitudes", "heart"),
      );
      link.push(
        relationshipItem(campaign, key, actions),
        addTo("events", "characters", uiText("menu.addToEvent"), "events"),
      );
      break;
    case "locations": {
      const placed = mapCoordinate(value["x"]) && mapCoordinate(value["y"]);
      rare.unshift({
        label: uiText(placed ? "menu.showOnMap" : "menu.placeOnMap"),
        icon: "target",
        run: () =>
          actions.navigate(locationMapHref(mapParent(value), key, placed ? "show" : "place")),
      });
      set.push(choose("parentId", "locations"), toggle("attitudes", "heart"));
      link.push(
        toggle("connections", "swap"),
        addTo("events", "locations", uiText("menu.addToEvent"), "events"),
        ...(
          [
            ["character-here", "creation.character"],
            ["event-here", "creation.event"],
            ["sub-location", "creation.child"],
          ] as const
        ).map(([action, label], index) => ({
          label: uiText(label),
          icon: "add",
          separator: index === 0,
          run: () => actions.navigate(contextualCreateHref(action, key)),
        })),
      );
      break;
    }
    case "factions":
      link.push({
        label: uiText("menu.members"),
        icon: "characters",
        disabled: blocked,
        searchable: true,
        children: () => {
          const characters = campaignPages.find((candidate) => candidate.id === "characters")!;
          return campaignCollection(campaign, "characters")
            .records.map((member) => ({
              member,
              name: projectEntity(campaign, member, characters).name,
            }))
            .sort((a, b) => a.name.localeCompare(b.name))
            .map(({ member, name }) => {
              const inFaction = text(recordValue(member)["faction"]) === key;
              return {
                label: name,
                checked: inFaction,
                run: () =>
                  actions.patch(
                    "characters",
                    member,
                    { faction: inFaction ? "neutral" : key },
                    uiText("menu.saved", { "0": name }),
                  ),
              };
            });
        },
      });
      link.push({
        label: uiText("creation.member"),
        icon: "add",
        run: () => actions.navigate(contextualCreateHref("faction-member", key)),
      });
      break;
    case "events":
      set.push(choose("priority", "flag"), choose("consequence", "events"));
      link.push(toggle("characters", "characters"), toggle("locations", "locations"));
      rare.unshift({
        label: uiText(hasEventPin(value) ? "menu.showOnMap" : "menu.placeOnMap"),
        icon: "target",
        run: () =>
          actions.navigate(
            eventMapHref(eventMapParent(value), key, hasEventPin(value) ? "show" : "place"),
          ),
      });
      break;
    case "mysteries":
      link.push(relatedItem(campaign, key, actions));
      break;
    case "historicalEvents":
      link.push(toggle("characters", "characters"), toggle("locations", "locations"));
      break;
    case "artifacts":
      set.push(choose("ownerCharacterId", "characters"), choose("locationId", "locations"));
      break;
    case "creatures":
      link.push(toggle("locations", "locations"));
      break;
    case "campaign":
    case "companions":
    case "pantheon":
    case "relationships":
    case "settings":
      break;
  }
  rare.push({
    label: uiText("history.title"),
    icon: "clock",
    run: () => actions.history(identity),
  });
  const group = (
    label: string,
    icon: string,
    members: readonly (ContextMenuItem | undefined)[],
  ): readonly ContextMenuItem[] => {
    const children = members.filter((item): item is ContextMenuItem => item !== undefined);
    return children.length ? [{ label, icon, disabled: blocked, children }] : [];
  };
  const own: ContextMenuItem[] = [
    ...(audience ? [{ ...audience, disabled: blocked || (audience.disabled ?? false) }] : []),
    ...(vault === undefined
      ? []
      : [
          {
            label: uiText("preparation.openVault"),
            icon: "external",
            run: () => window.location.assign(vault),
          },
        ]),
  ];
  return {
    title: entity.name,
    items: [
      ...open,
      {
        label: uiText("Edit"),
        icon: "edit",
        run: () => actions.navigate(recordEditHref(page, key, actions.returnTo)),
      },
      {
        label: uiText("menu.ask"),
        icon: "?",
        disabled: blocked,
        run: () =>
          actions.note({
            title: entity.name,
            label: uiText("notebook.ask"),
            done: uiText("menu.saved", { "0": uiText("Question") }),
            write: (words) => addQuestion(identity, words),
          }),
      },
      ...(page.collection === "mysteries"
        ? []
        : [clueItem(campaign, identity, entity.name, actions)]),
      ...group(uiText("menu.set"), "swap", set),
      ...group(uiText("menu.link"), "link", link),
      { label: uiText("menu.more"), icon: "more", children: rare },
      ...own.map((item, index) => ({ ...item, separator: index === 0 })),
    ],
  };
}

/** Makes an entry a clue of a mystery or of one of its open theories, or starts a mystery with it. */
function clueItem(
  campaign: CampaignDataset,
  about: EntryIdentity,
  name: string,
  actions: RecordMenuActions,
): ContextMenuItem {
  const page = campaignPages.find((item) => item.collection === "mysteries")!;
  const mysteries = campaignCollection(campaign, "mysteries")
    .records.map((record) => ({
      record,
      name: projectEntity(campaign, record, page).name,
      value: recordValue(record),
    }))
    .sort(
      (a, b) =>
        Number(mysterySolved(a.value)) - Number(mysterySolved(b.value)) ||
        a.name.localeCompare(b.name),
    );
  const add = (mystery: string, target: string, theory = "") =>
    actions.note({
      title: uiText("menu.clueFor", { "0": target }),
      label: uiText("menu.clueText", { "0": name }),
      optional: true,
      done: uiText("menu.saved", { "0": uiText("notebook.clue") }),
      write: (words) => addClue(mystery, { text: words, theory, about }),
    });
  return {
    label: uiText("menu.useAsClue"),
    icon: "mysteries",
    disabled: actions.writeBlocked || false,
    searchable: mysteries.length > 8,
    children: () => [
      ...mysteries.map(({ record, name: mystery, value }) => {
        const theories = notebookTheories(value).filter(({ state }) => state === "");
        return theories.length === 0
          ? { label: mystery, run: () => add(record.key, mystery) }
          : {
              label: mystery,
              children: [
                { label: uiText("notebook.wholeMystery"), run: () => add(record.key, mystery) },
                ...theories.map((theory) => ({
                  label: theory.text,
                  run: () => add(record.key, theory.text, theory.id),
                })),
              ],
            };
      }),
      {
        label: uiText("menu.newMystery"),
        icon: "add",
        separator: mysteries.length > 0,
        run: () =>
          actions.note({
            title: uiText("menu.newMystery"),
            label: uiText("menu.mysteryName"),
            done: uiText("menu.saved", { "0": page.singular }),
            write: (words) => createMystery(words, { text: "", about }),
          }),
      },
    ],
  };
}

/** Links between mysteries, shown on both sides whichever one holds them. */
function relatedItem(
  campaign: CampaignDataset,
  key: string,
  actions: RecordMenuActions,
): ContextMenuItem | undefined {
  const others = campaignCollection(campaign, "mysteries").records.filter(
    (record) => record.key !== key,
  );
  if (others.length === 0) return undefined;
  const page = campaignPages.find((item) => item.collection === "mysteries")!;
  const related = new Set(relatedMysteries(campaign, key).map((record) => record.key));
  return {
    label: uiText("notebook.related"),
    icon: "mysteries",
    detail: related.size ? String(related.size) : "",
    disabled: actions.writeBlocked || false,
    searchable: others.length > 8,
    children: () =>
      others
        .map((record) => ({ key: record.key, name: projectEntity(campaign, record, page).name }))
        .sort((a, b) => a.name.localeCompare(b.name))
        .map((other) => ({
          label: other.name,
          checked: related.has(other.key),
          run: () =>
            actions.notebook(
              setRelated(key, other.key, !related.has(other.key)),
              uiText("menu.saved", { "0": uiText("notebook.related") }),
            ),
        })),
  };
}

/** The character's rank in its faction's rank chains, chosen in place. */
function rankItem(
  campaign: CampaignDataset,
  record: CampaignRecord,
  actions: RecordMenuActions,
): ContextMenuItem | undefined {
  const value = recordValue(record);
  const chains = factionRankChains(campaign, text(value["faction"])).filter(
    (chain) => chain.ranks.length > 0,
  );
  if (chains.length === 0) return undefined;
  const chainId = text(value["rankChain"]),
    current = text(value["rank"]);
  const save = (rankChain: string, rank: string) =>
    actions.patch(
      "characters",
      record,
      { rankAssignment: { chainId: rankChain, rank } },
      uiText("menu.saved", { "0": uiText("menu.rank") }),
    );
  const ranks = (chain: (typeof chains)[number]): ContextMenuItem[] =>
    chain.ranks.map((rank) => ({
      label: rank,
      checked: chain.id === chainId && rank === current,
      run: () => save(chain.id, rank),
    }));
  return {
    label: uiText("menu.rank"),
    icon: "crown",
    detail: current,
    disabled: actions.writeBlocked || false,
    children: () => [
      { label: uiText("None"), checked: current === "", run: () => save("", "") },
      ...(chains.length === 1
        ? ranks(chains[0]!)
        : chains.map((chain) => ({ label: chain.name || chain.id, children: () => ranks(chain) }))),
    ],
  };
}

/**
 * Relationships from this character, by type and then target. Choosing a
 * checked target removes that relationship; the rest are kept as they are.
 */
function relationshipItem(
  campaign: CampaignDataset,
  key: string,
  actions: RecordMenuActions,
): ContextMenuItem | undefined {
  const types = relationshipTypeOptionsFor(campaign).filter(
    (type) => type.directions.includes("from") || type.directions.includes("both"),
  );
  if (types.length === 0) return undefined;
  const record = campaignCollection(campaign, "characters").records.find(
    (item) => item.key === key,
  );
  if (!record) return undefined;
  const rows = relationshipEditorRowsFor(campaign, key, actions.canManageVisibility === true);
  return {
    label: uiText("menu.relationship"),
    icon: "graph",
    detail: rows.length ? String(rows.length) : "",
    disabled: actions.writeBlocked || false,
    children: () =>
      types.map((type) => {
        const page = campaignPages.find((item) => item.collection === type.targetCollection)!;
        const targets = campaignCollection(campaign, type.targetCollection).records.filter(
          (target) => target.key !== key,
        );
        const existing = (target: string) =>
          rows.findIndex(
            (row) => row.type === type.value && row.target === target && row.direction !== "to",
          );
        return {
          label: type.label,
          searchable: targets.length > 8,
          children: () =>
            targets
              .map((target) => ({ target, name: projectEntity(campaign, target, page).name }))
              .sort((a, b) => a.name.localeCompare(b.name))
              .map(({ target, name }) => {
                const index = existing(target.key);
                return {
                  label: name,
                  checked: index >= 0,
                  run: () =>
                    actions.patch(
                      "characters",
                      record,
                      {},
                      uiText("menu.saved", { "0": uiText("menu.relationship") }),
                      {
                        relationships:
                          index >= 0
                            ? rows.filter((_, position) => position !== index)
                            : [
                                ...rows,
                                {
                                  originalKey: null,
                                  expectedRevision: 0,
                                  direction: "from",
                                  target: target.key,
                                  type: type.value,
                                  label: "",
                                },
                              ],
                        relationshipBase: relationshipBaseFor(campaign, key),
                      },
                    ),
                };
              }),
        };
      }),
  };
}

/**
 * One rank of a faction's rank chain: assign members to it and move it up or
 * down its chain. Writes keep every other field of the chain as it is.
 */
export function factionRankMenu(
  campaign: CampaignDataset,
  factionKey: string,
  chainId: string,
  rank: string,
  actions: RecordMenuActions,
): RecordMenu | undefined {
  if (!actions.canEdit) return undefined;
  const faction = campaignCollection(campaign, "factions").records.find(
    (item) => item.key === factionKey,
  );
  const chain = factionRankChains(campaign, factionKey).find((item) => item.id === chainId);
  if (!faction || !chain) return undefined;
  const position = chain.ranks.indexOf(rank);
  if (position < 0) return undefined;
  const blocked = actions.writeBlocked || false;
  const characters = campaignPages.find((page) => page.id === "characters")!;
  const members = campaignCollection(campaign, "characters")
    .records.filter((member) => text(recordValue(member)["faction"]) === factionKey)
    .map((member) => ({ member, name: projectEntity(campaign, member, characters).name }))
    .sort((a, b) => a.name.localeCompare(b.name));
  const move = (offset: number): ContextMenuItem => {
    const next = position + offset;
    return {
      label: uiText(offset < 0 ? "menu.rankUp" : "menu.rankDown"),
      icon: offset < 0 ? "arrow-up" : "arrow-down",
      disabled: blocked || next < 0 || next >= chain.ranks.length,
      run: () => {
        const raw = recordValue(faction)["rankChains"];
        if (!Array.isArray(raw)) return;
        const rankChains = raw.map((item: unknown) => {
          if (
            typeof item !== "object" ||
            item === null ||
            (item as { id?: unknown }).id !== chainId ||
            !Array.isArray((item as { ranks?: unknown }).ranks)
          )
            return item;
          const ranks = [...(item as { ranks: unknown[] }).ranks];
          const from = ranks.indexOf(rank);
          if (from < 0 || next < 0 || next >= ranks.length) return item;
          ranks.splice(from, 1);
          ranks.splice(next, 0, rank);
          return { ...item, ranks };
        });
        actions.patch(
          "factions",
          faction,
          { rankChains },
          uiText("menu.saved", { "0": chain.name || rank }),
        );
      },
    };
  };
  return {
    title: [chain.name, rank].filter(Boolean).join(" — "),
    items: [
      {
        label: uiText("menu.assignRank"),
        icon: "characters",
        disabled: blocked || (members.length === 0 ? uiText("menu.noMembers") : false),
        searchable: members.length > 8,
        children: () =>
          members.map(({ member, name }) => {
            const value = recordValue(member);
            const holds = value["rankChain"] === chainId && value["rank"] === rank;
            return {
              label: name,
              checked: holds,
              run: () =>
                actions.patch(
                  "characters",
                  member,
                  { rankAssignment: holds ? { chainId: "", rank: "" } : { chainId, rank } },
                  uiText("menu.saved", { "0": name }),
                ),
            };
          }),
      },
      move(-1),
      move(1),
    ],
  };
}

function attitudeIds(value: unknown): readonly string[] {
  return Array.isArray(value)
    ? value.flatMap((item: unknown) =>
        typeof item === "object" &&
        item !== null &&
        typeof (item as { id?: unknown }).id === "string"
          ? [(item as { id: string }).id]
          : [],
      )
    : [];
}
