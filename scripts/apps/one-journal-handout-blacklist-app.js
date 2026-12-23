import { MODULE_ID } from "../core/constants.js";

const BLACKLIST_SETTING = "one-journal-excluded-users";
const { ApplicationV2, HandlebarsApplicationMixin } = foundry.applications.api;

export class OneJournalHandoutBlacklistApp extends HandlebarsApplicationMixin(ApplicationV2) {
  static DEFAULT_OPTIONS = {
    id: "many-tweaks-one-journal-handout-excluded-users",
    tag: "form",
    classes: ["many-tweaks", "many-tweaks-one-journal-handout-blacklist"],
    window: {
      title: "MANY_TWEAKS.OneJournalHandout.Settings.ExcludedUsers",
      icon: "fa-solid fa-user-slash",
      resizable: true,
      contentClasses: ["standard-form"]
    },
    position: { width: 440, height: 520 },
    form: {
      handler: OneJournalHandoutBlacklistApp.#onSubmit,
      closeOnSubmit: true
    }
  };

  static PARTS = {
    form: {
      template: "modules/many-tweaks/templates/one-journal-handout-blacklist.hbs",
      root: true
    }
  };

  async _prepareContext(options) {
    const context = await super._prepareContext(options);
    const excluded = new Set(game.settings.get(MODULE_ID, BLACKLIST_SETTING) ?? []);
    const users = [...game.users]
      .filter((user) => !user.isGM)
      .map((user) => ({
        id: user.id,
        name: user.name,
        excluded: excluded.has(user.id)
      }))
      .sort((a, b) => a.name.localeCompare(b.name));

    return {
      ...context,
      users,
      empty: users.length === 0
    };
  }

  static async #onSubmit(_event, _form, formData) {
    const selected = formData.object?.excludedUsers ?? {};
    const excluded = Object.entries(selected)
      .filter(([, value]) => value === true || value === "true" || value === "on")
      .map(([userId]) => userId);
    await game.settings.set(MODULE_ID, BLACKLIST_SETTING, excluded);
  }
}
