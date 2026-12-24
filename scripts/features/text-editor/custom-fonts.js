import { MODULE_ID } from "../../core/constants.js";

const SETTINGS_MENU_KEY = "custom-fonts";
const DEFAULT_FONT_SETTING = "fonts";

function copyDefinitions(value) {
  if (!value || typeof value !== "object" || Array.isArray(value)) return {};
  return JSON.parse(JSON.stringify(value));
}

export function getNativeFontConfig() {
  return globalThis.foundry?.applications?.settings?.menus?.FontConfig ?? null;
}

export function registerCustomFontsSettingsMenu() {
  const FontConfig = getNativeFontConfig();
  if (typeof FontConfig !== "function") return false;
  game.settings.registerMenu(MODULE_ID, SETTINGS_MENU_KEY, {
    name: "MANY_TWEAKS.Features.CustomFonts.Name",
    label: "MANY_TWEAKS.Features.CustomFonts.ManageFonts",
    hint: "MANY_TWEAKS.Features.CustomFonts.SettingsMenuHint",
    icon: "fa-solid fa-font",
    restricted: true,
    type: FontConfig
  });
  return true;
}

export async function loadChangedFontDefinitions(definitions, previous = {}, FontConfig = getNativeFontConfig()) {
  if (typeof FontConfig?.loadFont !== "function") return { loaded: [], failed: [] };
  const next = definitions && typeof definitions === "object" ? definitions : {};
  const before = previous && typeof previous === "object" ? previous : {};
  const loaded = [];
  const failed = [];
  for (const [family, definition] of Object.entries(next)) {
    if (!family || !definition || typeof definition !== "object") continue;
    if (JSON.stringify(before[family]) === JSON.stringify(definition)) continue;
    try {
      const success = await FontConfig.loadFont(family, definition);
      if (success) loaded.push(family);
      else failed.push(family);
    } catch (error) {
      failed.push(family);
      globalThis.console?.warn?.(`[Many Tweaks] Could not load the world font "${family}".`, error);
    }
  }
  return { loaded, failed };
}

function readWorldFontDefinitions() {
  const settingKey = getNativeFontConfig()?.SETTING ?? DEFAULT_FONT_SETTING;
  try { return game.settings.get("core", settingKey) ?? {}; }
  catch { return {}; }
}

function isFontSettingUpdate(setting, settingKey) {
  const expected = `core.${settingKey}`;
  const candidates = [setting?.key, setting?._source?.key, setting?.id, setting?._id];
  return candidates.includes(settingKey) || candidates.includes(expected)
    || (setting?.namespace === "core" && setting?.key === settingKey);
}

export function registerCustomFontsRuntime() {
  let previousDefinitions = null;
  const handleReady = () => {
    previousDefinitions = copyDefinitions(readWorldFontDefinitions());
  };
  const handleSettingUpdate = async (setting) => {
    const FontConfig = getNativeFontConfig();
    if (!FontConfig) return;
    const settingKey = FontConfig.SETTING ?? DEFAULT_FONT_SETTING;
    if (!isFontSettingUpdate(setting, settingKey)) return;
    const nextDefinitions = copyDefinitions(readWorldFontDefinitions());
    const result = await loadChangedFontDefinitions(nextDefinitions, previousDefinitions ?? {}, FontConfig);
    previousDefinitions = nextDefinitions;
    if (result.failed.length) {
      globalThis.console?.warn?.("[Many Tweaks] Some world fonts could not be refreshed:", result.failed);
    }
  };

  const readyHook = Hooks.on("ready", handleReady);
  const updateHook = Hooks.on("updateSetting", handleSettingUpdate);
  return () => {
    Hooks.off("ready", readyHook);
    Hooks.off("updateSetting", updateHook);
  };
}
