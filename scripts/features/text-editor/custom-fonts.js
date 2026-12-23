const MANAGE_FONTS_ACTION = "many-tweaks-manage-custom-fonts";

function localize(key, fallback) {
  const value = globalThis.game?.i18n?.localize?.(key);
  return typeof value === "string" && value !== key ? value : fallback;
}

export function getNativeFontConfig() {
  return globalThis.foundry?.applications?.settings?.menus?.FontConfig ?? null;
}

export function openNativeFontConfig() {
  const FontConfig = getNativeFontConfig();
  if (typeof FontConfig !== "function") {
    globalThis.ui?.notifications?.error?.(
      localize(
        "MANY_TWEAKS.Features.CustomFonts.FontManagerUnavailable",
        "The Foundry font manager is not available in this version."
      )
    );
    return false;
  }

  new FontConfig().render(true);
  return true;
}

export function addFontManagerEntry(menuConfig, {
  isGM = globalThis.game?.user?.isGM === true,
  openManager = openNativeFontConfig
} = {}) {
  const entries = menuConfig?.fonts?.entries;
  if (!isGM || !Array.isArray(entries)) return false;
  if (entries.some((entry) => entry?.action === MANAGE_FONTS_ACTION)) return false;

  entries.push({
    action: MANAGE_FONTS_ACTION,
    title: localize("MANY_TWEAKS.Features.CustomFonts.ManageFonts", "Manage fonts…"),
    icon: '<i class="fa-solid fa-font" aria-hidden="true"></i>',
    class: "many-tweaks-pm-font-manager-item",
    weight: 0,
    cmd: () => {
      openManager();
      return true;
    }
  });
  return true;
}

export const customFonts = Object.freeze({
  id: "custom-fonts",
  category: "textEditor",
  scope: "world",
  defaultEnabled: false,
  requiresReload: false,
  name: "MANY_TWEAKS.Features.CustomFonts.Name",
  hint: "MANY_TWEAKS.Features.CustomFonts.Hint",
  enable() {
    const dropdownHook = Hooks.on("getProseMirrorMenuDropDowns", (_menu, config) => {
      addFontManagerEntry(config);
    });

    return () => Hooks.off("getProseMirrorMenuDropDowns", dropdownHook);
  }
});
