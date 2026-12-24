import { MODULE_ID } from "../core/constants.js";
import { featureManager } from "../core/feature-manager.js";
import { FEATURE_CATEGORIES } from "../core/feature-categories.js";
import { logger } from "../core/logger.js";
import { openNativeFontConfig } from "../features/text-editor/custom-fonts.js";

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
  #activeCategory = null;

  #searchHandler = (event) => {
    if (event.target?.matches?.("[data-feature-search]")) {
      this.#filterFeatures(event.target.value);
    }
  };

  #categoryClickHandler = (event) => {
    const button = event.target?.closest?.("[data-feature-category-tab]");
    if (!button || !this.#searchRoot?.contains(button) || button.hidden) return;

    event.preventDefault();
    this.#activeCategory = button.dataset.featureCategoryTab;
    this.#syncCategoryPanels();
  };

  static DEFAULT_OPTIONS = {
    id: "many-tweaks-settings",
    classes: ["many-tweaks", "many-tweaks-settings"],
    window: {
      title: "Many Tweaks",
      icon: "fa-solid fa-sliders",
      resizable: true
    },
    position: { width: 820, height: 740 },
    actions: {
      toggleFeature: ManyTweaksSettingsApp.#onToggleFeature,
      manageCustomFonts: ManyTweaksSettingsApp.#onManageCustomFonts
    }
  };

  static PARTS = {
    main: {
      template: "modules/many-tweaks/templates/settings.hbs",
      scrollable: [".many-tweaks-settings-panels"]
    }
  };

  async _prepareContext(options) {
    const context = await super._prepareContext(options);
    const groupedFeatures = new Map();
    let enabledFeatureCount = 0;

    for (const feature of featureManager.getFeatures()) {
      if (!groupedFeatures.has(feature.category)) groupedFeatures.set(feature.category, []);

      let enabled = false;
      try {
        enabled = game.settings.get(MODULE_ID, feature.settingKey) === true;
      } catch (error) {
        logger.warn(`Could not read setting for feature "${feature.id}" while rendering settings.`, error);
      }
      if (enabled) enabledFeatureCount += 1;

      const canConfigure = feature.scope !== "world" || game.user.isGM;
      const runtimeStatus = featureManager.getFeatureStatus(feature.id);
      const runtimeLabels = {
        active: ["MANY_TWEAKS.Settings.RuntimeActive", "Running", "is-active"],
        disabled: ["MANY_TWEAKS.Settings.RuntimeInactive", "Not running", "is-inactive"],
        "not-initialized": ["MANY_TWEAKS.Settings.RuntimeNotInitialized", "Not initialized", "is-pending"],
        "activation-error": ["MANY_TWEAKS.Settings.RuntimeActivationFailed", "Activation failed", "is-error"],
        "cleanup-error": ["MANY_TWEAKS.Settings.RuntimeCleanupFailed", "Cleanup failed — still running", "is-error"],
        "pending-reload-enable": ["MANY_TWEAKS.Settings.RuntimePendingEnable", "Enable after reload", "is-pending"],
        "pending-reload-disable": ["MANY_TWEAKS.Settings.RuntimePendingDisable", "Disable after reload", "is-pending"]
      };
      const [runtimeKey, runtimeFallback, runtimeClass] = runtimeLabels[runtimeStatus.status]
        ?? runtimeLabels["not-initialized"];
      const name = localize(feature.name, feature.id);
      const description = localize(feature.hint, "");

      groupedFeatures.get(feature.category).push({
        id: feature.id,
        name,
        description,
        searchText: normalizeSearchText(`${name} ${description} ${feature.id}`),
        enabled,
        canConfigure,
        runtimeStatusLabel: localize(runtimeKey, runtimeFallback),
        runtimeStatusClass: runtimeClass,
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
          : "",
        canManageFonts: feature.id === "custom-fonts" && game.user.isGM,
        manageFontsLabel: localize("MANY_TWEAKS.Features.CustomFonts.ManageFonts", "Manage fonts…")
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

    if (!categories.some((category) => category.id === this.#activeCategory)) {
      this.#activeCategory = categories[0]?.id ?? null;
    }
    for (const category of categories) {
      category.active = category.id === this.#activeCategory;
    }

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
    this.#searchRoot?.removeEventListener("click", this.#categoryClickHandler);

    this.#searchRoot = this.element;
    this.#searchRoot?.addEventListener("input", this.#searchHandler);
    this.#searchRoot?.addEventListener("click", this.#categoryClickHandler);
    this.#syncCategoryPanels();
  }

  _onClose(options) {
    this.#searchRoot?.removeEventListener("input", this.#searchHandler);
    this.#searchRoot?.removeEventListener("click", this.#categoryClickHandler);
    this.#searchRoot = null;
    return super._onClose(options);
  }

  #syncCategoryPanels() {
    if (!this.#searchRoot) return;

    const tabs = [...this.#searchRoot.querySelectorAll("[data-feature-category-tab]")];
    const visibleTabs = tabs.filter((tab) => !tab.hidden);
    if (!visibleTabs.some((tab) => tab.dataset.featureCategoryTab === this.#activeCategory)) {
      this.#activeCategory = visibleTabs[0]?.dataset.featureCategoryTab ?? null;
    }

    for (const tab of tabs) {
      const active = tab.dataset.featureCategoryTab === this.#activeCategory && !tab.hidden;
      tab.classList.toggle("is-active", active);
      tab.setAttribute("aria-selected", String(active));
      tab.tabIndex = active ? 0 : -1;
    }

    for (const panel of this.#searchRoot.querySelectorAll("[data-feature-category-panel]")) {
      const active = panel.dataset.featureCategoryPanel === this.#activeCategory
        && !panel.dataset.noMatches;
      panel.hidden = !active;
      panel.classList.toggle("is-active", active);
    }
  }

  #filterFeatures(value) {
    if (!this.#searchRoot) return;

    const query = normalizeSearchText(value).trim();
    let visibleCount = 0;

    for (const panel of this.#searchRoot.querySelectorAll("[data-feature-category-panel]")) {
      let categoryCount = 0;
      for (const card of panel.querySelectorAll("[data-feature-card]")) {
        const matches = !query || normalizeSearchText(card.dataset.search).includes(query);
        card.hidden = !matches;
        if (matches) {
          visibleCount += 1;
          categoryCount += 1;
        }
      }

      panel.dataset.noMatches = categoryCount === 0 ? "true" : "";
      const tab = this.#searchRoot.querySelector(
        `[data-feature-category-tab="${panel.dataset.featureCategoryPanel}"]`
      );
      if (tab) tab.hidden = categoryCount === 0;
    }

    const noResults = this.#searchRoot.querySelector("[data-search-empty]");
    if (noResults) noResults.hidden = !query || visibleCount > 0;
    this.#syncCategoryPanels();
  }

  static async #onManageCustomFonts(event) {
    event.preventDefault();
    openNativeFontConfig();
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

    try {
      const current = game.settings.get(MODULE_ID, feature.settingKey);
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
