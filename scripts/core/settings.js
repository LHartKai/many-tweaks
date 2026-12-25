import { MODULE_ID } from "./constants.js";
import { featureManager } from "./feature-manager.js";
import { registerCustomFontsSettingsMenu, registerCustomFontsRuntime } from "../features/text-editor/custom-fonts.js";

export function registerSettings() {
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
        config: true,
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
