import { MODULE_ID } from "../core/constants.js";
import { featureManager } from "../core/feature-manager.js";
import { FEATURE_CATEGORIES } from "../core/feature-categories.js";
import { logger } from "../core/logger.js";

const { ApplicationV2, HandlebarsApplicationMixin } = foundry.applications.api;

function localize(key, fallback = key) {
  const localized = game.i18n.localize(key);
  return localized === key ? fallback : localized;
}

function normalizeSearchText(value) {
  return String(value ?? "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLocaleLowerCase();
}

export class ManyTweaksSettingsApp extends HandlebarsApplicationMixin(ApplicationV2) {
  #searchRoot = null;

  #searchHandler = (event) => {
    if (event.target?.matches?.("[data-feature-search]")) {
      this.#filterFeatures(event.target.value);
    }
  };

  static DEFAULT_OPTIONS = {
    id: "many-tweaks-settings",
    classes: ["many-tweaks", "many-tweaks-settings"],
    window: {
      title: "Many Tweaks",
      icon: "fa-solid fa-sliders",
      resizable: true
    },
    position: { width: 820, height: 780 },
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
    let enabledFeatureCount = 0;

    for (const feature of featureManager.getFeatures()) {
      if (!groupedFeatures.has(feature.category)) groupedFeatures.set(feature.category, []);

      const enabled = game.settings.get(MODULE_ID, feature.settingKey) === true;
      if (enabled) enabledFeatureCount += 1;

      const canConfigure = feature.scope !== "world" || game.user.isGM;
      const name = localize(feature.name, feature.id);
      const description = localize(feature.hint, "");

      groupedFeatures.get(feature.category).push({
        id: feature.id,
        name,
        description,
        searchText: normalizeSearchText(`${name} ${description} ${feature.id}`),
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
          : "",
        permissionLabel: feature.scope === "world" && !canConfigure
          ? localize("MANY_TWEAKS.Settings.GMOnlyTag", "GM only")
          : ""
      });
    }

    const categories = [...groupedFeatures.entries()]
      .map(([id, features]) => {
        const definition = FEATURE_CATEGORIES[id] ?? {
          label: id,
          description: "",
          icon: "fa-solid fa-grid-2"
        };
        return {
          id,
          label: localize(definition.label, id),
          description: localize(definition.description, ""),
          icon: definition.icon,
          featureCount: features.length,
          enabledCount: features.filter((feature) => feature.enabled).length,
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
        "Enable only the improvements you want."
      ),
      emptyMessage: localize("MANY_TWEAKS.Settings.Empty", "No features have been registered yet."),
      searchPlaceholder: localize("MANY_TWEAKS.Settings.SearchPlaceholder", "Search features..."),
      searchHint: localize("MANY_TWEAKS.Settings.SearchHint", "Filter by name or description"),
      searchEmpty: localize("MANY_TWEAKS.Settings.SearchEmpty", "No features match your search."),
      enabledSummary: localize("MANY_TWEAKS.Settings.EnabledSummary", "features enabled"),
      footer: localize(
        "MANY_TWEAKS.Settings.Footer",
        "Changes are saved immediately. Features that require a reload are marked."
      ),
      enabledFeatureCount,
      categories,
      featureCount: featureManager.getFeatures().length
    };
  }

  async _onRender(context, options) {
    await super._onRender(context, options);
    this.#searchRoot?.removeEventListener("input", this.#searchHandler);
    this.#searchRoot = this.element;
    this.#searchRoot?.addEventListener("input", this.#searchHandler);
  }

  _onClose(options) {
    this.#searchRoot?.removeEventListener("input", this.#searchHandler);
    this.#searchRoot = null;
    return super._onClose(options);
  }

  #filterFeatures(value) {
    if (!this.#searchRoot) return;

    const query = normalizeSearchText(value).trim();
    let visibleCount = 0;

    for (const card of this.#searchRoot.querySelectorAll("[data-feature-card]")) {
      const matches = !query || normalizeSearchText(card.dataset.search).includes(query);
      card.hidden = !matches;
      if (matches) visibleCount += 1;
    }

    for (const category of this.#searchRoot.querySelectorAll("[data-feature-category]")) {
      category.hidden = !category.querySelector("[data-feature-card]:not([hidden])");
    }

    const noResults = this.#searchRoot.querySelector("[data-search-empty]");
    if (noResults) noResults.hidden = !query || visibleCount > 0;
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
