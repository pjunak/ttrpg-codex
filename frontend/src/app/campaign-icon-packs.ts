import { isRecord } from "../core/boundary.js";
import {
  campaignCollection,
  type CampaignDataset,
  type CampaignRecord,
} from "../core/campaign-data.js";
import type { CampaignMutation } from "../core/campaign-mutations.js";
import {
  CustomIconPackError,
  MAX_ALL_PACKS_JSON_BYTES,
  MAX_CUSTOM_ICON_PACKS,
  parseCustomIconPack,
  readStoredCustomIconPacks,
  type CustomIconPack,
} from "../ui/icons/index.js";

export interface CampaignIconPacksSaveDetail {
  readonly expectedRevision: number;
  readonly packs: readonly CustomIconPack[];
}

export class CampaignIconPacksEditError extends Error {
  override readonly name = "CampaignIconPacksEditError";

  constructor(
    message: string,
    readonly kind: "invalid" | "stale" = "invalid",
  ) {
    super(message);
  }
}

export function campaignIconPacksRecord(campaign: CampaignDataset): CampaignRecord | undefined {
  return campaignCollection(campaign, "settings").records.find(({ key }) => key === "iconPacks");
}

export function campaignIconPacks(campaign: CampaignDataset): readonly CustomIconPack[] {
  return readStoredCustomIconPacks(campaignIconPacksRecord(campaign)?.value);
}

export function prepareCampaignIconPacksSave(
  campaign: CampaignDataset,
  detail: CampaignIconPacksSaveDetail,
): CampaignMutation {
  const record = campaignIconPacksRecord(campaign);
  if (!Number.isSafeInteger(detail.expectedRevision) || !Array.isArray(detail.packs)) {
    throw new CampaignIconPacksEditError("custom icon packs update is invalid");
  }
  if (detail.expectedRevision !== (record?.revision ?? 0)) {
    throw new CampaignIconPacksEditError("custom icon packs revision is stale", "stale");
  }
  if (detail.packs.length > MAX_CUSTOM_ICON_PACKS) {
    throw new CampaignIconPacksEditError(
      `At most ${MAX_CUSTOM_ICON_PACKS} custom icon packs are allowed.`,
    );
  }
  const current = record === undefined ? {} : record.value;
  if (!isRecord(current)) {
    throw new CampaignIconPacksEditError("stored icon packs setting is malformed");
  }

  const normalized: CustomIconPack[] = [];
  const ids = new Set<string>();
  for (const candidate of detail.packs) {
    try {
      const parsed = parseCustomIconPack(candidate);
      if (ids.has(parsed.id)) {
        throw new CampaignIconPacksEditError(`Duplicate icon pack ID "${parsed.id}".`);
      }
      ids.add(parsed.id);
      normalized.push(parsed);
    } catch (cause: unknown) {
      if (cause instanceof CampaignIconPacksEditError) throw cause;
      throw new CampaignIconPacksEditError(
        cause instanceof CustomIconPackError ? cause.message : "custom icon pack is invalid",
      );
    }
  }

  const next = Object.freeze({ ...current, packs: Object.freeze(normalized) });
  if (JSON.stringify(next).length > MAX_ALL_PACKS_JSON_BYTES) {
    throw new CampaignIconPacksEditError(
      "Combined custom icon packs exceed the campaign storage limit.",
    );
  }

  return Object.freeze({
    operation: "put",
    collection: "settings",
    key: "iconPacks",
    expectedRevision: detail.expectedRevision,
    value: next,
  });
}
