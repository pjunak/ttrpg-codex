import { isRecord } from "../core/boundary.js";
import type { CampaignCollectionName, CampaignRecord } from "../core/campaign-data.js";

export interface RecordNaming {
  /** What the record is called: its name, or its title while the name is unknown, or its key. */
  readonly name: string;
  /** The title shown with the name; empty when it already stands in for the name. */
  readonly title: string;
  /** A character's title goes above the name. A party member's holds the class and stays below. */
  readonly titleFirst: boolean;
}

export function recordNaming(
  collection: CampaignCollectionName,
  record: Pick<CampaignRecord, "key" | "value">,
): RecordNaming {
  const value = isRecord(record.value) ? record.value : {};
  const name = line(value["name"]),
    title = line(value["title"]);
  return {
    name: name || title || record.key,
    title: name === "" ? "" : title,
    titleFirst: name !== "" && linkableTitle(collection, value) !== "",
  };
}

/** The record's name wherever only one line fits. */
export function recordName(record: Pick<CampaignRecord, "key" | "value">): string {
  const value = isRecord(record.value) ? record.value : {};
  return line(value["name"]) || line(value["title"]) || record.key;
}

/** A choice in a picker: "Name · Title". */
export function recordChoiceLabel(
  collection: CampaignCollectionName,
  record: Pick<CampaignRecord, "key" | "value">,
): string {
  const { name, title, titleFirst } = recordNaming(collection, record);
  return titleFirst ? `${name} · ${title}` : name;
}

/**
 * A title that identifies one person, so article links may use it like a name.
 * Keep it in step with linkTitle in internal/application/campaigndata/hidden.go.
 */
export function linkableTitle(collection: CampaignCollectionName, value: unknown): string {
  return collection === "characters" && isRecord(value) && value["faction"] !== "party"
    ? line(value["title"])
    : "";
}

function line(value: unknown): string {
  return typeof value === "string" ? value.trim() : "";
}
