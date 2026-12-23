import { MODULE_ID } from "./constants.js";
import { featureManager } from "./feature-manager.js";
import { ManyTweaksSettingsApp } from "../apps/settings-app.js";

export function registerSettings() {
  for (const feature of featureManager.getFeatures()) {
    feature.registerSettings?.();

    game.settings.register(MODULE_ID, feature.settingKey, {
      name: feature.name,
      hint: feature.hint,
      scope: feature.scope,
      config: false,
      type: Boolean,
      default: feature.defaultEnabled,
      requiresReload: feature.requiresReload,
      onChange: (enabled) => featureManager.onSettingChanged(feature.id, enabled)
    });
  }

  game.settings.registerMenu(MODULE_ID, "settings", {
    name: "MANY_TWEAKS.Settings.MenuName",
    label: "MANY_TWEAKS.Settings.MenuLabel",
    hint: "MANY_TWEAKS.Settings.MenuHint",
    icon: "fa-solid fa-sliders",
    type: ManyTweaksSettingsApp,
    restricted: false
  });
}
