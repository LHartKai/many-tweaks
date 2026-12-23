import { MODULE_ID } from "../../core/constants.js";

const SETTING_KEY = "folder-structure-padding";
const BODY_CLASS = "many-tweaks-better-folder-structure";
const CSS_VARIABLE = "--many-tweaks-folder-padding";
const MIN_PADDING = 1;
const MAX_PADDING = 10;
const DEFAULT_PADDING = 4;

let activeController = null;

function normalizePadding(value) {
  const parsed = Number(value);
  if (!Number.isFinite(parsed)) return DEFAULT_PADDING;
  return Math.min(MAX_PADDING, Math.max(MIN_PADDING, Math.round(parsed)));
}

function getSettingValue() {
  try {
    return normalizePadding(game.settings.get(MODULE_ID, SETTING_KEY));
  } catch {
    return DEFAULT_PADDING;
  }
}

function applyToDocument(targetDocument, value) {
  const root = targetDocument?.documentElement;
  const body = targetDocument?.body;
  if (!root?.style || !body?.classList) return;
  body.classList.add(BODY_CLASS);
  root.style.setProperty(CSS_VARIABLE, `${normalizePadding(value)}px`);
}

export function updateFolderStructurePadding(value) {
  activeController?.update(value);
}

export function registerBetterFolderStructureSettings() {
  game.settings.register(MODULE_ID, SETTING_KEY, {
    name: "MANY_TWEAKS.Features.BetterFolderStructure.Settings.Padding",
    hint: "MANY_TWEAKS.Features.BetterFolderStructure.Settings.PaddingHint",
    scope: "world",
    config: true,
    type: Number,
    range: { min: MIN_PADDING, max: MAX_PADDING, step: 1 },
    default: DEFAULT_PADDING,
    onChange: updateFolderStructurePadding
  });
}

export const betterFolderStructure = Object.freeze({
  id: "better-folder-structure",
  category: "coreCss",
  scope: "world",
  defaultEnabled: false,
  requiresReload: false,
  name: "MANY_TWEAKS.Features.BetterFolderStructure.Name",
  hint: "MANY_TWEAKS.Features.BetterFolderStructure.Hint",
  registerSettings: registerBetterFolderStructureSettings,
  enable({ addCleanup } = {}) {
    const originalValues = new Map();
    let active = true;
    let renderHook = null;
    const trackDocument = (targetDocument) => {
      if (!active || !targetDocument?.documentElement?.style || originalValues.has(targetDocument)) return;
      const rootStyle = targetDocument.documentElement.style;
      originalValues.set(targetDocument, {
        value: rootStyle.getPropertyValue(CSS_VARIABLE),
        priority: rootStyle.getPropertyPriority(CSS_VARIABLE),
        hadClass: targetDocument.body?.classList.contains(BODY_CLASS) === true
      });
      applyToDocument(targetDocument, getSettingValue());
    };
    const update = (value) => {
      if (!active) return;
      for (const targetDocument of originalValues.keys()) applyToDocument(targetDocument, value);
    };
    activeController = { update };
    const cleanup = () => {
      active = false;
      if (renderHook !== null) Hooks.off("renderApplicationV2", renderHook);
      for (const [targetDocument, original] of originalValues) {
        const rootStyle = targetDocument.documentElement.style;
        if (original.value) rootStyle.setProperty(CSS_VARIABLE, original.value, original.priority);
        else rootStyle.removeProperty(CSS_VARIABLE);
        if (!original.hadClass) targetDocument.body?.classList.remove(BODY_CLASS);
      }
      originalValues.clear();
      if (activeController?.update === update) activeController = null;
    };
    addCleanup?.(cleanup);
    trackDocument(globalThis.document);
    renderHook = Hooks.on("renderApplicationV2", (application, element) => {
      trackDocument(element?.ownerDocument ?? application?.element?.ownerDocument);
    });
    return cleanup;
  }
});
