import { recordPictureKinds, validPortraitFile } from "./record-picture.js";
import { isRecord } from "../core/boundary.js";
import { nonNegativeInteger, positiveInteger, validRecordKey } from "../core/validators.js";
import {
  campaignCollection,
  type CampaignCollectionName,
  type CampaignDataset,
  type CampaignRecord,
} from "../core/campaign-data.js";
import type { CampaignMutation } from "../core/campaign-mutations.js";
import { campaignPages, type CampaignPageDefinition } from "./routes.js";
import { placeTimelineEvent } from "./campaign-timeline.js";
import {
  CampaignRecordEditError,
  editorFieldsFor,
  invalidEdit,
  applyEditorField,
  line,
} from "./record-fields.js";
import {
  type CampaignRelationshipEditDetail,
  checkRelationshipBase,
  prepareRelationshipMutations,
} from "./record-relationships.js";

export interface CampaignRecordSaveDetail {
  readonly collection: CampaignPageDefinition["collection"];
  readonly key: string;
  readonly expectedRevision: number;
  readonly creating: boolean;
  readonly fields: Readonly<Record<string, unknown>>;
  readonly portrait?: File | null;
  readonly visibility?: "public" | "dm";
  readonly relationships?: readonly CampaignRelationshipEditDetail[];
  readonly relationshipBase?: readonly Pick<CampaignRecord, "key" | "revision">[];
  /** The vault note a new entry was filled from, for the site to remember. */
  readonly note?: string;
}

export interface CampaignRecordDeleteDetail {
  readonly collection: CampaignPageDefinition["collection"];
  readonly key: string;
  readonly expectedRevision: number;
}

export interface PreparedCampaignRecordTransaction {
  readonly page: CampaignPageDefinition;
  readonly mutations: readonly CampaignMutation[];
}

/** An in-place edit of chosen fields. Characters are the default collection. */
export interface CampaignCharacterPatch {
  readonly collection?: CampaignCollectionName;
  readonly base: CampaignRecord;
  readonly fields: Readonly<Record<string, unknown>>;
  readonly visibility?: "public" | "dm";
  readonly portrait?: File | null;
  readonly relationships?: readonly CampaignRelationshipEditDetail[];
  readonly relationshipBase?: readonly Pick<CampaignRecord, "key" | "revision">[];
}

/** Rebase only fields untouched since this draft opened, then use the latest optimistic revision. */
export function prepareCharacterPatch(
  campaign: CampaignDataset,
  patch: CampaignCharacterPatch,
  canManageVisibility: boolean,
): PreparedCampaignRecordTransaction {
  const collection = patch.collection ?? "characters";
  const character = collection === "characters";
  const page = campaignPages.find((page) => page.collection === collection);
  const current = page
    ? campaignCollection(campaign, collection).records.find(
        (record) => record.key === patch.base.key,
      )
    : undefined;
  if (
    !current ||
    !positiveInteger(patch.base.revision) ||
    patch.base.revision > current.revision ||
    !isRecord(patch.base.value) ||
    !isRecord(patch.fields)
  )
    throw new CampaignRecordEditError("stale", "record revision is stale");
  const value = isRecord(current.value) ? { ...current.value } : {};
  const baseline = patch.base.value;
  const fields = editorFieldsFor(collection);
  const selected = fields.filter((field) => Object.hasOwn(patch.fields, field.key));
  if (selected.length !== Object.keys(patch.fields).length) throw invalidEdit();
  if (
    (patch.portrait !== undefined && recordPictureKinds[collection] === undefined) ||
    (!character && patch.relationships !== undefined)
  )
    throw invalidEdit();
  for (const key of patchKeys(patch)) {
    if (!sameCampaignValue(baseline[key], value[key]))
      throw new CampaignRecordEditError("stale", `field changed: ${key}`);
  }
  for (const field of selected)
    applyEditorField(
      campaign,
      value,
      isRecord(current.value) ? current.value : {},
      field,
      patch.fields[field.key],
      current.key,
    );
  if (collection === "locations" && Object.hasOwn(patch.fields, "parentId"))
    dropPlacementIfReparented(value, baseline);
  if (collection === "events" && Object.hasOwn(patch.fields, "sitting"))
    placeTimelineEvent(campaign, current.key, value, baseline);
  if (
    character &&
    Object.hasOwn(patch.fields, "faction") &&
    value["faction"] !== baseline["faction"]
  ) {
    if (!Object.hasOwn(patch.fields, "rankAssignment")) {
      value["rankChain"] = "";
      value["rank"] = "";
    }
    if (value["faction"] === "party") value["attitudes"] = [];
  }
  applyVisibility(value, patch.visibility, collection, canManageVisibility);
  if (patch.portrait !== undefined) checkPortrait(patch.portrait);
  const mutations: CampaignMutation[] = [
    {
      operation: "put",
      collection,
      key: current.key,
      expectedRevision: current.revision,
      value,
    },
  ];
  if (patch.relationships !== undefined) {
    checkRelationshipBase(campaign, current.key, patch.relationshipBase);
    mutations.push(
      ...prepareRelationshipMutations(
        campaign,
        current.key,
        patch.relationships,
        canManageVisibility,
      ),
    );
  } else if (patch.relationshipBase !== undefined) throw invalidEdit();
  return { page: page!, mutations };
}

/** The stored keys a patch writes, including the ones its fields reset. */
function patchKeys(patch: CampaignCharacterPatch): ReadonlySet<string> {
  const character = (patch.collection ?? "characters") === "characters";
  const keys = new Set(
    Object.keys(patch.fields).flatMap((key) =>
      character && key === "rankAssignment"
        ? ["rankChain", "rank", "faction"]
        : character && key === "faction"
          ? ["faction", "rankChain", "rank", "attitudes"]
          : [key],
    ),
  );
  if (patch.visibility !== undefined) keys.add("visibility");
  if (patch.portrait !== undefined) {
    keys.add("portrait");
    keys.add("visibility");
  }
  return keys;
}

/**
 * Whether another author changed a value this patch wrote. A later write can
 * commit between a confirmed write and its readback.
 */
export function patchOverwritten(
  patch: CampaignCharacterPatch,
  written: unknown,
  current: CampaignRecord,
): boolean {
  const before = isRecord(written) ? written : {};
  const after = isRecord(current.value) ? current.value : {};
  return [...patchKeys(patch)].some((key) => !sameCampaignValue(before[key], after[key]));
}

export function sameCampaignValue(left: unknown, right: unknown): boolean {
  if (left === right) return true;
  if (Array.isArray(left) && Array.isArray(right))
    return (
      left.length === right.length &&
      left.every((item, index) => sameCampaignValue(item, right[index]))
    );
  if (isRecord(left) && isRecord(right))
    return (
      Object.keys(left).length === Object.keys(right).length &&
      Object.keys(left).every(
        (key) => Object.hasOwn(right, key) && sameCampaignValue(left[key], right[key]),
      )
    );
  return false;
}

/** Apply a reviewed subset through the same field validators as full record forms. */
/** What a new entry's fields hold when none is filled in. */
export function blankRecordFields(
  collection: CampaignCollectionName,
): Readonly<Record<string, unknown>> {
  return Object.fromEntries(
    editorFieldsFor(collection).map(({ key, kind }) => [
      key,
      kind === "tags" ||
      kind === "references" ||
      kind === "attitudes" ||
      kind === "rank-chains" ||
      kind === "location-roles"
        ? []
        : kind === "rank-assignment"
          ? { chainId: "", rank: "" }
          : "",
    ]),
  );
}

export function applyRecordFieldPatch(
  campaign: CampaignDataset,
  collection: CampaignCollectionName,
  current: Readonly<Record<string, unknown>>,
  patch: Readonly<Record<string, unknown>>,
  currentKey: string,
): Record<string, unknown> {
  if (!isRecord(patch)) throw invalidEdit();
  const fields = editorFieldsFor(collection).filter((field) => Object.hasOwn(patch, field.key));
  if (fields.length !== Object.keys(patch).length) throw invalidEdit();
  const value = { ...current };
  for (const field of fields)
    applyEditorField(campaign, value, current, field, patch[field.key], currentKey);
  checkCalled(collection, value, patch);
  return value;
}

/** A character needs a name or a title; either may be missing on its own. */
function checkCalled(
  collection: CampaignCollectionName,
  value: Readonly<Record<string, unknown>>,
  changed: Readonly<Record<string, unknown>>,
): void {
  if (
    collection === "characters" &&
    (Object.hasOwn(changed, "name") || Object.hasOwn(changed, "title")) &&
    line(value["name"]) === "" &&
    line(value["title"]) === ""
  )
    throw new CampaignRecordEditError(
      "invalid",
      "a character needs a name or a title",
      editorFieldsFor(collection).find(({ key }) => key === "name"),
    );
}

export function collectionManagesVisibility(collection: CampaignCollectionName): boolean {
  return collection !== "companions";
}

export function prepareCampaignRecordSave(
  campaign: CampaignDataset,
  detail: CampaignRecordSaveDetail,
  canManageVisibility: boolean,
): PreparedCampaignRecordTransaction {
  const page = campaignPages.find(({ collection }) => collection === detail.collection);
  const fields = editorFieldsFor(detail.collection);
  if (
    page === undefined ||
    fields.length === 0 ||
    !validRecordKey(detail.key) ||
    typeof detail.creating !== "boolean" ||
    !nonNegativeInteger(detail.expectedRevision) ||
    !isRecord(detail.fields)
  ) {
    throw invalidEdit();
  }
  const collection = campaignCollection(campaign, page.collection);
  const record = collection.records.find(({ key }) => key === detail.key);
  if (
    detail.creating !== (record === undefined) ||
    (record?.revision ?? 0) !== detail.expectedRevision
  ) {
    throw new CampaignRecordEditError("stale", "record revision is stale");
  }
  const allowed = new Set(fields.map(({ key }) => key));
  const received = Object.keys(detail.fields);
  // A new record takes every field. An edit sends only the fields it changed,
  // and every other stored value is kept as it is.
  if (
    received.some((key) => !allowed.has(key)) ||
    (detail.creating && received.length !== allowed.size)
  ) {
    throw invalidEdit();
  }

  const current = isRecord(record?.value) ? record.value : {};
  if (detail.portrait !== undefined) {
    if (recordPictureKinds[page.collection] === undefined || detail.creating) throw invalidEdit();
    checkPortrait(detail.portrait);
  }
  const value: Record<string, unknown> = { ...current };
  for (const field of fields) {
    if (!Object.hasOwn(detail.fields, field.key)) continue;
    try {
      applyEditorField(campaign, value, current, field, detail.fields[field.key], detail.key);
    } catch (cause: unknown) {
      if (cause instanceof CampaignRecordEditError && cause.kind === "invalid")
        throw new CampaignRecordEditError("invalid", cause.message, field);
      throw cause;
    }
  }
  checkCalled(page.collection, value, detail.fields);
  if (page.collection === "characters") {
    if (detail.creating && value["faction"] === "") value["faction"] = "neutral";
    if (value["faction"] === "party") value["attitudes"] = [];
  }
  if (page.collection === "locations") dropPlacementIfReparented(value, current);
  if (page.collection === "events")
    placeTimelineEvent(campaign, detail.key, value, detail.creating ? undefined : current);
  value["id"] = detail.key;

  applyVisibility(value, detail.visibility, page.collection, canManageVisibility);
  if (detail.relationships !== undefined && (page.collection !== "characters" || detail.creating)) {
    throw invalidEdit();
  }
  if (detail.relationships !== undefined) {
    checkRelationshipBase(campaign, detail.key, detail.relationshipBase);
  } else if (detail.relationshipBase !== undefined) {
    throw invalidEdit();
  }
  const mutations: CampaignMutation[] = [
    {
      operation: "put",
      collection: page.collection,
      key: detail.key,
      expectedRevision: detail.expectedRevision,
      value,
    },
  ];
  if (detail.relationships !== undefined) {
    mutations.push(
      ...prepareRelationshipMutations(
        campaign,
        detail.key,
        detail.relationships,
        canManageVisibility,
      ),
    );
  }
  return { page, mutations: Object.freeze(mutations) };
}

export function prepareCampaignRecordDelete(
  campaign: CampaignDataset,
  detail: CampaignRecordDeleteDetail,
): PreparedCampaignRecordTransaction {
  const page = campaignPages.find(({ collection }) => collection === detail.collection);
  if (
    page === undefined ||
    !validRecordKey(detail.key) ||
    !positiveInteger(detail.expectedRevision)
  ) {
    throw invalidEdit();
  }
  const record = campaignCollection(campaign, page.collection).records.find(
    ({ key }) => key === detail.key,
  );
  if (record?.revision !== detail.expectedRevision) {
    throw new CampaignRecordEditError("stale", "record revision is stale");
  }
  return {
    page,
    mutations: Object.freeze([
      {
        operation: "delete",
        collection: page.collection,
        key: detail.key,
        expectedRevision: detail.expectedRevision,
      },
    ]),
  };
}

export function createCampaignRecordKey(name: string, token = createToken()): string {
  const slug =
    name
      .normalize("NFKD")
      .replace(/\p{Mark}/gu, "")
      .toLocaleLowerCase()
      .replace(/[^a-z0-9]+/gu, "-")
      .replace(/^-+|-+$/gu, "")
      .slice(0, 80)
      .replace(/-+$/gu, "") || "record";
  const suffix =
    token
      .toLocaleLowerCase()
      .replace(/[^a-z0-9]/gu, "")
      .slice(0, 12) || "new";
  return `${slug}-${suffix}`;
}

function applyVisibility(
  value: Record<string, unknown>,
  visibility: unknown,
  collection: CampaignCollectionName,
  canManageVisibility: boolean,
): void {
  if (visibility === undefined) return;
  if (
    !canManageVisibility ||
    !collectionManagesVisibility(collection) ||
    (visibility !== "public" && visibility !== "dm")
  )
    throw invalidEdit();
  value["visibility"] = visibility;
}

/** A new portrait must be a valid image, or null to remove it. */
function checkPortrait(portrait: File | null): void {
  if (portrait === null) return;
  if (!(portrait instanceof File) || !validPortraitFile(portrait)) throw invalidEdit();
}

/** Coordinates belong to the parent's map image; a new parent needs a new placement. */
function dropPlacementIfReparented(
  value: Record<string, unknown>,
  before: Readonly<Record<string, unknown>>,
): void {
  if (line(value["parentId"]) === line(before["parentId"])) return;
  delete value["x"];
  delete value["y"];
}

/** A short random name for something stored inside an entry. */
export function createToken(): string {
  return crypto.randomUUID().replaceAll("-", "").slice(0, 12);
}
