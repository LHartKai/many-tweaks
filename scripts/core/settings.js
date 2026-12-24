import { MODULE_ID } from "./constants.js";
import { featureManager } from "./feature-manager.js";
import { ManyTweaksSettingsApp } from "../apps/settings-app.js";
import { registerCustomFontsSettingsMenu, registerCustomFontsRuntime } from "../features/text-editor/custom-fonts.js";

function registerMainSettingsMenu() {
  try {
    game.settings.registerMenu(MODULE_ID, "settings", {
      name: "MANY_TWEAKS.Settings.MenuName",
      label: "MANY_TWEAKS.Settings.MenuLabel",
      hint: "MANY_TWEAKS.Settings.MenuHint",
      icon: "fa-solid fa-sliders",
      type: ManyTweaksSettingsApp,
      restricted: false
    });
  } catch (error) {
    console.error("[Many Tweaks] Could not register the main settings menu.", error);
  }
}

export function registerSettings() {
  // Keep Configure Features first in the module's Settings tab.
  registerMainSettingsMenu();

  for (const feature of featureManager.getFeatures()) {
    try {
      feature.registerSettings?.();
    } catch (error) {
      console.error(`[Many Tweaks] Could not register additional settings for "${feature.id}".`, error);
    }
    try {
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
    } catch (error) {
      console.error(`[Many Tweaks] Could not register the toggle for "${feature.id}".`, error);
    }
  }

  try {
    registerCustomFontsSettingsMenu();
    registerCustomFontsRuntime();
  } catch (error) {
    console.error("[Many Tweaks] Could not register Custom Fonts settings or runtime.", error);
  }
}
