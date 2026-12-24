import { MODULE_ID } from "../../core/constants.js";
import { getApplicationElement, getOpenApplications } from "../../core/application-utils.js";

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
    const applicationsByDocument = new Map();
    const documentByApplication = new Map();
    let active = true;
    const hookIds = [];

    const restoreDocument = (targetDocument) => {
      const original = originalValues.get(targetDocument);
      if (!original) return;
      const rootStyle = targetDocument.documentElement.style;
      if (original.value) rootStyle.setProperty(CSS_VARIABLE, original.value, original.priority);
      else rootStyle.removeProperty(CSS_VARIABLE);
      if (!original.hadClass) targetDocument.body?.classList.remove(BODY_CLASS);
      originalValues.delete(targetDocument);
    };

    const trackDocument = (targetDocument, application = null) => {
      if (!active || !targetDocument?.documentElement?.style) return;
      if (!originalValues.has(targetDocument)) {
        const rootStyle = targetDocument.documentElement.style;
        originalValues.set(targetDocument, {
          value: rootStyle.getPropertyValue(CSS_VARIABLE),
          priority: rootStyle.getPropertyPriority(CSS_VARIABLE),
          hadClass: targetDocument.body?.classList.contains(BODY_CLASS) === true
        });
        applyToDocument(targetDocument, getSettingValue());
      }

      if (!application) return;
      const previousDocument = documentByApplication.get(application);
      if (previousDocument && previousDocument !== targetDocument) {
        const previousApplications = applicationsByDocument.get(previousDocument);
        previousApplications?.delete(application);
        if (previousApplications?.size === 0) {
          applicationsByDocument.delete(previousDocument);
          if (previousDocument !== globalThis.document) restoreDocument(previousDocument);
        }
      }

      documentByApplication.set(application, targetDocument);
      if (!applicationsByDocument.has(targetDocument)) applicationsByDocument.set(targetDocument, new Set());
      applicationsByDocument.get(targetDocument).add(application);
    };

    const releaseApplication = (application) => {
      const targetDocument = documentByApplication.get(application);
      if (!targetDocument) return;
      documentByApplication.delete(application);
      const applications = applicationsByDocument.get(targetDocument);
      applications?.delete(application);
      if (applications?.size === 0) {
        applicationsByDocument.delete(targetDocument);
        if (targetDocument !== globalThis.document) restoreDocument(targetDocument);
      }
    };
    const update = (value) => {
      if (!active) return;
      for (const targetDocument of originalValues.keys()) applyToDocument(targetDocument, value);
    };
    activeController = { update };
    const cleanup = () => {
      active = false;
      for (const [hookName, hookId] of hookIds) Hooks.off(hookName, hookId);
      hookIds.length = 0;
      for (const targetDocument of [...originalValues.keys()]) restoreDocument(targetDocument);
      originalValues.clear();
      applicationsByDocument.clear();
      documentByApplication.clear();
      if (activeController?.update === update) activeController = null;
    };
    addCleanup?.(cleanup);
    trackDocument(globalThis.document);
    const handleRender = (application, element) => {
      const root = element?.ownerDocument ? element : getApplicationElement(application);
      trackDocument(root?.ownerDocument ?? application?.element?.ownerDocument, application);
    };
    hookIds.push(["renderApplicationV1", Hooks.on("renderApplicationV1", handleRender)]);
    hookIds.push(["renderApplicationV2", Hooks.on("renderApplicationV2", handleRender)]);
    hookIds.push(["closeApplicationV1", Hooks.on("closeApplicationV1", releaseApplication)]);
    hookIds.push(["closeApplicationV2", Hooks.on("closeApplicationV2", releaseApplication)]);

    for (const application of getOpenApplications()) {
      const root = getApplicationElement(application);
      if (root) trackDocument(root.ownerDocument, application);
    }
    return cleanup;
  }
});
