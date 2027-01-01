import { nothing, html, type TemplateResult } from "lit";
import {
  type CampaignDataset,
  type CampaignRecord,
  campaignCollection,
} from "../core/campaign-data.js";
import { previewResourceURL } from "../core/player-preview.js";
import { artwork } from "../ui/artwork.js";
import { renderStoredIcon, uiArt, uiIcon } from "../ui/icons/index.js";
import type { UiIconName } from "../ui/icons/types.js";
import { renderArticleReferences } from "./article-context-view.js";
import { articleReferences, articleOwner } from "./article-context.js";
import { hasEventPin, eventMapParent, locationMarker } from "./campaign-map.js";
import { text, recordValue, type EntitySummary, stringList } from "./campaign-projection.js";
import { campaignEnumDisplayLabel } from "./campaign-settings.js";
import { factionRankChains } from "./campaign-structured-editors.js";
import type { Crumb } from "./record-chrome.js";
import { locationPlacementLinks } from "./record-map-links.js";
import {
  type AppRoute,
  collectionHref,
  recordHref,
  mapHref,
  eventMapHref,
  contextCreationActions,
  type ContextCreationAction,
  contextualCreateHref,
} from "./routes.js";
import { uiText, uiSourceLabel } from "./ui-localization.js";

export type RecordRoute = Extract<AppRoute, { kind: "collection" | "record" | "create" }>;

/**
 * The pages above a record: where it was opened from, the timeline for an
 * event, or its collection and, for a place, the places that contain it.
 */
export function recordCrumbs(
  dataset: CampaignDataset,
  route: Extract<RecordRoute, { kind: "record" }>,
  name: string,
): Crumb[] {
  if (route.returnTo)
    return [{ label: uiText("creation.backPage"), href: route.returnTo }, { label: name }];
  if (route.page.collection === "events")
    return [
      { label: uiText("timeline.title"), href: "/timeline", icon: "events" },
      { label: name },
    ];
  const crumbs: Crumb[] = [
    { label: route.page.plural, href: collectionHref(route.page), icon: route.page.icon },
  ];
  if (route.page.collection === "locations")
    for (const place of containingPlaces(dataset, route.key))
      crumbs.push({
        label: text(recordValue(place)["name"]) || place.key,
        href: recordHref(route.page, place.key),
      });
  return [...crumbs, { label: name }];
}

export function mastheadActions(
  route: Extract<RecordRoute, { kind: "record" }>,
  record: CampaignRecord,
  value: Readonly<Record<string, unknown>>,
  canEdit: boolean,
) {
  const location = route.page.collection === "locations",
    event = route.page.collection === "events";
  const actions = [
    location ? locationPlacementLinks(record, canEdit) : nothing,
    location && (value["localMap"] || canEdit)
      ? html`<a class="ui-action" href=${mapHref(record.key)}>${uiText("map.local")}</a>`
      : nothing,
    event && hasEventPin(value)
      ? html`<a class="ui-action" href=${eventMapHref(eventMapParent(value), record.key, "show")}>${uiText("map.show")}</a>`
      : nothing,
    event && canEdit
      ? html`<a class="ui-action" href=${eventMapHref(eventMapParent(value), record.key, "place")}>${uiText(hasEventPin(value) ? "map.moveEvent" : "map.placeEvent")}</a>`
      : nothing,
  ];
  return location || (event && (canEdit || hasEventPin(value)))
    ? html`<div class="record-masthead-actions">${actions}</div>`
    : nothing;
}

export function contextCreationLinks(route: Extract<RecordRoute, { kind: "record" }>) {
  const labels = {
    "character-here": "creation.character",
    "event-here": "creation.event",
    "sub-location": "creation.child",
    "faction-member": "creation.member",
  } as const;
  const actions = (Object.keys(contextCreationActions) as ContextCreationAction[]).filter(
    (action) => contextCreationActions[action].source === route.page.collection,
  );
  return actions.length
    ? html`<nav class="context-create-actions" aria-label=${uiText("creation.related")}>${actions.map(
        (action) =>
          html`<a class="ui-action" href=${contextualCreateHref(action, route.key)}><span aria-hidden="true">+</span> ${uiText(labels[action])}</a>`,
      )}</nav>`
    : nothing;
}
export function recordArtwork(
  entity: EntitySummary,
  fallback: UiIconName,
  className: string,
  loading: "lazy" | "eager" = "eager",
  locationCampaign?: CampaignDataset,
) {
  const portrait = entity.route.startsWith("/characters/");
  const companion = entity.route.startsWith("/companions/");
  const marker =
    locationCampaign && entity.portrait === undefined && entity.icon === undefined
      ? locationMarker(locationCampaign, entity.key, entity.raw)
      : undefined;
  const fallbackContent = marker?.markerIcon
    ? html`<img class="record-marker-icon" src=${marker.markerIcon} alt="" loading=${loading}
        style=${entity.attitudeFilter !== undefined ? `--attitude-filter: ${entity.attitudeFilter}` : nothing} />`
    : marker?.markerSprite
      ? html`<span class=${`record-marker-icon ui-marker-sprite${marker.markerSprite.pixelated ? " is-pixelated" : ""}`}
          style=${`${marker.markerSprite.style}${entity.attitudeFilter !== undefined ? `; --attitude-filter: ${entity.attitudeFilter}` : ""}`}></span>`
      : entity.icon !== undefined
        ? html`<span class="record-visual-glyph"
          style=${!portrait && entity.attitudeFilter !== undefined ? `--attitude-filter: ${entity.attitudeFilter}` : nothing}>${renderStoredIcon(entity.icon)}</span>`
        : portrait
          ? uiArt("fallback-character", { className: "ui-art-fallback" })
          : companion
            ? uiArt("fallback-companion", { className: "ui-art-fallback" })
            : html`<span class="record-visual-glyph"
                style=${entity.attitudeFilter !== undefined ? `--attitude-filter: ${entity.attitudeFilter}` : nothing}>${uiIcon(fallback)}</span>`;
  return artwork({
    source: previewResourceURL(entity.portrait),
    className,
    loading,
    style:
      (portrait || entity.portrait !== undefined) && entity.attitudeRing !== undefined
        ? `--attitude-ring: ${entity.attitudeRing}`
        : undefined,
    fallback: fallbackContent,
  });
}
/** The places containing a location, outermost first; a broken or circular chain stops. */
function containingPlaces(dataset: CampaignDataset, key: string): CampaignRecord[] {
  const places = campaignCollection(dataset, "locations").records,
    chain: CampaignRecord[] = [],
    seen = new Set([key]);
  let parent = text(recordValue(places.find((place) => place.key === key))["parentId"]);
  while (parent && !seen.has(parent) && chain.length < 8) {
    const place = places.find((candidate) => candidate.key === parent);
    if (place === undefined) break;
    seen.add(parent);
    chain.unshift(place);
    parent = text(recordValue(place)["parentId"]);
  }
  return chain;
}
interface ArticleSection {
  readonly heading: string;
  readonly body: string;
}
export function articleSections(
  value: Readonly<Record<string, unknown>>,
): readonly ArticleSection[] {
  const definitions: readonly (readonly [string, readonly string[]])[] = [
    [uiText("Overview"), ["description", "summary", "short"]],
    [uiText("History"), ["history"]],
    [uiText("Details"), ["body", "note", "mapNotes"]],
  ];
  const seen = new Set<string>();
  const result: ArticleSection[] = [];
  for (const [heading, fields] of definitions) {
    for (const field of fields) {
      const body = text(value[field]);
      if (body !== "" && !seen.has(body)) {
        seen.add(body);
        result.push(Object.freeze({ heading, body }));
        break;
      }
    }
  }
  return result;
}
export function articleFacts(
  dataset: CampaignDataset,
  collection: string,
  value: Readonly<Record<string, unknown>>,
): readonly (readonly [string, string | TemplateResult, string?])[] {
  const fields = factDefinitions[collection] ?? [];
  const facts: Array<readonly [string, string | TemplateResult, string?]> = [];
  for (const [label, field, referenceCollection] of fields) {
    const raw = value[field];
    const enumCategory = articleEnumCategory(collection, field);
    const result =
      enumCategory !== undefined
        ? campaignEnumDisplayLabel(dataset, enumCategory, raw)
        : referenceCollection === undefined
          ? printable(raw)
          : articleReferences(dataset, referenceCollection, raw).length
            ? renderArticleReferences(articleReferences(dataset, referenceCollection, raw))
            : "";
    if (result !== "") facts.push([uiSourceLabel(label), result, field]);
  }
  if (collection === "companions") {
    const owner = articleOwner(dataset, value);
    if (owner.length) facts.push([uiText("Owner"), renderArticleReferences(owner)]);
  }
  if (collection === "characters") {
    const rank = characterRankName(dataset, value);
    if (rank !== "") facts.push([uiText("Faction rank"), rank]);
  }
  return facts;
}
function articleEnumCategory(collection: string, field: string) {
  if (collection === "characters" && field === "gender") return "genders" as const;
  if (collection === "characters" && field === "status") return "characterStatuses" as const;
  if (collection === "events" && field === "priority") return "eventPriorities" as const;
  return undefined;
}
function characterRankName(
  dataset: CampaignDataset,
  value: Readonly<Record<string, unknown>>,
): string {
  const factionID = text(value["faction"]);
  const chainID = text(value["rankChain"]);
  const rank = text(value["rank"]);
  if (chainID === "" || rank === "") return "";
  const chain = factionRankChains(dataset, factionID).find(({ id }) => id === chainID);
  return chain === undefined ? rank : `${chain.name} — ${rank}`;
}
function printable(value: unknown): string {
  if (typeof value === "string") return value.trim();
  if (typeof value === "number" && Number.isFinite(value)) return String(value);
  if (typeof value === "boolean") return value ? uiText("Yes") : uiText("No");
  if (Array.isArray(value)) return stringList(value).join(", ");
  return "";
}
const factDefinitions: Readonly<Record<string, readonly (readonly [string, string, string?])[]>> = {
  characters: [
    ["Species", "species"],
    ["Gender", "gender"],
    ["Age", "age"],
    ["Status", "status"],
    ["Faction", "faction", "factions"],
    ["Current location", "location", "locations"],
  ],
  locations: [
    ["Kind", "type"],
    ["Region", "region"],
    ["Parent location", "parentId", "locations"],
  ],
  events: [
    ["Date", "date"],
    ["Session", "sitting"],
    ["Priority", "priority"],
    ["Characters", "characters", "characters"],
    ["Locations", "locations", "locations"],
    ["Leads to", "consequence", "events"],
  ],
  mysteries: [],
  factions: [],
  pantheon: [
    ["Domain", "domain"],
    ["Symbol", "symbol"],
    ["Alignment", "alignment"],
  ],
  artifacts: [
    ["Holder", "ownerCharacterId", "characters"],
    ["Location", "locationId", "locations"],
  ],
  creatures: [
    ["Kind", "kind"],
    ["Found in", "locations", "locations"],
  ],
  historicalEvents: [
    ["Start", "start"],
    ["End", "end"],
    ["Characters", "characters", "characters"],
    ["Locations", "locations", "locations"],
  ],
  companions: [["Species", "species"]],
};
