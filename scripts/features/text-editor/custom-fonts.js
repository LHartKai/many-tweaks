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

  try {
    const application = new FontConfig();
    const rendered = application.render({ force: true });
    if (rendered && typeof rendered.then === "function") {
      rendered.catch((error) => {
        globalThis.console?.error?.("Many Tweaks | Could not open the Foundry Font Config.", error);
        globalThis.ui?.notifications?.error?.(
          localize("MANY_TWEAKS.Features.CustomFonts.FontManagerUnavailable", "The Foundry font manager could not be opened.")
        );
      });
    }
    return true;
  } catch (error) {
    globalThis.console?.error?.("Many Tweaks | Could not create the Foundry Font Config.", error);
    globalThis.ui?.notifications?.error?.(
      localize("MANY_TWEAKS.Features.CustomFonts.FontManagerUnavailable", "The Foundry font manager could not be opened.")
    );
    return false;
  }
}

export function addFontManagerEntry(menuConfig, {
  isGM = globalThis.game?.user?.isGM === true,
  openManager = openNativeFontConfig
} = {}) {
  const entries = menuConfig?.fonts?.entries;
  if (!isGM || !Array.isArray(entries)) return false;
  if (entries.some((entry) => entry?.action === MANAGE_FONTS_ACTION)) return false;

  const nextGroup = entries.reduce((maximum, entry) =>
    Math.max(maximum, Number(entry?.group) || 0), 0) + 1;
  entries.push({
    action: MANAGE_FONTS_ACTION,
    title: localize("MANY_TWEAKS.Features.CustomFonts.ManageFonts", "Manage fonts…"),
    icon: '<i class="fa-solid fa-font" aria-hidden="true"></i>',
    class: "many-tweaks-pm-font-manager-item",
    group: nextGroup,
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
  enable({ addCleanup } = {}) {
    let dropdownHook = null;
    const cleanup = () => {
      if (dropdownHook !== null) Hooks.off("getProseMirrorMenuDropDowns", dropdownHook);
    };
    addCleanup?.(cleanup);
    dropdownHook = Hooks.on("getProseMirrorMenuDropDowns", (_menu, config) => {
      addFontManagerEntry(config);
    });
    return cleanup;
  }
});
