import type { BrowserContributionDescriptor } from "./generation-manager.js";

/** Translated manifest texts by add-on; the browser catalog store provides them. */
export interface ContributionTranslations {
  manifestText(addonId: string, key: string, locale: string): string | undefined;
}

/**
 * A contribution's label in `locale`: its add-on catalog's translation when
 * given, else the English `label`. IDs and route identities never depend on
 * locale.
 */
export function activeContributionLabel(
  active: {
    readonly addonId: string;
    readonly descriptor: Pick<BrowserContributionDescriptor, "id" | "label">;
  },
  locale: string,
  translations?: ContributionTranslations,
): string {
  return (
    translations?.manifestText(
      active.addonId,
      `manifest.contribution.${active.descriptor.id}.label`,
      locale,
    ) ?? active.descriptor.label
  );
}
