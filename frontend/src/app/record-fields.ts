import { isRecord } from "../core/boundary.js";
import {
  type CampaignCollectionName,
  type CampaignDataset,
  campaignCollection,
} from "../core/campaign-data.js";
import type { CampaignEnumCategory } from "../core/campaign-mutations.js";
import { campaignPartyIdentity } from "./campaign-party.js";
import { recordChoiceLabel } from "./record-name.js";
import { currentUiLocale, uiSourceLabel, uiText } from "./ui-localization.js";

export interface CampaignEditorField {
  readonly key: string;
  readonly label: string;
  readonly kind:
    | "line"
    | "text"
    | "markdown"
    | "number"
    | "tags"
    | "enum"
    | "reference"
    | "references"
    | "attitudes"
    | "rank-assignment"
    | "rank-chains"
    | "location-roles"
    | "owner";
  readonly maximumLength: number;
  readonly maximumItems?: number;
  readonly minimum?: number;
  readonly maximum?: number;
  readonly required?: boolean;
  readonly placeholder?: string;
  readonly help?: string;
  readonly referenceCollection?: "characters" | "locations" | "factions" | "events";
  readonly enumCategory?: CampaignEnumCategory;
  readonly reservedOptions?: readonly CampaignEditorOption[];
  readonly excludeCurrent?: boolean;
  readonly browse?: boolean;
  /** A line shown with a colour picker or an icon chooser instead of a plain text box. */
  readonly control?: "color" | "icon";
}

export interface CampaignEditorOption {
  readonly value: string;
  readonly label: string;
}

export class CampaignRecordEditError extends Error {
  override readonly name = "CampaignRecordEditError";

  constructor(
    readonly kind: "invalid" | "stale",
    message: string,
    /** The form field whose value cannot be saved, when one is known. */
    readonly field?: CampaignEditorField,
  ) {
    super(message);
  }
}

export function editorFieldsFor(
  collection: CampaignCollectionName,
): readonly CampaignEditorField[] {
  return editorFields[collection] ?? Object.freeze([]);
}

export function editorOptionsFor(
  campaign: CampaignDataset,
  field: CampaignEditorField,
  currentKey: string,
): readonly CampaignEditorOption[] {
  if (field.kind === "attitudes") return attitudeOptions(campaign);
  if (field.kind === "owner") return ownerOptions(campaign);
  if (field.kind === "enum" && field.enumCategory !== undefined)
    return enumOptions(campaign, field.enumCategory);
  if (field.referenceCollection === undefined) return Object.freeze([]);
  const seen = new Set<string>();
  const options: CampaignEditorOption[] = [];
  for (const option of field.reservedOptions ?? []) {
    if (!seen.has(option.value)) {
      seen.add(option.value);
      options.push(
        field.referenceCollection === "factions" && option.value === "party"
          ? Object.freeze({ value: "party", label: campaignPartyIdentity(campaign).name })
          : option,
      );
    }
  }
  const records: CampaignEditorOption[] = [];
  for (const record of campaignCollection(campaign, field.referenceCollection).records) {
    if ((field.excludeCurrent === true && record.key === currentKey) || seen.has(record.key))
      continue;
    const label = recordChoiceLabel(field.referenceCollection, record);
    seen.add(record.key);
    records.push(Object.freeze({ value: record.key, label }));
  }
  options.push(...sortedByLabel(records));
  return Object.freeze(options);
}
/** Record choices read alphabetically in the reader's language. */
function sortedByLabel(options: CampaignEditorOption[]): CampaignEditorOption[] {
  const collator = new Intl.Collator(currentUiLocale(), { numeric: true, sensitivity: "base" });
  return options.sort(
    (left, right) =>
      collator.compare(left.label, right.label) || left.value.localeCompare(right.value),
  );
}
function field(
  key: string,
  label: string,
  options: Partial<Omit<CampaignEditorField, "key" | "label">> = {},
): CampaignEditorField {
  const result: CampaignEditorField = {
    key,
    get label() {
      return uiSourceLabel(label);
    },
    kind: options.kind ?? "line",
    maximumLength: options.maximumLength ?? 500,
    ...(options.maximumItems === undefined ? {} : { maximumItems: options.maximumItems }),
    ...(options.minimum === undefined ? {} : { minimum: options.minimum }),
    ...(options.maximum === undefined ? {} : { maximum: options.maximum }),
    ...(options.required === undefined ? {} : { required: options.required }),
    ...(options.referenceCollection === undefined
      ? {}
      : { referenceCollection: options.referenceCollection }),
    ...(options.enumCategory === undefined ? {} : { enumCategory: options.enumCategory }),
    ...(options.reservedOptions === undefined ? {} : { reservedOptions: options.reservedOptions }),
    ...(options.excludeCurrent === undefined ? {} : { excludeCurrent: options.excludeCurrent }),
    ...(options.browse === undefined ? {} : { browse: options.browse }),
    ...(options.control === undefined ? {} : { control: options.control }),
  };
  // Spreading an accessor would freeze its current translation at module load.
  for (const key of ["placeholder", "help"] as const)
    if (options[key] !== undefined) {
      Object.defineProperty(result, key, {
        enumerable: true,
        get: () => uiSourceLabel(options[key]!),
      });
    }
  return Object.freeze(result);
}
const name = field("name", "Name", { maximumLength: 200, required: true });
const description = field("description", "Description", {
  kind: "markdown",
  maximumLength: 200000,
});
const history = field("history", "History", { kind: "markdown", maximumLength: 200000 });
const summary = field("summary", "Summary", { kind: "markdown", maximumLength: 200000 });
const editorFields: Readonly<
  Partial<Record<CampaignCollectionName, readonly CampaignEditorField[]>>
> = {
  characters: Object.freeze([
    field("name", "Name", {
      maximumLength: 200,
      get help() {
        return uiText("character.nameHelp");
      },
    }),
    field("title", "Title or role"),
    field("species", "Species", { browse: true }),
    field("gender", "Gender", { kind: "enum", enumCategory: "genders" }),
    field("age", "Age"),
    field("status", "Status", { kind: "enum", enumCategory: "characterStatuses" }),
    field("circumstances", "Current circumstances", { maximumLength: 1000 }),
    field("faction", "Faction", {
      kind: "reference",
      referenceCollection: "factions",
      reservedOptions: Object.freeze([
        Object.freeze({
          value: "neutral",
          get label() {
            return uiText("No faction");
          },
        }),
        Object.freeze({
          value: "party",
          get label() {
            return uiText("Player party");
          },
        }),
      ]),
    }),
    field("rankAssignment", "Faction rank", {
      kind: "rank-assignment",
      maximumLength: 200,
      get help() {
        return uiText("Ranks come from the selected faction's ordered rank chains.");
      },
    }),
    field("location", "Current location", { kind: "reference", referenceCollection: "locations" }),
    field("locationRoles", "Other location roles", {
      kind: "location-roles",
      maximumLength: 500,
      maximumItems: 500,
      get help() {
        return uiText("Record recurring duties or ties outside the character's current location.");
      },
    }),
    field("attitudes", "Attitudes toward the party", {
      kind: "attitudes",
      maximumItems: 32,
      get help() {
        return uiText("Party members always use the party palette.");
      },
    }),
    field("tags", "Tags", { kind: "tags", maximumLength: 100, maximumItems: 100 }),
    description,
  ]),
  locations: Object.freeze([
    name,
    field("type", "Kind", { browse: true }),
    field("pinType", "Map marker", { kind: "enum", enumCategory: "pinTypes" }),
    field("size", "Marker size", {
      kind: "number",
      maximumLength: 5,
      minimum: 14,
      maximum: 64,
      get placeholder() {
        return uiText("Default for marker type");
      },
      get help() {
        return uiText("Leave empty to follow the marker type's size (14–64 px).");
      },
    }),
    field("region", "Region", { browse: true }),
    field("parentId", "Contained in", {
      kind: "reference",
      referenceCollection: "locations",
      excludeCurrent: true,
      get help() {
        return uiText(
          "Changing the parent removes the old map placement. Place the location on its new map after saving.",
        );
      },
    }),
    field("connections", "Connected locations", {
      kind: "references",
      referenceCollection: "locations",
      excludeCurrent: true,
      maximumItems: 500,
      get help() {
        return uiText("Connections are kept reciprocal by the host.");
      },
    }),
    field("attitudes", "Attitudes", { kind: "attitudes", maximumItems: 32 }),
    field("tags", "Tags", { kind: "tags", maximumLength: 100, maximumItems: 100 }),
    description,
    history,
    field("mapNotes", "Map notes", { kind: "text", maximumLength: 200000 }),
  ]),
  events: Object.freeze([
    name,
    field("date", "Date"),
    field("sitting", "Session", { kind: "number", maximumLength: 12 }),
    field("priority", "Priority", { kind: "enum", enumCategory: "eventPriorities" }),
    field("short", "Short summary", { maximumLength: 1000 }),
    field("characters", "Characters", {
      kind: "references",
      referenceCollection: "characters",
      maximumItems: 500,
    }),
    field("locations", "Locations", {
      kind: "references",
      referenceCollection: "locations",
      maximumItems: 500,
    }),
    field("consequence", "Leads to", {
      kind: "reference",
      referenceCollection: "events",
      excludeCurrent: true,
    }),
    field("tags", "Tags", { kind: "tags", maximumLength: 100, maximumItems: 100 }),
    description,
  ]),
  mysteries: Object.freeze([name, description]),
  factions: Object.freeze([
    name,
    field("badge", "Icon", { maximumLength: 100, control: "icon" }),
    field("color", "Color", { maximumLength: 20, control: "color" }),
    field("attitudes", "Inherited attitudes", { kind: "attitudes", maximumItems: 32 }),
    field("rankChains", "Rank chains", {
      kind: "rank-chains",
      maximumLength: 200,
      maximumItems: 100,
      get help() {
        return uiText(
          "Order ranks from highest to lowest. Existing chain IDs remain stable when renamed.",
        );
      },
    }),
    description,
  ]),
  pantheon: Object.freeze([
    name,
    field("domain", "Domain", { browse: true }),
    field("symbol", "Symbol"),
    field("alignment", "Alignment", { browse: true }),
    description,
  ]),
  artifacts: Object.freeze([
    name,
    field("ownerCharacterId", "Holder", { kind: "reference", referenceCollection: "characters" }),
    field("locationId", "Location", { kind: "reference", referenceCollection: "locations" }),
    field("tags", "Tags", { kind: "tags", maximumLength: 100, maximumItems: 100 }),
    description,
  ]),
  creatures: Object.freeze([
    name,
    field("kind", "Kind", { browse: true }),
    field("locations", "Found in", {
      kind: "references",
      referenceCollection: "locations",
      maximumItems: 500,
    }),
    field("tags", "Tags", { kind: "tags", maximumLength: 100, maximumItems: 100 }),
    description,
  ]),
  historicalEvents: Object.freeze([
    name,
    field("start", "Start"),
    field("end", "End"),
    summary,
    field("characters", "Characters", {
      kind: "references",
      referenceCollection: "characters",
      maximumItems: 500,
    }),
    field("locations", "Locations", {
      kind: "references",
      referenceCollection: "locations",
      maximumItems: 500,
    }),
    field("tags", "Tags", { kind: "tags", maximumLength: 100, maximumItems: 100 }),
    field("body", "Article", { kind: "markdown", maximumLength: 200000 }),
  ]),
  companions: Object.freeze([
    name,
    field("icon", "Icon", { maximumLength: 100, control: "icon" }),
    field("species", "Species"),
    field("owner", "Owner", { kind: "owner" }),
    field("note", "Note", { maximumLength: 1000 }),
  ]),
};
export function applyEditorField(
  campaign: CampaignDataset,
  value: Record<string, unknown>,
  current: Readonly<Record<string, unknown>>,
  field: CampaignEditorField,
  raw: unknown,
  currentKey: string,
): void {
  switch (field.kind) {
    case "line":
    case "text":
    case "markdown": {
      if (
        typeof raw !== "string" ||
        raw.length > field.maximumLength ||
        (field.required === true && raw.trim() === "")
      )
        throw invalidEdit();
      const normalized = field.kind === "line" ? raw.trim() : raw;
      if (normalized !== "" || Object.hasOwn(current, field.key)) value[field.key] = normalized;
      return;
    }
    case "number": {
      if (typeof raw !== "string" || raw.length > field.maximumLength) throw invalidEdit();
      const trimmed = raw.trim();
      if (trimmed === "") {
        delete value[field.key];
        return;
      }
      if (!/^-?\d+(?:\.\d+)?$/u.test(trimmed)) throw invalidEdit();
      const number = Number(trimmed);
      if (
        !Number.isFinite(number) ||
        (field.minimum !== undefined && number < field.minimum) ||
        (field.maximum !== undefined && number > field.maximum)
      )
        throw invalidEdit();
      value[field.key] = number;
      return;
    }
    case "tags":
      value[field.key] = normalizedStringArray(raw, field);
      return;
    case "reference": {
      if (typeof raw !== "string") throw invalidEdit();
      const reference = raw.trim();
      if (
        reference !== "" &&
        !editorOptionsFor(campaign, field, currentKey).some(
          ({ value: option }) => option === reference,
        )
      )
        throw invalidEdit();
      value[field.key] = reference;
      return;
    }
    case "references": {
      const references = normalizedStringArray(raw, field);
      const options = new Set(
        editorOptionsFor(campaign, field, currentKey).map(({ value: option }) => option),
      );
      if (references.some((reference) => !options.has(reference))) throw invalidEdit();
      value[field.key] = references;
      return;
    }
    case "attitudes": {
      const attitudes = normalizedStringArray(raw, field);
      const options = new Set(attitudeOptions(campaign).map(({ value: option }) => option));
      if (attitudes.some((attitude) => !options.has(attitude))) throw invalidEdit();
      const existing = new Map<string, Readonly<Record<string, unknown>>>();
      const currentAttitudes = current[field.key];
      if (Array.isArray(currentAttitudes)) {
        for (const candidate of currentAttitudes) {
          if (!isRecord(candidate)) continue;
          const id = line(candidate["id"]);
          if (id !== "") existing.set(id, candidate);
        }
      }
      value[field.key] = attitudes.map((id) => ({ ...existing.get(id), id }));
      return;
    }
    case "enum": {
      if (field.enumCategory === undefined) throw invalidEdit();
      const selected = boundedLine(raw, field.maximumLength);
      const available = new Set(
        enumOptions(campaign, field.enumCategory).map(({ value: option }) => option),
      );
      if (selected !== "" && !available.has(selected) && selected !== line(current[field.key]))
        throw invalidEdit();
      value[field.key] = selected;
      return;
    }
    case "rank-chains":
      value[field.key] = normalizedRankChains(raw, current[field.key], field);
      return;
    case "location-roles":
      value[field.key] = normalizedLocationRoles(campaign, raw, current[field.key], field);
      return;
    case "rank-assignment": {
      if (!isRecord(raw)) throw invalidEdit();
      const chainID = boundedLine(raw["chainId"], field.maximumLength);
      const rank = boundedLine(raw["rank"], field.maximumLength);
      if ((chainID === "") !== (rank === "")) throw invalidEdit();
      const factionID = line(value["faction"]);
      const currentChain = line(current["rankChain"]);
      const currentRank = line(current["rank"]);
      if (
        chainID !== "" &&
        !validRankAssignment(campaign, factionID, chainID, rank) &&
        (chainID !== currentChain || rank !== currentRank)
      )
        throw invalidEdit();
      value["rankChain"] = chainID;
      value["rank"] = rank;
      return;
    }
    case "owner": {
      if (typeof raw !== "string") throw invalidEdit();
      const option = ownerOptions(campaign).find(({ value: candidate }) => candidate === raw);
      if (option === undefined) throw invalidEdit();
      const separator = raw.indexOf(":");
      const ownerType = separator === -1 ? raw : raw.slice(0, separator);
      const ownerID = separator === -1 ? "" : raw.slice(separator + 1);
      value["ownerType"] = ownerType;
      value["ownerId"] = ownerID;
      return;
    }
  }
}
function normalizedRankChains(
  raw: unknown,
  current: unknown,
  field: CampaignEditorField,
): Record<string, unknown>[] {
  if (!Array.isArray(raw) || raw.length > (field.maximumItems ?? 100)) throw invalidEdit();
  const existing = new Map<string, Readonly<Record<string, unknown>>>();
  if (Array.isArray(current)) {
    for (const candidate of current)
      if (isRecord(candidate)) existing.set(line(candidate["id"]), candidate);
  }
  const seen = new Set<string>();
  return raw.flatMap((candidate) => {
    if (!isRecord(candidate)) throw invalidEdit();
    const name = boundedLine(candidate["name"], field.maximumLength);
    if (name === "") return [];
    const id = boundedLine(candidate["id"], field.maximumLength);
    if (id === "" || seen.has(id)) throw invalidEdit();
    seen.add(id);
    const ranks = normalizedBoundedStrings(candidate["ranks"], 200, field.maximumLength);
    return [{ ...existing.get(id), id, name, ranks }];
  });
}
function normalizedLocationRoles(
  campaign: CampaignDataset,
  raw: unknown,
  current: unknown,
  field: CampaignEditorField,
): Record<string, unknown>[] {
  if (!Array.isArray(raw) || raw.length > (field.maximumItems ?? 500)) throw invalidEdit();
  const locations = new Set(
    campaignCollection(campaign, "locations").records.map(({ key }) => key),
  );
  const existing = new Map<string, Readonly<Record<string, unknown>>>();
  if (Array.isArray(current)) {
    for (const candidate of current)
      if (isRecord(candidate)) existing.set(line(candidate["locationId"]), candidate);
  }
  const seen = new Set<string>();
  return raw.flatMap((candidate) => {
    if (!isRecord(candidate)) throw invalidEdit();
    const locationID = boundedLine(candidate["locationId"], 1024);
    const role = boundedLine(candidate["role"], field.maximumLength);
    if (locationID === "") return [];
    if (!locations.has(locationID) || seen.has(locationID)) throw invalidEdit();
    seen.add(locationID);
    return [{ ...existing.get(locationID), locationId: locationID, role }];
  });
}
function normalizedBoundedStrings(
  raw: unknown,
  maximumItems: number,
  maximumLength: number,
): string[] {
  if (!Array.isArray(raw) || raw.length > maximumItems) throw invalidEdit();
  const result: string[] = [];
  const seen = new Set<string>();
  for (const candidate of raw) {
    const value = boundedLine(candidate, maximumLength);
    const identity = value.toLocaleLowerCase();
    if (value !== "" && !seen.has(identity)) {
      seen.add(identity);
      result.push(value);
    }
  }
  return result;
}
function validRankAssignment(
  campaign: CampaignDataset,
  factionID: string,
  chainID: string,
  rank: string,
): boolean {
  const faction = campaignCollection(campaign, "factions").records.find(
    ({ key }) => key === factionID,
  );
  if (!isRecord(faction?.value) || !Array.isArray(faction.value["rankChains"])) return false;
  return faction.value["rankChains"].some(
    (candidate) =>
      isRecord(candidate) &&
      line(candidate["id"]) === chainID &&
      Array.isArray(candidate["ranks"]) &&
      candidate["ranks"].some((item) => line(item) === rank),
  );
}
function boundedLine(value: unknown, maximumLength: number): string {
  if (typeof value !== "string" || value.length > maximumLength) throw invalidEdit();
  return value.trim();
}
function normalizedStringArray(raw: unknown, field: CampaignEditorField): string[] {
  if (!Array.isArray(raw) || raw.length > (field.maximumItems ?? 500)) throw invalidEdit();
  const result: string[] = [];
  const seen = new Set<string>();
  for (const candidate of raw) {
    if (typeof candidate !== "string") throw invalidEdit();
    const normalized = candidate.trim();
    if (normalized === "") continue;
    if (normalized.length > field.maximumLength) throw invalidEdit();
    const identity = normalized.toLocaleLowerCase();
    if (!seen.has(identity)) {
      seen.add(identity);
      result.push(normalized);
    }
  }
  return result;
}
function attitudeOptions(campaign: CampaignDataset): readonly CampaignEditorOption[] {
  const record = campaignCollection(campaign, "settings").records.find(
    ({ key }) => key === "attitudes",
  );
  if (!Array.isArray(record?.value)) return Object.freeze([]);
  const options: CampaignEditorOption[] = [];
  const seen = new Set<string>();
  for (const candidate of record.value) {
    if (!isRecord(candidate)) continue;
    const value = line(candidate["id"]);
    if (value === "" || seen.has(value)) continue;
    seen.add(value);
    options.push(Object.freeze({ value, label: line(candidate["label"]) || value }));
  }
  return Object.freeze(options);
}
function enumOptions(
  campaign: CampaignDataset,
  category: CampaignEnumCategory,
): readonly CampaignEditorOption[] {
  const record = campaignCollection(campaign, "settings").records.find(
    ({ key }) => key === category,
  );
  const fallback =
    category === "pinTypes" ? [Object.freeze({ value: "custom", label: uiText("Custom") })] : [];
  if (!Array.isArray(record?.value)) return Object.freeze(fallback);
  const options: CampaignEditorOption[] = [];
  const seen = new Set<string>();
  for (const candidate of record.value) {
    if (!isRecord(candidate)) continue;
    const value = line(candidate["id"]);
    if (value === "" || seen.has(value)) continue;
    seen.add(value);
    options.push(Object.freeze({ value, label: line(candidate["label"]) || value }));
  }
  return Object.freeze(options.length === 0 ? fallback : options);
}
function ownerOptions(campaign: CampaignDataset): readonly CampaignEditorOption[] {
  const options: CampaignEditorOption[] = [
    Object.freeze({ value: "none:", label: uiText("Unassigned") }),
    Object.freeze({ value: "party:", label: campaignPartyIdentity(campaign).name }),
  ];
  for (const [collection, prefix] of [
    ["characters", "character"],
    ["factions", "faction"],
  ] as const) {
    const records: CampaignEditorOption[] = [];
    for (const record of campaignCollection(campaign, collection).records) {
      const label = recordChoiceLabel(collection, record);
      records.push(
        Object.freeze({
          value: `${prefix}:${record.key}`,
          label: `${prefix === "character" ? uiText("Character") : uiText("Faction")}: ${label}`,
        }),
      );
    }
    options.push(...sortedByLabel(records));
  }
  return Object.freeze(options);
}
export function line(value: unknown): string {
  return typeof value === "string" ? value.trim() : "";
}
export function invalidEdit(): CampaignRecordEditError {
  return new CampaignRecordEditError("invalid", "record edit is invalid");
}
