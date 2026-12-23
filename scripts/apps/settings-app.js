import { MODULE_ID } from "../core/constants.js";
import { featureManager } from "../core/feature-manager.js";
import { FEATURE_CATEGORIES } from "../core/feature-categories.js";
import { logger } from "../core/logger.js";

const { ApplicationV2, HandlebarsApplicationMixin } = foundry.applications.api;

function localize(key, fallback = key) {
  const localized = game.i18n.localize(key);
  return localized === key ? fallback : localized;
}

export class ManyTweaksSettingsApp extends HandlebarsApplicationMixin(ApplicationV2) {
  static DEFAULT_OPTIONS = {
    id: "many-tweaks-settings",
    classes: ["many-tweaks", "many-tweaks-settings"],
    window: {
      title: "Many Tweaks",
      icon: "fa-solid fa-sliders",
      resizable: true
    },
    position: { width: 720, height: 760 },
    actions: {
      toggleFeature: ManyTweaksSettingsApp.#onToggleFeature
    }
  };

  static PARTS = {
    main: {
      template: "modules/many-tweaks/templates/settings.hbs"
    }
  };

  async _prepareContext(options) {
    const context = await super._prepareContext(options);
    const groupedFeatures = new Map();

    for (const feature of featureManager.getFeatures()) {
      if (!groupedFeatures.has(feature.category)) groupedFeatures.set(feature.category, []);

      const enabled = game.settings.get(MODULE_ID, feature.settingKey) === true;
      const canConfigure = feature.scope !== "world" || game.user.isGM;

      groupedFeatures.get(feature.category).push({
        id: feature.id,
        name: localize(feature.name, feature.id),
        description: localize(feature.hint, ""),
        enabled,
        canConfigure,
        stateLabel: localize(
          enabled ? "MANY_TWEAKS.Settings.Enabled" : "MANY_TWEAKS.Settings.Disabled",
          enabled ? "Enabled" : "Disabled"
        ),
        actionLabel: localize(
          enabled ? "MANY_TWEAKS.Settings.DisableFeature" : "MANY_TWEAKS.Settings.EnableFeature",
          enabled ? "Disable" : "Enable"
        ),
        reloadRequired: feature.requiresReload,
        reloadLabel: feature.requiresReload
          ? localize("MANY_TWEAKS.Settings.ReloadRequired", "Requires reload")
          : ""
      });
    }

    const categories = [...groupedFeatures.entries()]
      .map(([id, features]) => {
        const definition = FEATURE_CATEGORIES[id] ?? { label: id, description: "" };
        return {
          id,
          label: localize(definition.label, id),
          description: localize(definition.description, ""),
          features
        };
      })
      .sort((a, b) =>
        (FEATURE_CATEGORIES[a.id]?.order ?? 999) - (FEATURE_CATEGORIES[b.id]?.order ?? 999)
      );

    return {
      ...context,
      title: localize("MANY_TWEAKS.Settings.Title", "Many Tweaks"),
      description: localize(
        "MANY_TWEAKS.Settings.Description",
        "Enable only the improvements you want. Every feature is managed independently."
      ),
      emptyMessage: localize("MANY_TWEAKS.Settings.Empty", "No features have been registered yet."),
      footer: localize(
        "MANY_TWEAKS.Settings.Footer",
        "Changes are saved immediately. Features that require a reload are marked."
      ),
      categories,
      featureCount: featureManager.getFeatures().length
    };
  }

  static async #onToggleFeature(event, target) {
    event.preventDefault();
    const featureId = target.dataset.featureId;
    const feature = featureManager.getFeature(featureId);

    if (!feature) {
      logger.warn(`Settings UI referenced unknown feature "${featureId}".`);
      return;
    }
    if (feature.scope === "world" && !game.user.isGM) {
      ui.notifications.warn(
        localize("MANY_TWEAKS.Settings.GMOnly", "Only the GM can change this setting.")
      );
      return;
    }

    const current = game.settings.get(MODULE_ID, feature.settingKey);
    try {
      await game.settings.set(MODULE_ID, feature.settingKey, !current);
      if (feature.requiresReload) {
        ui.notifications.info(
          localize("MANY_TWEAKS.Settings.ReloadNotice", "Reload Foundry VTT to apply this change.")
        );
      }
      await this.render();
    } catch (error) {
      logger.error(`Could not change feature "${featureId}".`, error);
      ui.notifications.error(
        localize("MANY_TWEAKS.Settings.SaveFailed", "The setting could not be saved.")
      );
    }
  }
}
