import { isRecord } from "../core/boundary.js";
import {
  type CampaignDataset,
  campaignCollection,
  type CampaignRecord,
} from "../core/campaign-data.js";
import type { CampaignMutation } from "../core/campaign-mutations.js";
import { nonNegativeInteger, positiveInteger } from "../core/validators.js";
import {
  type CampaignEditorOption,
  line,
  invalidEdit,
  CampaignRecordEditError,
} from "./record-fields.js";
import { uiText } from "./ui-localization.js";

export type CampaignRelationshipDirection = "from" | "to" | "both";

export interface CampaignRelationshipEditDetail {
  readonly originalKey: string | null;
  readonly expectedRevision: number;
  readonly direction: CampaignRelationshipDirection;
  readonly target: string;
  readonly type: string;
  readonly label: string;
  readonly visibility?: "public" | "dm";
}

export interface CampaignRelationshipTypeOption extends CampaignEditorOption {
  readonly targetCollection: "characters" | "locations";
  readonly directions: readonly CampaignRelationshipDirection[];
}

export function relationshipTypeOptionsFor(
  campaign: CampaignDataset,
): readonly CampaignRelationshipTypeOption[] {
  const record = campaignCollection(campaign, "settings").records.find(
    ({ key }) => key === "relationshipTypes",
  );
  const candidates = Array.isArray(record?.value) ? record.value : defaultRelationshipTypes;
  const result: CampaignRelationshipTypeOption[] = [];
  const seen = new Set<string>();
  for (const candidate of candidates) {
    if (!isRecord(candidate)) continue;
    const id = line(candidate["id"]);
    if (!validIdentityPart(id) || seen.has(id)) continue;
    const targetCollection = candidate["target"] === "location" ? "locations" : "characters";
    const configuredDirections = Array.isArray(candidate["dirs"])
      ? candidate["dirs"].filter(isRelationshipDirection)
      : (["from", "to"] as CampaignRelationshipDirection[]);
    const directions =
      targetCollection === "locations"
        ? (["from"] as CampaignRelationshipDirection[])
        : [...new Set(configuredDirections)];
    if (directions.length === 0) directions.push("from");
    seen.add(id);
    result.push(
      Object.freeze({
        value: id,
        label: line(candidate["label"]) || id,
        targetCollection,
        directions: Object.freeze(directions),
      }),
    );
  }
  return Object.freeze(result);
}

export function relationshipEditorRowsFor(
  campaign: CampaignDataset,
  characterKey: string,
  canManageVisibility: boolean,
): readonly CampaignRelationshipEditDetail[] {
  const rows: CampaignRelationshipEditDetail[] = [];
  for (const record of campaignCollection(campaign, "relationships").records) {
    if (!isRecord(record.value)) continue;
    const source = line(record.value["source"]);
    const target = line(record.value["target"]);
    if (source !== characterKey && target !== characterKey) continue;
    rows.push(
      Object.freeze({
        originalKey: record.key,
        expectedRevision: record.revision,
        direction: source === characterKey ? "from" : "to",
        target: source === characterKey ? target : source,
        type: line(record.value["type"]),
        label: line(record.value["label"]),
        ...(canManageVisibility &&
        (record.value["visibility"] === "dm" || record.value["visibility"] === "public")
          ? { visibility: record.value["visibility"] }
          : {}),
      }),
    );
  }
  return Object.freeze(rows);
}

export function createRelationshipRecordKey(source: string, target: string, type: string): string {
  if (!validIdentityPart(source) || !validIdentityPart(target) || !validIdentityPart(type))
    throw invalidEdit();
  const bytes = new TextEncoder().encode(JSON.stringify([source, target, type]));
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return `relationship:${btoa(binary).replaceAll("+", "-").replaceAll("/", "_").replace(/=+$/u, "")}`;
}

export function relationshipBaseFor(
  campaign: CampaignDataset,
  characterKey: string,
): readonly Pick<CampaignRecord, "key" | "revision">[] {
  return Object.freeze(
    relationshipRecordsFor(campaign, characterKey).map(({ key, revision }) =>
      Object.freeze({ key, revision }),
    ),
  );
}
function relationshipRecordsFor(
  campaign: CampaignDataset,
  characterKey: string,
): readonly CampaignRecord[] {
  return campaignCollection(campaign, "relationships").records.filter(
    (record) =>
      isRecord(record.value) &&
      (line(record.value["source"]) === characterKey ||
        line(record.value["target"]) === characterKey),
  );
}
export function prepareRelationshipMutations(
  campaign: CampaignDataset,
  characterKey: string,
  edits: readonly CampaignRelationshipEditDetail[],
  canManageVisibility: boolean,
): readonly CampaignMutation[] {
  if (!Array.isArray(edits)) throw invalidEdit();
  const current = new Map(
    relationshipRecordsFor(campaign, characterKey).map((record) => [record.key, record]),
  );
  const types = new Map(
    relationshipTypeOptionsFor(campaign).map((option) => [option.value, option]),
  );
  const seenOriginals = new Set<string>();
  const desired = new Map<
    string,
    { readonly value: Record<string, unknown>; readonly originalKey: string | null }
  >();

  for (const edit of edits as readonly unknown[]) {
    if (
      !isRecord(edit) ||
      (edit["originalKey"] !== null && typeof edit["originalKey"] !== "string") ||
      !nonNegativeInteger(edit["expectedRevision"]) ||
      !isRelationshipDirection(edit["direction"]) ||
      typeof edit["target"] !== "string" ||
      typeof edit["type"] !== "string" ||
      typeof edit["label"] !== "string"
    ) {
      throw invalidEdit();
    }
    const originalKey = edit["originalKey"] as string | null;
    const original = originalKey === null ? undefined : current.get(originalKey);
    if (
      originalKey === null
        ? edit["expectedRevision"] !== 0
        : original === undefined ||
          original.revision !== edit["expectedRevision"] ||
          seenOriginals.has(originalKey)
    ) {
      throw invalidEdit();
    }
    if (originalKey !== null) seenOriginals.add(originalKey);

    const target = edit["target"].trim();
    const type = edit["type"].trim();
    const label = edit["label"].trim();
    if (!validIdentityPart(target) || !validIdentityPart(type) || label.length > 500)
      throw invalidEdit();
    const originalValue = isRecord(original?.value) ? original.value : {};
    const option = types.get(type);
    const originalType = line(originalValue["type"]);
    const targetCollection =
      option?.targetCollection ?? (type === "mission" ? "locations" : "characters");
    const directions =
      option?.directions ?? (type === originalType ? (["from", "to"] as const) : Object.freeze([]));
    if (
      !directions.includes(edit["direction"] as CampaignRelationshipDirection) ||
      (targetCollection === "locations" && edit["direction"] !== "from")
    )
      throw invalidEdit();
    const targetExists = campaignCollection(campaign, targetCollection).records.some(
      ({ key }) => key === target,
    );
    if (!targetExists || (targetCollection === "characters" && target === characterKey))
      throw invalidEdit();
    if (
      edit["visibility"] !== undefined &&
      (!canManageVisibility || (edit["visibility"] !== "public" && edit["visibility"] !== "dm"))
    )
      throw invalidEdit();

    const requestedDirections =
      edit["direction"] === "both" ? (["from", "to"] as const) : [edit["direction"]];
    requestedDirections.forEach((direction, index) => {
      const source = direction === "from" ? characterKey : target;
      const relationshipTarget = direction === "from" ? target : characterKey;
      const key = createRelationshipRecordKey(source, relationshipTarget, type);
      if (desired.has(key)) throw invalidEdit();
      const value: Record<string, unknown> = {
        ...(index === 0 ? originalValue : {}),
        source,
        target: relationshipTarget,
        type,
      };
      if (label !== "" || Object.hasOwn(originalValue, "label")) value["label"] = label;
      if (edit["visibility"] !== undefined) value["visibility"] = edit["visibility"];
      else if (original === undefined) value["visibility"] = "public";
      desired.set(key, { value, originalKey: index === 0 ? originalKey : null });
    });
  }

  const mutations: CampaignMutation[] = [];
  for (const record of current.values()) {
    const retained = [...desired.entries()].some(
      ([key, item]) => item.originalKey === record.key && key === record.key,
    );
    if (!retained) {
      mutations.push({
        operation: "delete",
        collection: "relationships",
        key: record.key,
        expectedRevision: record.revision,
      });
    }
  }
  for (const [key, item] of desired) {
    const existing = current.get(key);
    if (existing !== undefined && item.originalKey !== key) throw invalidEdit();
    if (existing !== undefined && JSON.stringify(existing.value) === JSON.stringify(item.value))
      continue;
    mutations.push({
      operation: "put",
      collection: "relationships",
      key,
      expectedRevision: existing?.revision ?? 0,
      value: item.value,
    });
  }
  // The character itself is mutation 500 at most. Reject an oversized
  // compound edit here instead of letting the transport turn it into a
  // less useful generic request error.
  if (mutations.length > 499) throw invalidEdit();
  return Object.freeze(mutations);
}
function validIdentityPart(value: string): boolean {
  return (
    value.length > 0 && new TextEncoder().encode(value).byteLength <= 200 && !/\p{Cc}/u.test(value)
  );
}
function isRelationshipDirection(value: unknown): value is CampaignRelationshipDirection {
  return value === "from" || value === "to" || value === "both";
}
const defaultRelationshipTypes = Object.freeze([
  Object.freeze({
    id: "commands",
    get label() {
      return uiText("commands");
    },
    dirs: ["from", "to"],
  }),
  Object.freeze({
    id: "ally",
    get label() {
      return uiText("ally");
    },
    dirs: ["from", "to", "both"],
  }),
  Object.freeze({
    id: "enemy",
    get label() {
      return uiText("enemy");
    },
    dirs: ["from", "to", "both"],
  }),
  Object.freeze({
    id: "mission",
    get label() {
      return uiText("mission");
    },
    dirs: ["from"],
    target: "location",
  }),
  Object.freeze({
    id: "mystery",
    get label() {
      return uiText("mystery");
    },
    dirs: ["from", "to", "both"],
  }),
  Object.freeze({
    id: "captured_by",
    get label() {
      return uiText("captured by");
    },
    dirs: ["from", "to"],
  }),
  Object.freeze({
    id: "history",
    get label() {
      return uiText("history");
    },
    dirs: ["from", "to", "both"],
  }),
  Object.freeze({
    id: "uncertain",
    get label() {
      return uiText("uncertain bond");
    },
    dirs: ["from", "to", "both"],
  }),
  Object.freeze({
    id: "negotiates",
    get label() {
      return uiText("negotiates");
    },
    dirs: ["from", "to", "both"],
  }),
]);
/**
 * Relationship edits delete what the draft left out, so they apply only to
 * the exact set of relationships the editor loaded.
 */
export function checkRelationshipBase(campaign: CampaignDataset, key: string, base: unknown): void {
  if (
    !Array.isArray(base) ||
    base.some(
      (item) =>
        !isRecord(item) || typeof item["key"] !== "string" || !positiveInteger(item["revision"]),
    )
  )
    throw invalidEdit();
  const revisions = new Map(
    (base as readonly Pick<CampaignRecord, "key" | "revision">[]).map((item) => [
      item.key,
      item.revision,
    ]),
  );
  if (revisions.size !== base.length) throw invalidEdit();
  const live = relationshipBaseFor(campaign, key);
  if (live.length !== base.length || live.some((item) => revisions.get(item.key) !== item.revision))
    throw new CampaignRecordEditError("stale", "relationship revisions are stale");
}
