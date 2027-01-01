import type {
  CampaignCollectionName,
  CampaignDataset,
  CampaignRecord,
} from "../core/campaign-data.js";
import {
  CampaignMutationHTTPError,
  type CampaignEnumDeleteMutation,
  type CampaignMutation,
  type CampaignMutationResult,
  type CampaignRestore,
} from "../core/campaign-mutations.js";
import { CampaignBundleHTTPError, commitBundle } from "../core/campaign-bundles.js";
import type { MediaKind } from "../core/media.js";
import {
  CampaignAppearanceEditError,
  prepareCampaignAppearanceSave,
} from "./campaign-appearance.js";
import { CampaignIconPacksEditError, prepareCampaignIconPacksSave } from "./campaign-icon-packs.js";
import { BrandingEditError, prepareBrandingSave } from "./campaign-branding.js";
import { CampaignLanguageEditError, prepareCampaignLanguageSave } from "./campaign-language.js";
import { CampaignIdentityEditError, prepareCampaignIdentitySave } from "./campaign-identity.js";
import {
  CampaignMapEditError,
  mapLocationRecord,
  prepareLocalMapImage,
  prepareMapSave,
} from "./campaign-map.js";
import { NotebookError } from "./campaign-notebook.js";
import { CampaignPartyEditError, prepareCampaignPartySave } from "./campaign-party.js";
import {
  CampaignPreparationEditError,
  newEntryVisibility,
  prepareCampaignPreparationSave,
} from "./campaign-preparation.js";
import {
  patchOverwritten,
  prepareCampaignRecordDelete,
  prepareCampaignRecordSave,
  prepareCharacterPatch,
  type CampaignRecordSaveDetail,
} from "./campaign-record-editor.js";
import { CampaignRecordEditError } from "./record-fields.js";
import {
  CampaignSettingsEditError,
  prepareCampaignEnumDelete,
  prepareCampaignEnumSave,
  prepareCampaignEnumStarter,
} from "./campaign-settings.js";
import {
  prepareAddonSidebarSave,
  prepareSidebarSave,
  SidebarEditError,
} from "./campaign-sidebar.js";
import { prepareReveal } from "./hidden-entries.js";
import { prepareTimelineReorder, TimelineEditError } from "./campaign-timeline.js";
import type { CampaignWriteKind, CampaignWrites } from "./campaign-writes.js";
import { attachRecordPicture } from "./record-picture.js";
import { prepareBatch, VaultBatchError } from "./vault-batch.js";
import { prepareEntryNotes } from "./vault-links.js";
import { uiRequestError } from "./ui-errors.js";
import { uiText, type MessageKey } from "./ui-localization.js";

/** What a handler uses for one write. */
export interface CampaignWriteContext {
  /** The campaign as shown when the write's turn came. */
  readonly campaign: CampaignDataset;
  readonly canManage: boolean;
  readonly csrfToken: string;
  readonly signal: AbortSignal;
  commit(mutations: readonly CampaignMutation[]): Promise<readonly CampaignMutationResult[]>;
  /** Reads the campaign again, after another author's change. */
  refresh(): Promise<CampaignDataset>;
  restore(version: CampaignRestore): Promise<readonly CampaignMutationResult[]>;
  deleteEnumItem(mutation: CampaignEnumDeleteMutation): Promise<readonly CampaignMutationResult[]>;
  /** Uploads a media file and returns its URL. */
  upload(kind: MediaKind, target: string, file: File): Promise<string>;
}

/** What the read-back must show before the editor hears that its write succeeded. */
export interface CampaignWriteReceipt {
  readonly results: readonly CampaignMutationResult[];
  /** The record the editor wrote; the answer carries its read-back copy. */
  readonly target?: { readonly collection: CampaignCollectionName; readonly key: string };
  /** Checks the read-back target, which another author may have changed again. */
  readonly check?: (
    current: CampaignRecord,
    result: CampaignMutationResult,
  ) => CampaignWriteFailure | undefined;
  readonly message?: string;
}

interface CampaignWriteFailure {
  readonly message: string;
  readonly conflict?: boolean;
}

interface CampaignWriteHandler<D> {
  /** Whether the write belongs to the campaign owner (a DM). */
  manage(detail: D): boolean;
  /** Prepares and sends the write; undefined when there is nothing to write. */
  write(context: CampaignWriteContext, detail: D): Promise<CampaignWriteReceipt | undefined>;
  /** The editor's message for a failed write. */
  failure(cause: unknown, detail: D): CampaignWriteFailure;
}

type CampaignWriteHandlers = {
  readonly [K in CampaignWriteKind]: CampaignWriteHandler<CampaignWrites[K]>;
};

const maximumNoteAttempts = 4;

const recordSaveConflict =
  "The entry or its relationships changed. Your draft is kept; copy any notes you need, then cancel and reopen to review the current version.";

function entryNoteMutations(
  campaign: CampaignDataset,
  { collection, key, note }: CampaignRecordSaveDetail,
): readonly CampaignMutation[] {
  return note === undefined ? [] : [prepareEntryNotes(campaign, [{ collection, key, note }])];
}

/**
 * A picture belongs to an entry that exists, so a new one is saved first. The
 * entry stays when its picture fails, and the DM hears that it did.
 */
async function createWithPicture(
  context: CampaignWriteContext,
  { portrait: _, ...detail }: CampaignRecordSaveDetail,
  portrait: File,
): Promise<CampaignWriteReceipt> {
  const prepared = prepareCampaignRecordSave(context.campaign, detail, context.canManage);
  const target = { collection: detail.collection, key: detail.key };
  const created = await context.commit([
    ...prepared.mutations,
    ...entryNoteMutations(context.campaign, detail),
  ]);
  try {
    const [entry] = prepared.mutations;
    const saved = created.find(
      ({ collection, key }) => collection === target.collection && key === target.key,
    );
    if (entry?.operation !== "put" || saved === undefined) throw new Error("entry was not saved");
    const pictured = await attachRecordPicture(
      { ...prepared, mutations: [{ ...entry, expectedRevision: saved.afterRevision }] },
      { ...detail, creating: false, portrait },
      context.csrfToken,
      context.signal,
    );
    return { results: await context.commit(pictured.mutations), target };
  } catch {
    context.signal.throwIfAborted();
    return { results: created, target, message: uiText("form.pictureFailed") };
  }
}

/** One handler per write kind: how it is prepared and what its failures mean. */
export const campaignWriteHandlers: CampaignWriteHandlers = {
  record: {
    manage: () => false,
    async write(context, detail) {
      if (detail.creating && detail.portrait instanceof File)
        return createWithPicture(context, detail, detail.portrait);
      const prepared = await attachRecordPicture(
        prepareCampaignRecordSave(context.campaign, detail, context.canManage),
        detail,
        context.csrfToken,
        context.signal,
      );
      return {
        results: await context.commit([
          ...prepared.mutations,
          ...entryNoteMutations(context.campaign, detail),
        ]),
        target: { collection: detail.collection, key: detail.key },
      };
    },
    failure(cause) {
      if (cause instanceof CampaignRecordEditError) {
        if (cause.kind === "stale") return failed(uiText(recordSaveConflict), true);
        return failed(
          cause.field === undefined
            ? uiText("The entry contains a value that cannot be saved.")
            : uiText("{0} contains a value that cannot be saved.", { "0": cause.field.label }),
        );
      }
      if (conflictResponse(cause)) return failed(uiText(recordSaveConflict), true);
      return failed(uiText("The entry could not be saved: {0}", { "0": uiRequestError(cause) }));
    },
  },
  "record-delete": {
    manage: () => false,
    async write(context, detail) {
      const prepared = prepareCampaignRecordDelete(context.campaign, detail);
      return { results: await context.commit(prepared.mutations) };
    },
    failure(cause) {
      if (cause instanceof CampaignRecordEditError)
        return cause.kind === "stale"
          ? failed(
              uiText("The entry changed before it could be deleted. Refresh and try again."),
              true,
            )
          : failed(uiText("The delete request is no longer valid."));
      if (conflictResponse(cause))
        return failed(
          uiText("The entry changed while deleting. Reload its current version and try again."),
          true,
        );
      return failed(uiText("The entry could not be deleted: {0}", { "0": uiRequestError(cause) }));
    },
  },
  "record-patch": {
    manage: () => false,
    async write(context, patch) {
      const collection = patch.collection ?? "characters";
      const prepared = await attachRecordPicture(
        prepareCharacterPatch(context.campaign, patch, context.canManage),
        {
          collection,
          key: patch.base.key,
          expectedRevision: patch.base.revision,
          creating: false,
          fields: patch.fields,
          ...(patch.portrait !== undefined ? { portrait: patch.portrait } : {}),
          ...(patch.visibility !== undefined ? { visibility: patch.visibility } : {}),
        },
        context.csrfToken,
        context.signal,
      );
      const written = prepared.mutations[0];
      return {
        results: await context.commit(prepared.mutations),
        target: { collection, key: patch.base.key },
        check: (current, result) =>
          current.revision > result.afterRevision &&
          written?.operation === "put" &&
          patchOverwritten(patch, written.value, current)
            ? failed(
                uiText(
                  "Your change was saved, but this field changed again elsewhere. Review the current value.",
                ),
                true,
              )
            : undefined,
      };
    },
    failure(cause) {
      return (cause instanceof CampaignRecordEditError && cause.kind === "stale") ||
        conflictResponse(cause)
        ? failed(
            uiText(
              "This field changed elsewhere. Your draft is kept. Review the current value before retrying.",
            ),
            true,
          )
        : failed(uiText("The entry could not be saved: {0}", { "0": uiRequestError(cause) }));
    },
  },
  notebook: {
    manage: () => false,
    async write(context, note) {
      let campaign = context.campaign;
      for (let attempt = 1; ; attempt++) {
        const mutations = note.mutations(campaign, context);
        if (mutations.length === 0) return undefined;
        try {
          return { results: await context.commit(mutations), target: note.entry };
        } catch (cause: unknown) {
          // Someone else saved first: the note goes into the newest version instead.
          if (!conflictResponse(cause) || attempt === maximumNoteAttempts) throw cause;
          campaign = await context.refresh();
        }
      }
    },
    failure(cause) {
      if (cause instanceof NotebookError) return failed(uiText(`notebook.${cause.kind}`));
      return failed(uiText("The entry could not be saved: {0}", { "0": uiRequestError(cause) }));
    },
  },
  "entry-note": {
    manage: () => true,
    async write(context, link) {
      return { results: await context.commit([prepareEntryNotes(context.campaign, [link])]) };
    },
    failure: (cause) =>
      settingFailure(cause, undefined, {
        stale: "preparation.stale",
        invalid: "preparation.invalid",
        failed: "preparation.failed",
      }),
  },
  notes: {
    manage: () => true,
    async write(context, entries) {
      return { results: await context.commit(prepareBatch(context.campaign, entries)) };
    },
    failure(cause) {
      if (cause instanceof VaultBatchError)
        return failed(
          uiText(cause.reason.field === undefined ? "batch.invalid" : "batch.invalidField", {
            name: cause.entry,
            ...(cause.reason.field === undefined ? {} : { field: cause.reason.field.label }),
          }),
        );
      return conflictResponse(cause)
        ? failed(uiText("batch.conflict"), true)
        : failed(uiText("batch.failed", { "0": uiRequestError(cause) }));
    },
  },
  bundle: {
    manage: () => true,
    async write(context, token) {
      await commitBundle(token, context.csrfToken, context.signal);
      return { results: [] };
    },
    failure(cause) {
      return cause instanceof CampaignBundleHTTPError && cause.status < 500
        ? failed(uiText("batch.fileExpired"), true)
        : failed(uiText("batch.fileUnknown", { "0": uiRequestError(cause) }));
    },
  },
  reveal: {
    manage: () => true,
    async write(context, entries) {
      const mutations = prepareReveal(context.campaign, entries);
      if (mutations.length === 0) return undefined;
      return { results: await context.commit(mutations) };
    },
    failure(cause) {
      return conflictResponse(cause)
        ? failed(uiText("dm.revealConflict"), true)
        : failed(uiText("dm.revealFailed", { "0": uiRequestError(cause) }));
    },
  },
  restore: {
    manage: () => false,
    async write(context, version) {
      return {
        results: await context.restore(version),
        target: { collection: version.collection, key: version.key },
      };
    },
    failure(cause) {
      return conflictResponse(cause)
        ? failed(uiText("history.conflict"), true)
        : failed(uiText("history.restoreFailed", { "0": uiRequestError(cause) }));
    },
  },
  enum: {
    manage: () => true,
    async write(context, detail) {
      return { results: await context.commit([prepareCampaignEnumSave(context.campaign, detail)]) };
    },
    failure(cause) {
      if (cause instanceof CampaignSettingsEditError)
        return cause.kind === "stale"
          ? failed(
              uiText(
                "The definition changed. Your draft is kept; copy any notes you need, then cancel and reopen to review the current version.",
              ),
              true,
            )
          : failed(uiText("The definition contains a value that cannot be saved."));
      if (conflictResponse(cause))
        return failed(
          uiText("Settings changed while saving. Reload the current definition and try again."),
          true,
        );
      return failed(
        uiText("The definition could not be saved: {0}", { "0": uiRequestError(cause) }),
      );
    },
  },
  "enum-starter": {
    manage: () => true,
    async write(context, detail) {
      return {
        results: await context.commit([prepareCampaignEnumStarter(context.campaign, detail)]),
      };
    },
    failure(cause) {
      return (cause instanceof CampaignSettingsEditError && cause.kind === "stale") ||
        conflictResponse(cause)
        ? failed(uiText("This category was filled elsewhere. Review the current entries."), true)
        : failed(uiText("The starter set could not be added: {0}", { "0": uiRequestError(cause) }));
    },
  },
  "enum-delete": {
    manage: () => true,
    async write(context, detail) {
      return {
        results: await context.deleteEnumItem(prepareCampaignEnumDelete(context.campaign, detail)),
      };
    },
    failure(cause, detail) {
      if (cause instanceof CampaignSettingsEditError)
        return failed(uiText("The definition changed before it could be deleted."), true);
      if (conflictResponse(cause))
        return failed(
          detail.mode === "reject-if-used"
            ? uiText(
                "The definition is now in use or settings changed. Review the category and try again.",
              )
            : uiText("Settings changed while deleting. Review the category and try again."),
          true,
        );
      return failed(
        uiText("The definition could not be deleted: {0}", { "0": uiRequestError(cause) }),
      );
    },
  },
  appearance: {
    manage: () => true,
    async write(context, detail) {
      return {
        results: await context.commit([prepareCampaignAppearanceSave(context.campaign, detail)]),
      };
    },
    failure(cause) {
      if (cause instanceof CampaignAppearanceEditError)
        return cause.kind === "stale"
          ? failed(
              uiText("Appearance changed elsewhere. Review the current theme and pick again."),
              true,
            )
          : failed(uiText("The appearance setting is invalid."));
      if (conflictResponse(cause))
        return failed(
          uiText("Appearance changed while saving. Review the current theme and try again."),
          true,
        );
      return failed(uiText("Appearance could not be saved: {0}", { "0": uiRequestError(cause) }));
    },
  },
  "icon-packs": {
    manage: () => true,
    async write(context, detail) {
      return {
        results: await context.commit([prepareCampaignIconPacksSave(context.campaign, detail)]),
      };
    },
    failure(cause) {
      if (cause instanceof CampaignIconPacksEditError)
        return cause.kind === "stale"
          ? failed(
              uiText(
                "Custom icon packs changed elsewhere. Review the current packs and try again.",
              ),
              true,
            )
          : failed(cause.message);
      if (conflictResponse(cause))
        return failed(
          uiText("Custom icon packs changed while saving. Review the current packs and try again."),
          true,
        );
      return failed(
        uiText("Custom icon packs could not be saved: {0}", { "0": uiRequestError(cause) }),
      );
    },
  },
  language: {
    manage: () => true,
    async write(context, detail) {
      return {
        results: await context.commit([prepareCampaignLanguageSave(context.campaign, detail)]),
      };
    },
    failure(cause) {
      if (cause instanceof CampaignLanguageEditError)
        return cause.kind === "stale"
          ? failed(
              uiText("Site languages changed elsewhere. Review the current choice and save again."),
              true,
            )
          : failed(uiText("The site language setting is invalid."));
      if (conflictResponse(cause))
        return failed(
          uiText("Site languages changed while saving. Review the current choice and try again."),
          true,
        );
      return failed(
        uiText("Site languages could not be saved: {0}", { "0": uiRequestError(cause) }),
      );
    },
  },
  party: {
    manage: () => true,
    async write(context, detail) {
      return {
        results: await context.commit([prepareCampaignPartySave(context.campaign, detail)]),
      };
    },
    failure: (cause) =>
      settingFailure(cause, cause instanceof CampaignPartyEditError ? cause.kind : undefined, {
        stale: "settings.partyStale",
        invalid: "settings.partyInvalid",
        failed: "settings.partyFailed",
      }),
  },
  preparation: {
    manage: () => true,
    async write(context, detail) {
      return {
        results: await context.commit([prepareCampaignPreparationSave(context.campaign, detail)]),
      };
    },
    failure: (cause) =>
      settingFailure(
        cause,
        cause instanceof CampaignPreparationEditError ? cause.kind : undefined,
        {
          stale: "preparation.stale",
          invalid: "preparation.invalid",
          failed: "preparation.failed",
        },
      ),
  },
  branding: {
    manage: () => true,
    async write(context, detail) {
      let mutation = prepareBrandingSave(context.campaign, detail);
      if (detail.file !== undefined) {
        const logoUrl = await context.upload("branding-logo", "main", detail.file);
        mutation = prepareBrandingSave(context.campaign, { ...detail, logoUrl });
      }
      return { results: await context.commit([mutation]) };
    },
    failure: (cause) =>
      settingFailure(cause, cause instanceof BrandingEditError ? cause.kind : undefined, {
        stale: "branding.stale",
        invalid: "branding.invalid",
        failed: "branding.failed",
      }),
  },
  sidebar: {
    manage: () => true,
    async write(context, detail) {
      const mutations = [prepareSidebarSave(context.campaign, detail)];
      if (detail.addonVisibility !== undefined)
        mutations.push(prepareAddonSidebarSave(context.campaign, detail.addonVisibility));
      return { results: await context.commit(mutations) };
    },
    failure: (cause) =>
      settingFailure(cause, cause instanceof SidebarEditError ? cause.kind : undefined, {
        stale: "sidebar.stale",
        invalid: "sidebar.invalid",
        failed: "sidebar.failed",
      }),
  },
  identity: {
    manage: () => true,
    async write(context, detail) {
      return {
        results: await context.commit([prepareCampaignIdentitySave(context.campaign, detail)]),
      };
    },
    failure: (cause) =>
      settingFailure(cause, cause instanceof CampaignIdentityEditError ? cause.kind : undefined, {
        stale: "dashboard.identityStale",
        invalid: "dashboard.identityInvalid",
        failed: "dashboard.identityFailed",
      }),
  },
  map: {
    // The shared map view and map configuration belong to the campaign owner.
    manage: (detail) => detail.kind === "view" || detail.kind === "config",
    async write(context, detail) {
      return {
        results: await context.commit([
          prepareMapSave(
            context.campaign,
            detail,
            newEntryVisibility(context.campaign, "locations", context.canManage),
          ),
        ]),
      };
    },
    failure: mapFailure,
  },
  "map-upload": {
    manage: (detail) => detail.parentId === null,
    async write(context, { parentId, expectedRevision, file }) {
      if (
        parentId !== null &&
        mapLocationRecord(context.campaign, parentId)?.revision !== expectedRevision
      )
        throw new CampaignMapEditError("stale");
      const url = await context.upload(
        parentId === null ? "world-map" : "location-map",
        parentId ?? "main",
        file,
      );
      return {
        results:
          parentId === null
            ? []
            : await context.commit([
                prepareLocalMapImage(context.campaign, parentId, expectedRevision, url),
              ]),
      };
    },
    failure: mapFailure,
  },
  timeline: {
    manage: () => false,
    async write(context, draft) {
      const mutations = prepareTimelineReorder(context.campaign, draft);
      return mutations.length === 0 ? undefined : { results: await context.commit(mutations) };
    },
    failure(cause) {
      const kind = cause instanceof TimelineEditError ? cause.kind : undefined;
      const stale = kind === "stale" || (kind === undefined && conflictResponse(cause));
      return failed(
        uiText(
          stale
            ? "timeline.stale"
            : kind === "limit"
              ? "timeline.limit"
              : kind === undefined
                ? "timeline.failed"
                : "timeline.invalid",
        ),
        stale,
      );
    },
  },
};

function conflictResponse(cause: unknown): boolean {
  return cause instanceof CampaignMutationHTTPError && cause.status === 409;
}

function failed(message: string, conflict = false): CampaignWriteFailure {
  return conflict ? { message, conflict } : { message };
}

function mapFailure(cause: unknown): CampaignWriteFailure {
  const conflict =
    (cause instanceof CampaignMapEditError && cause.kind === "stale") || conflictResponse(cause);
  return failed(uiText(conflict ? "map.stale" : "map.saveFailed"), conflict);
}

/** A settings record's failure, where `kind` is its edit error's kind, if any. */
function settingFailure(
  cause: unknown,
  kind: string | undefined,
  messages: {
    readonly stale: MessageKey;
    readonly invalid: MessageKey;
    readonly failed: MessageKey;
  },
): CampaignWriteFailure {
  if (kind === "stale" || (kind === undefined && conflictResponse(cause)))
    return failed(uiText(messages.stale), true);
  return failed(uiText(kind === undefined ? messages.failed : messages.invalid));
}
