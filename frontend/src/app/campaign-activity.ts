import type { CampaignCollectionName, CampaignDataset } from "../core/campaign-data.js";
import { recordActivity } from "../core/campaign-activity.js";
import { editorFieldsFor, editorOptionsFor } from "./campaign-record-editor.js";
import { text, type EntitySummary } from "./campaign-projection.js";
import { campaignPages } from "./routes.js";
import { uiText, type MessageKey } from "./ui-localization.js";

/** The parts of an entry its page edits, which no form field names. */
const pageParts: Readonly<Record<string, MessageKey>> = {
  questions: "notebook.questions",
  theories: "notebook.theories",
  clues: "notebook.clues",
  related: "notebook.related",
  relationships: "Relationships",
  visibility: "Visibility",
  portrait: "form.picture",
  localMap: "map.local",
};
const positionFields: readonly string[] = ["x", "y", "mapX", "mapY", "mapParentId"];

/** The reader's name for a stored field. */
export function fieldLabel(collection: CampaignCollectionName, key: string): string {
  const field = editorFieldsFor(collection).find((item) => item.key === key);
  if (field) return field.label;
  if (positionFields.includes(key)) return uiText("activity.positionField");
  return Object.hasOwn(pageParts, key) ? uiText(pageParts[key]!) : key;
}

/** Resolve only current authorized values; never interpolate saved historical text. */
export function describeActivity(campaign: CampaignDataset, entity: EntitySummary): string {
  const change = recordActivity(entity.raw);
  if (!change) return uiText("activity.updated");
  if (change.kind === "created") return uiText("activity.created");
  const page = campaignPages.find((page) => entity.route.startsWith(`/${page.id}/`));
  const definitions = page ? editorFieldsFor(page.collection) : [];
  const messages = definitions
    .filter((field) => change.fields.includes(field.key))
    .map((field) => {
      const value = entity.raw[field.key];
      if (
        [
          "markdown",
          "text",
          "references",
          "attitudes",
          "tags",
          "location-roles",
          "rank-chains",
          "rank-assignment",
          "owner",
        ].includes(field.kind)
      ) {
        return uiText("activity.fieldUpdated", { field: field.label });
      }
      if (value === undefined) return uiText("activity.fieldUpdated", { field: field.label });
      if (value === null || value === "") return uiText("activity.cleared", { field: field.label });
      const label =
        field.kind === "reference" || field.kind === "enum"
          ? editorOptionsFor(campaign, field, entity.key).find((option) => option.value === value)
              ?.label
          : typeof value === "number"
            ? String(value)
            : text(value);
      return label
        ? uiText("activity.value", {
            field: field.label,
            value: label.replace(/\s+/gu, " ").slice(0, 100),
          })
        : uiText("activity.fieldUpdated", { field: field.label });
    });
  for (const key of ["questions", "theories", "clues", "related"])
    if (page && change.fields.includes(key))
      messages.push(uiText("activity.fieldUpdated", { field: fieldLabel(page.collection, key) }));
  if (change.fields.includes("relationships")) messages.push(uiText("activity.relationships"));
  if (change.fields.some((field) => positionFields.includes(field)))
    messages.push(uiText("activity.position"));
  if (change.fields.includes("visibility")) messages.push(uiText("activity.visibility"));
  const unique = [...new Set(messages)];
  return unique.length
    ? unique.slice(0, 2).join(" · ") +
        (unique.length > 2 ? uiText("activity.more", { count: unique.length - 2 }) : "")
    : uiText("activity.updated");
}
