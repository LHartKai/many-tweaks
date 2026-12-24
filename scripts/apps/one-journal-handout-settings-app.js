import { MODULE_ID } from "../core/constants.js";

const SETTINGS = Object.freeze({
  SOURCE_JOURNAL: "one-journal-source-journal",
  PLAYERS_JOURNAL: "one-journal-players-journal",
  SHARING_MODE: "one-journal-sharing-mode",
  ARCHIVE_JOURNAL: "one-journal-archive-journal",
  OPEN_FOR_GM: "one-journal-open-for-gm",
  EXCLUDED_USERS: "one-journal-excluded-users"
});
const VALID_SHARING_MODES = new Set(["keep", "archive", "delete"]);

const { ApplicationV2, HandlebarsApplicationMixin } = foundry.applications.api;

function localize(key, fallback = key) {
  const value = globalThis.game?.i18n?.localize?.(key);
  return typeof value === "string" && value !== key ? value : fallback;
}
function readSetting(key, fallback) {
  try { return game.settings.get(MODULE_ID, key) ?? fallback; }
  catch { return fallback; }
}
function journalChoices(selected, { includeAll = false, includeBlank = false } = {}) {
  const choices = [];
  if (includeAll) choices.push({
    value: "all",
    label: localize("MANY_TWEAKS.OneJournalHandout.Settings.AllJournals", "All Journals"),
    selected: selected === "all"
  });
  if (includeBlank) choices.push({
    value: "",
    label: localize("MANY_TWEAKS.OneJournalHandout.Settings.SelectJournal", "Select a Journal"),
    selected: selected === ""
  });
  for (const journal of [...(game.journal?.contents ?? [])].sort((a, b) => a.name.localeCompare(b.name))) {
    choices.push({ value: journal.id, label: journal.name, selected: journal.id === selected });
  }
  return choices;
}
function isChecked(value) {
  return value === true || value === "true" || value === "on" || value === 1;
}

export function validateOneJournalHandoutSettings(data = {}) {
  const sourceJournal = data.sourceJournal ?? "all";
  const playersJournal = data.playersJournal ?? "";
  const sharingMode = data.sharingMode ?? "keep";
  const archiveJournal = data.archiveJournal ?? "";

  if (!VALID_SHARING_MODES.has(sharingMode)) return "invalid-sharing-mode";
  if (playersJournal && sourceJournal !== "all" && playersJournal === sourceJournal) {
    return "source-players-same";
  }
  if (sharingMode === "archive") {
    if (!archiveJournal) return "archive-required";
    if (
      archiveJournal === playersJournal
      || (sourceJournal !== "all" && archiveJournal === sourceJournal)
    ) {
      return "archive-must-differ";
    }
  }
  return null;
}

export async function saveOneJournalHandoutSettings(formData = {}) {
  const data = formData?.object ?? formData ?? {};
  const validationError = validateOneJournalHandoutSettings(data);
  if (validationError) {
    const error = new Error(validationError);
    error.code = validationError;
    throw error;
  }

  const excludedValues = data.excludedUsers && typeof data.excludedUsers === "object"
    ? data.excludedUsers
    : {};
  const excludedUserIds = Object.entries(excludedValues)
    .filter(([, value]) => isChecked(value))
    .map(([userId]) => userId);

  await game.settings.set(MODULE_ID, SETTINGS.SOURCE_JOURNAL, data.sourceJournal ?? "all");
  await game.settings.set(MODULE_ID, SETTINGS.PLAYERS_JOURNAL, data.playersJournal ?? "");
  await game.settings.set(MODULE_ID, SETTINGS.SHARING_MODE, data.sharingMode ?? "keep");
  await game.settings.set(MODULE_ID, SETTINGS.ARCHIVE_JOURNAL, data.archiveJournal ?? "");
  await game.settings.set(MODULE_ID, SETTINGS.OPEN_FOR_GM, isChecked(data.openForGM));
  await game.settings.set(MODULE_ID, SETTINGS.EXCLUDED_USERS, excludedUserIds);

  return {
    sourceJournal: data.sourceJournal ?? "all",
    playersJournal: data.playersJournal ?? "",
    sharingMode: data.sharingMode ?? "keep",
    archiveJournal: data.archiveJournal ?? "",
    openForGM: isChecked(data.openForGM),
    excludedUserIds
  };
}

export class OneJournalHandoutSettingsApp extends HandlebarsApplicationMixin(ApplicationV2) {
  static DEFAULT_OPTIONS = {
    id: "many-tweaks-one-journal-handout-settings",
    tag: "form",
    classes: ["many-tweaks", "many-tweaks-one-journal-settings"],
    window: {
      title: "MANY_TWEAKS.OneJournalHandout.Settings.MenuName",
      icon: "fa-solid fa-book-open",
      resizable: true,
      contentClasses: ["standard-form"]
    },
    position: { width: 640, height: 650 },
    actions: {
      closeSettings: OneJournalHandoutSettingsApp.#onCloseSettings
    },
    form: {
      handler: OneJournalHandoutSettingsApp.#onSubmit,
      closeOnSubmit: true
    }
  };

  static PARTS = {
    form: {
      template: "modules/many-tweaks/templates/one-journal-handout-settings.hbs",
      root: true,
      scrollable: [".many-tweaks-one-journal-settings-body"]
    }
  };

  async _prepareContext(options) {
    const context = await super._prepareContext(options);
    const sourceJournal = readSetting(SETTINGS.SOURCE_JOURNAL, "all");
    const playersJournal = readSetting(SETTINGS.PLAYERS_JOURNAL, "");
    const sharingMode = readSetting(SETTINGS.SHARING_MODE, "keep");
    const archiveJournal = readSetting(SETTINGS.ARCHIVE_JOURNAL, "");
    const excluded = new Set(readSetting(SETTINGS.EXCLUDED_USERS, []));
    const users = [...(game.users?.contents ?? game.users ?? [])]
      .filter((user) => !user.isGM)
      .map((user) => ({ id: user.id, name: user.name, excluded: excluded.has(user.id) }))
      .sort((a, b) => a.name.localeCompare(b.name));

    return {
      ...context,
      sourceJournals: journalChoices(sourceJournal, { includeAll: true }),
      playersJournals: journalChoices(playersJournal, { includeBlank: true }),
      archiveJournals: journalChoices(archiveJournal, { includeBlank: true }),
      sharingModes: [
        { value: "keep", label: localize("MANY_TWEAKS.OneJournalHandout.Settings.KeepOriginal", "Keep in source Journal"), selected: sharingMode === "keep" },
        { value: "archive", label: localize("MANY_TWEAKS.OneJournalHandout.Settings.ArchiveOriginal", "Move to archive Journal"), selected: sharingMode === "archive" },
        { value: "delete", label: localize("MANY_TWEAKS.OneJournalHandout.Settings.DeleteOriginal", "Delete from source Journal"), selected: sharingMode === "delete" }
      ],
      openForGM: readSetting(SETTINGS.OPEN_FOR_GM, true),
      users,
      noPlayers: users.length === 0,
      labels: {
        sourceJournal: localize("MANY_TWEAKS.OneJournalHandout.Settings.SourceJournal", "Source Journal"),
        sourceJournalHint: localize("MANY_TWEAKS.OneJournalHandout.Settings.SourceJournalHint", ""),
        playersJournal: localize("MANY_TWEAKS.OneJournalHandout.Settings.PlayersJournal", "Players Journal"),
        playersJournalHint: localize("MANY_TWEAKS.OneJournalHandout.Settings.PlayersJournalHint", ""),
        sharingMode: localize("MANY_TWEAKS.OneJournalHandout.Settings.SharingMode", "What to do with the original page"),
        sharingModeHint: localize("MANY_TWEAKS.OneJournalHandout.Settings.SharingModeHint", ""),
        archiveJournal: localize("MANY_TWEAKS.OneJournalHandout.Settings.ArchiveJournal", "Archive Journal"),
        archiveJournalHint: localize("MANY_TWEAKS.OneJournalHandout.Settings.ArchiveJournalHint", ""),
        openForGM: localize("MANY_TWEAKS.OneJournalHandout.Settings.OpenForGM", "Open the shared page for the GM"),
        openForGMHint: localize("MANY_TWEAKS.OneJournalHandout.Settings.OpenForGMHint", ""),
        excludedUsers: localize("MANY_TWEAKS.OneJournalHandout.Settings.ExcludedUsers", "Players excluded from automatic opening"),
        excludedUsersHint: localize("MANY_TWEAKS.OneJournalHandout.Settings.ExcludedUsersHint", ""),
        excludedUsersDescription: localize("MANY_TWEAKS.OneJournalHandout.Settings.ExcludedUsersDescription", ""),
        players: localize("MANY_TWEAKS.OneJournalHandout.Settings.Players", "Players"),
        noPlayers: localize("MANY_TWEAKS.OneJournalHandout.Settings.NoPlayers", "There are no players in this world."),
        save: localize("MANY_TWEAKS.OneJournalHandout.Settings.SaveSettings", "Save settings"),
        close: localize("MANY_TWEAKS.OneJournalHandout.Settings.Close", "Close")
      }
    };
  }

  static #onCloseSettings(_event) {
    this.close();
  }

  static async #onSubmit(_event, _form, formData) {
    try {
      await saveOneJournalHandoutSettings(formData);
      ui.notifications.info(localize(
        "MANY_TWEAKS.OneJournalHandout.Settings.Saved",
        "One Journal Handout settings saved."
      ));
    } catch (error) {
      globalThis.console?.error?.("Many Tweaks | Could not save One Journal Handout settings.", error);
      const validationMessages = {
        "source-players-same": [
          "MANY_TWEAKS.OneJournalHandout.Settings.Errors.SourcePlayersMustDiffer",
          "The source and players Journals must be different."
        ],
        "archive-required": [
          "MANY_TWEAKS.OneJournalHandout.Settings.Errors.ArchiveRequired",
          "Select an archive Journal when using archive mode."
        ],
        "archive-must-differ": [
          "MANY_TWEAKS.OneJournalHandout.Settings.Errors.ArchiveMustDiffer",
          "The archive Journal must be different from the source and players Journals."
        ],
        "invalid-sharing-mode": [
          "MANY_TWEAKS.OneJournalHandout.Settings.Errors.InvalidSharingMode",
          "Select a valid action for the original page."
        ]
      };
      const [key, fallback] = validationMessages[error?.code]
        ?? ["MANY_TWEAKS.OneJournalHandout.Settings.SaveFailed", "Could not save One Journal Handout settings."];
      ui.notifications.error(localize(key, fallback));
      throw error;
    }
  }
}
