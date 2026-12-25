import {
  campaignCollection,
  type CampaignCollectionName,
  type CampaignDataset,
  type CampaignRecord,
} from "../core/campaign-data.js";
import { isRecord } from "../core/boundary.js";
import type { VaultFile } from "../core/vault.js";
import {
  editorFieldsFor,
  editorOptionsFor,
  type CampaignEditorField,
} from "./campaign-record-editor.js";
import { campaignPages, type CampaignPageDefinition } from "./routes.js";

/** The pages whose entries can start from a note. */
export const vaultPages = [
  "characters",
  "locations",
  "factions",
  "artifacts",
  "pantheon",
  "history",
] as const;
export type VaultPage = (typeof vaultPages)[number];

/** How this campaign's notes are read; a vault may be organised in any way. */
export interface VaultReading {
  readonly source: "browser" | "server";
  /** The property that says what a note describes, or empty to go by folder. */
  readonly by: string;
  /** Lower-case property value or folder path to the page its notes belong to. */
  readonly kinds: Readonly<Record<string, VaultPage>>;
  /** Headings containing one of these start out left off the site. */
  readonly secret: readonly string[];
}

export const defaultSecretWords: readonly string[] = Object.freeze([
  "secret",
  "(DM)",
  "DM only",
  "GM only",
  "tajemství",
  "tajné",
]);

export function isVaultPage(value: unknown): value is VaultPage {
  return vaultPages.includes(value as VaultPage);
}

/** The collection holding a page's entries. */
export function vaultCollectionName(page: VaultPage): CampaignCollectionName {
  return campaignPages.find(({ id }) => id === page)!.collection;
}

type Properties = ReadonlyMap<string, readonly string[]>;

/**
 * Obsidian's properties: text, numbers, dates and lists of them. Anything
 * nested deeper is left out, as Obsidian itself cannot edit it either.
 */
export function parseProperties(source: string): Properties {
  const result = new Map<string, readonly string[]>();
  const lines = source.split("\n");
  for (let index = 0; index < lines.length; index++) {
    const match = /^([^\s:#-][^:]*):(?:\s+(.*))?$/u.exec(lines[index]!.trimEnd());
    if (match === null) continue;
    const written = (match[2] ?? "").trim();
    const nested: string[] = [];
    while (/^(?:\s+\S|-\s|\s*$)/u.test(lines[index + 1] ?? "x")) nested.push(lines[++index]!);
    let values: readonly string[];
    if (/^[|>][+-]?$/u.test(written)) values = [nested.map((line) => line.trim()).join(" ")];
    else if (written !== "") values = scalarOrList(written);
    else
      values = nested.flatMap((line) => {
        const item = /^\s*-\s+(.*)$/u.exec(line)?.[1];
        return item === undefined ? [] : [unquote(item)];
      });
    result.set(
      unquote(match[1]!).toLocaleLowerCase(),
      values.map((value) => value.trim()).filter((value) => value !== "" && value !== "null"),
    );
  }
  return result;
}

function scalarOrList(written: string): readonly string[] {
  if (!written.startsWith("[") || written.startsWith("[[") || !written.endsWith("]"))
    return [unquote(written)];
  const items = written.slice(1, -1).match(/\s*(?:"(?:[^"\\]|\\.)*"|'(?:[^']|'')*'|[^,]+)/gu) ?? [];
  return items.map(unquote);
}

function unquote(written: string): string {
  const value = written.trim();
  if (/^"(?:[^"\\]|\\.)*"/u.test(value)) {
    const quoted = /^"((?:[^"\\]|\\.)*)"/u.exec(value)![1]!;
    return quoted.replace(/\\(["\\/])/gu, "$1");
  }
  const single = /^'((?:[^']|'')*)'/u.exec(value);
  if (single !== null) return single[1]!.replaceAll("''", "'");
  return value.replace(/\s+#.*$/u, "");
}

export interface VaultNote {
  readonly path: string;
  readonly name: string;
  readonly folder: string;
  readonly properties: Properties;
  /** The entries this note describes, as `<collection>/<key>`. */
  readonly sites: readonly string[];
}

const pictureFile = /\.(?:png|jpe?g|webp|gif|svg)$/iu;

/** A vault's notes and pictures, found the way Obsidian finds them. */
export class VaultIndex {
  readonly notes: readonly VaultNote[];
  readonly #byName = new Map<string, string[]>();
  readonly #byPath: ReadonlyMap<string, VaultNote>;

  constructor(files: readonly VaultFile[]) {
    const collator = new Intl.Collator(undefined, { numeric: true, sensitivity: "base" });
    this.notes = files
      .filter(({ path }) => /\.md$/iu.test(path))
      .map(({ path, properties }) => {
        const slash = path.lastIndexOf("/");
        const parsed = parseProperties(properties);
        return Object.freeze({
          path,
          name: path.slice(slash + 1).replace(/\.md$/iu, ""),
          folder: slash === -1 ? "" : path.slice(0, slash),
          properties: parsed,
          sites: parsed.get("site") ?? [],
        });
      })
      .sort((left, right) => collator.compare(left.name, right.name));
    this.#byPath = new Map(this.notes.map((note) => [note.path, note]));
    for (const { path } of files) {
      const name = path.slice(path.lastIndexOf("/") + 1).toLocaleLowerCase();
      this.#byName.set(name, [...(this.#byName.get(name) ?? []), path]);
    }
  }

  /** The note a link names, by its name or as much of its path as the link gives. */
  note(target: string): VaultNote | undefined {
    const path = this.#find(/\.md$/iu.test(target) ? target : `${target}.md`);
    return path === undefined ? undefined : this.#byPath.get(path);
  }

  picture(target: string): string | undefined {
    return pictureFile.test(target) ? this.#find(target) : undefined;
  }

  noteFor(collection: string, key: string): VaultNote | undefined {
    const site = `${collection}/${key}`;
    return this.notes.find(({ sites }) => sites.includes(site));
  }

  #find(target: string): string | undefined {
    const wanted = target
      .replace(/^(?:\.{0,2}\/)+/u, "")
      .trim()
      .toLocaleLowerCase();
    return this.#byName
      .get(wanted.slice(wanted.lastIndexOf("/") + 1))
      ?.filter((path) => `/${path.toLocaleLowerCase()}`.endsWith(`/${wanted}`))
      .sort((left, right) => left.length - right.length || left.localeCompare(right))[0];
  }
}

export interface VaultGroup {
  /** The lower-case key stored in `VaultReading.kinds`. */
  readonly key: string;
  readonly label: string;
  readonly count: number;
}

/** The note properties that could say what a note describes: short, and shared or telling. */
export function kindProperties(index: VaultIndex): readonly string[] {
  const counts = new Map<string, { notes: number; values: Set<string> }>();
  for (const note of index.notes)
    for (const [property, values] of note.properties) {
      if (values.length !== 1 || values[0]!.length > 60 || values[0]!.startsWith("[[")) continue;
      const entry = counts.get(property) ?? { notes: 0, values: new Set<string>() };
      entry.notes++;
      entry.values.add(values[0]!.toLocaleLowerCase());
      counts.set(property, entry);
    }
  return [...counts]
    .filter(
      ([, { notes, values }]) =>
        notes >= 2 &&
        values.size <= 60 &&
        (values.size < notes || [...values].some((value) => pageWord(value) !== undefined)),
    )
    .sort((left, right) => right[1].notes - left[1].notes || left[0].localeCompare(right[0]))
    .map(([property]) => property);
}

/** The values of a property, or the folders, that notes are sorted into. */
export function vaultGroups(index: VaultIndex, by: string): readonly VaultGroup[] {
  const groups = new Map<string, { label: string; count: number }>();
  const add = (label: string) => {
    const key = label.toLocaleLowerCase();
    const group = groups.get(key) ?? { label, count: 0 };
    group.count++;
    groups.set(key, group);
  };
  for (const note of index.notes) {
    if (by !== "") note.properties.get(by)?.forEach(add);
    else if (note.folder !== "") {
      const parts = note.folder.split("/");
      parts.forEach((_, end) => add(parts.slice(0, end + 1).join("/")));
    }
  }
  const collator = new Intl.Collator(undefined, { numeric: true, sensitivity: "base" });
  return [...groups]
    .map(([key, group]) => ({ key, ...group }))
    .sort((left, right) => collator.compare(left.label, right.label));
}

const kindWords: Readonly<Record<VaultPage, RegExp>> = {
  characters: /^(?:characters?|npcs?|persons?|people|postav[ay]|osob[ay]|lidé)$/u,
  locations: /^(?:locations?|places?|lokace|míst[oa]|lokality)$/u,
  factions: /^(?:factions?|organi[sz]ations?|guilds?|frakce|organizace)$/u,
  artifacts: /^(?:artifacts?|items?|relics?|artefakty?|předměty?)$/u,
  pantheon: /^(?:pantheon|deity|deities|gods?|božstv[oa]|bůh|bohové)$/u,
  history: /^(?:history|historical events?|historie|dějiny)$/u,
};

function pageWord(word: string): VaultPage | undefined {
  return vaultPages.find((page) => kindWords[page].test(word));
}

/** A first guess at the way this vault is organised, for the DM to correct. */
export function suggestReading(index: VaultIndex): Pick<VaultReading, "by" | "kinds"> {
  let best: { by: string; kinds: Record<string, VaultPage>; notes: number } = {
    by: "",
    kinds: {},
    notes: 0,
  };
  for (const by of [...kindProperties(index), ""]) {
    const kinds: Record<string, VaultPage> = {};
    let notes = 0;
    for (const { key, count } of vaultGroups(index, by)) {
      const word = key.slice(key.lastIndexOf("/") + 1).replace(/^[\d\s._-]+/u, "");
      const page = pageWord(word);
      if (page === undefined) continue;
      kinds[key] = page;
      notes += count;
    }
    if (notes > best.notes) best = { by, kinds, notes };
  }
  return { by: best.by, kinds: best.kinds };
}

/** Templates carry the same properties as the notes made from them. */
const templateFolder = /(?:^|\/)(?:templates?|šablony)(?:\/|$)/iu;

export function isTemplate(note: VaultNote): boolean {
  return templateFolder.test(note.folder);
}

export function notePage(note: VaultNote, reading: VaultReading): VaultPage | undefined {
  if (isTemplate(note)) return undefined;
  if (reading.by !== "") {
    for (const value of note.properties.get(reading.by) ?? []) {
      const page = reading.kinds[value.toLocaleLowerCase()];
      if (page !== undefined) return page;
    }
    return undefined;
  }
  // The deepest chosen folder decides.
  for (let folder = note.folder.toLocaleLowerCase(); folder !== "";) {
    const page = reading.kinds[folder];
    if (page !== undefined) return page;
    folder = folder.slice(0, Math.max(folder.lastIndexOf("/"), 0));
  }
  return undefined;
}

export interface SiteEntry {
  readonly page: CampaignPageDefinition;
  readonly record: CampaignRecord;
}

/** The entries a note's `site` property names, where the campaign has them. */
export function siteEntries(campaign: CampaignDataset, note: VaultNote): readonly SiteEntry[] {
  return note.sites.flatMap((site) => {
    const slash = site.indexOf("/");
    const page = campaignPages.find(({ collection }) => collection === site.slice(0, slash));
    const record =
      page === undefined
        ? undefined
        : campaignCollection(campaign, page.collection).records.find(
            ({ key }) => key === site.slice(slash + 1),
          );
    return page === undefined || record === undefined ? [] : [{ page, record }];
  });
}

interface NoteLink {
  readonly target: string;
  readonly label: string;
}

export function noteLink(value: string): NoteLink | undefined {
  const match = /^\[\[([^\]|]+?)(?:\\?\|([^\]]*))?\]\]$/u.exec(value.trim());
  return match === null ? undefined : linkParts(match[1]!, match[2]);
}

function linkParts(written: string, alias: string | undefined): NoteLink {
  const target = written.split("#", 1)[0]!.trim();
  const name = target.slice(target.lastIndexOf("/") + 1).replace(/\.md$/iu, "");
  return { target, label: alias?.trim() || name || written.replace(/^#+/u, "").trim() };
}

/** One part of a note the DM may keep: the text under a heading, or a secret callout. */
export interface NotePiece {
  readonly id: number;
  readonly heading: string;
  /** The heading's level; 0 for the text before the first heading. */
  readonly level: number;
  /** Site Markdown, without the heading. */
  readonly body: string;
  readonly secret: boolean;
  /** The pieces of the headings above this one, nearest first. */
  readonly within: readonly number[];
}

export interface NoteText {
  readonly pieces: readonly NotePiece[];
  /** Pictures the note shows, outside its secret parts first. */
  readonly pictures: readonly string[];
}

export interface NoteReadingContext {
  readonly index: VaultIndex;
  readonly campaign: CampaignDataset;
  readonly secret: readonly string[];
}

/** Code blocks that Obsidian or its plugins turn into something else. */
const generatedBlocks = /^(?:base|dataview|dataviewjs|query|tasks|mermaid|button|ad-\S*)$/iu;

/**
 * Splits a note by its headings and rewrites it as site Markdown. Comments,
 * embeds and generated blocks are left out; a link to a note with an entry
 * becomes a link to that entry, and any other link keeps only its words.
 */
export function readNoteText(source: string, title: string, context: NoteReadingContext): NoteText {
  const text = source
    .replaceAll("\r\n", "\n")
    .replace(/^\uFEFF?---\n(?:[\s\S]*?\n)??---[ \t]*(?:\n|$)/u, "")
    // An unclosed comment hides the rest of the note in Obsidian too.
    .replace(/%%[\s\S]*?(?:%%|$)/gu, "")
    .replace(/<!--[\s\S]*?(?:-->|$)/gu, "");
  const secretText = (value: string) => {
    const folded = value.toLocaleLowerCase();
    return context.secret.some((word) => folded.includes(word.toLocaleLowerCase()));
  };
  interface Draft {
    heading: string;
    level: number;
    lines: string[];
    secret: boolean;
    within: number[];
  }
  const drafts: Draft[] = [{ heading: "", level: 0, lines: [], secret: false, within: [] }];
  const pictures = { open: [] as string[], secret: [] as string[] };
  let current = drafts[0]!;
  let fence: { mark: string; kept: boolean } | undefined;
  const lines = text.split("\n");
  for (let index = 0; index < lines.length; index++) {
    const line = lines[index]!;
    const mark = /^\s*(?:>\s*)*(`{3,}|~{3,})\s*(\S*)/u.exec(line);
    if (fence !== undefined) {
      if (fence.kept) current.lines.push(line);
      if (mark !== null && mark[1]!.startsWith(fence.mark) && mark[2] === "") fence = undefined;
      continue;
    }
    if (mark !== null) {
      fence = { mark: mark[1]!, kept: !generatedBlocks.test(mark[2]!) };
      if (fence.kept) current.lines.push(line);
      continue;
    }
    const heading = /^(#{1,6})\s+(.*?)\s*#*$/u.exec(line);
    if (heading !== null) {
      const level = heading[1]!.length;
      const words = plainWords(heading[2]!);
      const above = drafts
        .map((draft, id) => ({ draft, id }))
        .filter(({ draft }) => draft.level > 0)
        .reverse();
      const within: number[] = [];
      let limit = level;
      for (const { draft, id } of above)
        if (draft.level < limit) {
          limit = draft.level;
          within.push(id);
        }
      // The note's own title is the entry's name, so it is no section.
      if (level === 1 && words.toLocaleLowerCase() === title.toLocaleLowerCase()) {
        current = { heading: "", level: 0, lines: [], secret: false, within: [] };
      } else
        current = {
          heading: words,
          level,
          lines: [],
          secret: secretText(words) || within.some((id) => drafts[id]!.secret),
          within,
        };
      drafts.push(current);
      continue;
    }
    const callout = /^>\s*\[!([^\]]+)\][+-]?\s*(.*)$/u.exec(line);
    if (callout !== null) {
      const name = callout[2] ?? "";
      const block = name === "" ? [] : [`> **${name}**`, ">"];
      while (lines[index + 1]?.startsWith(">") === true) block.push(lines[++index]!);
      if (!current.secret && (secretText(callout[1]!) || secretText(name))) {
        const section = current;
        const id = drafts.indexOf(section);
        drafts.push({
          heading: "",
          level: 0,
          lines: block,
          secret: true,
          within: section.level > 0 ? [id, ...section.within] : [],
        });
      } else current.lines.push(...block);
      continue;
    }
    current.lines.push(line);
  }
  const pieces = drafts.map((draft, id): NotePiece => {
    const found = draft.secret ? pictures.secret : pictures.open;
    return Object.freeze({
      id,
      heading: draft.heading,
      level: draft.level,
      body: siteMarkdown(draft.lines, context, found),
      secret: draft.secret,
      within: draft.within,
    });
  });
  // A heading with nothing under it stays only above text that remains.
  const kept = pieces.filter(
    ({ id, body }) =>
      body !== "" || pieces.some((other) => other.body !== "" && other.within.includes(id)),
  );
  return { pieces: kept, pictures: [...new Set([...pictures.open, ...pictures.secret])] };
}

function plainWords(source: string): string {
  return source
    .replace(
      /!?\[\[([^\]|]+)(?:\|([^\]]*))?\]\]/gu,
      (_, target: string, alias?: string) => linkParts(target, alias).label,
    )
    .replace(/(\*\*|__|==)(.+?)\1/gu, "$2")
    .trim();
}

/** Site Markdown for a part of a note; pictures it showed are added to `pictures`. */
function siteMarkdown(
  lines: readonly string[],
  { index, campaign }: NoteReadingContext,
  pictures: string[],
): string {
  const show = (target: string): string => {
    const picture = index.picture(target);
    if (picture !== undefined) pictures.push(picture);
    return "";
  };
  const link = ({ target, label }: NoteLink, table: boolean): string => {
    const note = target === "" ? undefined : index.note(target);
    const entry = note === undefined ? undefined : siteEntries(campaign, note)[0];
    const words = label.replace(/[[\]|]/gu, " ").trim();
    return entry === undefined
      ? words
      : `[[${words}${table ? "\\" : ""}|${entry.page.id}:${entry.record.key}]]`;
  };
  let fence = "";
  return lines
    .map((line) => {
      const mark = /^\s*(?:>\s*)*(`{3,}|~{3,})/u.exec(line)?.[1];
      if (mark !== undefined && (fence === "" || mark.startsWith(fence))) {
        fence = fence === "" ? mark : "";
        return line;
      }
      if (fence !== "") return line;
      const table = line.trimStart().startsWith("|");
      return line
        .replace(/!\[\[([^\]|]+?)(?:\\?\|[^\]]*)?\]\]/gu, (_, target: string) => show(target))
        .replace(/!\[[^\]]*\]\(<?([^)>\s]+)>?(?:\s[^)]*)?\)/gu, (_, target: string) =>
          show(decodePath(target)),
        )
        .replace(/\[\[([^\]|]+?)(?:\\?\|([^\]]*))?\]\]/gu, (_, target: string, alias?: string) =>
          link(linkParts(target, alias), table),
        )
        .replace(/\[([^\]]+)\]\(<?([^)>\s]+)>?\)/gu, (whole, label: string, target: string) =>
          /^(?:https?:|mailto:)/iu.test(target)
            ? whole
            : link({ target: decodePath(target).split("#", 1)[0]!, label }, table),
        )
        .replace(/==([^=\n]+)==/gu, '<mark data-md-highlight="gold">$1</mark>')
        .replace(/\s+\^[\w-]+\s*$/u, "");
    })
    .join("\n")
    .replace(/\n{3,}/gu, "\n\n")
    .trim();
}

function decodePath(target: string): string {
  try {
    return decodeURIComponent(target);
  } catch {
    return target;
  }
}

/** What the DM's chosen pieces put into an entry's fields. */
export function keptText(
  pieces: readonly NotePiece[],
  page: VaultPage,
): { readonly description: string; readonly known: readonly string[] } {
  const known: string[] = [];
  const description: string[] = [];
  for (const piece of pieces) {
    const facts = page === "characters" ? knownFacts(piece) : undefined;
    if (facts !== undefined) known.push(...facts);
    else
      description.push(
        [piece.level === 0 ? "" : `${"#".repeat(piece.level)} ${piece.heading}`, piece.body]
          .filter((part) => part !== "")
          .join("\n\n"),
      );
  }
  return { description: description.join("\n\n"), known };
}

/** A section such as "Known" that only lists facts fills the entry's own list. */
export function knownFacts(piece: NotePiece): readonly string[] | undefined {
  if (
    piece.secret ||
    !/^(?:known(?: facts)?|what is known|známé|co je známo)$/iu.test(piece.heading)
  )
    return undefined;
  const lines = piece.body.split("\n").filter((line) => line.trim() !== "");
  const facts = lines.map((line) => /^[-*+]\s+(?!\[[ x]\])(.+)$/u.exec(line)?.[1]);
  return facts.length > 0 && facts.every((fact) => fact !== undefined) ? facts : undefined;
}

/** The names a property may have in someone's vault, for each entry field. */
export const propertyNames: Readonly<
  Record<VaultPage, Readonly<Record<string, readonly string[]>>>
> = {
  characters: {
    title: ["title", "role", "occupation", "profession", "titul", "povolání"],
    species: ["species", "race", "ancestry", "druh", "rasa"],
    gender: ["gender", "sex", "pohlaví"],
    age: ["age", "věk"],
    status: ["status", "stav"],
    location: ["location", "place", "home", "lokace", "místo"],
    faction: ["faction", "factions", "organization", "organisation", "guild", "frakce"],
    tags: ["tags"],
  },
  locations: {
    type: ["kind", "type", "category", "druh", "typ"],
    region: ["region", "area", "kraj", "oblast"],
    parentId: ["part_of", "part of", "parent", "location", "located in", "součást"],
    tags: ["tags"],
  },
  factions: {},
  artifacts: {
    ownerCharacterId: ["holder", "owner", "carried by", "carried_by", "držitel", "vlastník"],
    locationId: ["location", "place", "lokace", "místo"],
    tags: ["tags"],
  },
  pantheon: {
    domain: ["domain", "domains", "doména", "domény"],
    symbol: ["symbol"],
    alignment: ["alignment", "přesvědčení"],
  },
  history: {
    start: ["start", "date", "year", "začátek", "datum", "rok"],
    end: ["end", "konec"],
    characters: ["characters", "people", "postavy"],
    locations: ["locations", "location", "place", "lokace", "místo"],
    tags: ["tags"],
  },
};

export interface ProposedField {
  readonly key: string;
  readonly label: string;
  /** What the note says, for the DM to read. */
  readonly shown: string;
  /** The value the form takes, or undefined when the site has nothing to match it. */
  readonly value: string | readonly string[] | undefined;
  /** Whether it is chosen to begin with. */
  readonly suggested: boolean;
}

/** The entry fields a note's properties can fill. */
export function proposedFields(
  campaign: CampaignDataset,
  index: VaultIndex,
  note: VaultNote,
  page: VaultPage,
  reading: VaultReading,
): readonly ProposedField[] {
  return editorFieldsFor(vaultCollectionName(page), true).flatMap(
    (field): readonly ProposedField[] => {
      const property = propertyNames[page][field.key]?.find(
        (name) => name !== reading.by && (note.properties.get(name)?.length ?? 0) > 0,
      );
      if (property === undefined) return [];
      const values = note.properties.get(property)!;
      const value = fieldValue(campaign, index, field, values);
      return [
        {
          key: field.key,
          label: field.label,
          shown: values.map((item) => noteLink(item)?.label ?? item).join(", "),
          value,
          // Tags often sort notes rather than describe the entry to players.
          suggested: value !== undefined && field.kind !== "tags",
        },
      ];
    },
  );
}

function fieldValue(
  campaign: CampaignDataset,
  index: VaultIndex,
  field: CampaignEditorField,
  values: readonly string[],
): string | readonly string[] | undefined {
  const words = values.map((value) => noteLink(value)?.label ?? value);
  if (field.kind === "tags") return words;
  if (field.kind === "enum")
    return editorOptionsFor(campaign, field, "").find(({ value, label }) =>
      [value, label].some((option) => sameName(option, words[0]!)),
    )?.value;
  if (field.kind === "references" && field.referenceCollection !== undefined) {
    const keys = values.map((item) =>
      referencedKey(campaign, index, field.referenceCollection!, item),
    );
    // Part of a list would look complete in the form.
    return keys.every((key) => key !== undefined) ? [...new Set(keys)] : undefined;
  }
  if (field.kind === "reference" && field.referenceCollection !== undefined) {
    for (const value of values) {
      const key = referencedKey(campaign, index, field.referenceCollection, value);
      if (key !== undefined) return key;
    }
    return undefined;
  }
  return field.kind === "line" ? words.join(", ").slice(0, field.maximumLength) : undefined;
}

/** The entry a property names: through its note's `site`, or by the one entry with that name. */
function referencedKey(
  campaign: CampaignDataset,
  index: VaultIndex,
  collection: NonNullable<CampaignEditorField["referenceCollection"]>,
  value: string,
): string | undefined {
  const link = noteLink(value);
  const note = link === undefined ? undefined : index.note(link.target);
  const entry =
    note === undefined
      ? undefined
      : siteEntries(campaign, note).find(({ page }) => page.collection === collection);
  if (entry !== undefined) return entry.record.key;
  const name = note?.name ?? link?.label ?? value;
  const named = campaignCollection(campaign, collection).records.filter(
    (record) => isRecord(record.value) && sameName(record.value["name"], name),
  );
  return named.length === 1 ? named[0]!.key : undefined;
}

export function sameName(left: unknown, right: string): boolean {
  return (
    typeof left === "string" && left.trim().toLocaleLowerCase() === right.trim().toLocaleLowerCase()
  );
}
