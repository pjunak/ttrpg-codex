import { isRecord } from "../core/boundary.js";
import {
  campaignCollection,
  type CampaignCollectionName,
  type CampaignDataset,
} from "../core/campaign-data.js";
import type { EntryVersion } from "../core/campaign-history.js";
import { fieldLabel } from "./campaign-activity.js";
import { text } from "./campaign-projection.js";
import { editorFieldsFor, editorOptionsFor } from "./campaign-record-editor.js";
import { recordChoiceLabel } from "./record-name.js";
import { campaignPages } from "./routes.js";
import { uiText } from "./ui-localization.js";

/** What one version changed in one field, as lines that went and lines that came. */
export interface FieldChange {
  readonly label: string;
  readonly removed: readonly string[];
  readonly added: readonly string[];
}

/** What changed between a version and the one before it. */
export function versionChanges(
  campaign: CampaignDataset,
  collection: CampaignCollectionName,
  version: EntryVersion,
  before: EntryVersion | undefined,
): readonly FieldChange[] {
  if (version.value === undefined || before?.value === undefined) return [];
  const fields = version.fields.length
    ? version.fields
    : Object.keys({ ...before.value, ...version.value }).filter((key) => !ownFields.has(key));
  return fields.flatMap((key) => {
    const old = fieldLines(campaign, collection, key, before.value?.[key]),
      now = fieldLines(campaign, collection, key, version.value?.[key]);
    const removed = without(old, now),
      added = without(now, old);
    return removed.length || added.length
      ? [{ label: fieldLabel(collection, key), removed, added }]
      : [];
  });
}

/** Values the site keeps about an entry rather than part of it. */
const ownFields = new Set(["id", "createdAt", "updatedAt", "lastChange"]);

function without(lines: readonly string[], other: readonly string[]): readonly string[] {
  const left = [...other];
  return lines.filter((line) => {
    const index = left.indexOf(line);
    if (index >= 0) left.splice(index, 1);
    return index < 0;
  });
}

function fieldLines(
  campaign: CampaignDataset,
  collection: CampaignCollectionName,
  key: string,
  value: unknown,
): readonly string[] {
  if (key === "visibility")
    return [uiText(value === "dm" ? "audience.stateHidden" : "audience.stateVisible")];
  const field = editorFieldsFor(collection).find((item) => item.key === key);
  const options = field ? editorOptionsFor(campaign, field, "") : [];
  const named = (item: string): string =>
    options.find((option) => option.value === item)?.label ??
    (key === "related" ? entryName(campaign, "mysteries", item) : item);
  const lines = (item: unknown): readonly string[] => {
    if (typeof item === "string")
      return item
        .split("\n")
        .map((line) => line.trim())
        .filter(Boolean)
        .map(named);
    if (typeof item === "number") return [String(item)];
    if (typeof item === "boolean") return [uiText(item ? "Yes" : "No")];
    if (Array.isArray(item)) return item.flatMap(lines);
    return isRecord(item) ? [noteLine(campaign, item, named)].filter(Boolean) : [];
  };
  return lines(value);
}

/** A question, theory, clue, role, rank or attitude in one line. */
function noteLine(
  campaign: CampaignDataset,
  item: Readonly<Record<string, unknown>>,
  named: (key: string) => string,
): string {
  const about = campaignPages.find((page) => page.collection === item["collection"]);
  const state =
    item["state"] === "accepted"
      ? uiText("notebook.accepted")
      : item["state"] === "ruledOut"
        ? uiText("notebook.ruledOut")
        : item["against"] === true
          ? uiText("notebook.against")
          : "";
  const parts = [
    about ? entryName(campaign, about.collection, text(item["key"])) : "",
    text(item["locationId"]) ? entryName(campaign, "locations", text(item["locationId"])) : "",
    text(item["text"]) || text(item["name"]),
    text(item["role"]),
    text(item["answer"]),
    Array.isArray(item["ranks"]) ? item["ranks"].filter(Boolean).join(", ") : "",
    state,
  ].filter(Boolean);
  return parts.length ? parts.join(" — ") : named(text(item["id"]));
}

function entryName(
  campaign: CampaignDataset,
  collection: CampaignCollectionName,
  key: string,
): string {
  const record = campaignCollection(campaign, collection).records.find((item) => item.key === key);
  return record ? recordChoiceLabel(collection, record) : key;
}
