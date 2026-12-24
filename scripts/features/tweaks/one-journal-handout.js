import { MODULE_ID } from "../../core/constants.js";
import { OneJournalHandoutBlacklistApp } from "../../apps/one-journal-handout-blacklist-app.js";

const SETTINGS = Object.freeze({
  SOURCE_JOURNAL: "one-journal-source-journal",
  PLAYERS_JOURNAL: "one-journal-players-journal",
  SHARING_MODE: "one-journal-sharing-mode",
  ARCHIVE_JOURNAL: "one-journal-archive-journal",
  OPEN_FOR_GM: "one-journal-open-for-gm",
  EXCLUDED_USERS: "one-journal-excluded-users"
});

const FLAG_KEY = "oneJournalHandout";
const SHARE_ACTION = "manyTweaksShareCurrentHandout";
const SHARE_BUTTON_CLASS = "many-tweaks-share-current-handout";
const FRAME_BUTTON_PATCH = Symbol.for("many-tweaks.one-journal.frame-share-button");
const VALID_SHARING_MODES = new Set(["keep", "archive", "delete"]);

function localize(key, fallback = key) {
  const value = game.i18n.localize(key);
  return value === key ? fallback : value;
}

function journalChoices({ includeAll = false, includeBlank = false } = {}) {
  const choices = {};
  if (includeAll) {
    choices.all = localize("MANY_TWEAKS.OneJournalHandout.Settings.AllJournals", "All journals");
  }
  if (includeBlank) {
    choices[""] = localize("MANY_TWEAKS.OneJournalHandout.Settings.SelectJournal", "Select a journal");
  }
  for (const journal of game.journal?.contents ?? []) choices[journal.id] = journal.name;
  return choices;
}

export function registerOneJournalHandoutSettings() {
  const { StringField, ArrayField } = foundry.data.fields;

  game.settings.register(MODULE_ID, SETTINGS.SOURCE_JOURNAL, {
    name: "MANY_TWEAKS.OneJournalHandout.Settings.SourceJournal",
    hint: "MANY_TWEAKS.OneJournalHandout.Settings.SourceJournalHint",
    scope: "world",
    config: true,
    default: "all",
    type: new StringField({
      blank: false,
      choices: () => journalChoices({ includeAll: true })
    })
  });

  game.settings.register(MODULE_ID, SETTINGS.PLAYERS_JOURNAL, {
    name: "MANY_TWEAKS.OneJournalHandout.Settings.PlayersJournal",
    hint: "MANY_TWEAKS.OneJournalHandout.Settings.PlayersJournalHint",
    scope: "world",
    config: true,
    default: "",
    type: new StringField({
      blank: true,
      choices: () => journalChoices({ includeBlank: true })
    })
  });

  game.settings.register(MODULE_ID, SETTINGS.SHARING_MODE, {
    name: "MANY_TWEAKS.OneJournalHandout.Settings.SharingMode",
    hint: "MANY_TWEAKS.OneJournalHandout.Settings.SharingModeHint",
    scope: "world",
    config: true,
    default: "keep",
    type: new StringField({
      blank: false,
      choices: {
        keep: localize("MANY_TWEAKS.OneJournalHandout.Settings.KeepOriginal", "Keep in source Journal"),
        archive: localize("MANY_TWEAKS.OneJournalHandout.Settings.ArchiveOriginal", "Move to archive Journal"),
        delete: localize("MANY_TWEAKS.OneJournalHandout.Settings.DeleteOriginal", "Delete from source Journal")
      }
    })
  });

  game.settings.register(MODULE_ID, SETTINGS.ARCHIVE_JOURNAL, {
    name: "MANY_TWEAKS.OneJournalHandout.Settings.ArchiveJournal",
    hint: "MANY_TWEAKS.OneJournalHandout.Settings.ArchiveJournalHint",
    scope: "world",
    config: true,
    default: "",
    type: new StringField({
      blank: true,
      choices: () => journalChoices({ includeBlank: true })
    })
  });

  game.settings.register(MODULE_ID, SETTINGS.OPEN_FOR_GM, {
    name: "MANY_TWEAKS.OneJournalHandout.Settings.OpenForGM",
    hint: "MANY_TWEAKS.OneJournalHandout.Settings.OpenForGMHint",
    scope: "world",
    config: true,
    default: true,
    type: Boolean
  });

  game.settings.register(MODULE_ID, SETTINGS.EXCLUDED_USERS, {
    scope: "world",
    config: false,
    default: [],
    type: new ArrayField(new StringField(), { initial: [] })
  });

  game.settings.registerMenu(MODULE_ID, SETTINGS.EXCLUDED_USERS, {
    name: "MANY_TWEAKS.OneJournalHandout.Settings.ExcludedUsers",
    label: "MANY_TWEAKS.OneJournalHandout.Settings.ConfigureExcludedUsers",
    hint: "MANY_TWEAKS.OneJournalHandout.Settings.ExcludedUsersHint",
    icon: "fa-solid fa-user-slash",
    restricted: true,
    type: OneJournalHandoutBlacklistApp
  });
}

function getJournalDocument(application) {
  const candidates = [application?.document, application?.object, application?.entry];
  return candidates.find((candidate) => candidate?.documentName === "JournalEntry") ?? null;
}

export function getCurrentJournalPageId(sheet) {
  const currentPageId = sheet?.pageId;
  if (typeof currentPageId === "string" && currentPageId.length > 0) return currentPageId;
  const visiblePages = [...(sheet?.pagesInView ?? [])];
  const activePage = visiblePages.find((element) =>
    element?.classList?.contains?.("active")
    || element?.classList?.contains?.("is-active")
    || element?.getAttribute?.("aria-current") === "page"
  );
  const candidates = activePage ? [activePage, ...visiblePages] : visiblePages;
  return candidates
    .map((element) => element?.dataset?.pageId ?? element?.getAttribute?.("data-page-id"))
    .find((pageId) => typeof pageId === "string" && pageId.length > 0) ?? null;
}

export function isJournalEligibleForSharing(journal, {
  sourceJournalId = "all",
  playersJournalId,
  archiveJournalId = ""
} = {}) {
  if (!journal?.id || (playersJournalId && journal.id === playersJournalId)) return false;
  if (archiveJournalId && journal.id === archiveJournalId) return false;
  return sourceJournalId === "all" || journal.id === sourceJournalId;
}

function getPageFlag(page) {
  if (typeof page?.getFlag === "function") return page.getFlag(MODULE_ID, FLAG_KEY) ?? null;
  return page?.flags?.[MODULE_ID]?.[FLAG_KEY] ?? null;
}

export function findLinkedHandoutPage(journal, sourceJournalId, sourcePageId, purpose = "shared") {
  return [...(journal?.pages ?? [])].find((page) => {
    const flag = getPageFlag(page);
    return flag?.sourceJournalId === sourceJournalId
      && flag?.sourcePageId === sourcePageId
      && (flag?.purpose ?? "shared") === purpose;
  }) ?? null;
}

function nextPageSort(journal) {
  const currentSort = [...(journal?.pages ?? [])].map((page) => Number(page.sort) || 0);
  return (currentSort.length ? Math.max(...currentSort) : 0) + 10_000;
}

export async function createHandoutPageCopy({
  sourceJournal,
  sourcePage,
  destinationJournal,
  purpose = "shared"
}) {
  if (!sourceJournal?.id || !sourcePage?.id || !destinationJournal?.createEmbeddedDocuments) {
    throw new TypeError("A valid source page and destination Journal are required.");
  }

  const data = sourcePage.toObject();
  delete data._id;
  delete data.id;
  data.sort = nextPageSort(destinationJournal);
  data.flags ??= {};
  data.flags[MODULE_ID] ??= {};
  data.flags[MODULE_ID][FLAG_KEY] = {
    sourceJournalId: sourceJournal.id,
    sourcePageId: sourcePage.id,
    purpose
  };

  const [createdPage] = await destinationJournal.createEmbeddedDocuments(
    "JournalEntryPage",
    [data]
  );
  if (!createdPage) throw new Error("Foundry did not return the created Journal page.");
  return createdPage;
}

export function getEligiblePlayerIds(users, excludedUserIds = []) {
  const excluded = new Set(excludedUserIds);
  return [...(users ?? [])]
    .filter((user) => !user.isGM && !excluded.has(user.id))
    .map((user) => user.id);
}

export async function showHandoutToPlayers(page, userIds, showPage) {
  if (!Array.isArray(userIds) || userIds.length === 0) return false;

  const journalCollection = foundry.documents?.collections?.Journal ?? game.journal?.constructor;
  const show = showPage ?? journalCollection?.show?.bind(journalCollection);
  if (typeof show !== "function") throw new Error("The Foundry Journal.show API is unavailable.");

  let eligibleUserIds = userIds;
  const observerPermission = globalThis.CONST?.DOCUMENT_OWNERSHIP_LEVELS?.OBSERVER;
  if (observerPermission !== undefined
    && typeof page?.testUserPermission === "function"
    && typeof game.users?.get === "function") {
    eligibleUserIds = userIds.filter((userId) => {
      const user = game.users.get(userId);
      return Boolean(user && page.testUserPermission(user, observerPermission));
    });
  }

  // Journal.show silently filters users without Observer permission unless force is used.
  // Never treat that as a successful handout, especially before archiving/deleting the source.
  if (eligibleUserIds.length === 0) return false;
  await show(page, { users: eligibleUserIds });
  return true;
}

export async function openHandoutForGM(journal, pageId) {
  const sheet = journal?.sheet;
  if (!sheet || !pageId) return false;

  const JournalEntrySheet = foundry.applications?.sheets?.journal?.JournalEntrySheet;
  if (JournalEntrySheet && sheet instanceof JournalEntrySheet) {
    if (!sheet.rendered) await sheet.render({ force: true });
    await sheet.goToPage(pageId);
    return true;
  }

  if (typeof sheet.render !== "function") return false;
  const singleMode = foundry.appv1?.sheets?.JournalSheet?.VIEW_MODES?.SINGLE;
  await sheet.render(true, { pageId, mode: singleMode });
  return true;
}

async function performShareJournalPage({
  sourceJournal,
  sourcePage,
  playersJournal,
  archiveJournal = null,
  sharingMode = "keep",
  showPage,
  openForGM = false,
  openPageForGM = async () => {}
}) {
  if (!sourceJournal?.id || !sourcePage?.id || !playersJournal?.id) {
    throw new TypeError("The source page, source Journal, and players Journal are required.");
  }
  if (sourceJournal.id === playersJournal.id) {
    throw new Error("The source Journal and players Journal must be different.");
  }
  if (!VALID_SHARING_MODES.has(sharingMode)) {
    throw new RangeError("Unsupported sharing mode: " + sharingMode);
  }
  if (sharingMode === "archive") {
    if (!archiveJournal?.id) throw new Error("An archive Journal must be selected.");
    if (archiveJournal.id === sourceJournal.id || archiveJournal.id === playersJournal.id) {
      throw new Error("The archive Journal must be different from the source and players Journals.");
    }
  }

  if (typeof showPage !== "function") throw new TypeError("A player handout delivery function is required.");

  const existingSharedPage = findLinkedHandoutPage(
    playersJournal, sourceJournal.id, sourcePage.id, "shared"
  );
  let sharedPage = existingSharedPage;
  let createdSharedPage = false;

  if (!sharedPage) {
    sharedPage = await createHandoutPageCopy({
      sourceJournal,
      sourcePage,
      destinationJournal: playersJournal,
      purpose: "shared"
    });
    createdSharedPage = true;
  }

  let createdArchivePage = false;
  if (sharingMode === "archive") {
    const existingArchivePage = findLinkedHandoutPage(
      archiveJournal, sourceJournal.id, sourcePage.id, "archive"
    );

    if (!existingArchivePage) {
      try {
        await createHandoutPageCopy({
          sourceJournal,
          sourcePage,
          destinationJournal: archiveJournal,
          purpose: "archive"
        });
        createdArchivePage = true;
      } catch (error) {
        if (createdSharedPage) {
          await playersJournal.deleteEmbeddedDocuments("JournalEntryPage", [sharedPage.id])
            .catch(() => {});
        }
        throw error;
      }
    }
  }

  try {
    const delivered = await showPage(sharedPage);
    if (delivered === false) throw new Error("The handout was not delivered to any eligible players.");
  } catch (error) {
    if (createdArchivePage) {
      const archivePage = findLinkedHandoutPage(
        archiveJournal, sourceJournal.id, sourcePage.id, "archive"
      );
      if (archivePage) {
        await archiveJournal.deleteEmbeddedDocuments("JournalEntryPage", [archivePage.id])
          .catch(() => {});
      }
    }
    if (createdSharedPage) {
      await playersJournal.deleteEmbeddedDocuments("JournalEntryPage", [sharedPage.id])
        .catch(() => {});
    }
    throw error;
  }

  let sourceDeleted = false;
  let sourceCleanupError = null;
  if (sharingMode === "archive" || sharingMode === "delete") {
    try {
      await sourceJournal.deleteEmbeddedDocuments("JournalEntryPage", [sourcePage.id]);
      sourceDeleted = true;
    } catch (error) {
      // Delivery already succeeded. Keep reporting it as shared, but expose the
      // cleanup failure so the GM knows the original is still in the source Journal.
      sourceCleanupError = error;
    }
  }

  let gmOpenError = null;
  if (openForGM) {
    try {
      await openPageForGM(playersJournal, sharedPage.id);
    } catch (error) {
      // A GM-only navigation failure must not turn a successful player handout
      // into a false "sharing failed" message.
      gmOpenError = error;
    }
  }

  return {
    page: sharedPage,
    alreadyShared: !createdSharedPage,
    sourceDeleted,
    sourceCleanupError,
    gmOpenError,
    archived: sharingMode === "archive"
  };
}


const activeShareKeys = new Set();

/**
 * Serialize share operations for the same source page. This avoids two rapid
 * header clicks racing through the "find existing copy" check and creating
 * duplicate destination pages or deleting the source twice.
 */
export async function shareJournalPage(options = {}) {
  const sourceJournalId = options?.sourceJournal?.id;
  const sourcePageId = options?.sourcePage?.id;
  if (!sourceJournalId || !sourcePageId) return performShareJournalPage(options);

  const key = `${sourceJournalId}:${sourcePageId}`;
  if (activeShareKeys.has(key)) {
    throw new Error("A share operation for this Journal page is already in progress.");
  }

  activeShareKeys.add(key);
  try {
    return await performShareJournalPage(options);
  } finally {
    activeShareKeys.delete(key);
  }
}

function notifyError(error) {
  const key = error?.message === "The players Journal is not configured."
    ? "MANY_TWEAKS.OneJournalHandout.Errors.MissingPlayersJournal"
    : error?.message === "The selected source page could not be found."
      ? "MANY_TWEAKS.OneJournalHandout.Errors.MissingSourcePage"
      : error?.message === "The archive Journal is not configured."
        ? "MANY_TWEAKS.OneJournalHandout.Errors.MissingArchiveJournal"
        : error?.message === "The handout was not delivered to any eligible players."
          ? "MANY_TWEAKS.OneJournalHandout.Errors.NoEligiblePlayers"
          : error?.message === "A share operation for this Journal page is already in progress."
            ? "MANY_TWEAKS.OneJournalHandout.Errors.ShareInProgress"
            : "MANY_TWEAKS.OneJournalHandout.Errors.ShareFailed";
  ui.notifications.error(localize(key, "The handout could not be shared."));
}

async function handleShareAction(sheet, logger) {
  const sourceJournal = getJournalDocument(sheet);
  const sourcePageId = getCurrentJournalPageId(sheet);
  const sourcePage = sourceJournal?.pages?.get?.(sourcePageId)
    ?? [...(sourceJournal?.pages ?? [])].find((page) => page.id === sourcePageId);

  if (!sourcePage) {
    ui.notifications.warn(localize(
      "MANY_TWEAKS.OneJournalHandout.Errors.MissingSourcePage",
      "No Journal page is currently selected."
    ));
    return;
  }

  try {
    const playersJournalId = game.settings.get(MODULE_ID, SETTINGS.PLAYERS_JOURNAL);
    const playersJournal = playersJournalId ? game.journal.get(playersJournalId) : null;
    if (!playersJournal) {
      ui.notifications.error(localize(
        "MANY_TWEAKS.OneJournalHandout.Errors.MissingPlayersJournal",
        "Choose a players Journal in Many Tweaks settings first."
      ));
      return;
    }

    const sharingMode = game.settings.get(MODULE_ID, SETTINGS.SHARING_MODE);
    const archiveJournalId = game.settings.get(MODULE_ID, SETTINGS.ARCHIVE_JOURNAL);
    const archiveJournal = archiveJournalId ? game.journal.get(archiveJournalId) : null;
    if (sharingMode === "archive" && !archiveJournal) {
      ui.notifications.error(localize(
        "MANY_TWEAKS.OneJournalHandout.Errors.MissingArchiveJournal",
        "Choose an archive Journal before using the archive sharing mode."
      ));
      return;
    }

    const excludedUserIds = game.settings.get(MODULE_ID, SETTINGS.EXCLUDED_USERS) ?? [];
    const recipients = getEligiblePlayerIds(game.users, excludedUserIds);
    if (recipients.length === 0) {
      ui.notifications.warn(localize(
        "MANY_TWEAKS.OneJournalHandout.Errors.NoEligiblePlayers",
        "No eligible players are available to receive this handout."
      ));
      return;
    }
    const result = await shareJournalPage({
      sourceJournal,
      sourcePage,
      playersJournal,
      archiveJournal,
      sharingMode,
      showPage: (page) => showHandoutToPlayers(page, recipients),
      openForGM: game.settings.get(MODULE_ID, SETTINGS.OPEN_FOR_GM) === true,
      openPageForGM: openHandoutForGM
    });

    ui.notifications.info(localize(
      result.alreadyShared
        ? "MANY_TWEAKS.OneJournalHandout.Messages.AlreadyShared"
        : "MANY_TWEAKS.OneJournalHandout.Messages.Shared",
      result.alreadyShared
        ? "This handout was already shared; the existing page was opened."
        : "Journal page shared with players."
    ));
    if (result.sourceCleanupError) {
      logger?.warn?.("The handout was delivered, but the original Journal page could not be removed.", result.sourceCleanupError);
      ui.notifications.warn(localize(
        "MANY_TWEAKS.OneJournalHandout.Errors.SourceCleanupFailed",
        "The handout was shared, but the original page could not be archived or deleted."
      ));
    }
    if (result.gmOpenError) {
      logger?.warn?.("The handout was delivered, but its GM view could not be opened.", result.gmOpenError);
      ui.notifications.warn(localize(
        "MANY_TWEAKS.OneJournalHandout.Errors.GMOpenFailed",
        "The handout was shared, but could not be opened in the GM's Journal window."
      ));
    }
  } catch (error) {
    logger?.error?.("Could not share the current Journal page.", error);
    notifyError(error);
  }
}

export function addV2FrameShareButton(application, buttons, logger) {
  if (!Array.isArray(buttons) || !game.user?.isGM) return buttons;
  if (buttons.some((button) => button.action === SHARE_ACTION)) return buttons;
  const journal = getJournalDocument(application);
  if (!journal) return buttons;
  const sourceJournalId = game.settings.get(MODULE_ID, SETTINGS.SOURCE_JOURNAL);
  const playersJournalId = game.settings.get(MODULE_ID, SETTINGS.PLAYERS_JOURNAL);
  const archiveJournalId = game.settings.get(MODULE_ID, SETTINGS.ARCHIVE_JOURNAL);
  if (!isJournalEligibleForSharing(journal, {
    sourceJournalId, playersJournalId, archiveJournalId
  })) return buttons;
  buttons.unshift({
    action: SHARE_ACTION,
    icon: "fa-solid fa-share-nodes",
    label: localize("MANY_TWEAKS.OneJournalHandout.ShareCurrentPage", "Share current page with players"),
    onClick: () => handleShareAction(application, logger)
  });
  return buttons;
}

function installV2FrameShareButton(logger) {
  const Sheet = globalThis.foundry?.applications?.sheets?.journal?.JournalEntrySheet;
  const prototype = Sheet?.prototype;
  const original = prototype?._getFrameButtons;
  if (!prototype || typeof original !== "function" || original[FRAME_BUTTON_PATCH]) return () => {};
  const descriptor = Object.getOwnPropertyDescriptor(prototype, "_getFrameButtons");
  const wrapped = function (...args) {
    const buttons = original.apply(this, args);
    return addV2FrameShareButton(this, buttons, logger);
  };
  Object.defineProperty(wrapped, FRAME_BUTTON_PATCH, { value: true });
  Object.defineProperty(prototype, "_getFrameButtons", {
    configurable: true,
    enumerable: descriptor?.enumerable ?? false,
    writable: true,
    value: wrapped
  });
  return () => {
    if (prototype._getFrameButtons !== wrapped) return;
    if (descriptor) Object.defineProperty(prototype, "_getFrameButtons", descriptor);
    else delete prototype._getFrameButtons;
  };
}

function addV1ShareButton(sheet, buttons, logger) {
  if (!Array.isArray(buttons) || !game.user?.isGM) return;
  if (buttons.some((button) => button.class === SHARE_BUTTON_CLASS)) return;

  const journal = getJournalDocument(sheet);
  if (!journal) return;

  const sourceJournalId = game.settings.get(MODULE_ID, SETTINGS.SOURCE_JOURNAL);
  const playersJournalId = game.settings.get(MODULE_ID, SETTINGS.PLAYERS_JOURNAL);
  const archiveJournalId = game.settings.get(MODULE_ID, SETTINGS.ARCHIVE_JOURNAL);
  if (!isJournalEligibleForSharing(journal, {
    sourceJournalId, playersJournalId, archiveJournalId
  })) return;

  buttons.unshift({
    icon: "fa-solid fa-share-nodes",
    label: "MANY_TWEAKS.OneJournalHandout.ShareCurrentPage",
    class: SHARE_BUTTON_CLASS,
    onclick: () => handleShareAction(sheet, logger)
  });
}

export const oneJournalHandout = Object.freeze({
  id: "one-journal-handout",
  category: "tweaks",
  scope: "world",
  defaultEnabled: false,
  requiresReload: false,
  name: "MANY_TWEAKS.Features.OneJournalHandout.Name",
  hint: "MANY_TWEAKS.Features.OneJournalHandout.Hint",
  registerSettings: registerOneJournalHandoutSettings,

  enable({ logger, addCleanup } = {}) {
    const hookIds = [];
    const restoreFrameButtons = installV2FrameShareButton(logger);
    const cleanup = () => {
      for (const [hookName, hookId] of hookIds) Hooks.off(hookName, hookId);
      hookIds.length = 0;
      restoreFrameButtons();
    };
    addCleanup?.(cleanup);

    const v1Hook = Hooks.on("getJournalSheetHeaderButtons", (sheet, buttons) => {
      addV1ShareButton(sheet, buttons, logger);
    });
    hookIds.push(["getJournalSheetHeaderButtons", v1Hook]);

    return cleanup;
  }
});
