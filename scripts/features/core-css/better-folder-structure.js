import { MODULE_ID } from "../../core/constants.js";
import { getApplicationElement, getOpenApplications } from "../../core/application-utils.js";

const SETTING_KEY = "folder-structure-padding";
const BODY_CLASS = "many-tweaks-better-folder-structure";
const CSS_VARIABLE = "--many-tweaks-folder-padding";
const MIN_PADDING = 1;
const MAX_PADDING = 3;
const DEFAULT_PADDING = 2;
const FOLDER_ACCENT_PROPERTY = "--many-tweaks-folder-accent";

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

export function applyFolderAccentsToRoot(root, folders, snapshots = new Map()) {
  if (!root?.querySelectorAll) return 0;
  const rows = root.querySelectorAll(".directory-item.folder[data-folder-id], .directory-item.folder[data-document-id]");
  let applied = 0;
  for (const row of rows) {
    const folderId = row.dataset?.folderId ?? row.dataset?.documentId
      ?? row.getAttribute?.("data-folder-id") ?? row.getAttribute?.("data-document-id");
    let subdirectory = null;
    try { subdirectory = row.querySelector?.(":scope > .subdirectory") ?? row.querySelector?.(".subdirectory"); }
    catch { subdirectory = row.querySelector?.(".subdirectory") ?? null; }
    if (!folderId || !subdirectory?.style) continue;
    const color = folders?.get?.(folderId)?.color;
    if (!snapshots.has(subdirectory)) snapshots.set(subdirectory, {
      value: subdirectory.style.getPropertyValue(FOLDER_ACCENT_PROPERTY),
      priority: subdirectory.style.getPropertyPriority(FOLDER_ACCENT_PROPERTY)
    });
    if (typeof color === "string" && color.trim()) {
      subdirectory.style.setProperty(FOLDER_ACCENT_PROPERTY, color.trim());
      applied += 1;
    } else subdirectory.style.removeProperty(FOLDER_ACCENT_PROPERTY);
  }
  return applied;
}

export function restoreFolderAccents(snapshots, targetDocument = null) {
  if (!(snapshots instanceof Map)) return 0;
  let restored = 0;
  for (const [element, original] of [...snapshots]) {
    if (targetDocument && element.ownerDocument && element.ownerDocument !== targetDocument) continue;
    if (original.value) element.style.setProperty(FOLDER_ACCENT_PROPERTY, original.value, original.priority);
    else element.style.removeProperty(FOLDER_ACCENT_PROPERTY);
    snapshots.delete(element);
    restored += 1;
  }
  return restored;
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
    const accentSnapshots = new Map();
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
      restoreFolderAccents(accentSnapshots, targetDocument);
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
    const applyAccents = (root) => applyFolderAccentsToRoot(root, game.folders, accentSnapshots);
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
      restoreFolderAccents(accentSnapshots);
      applicationsByDocument.clear();
      documentByApplication.clear();
      if (activeController?.update === update) activeController = null;
    };
    addCleanup?.(cleanup);
    trackDocument(globalThis.document);
    applyAccents(globalThis.document);
    const handleRender = (application, element) => {
      const root = element?.ownerDocument ? element : getApplicationElement(application);
      trackDocument(root?.ownerDocument ?? application?.element?.ownerDocument, application);
      if (root) applyAccents(root);
    };
    hookIds.push(["renderApplicationV1", Hooks.on("renderApplicationV1", handleRender)]);
    hookIds.push(["renderApplicationV2", Hooks.on("renderApplicationV2", handleRender)]);
    hookIds.push(["closeApplicationV1", Hooks.on("closeApplicationV1", releaseApplication)]);
    hookIds.push(["closeApplicationV2", Hooks.on("closeApplicationV2", releaseApplication)]);

    for (const application of getOpenApplications()) {
      const root = getApplicationElement(application);
      if (root) {
        trackDocument(root.ownerDocument, application);
        applyAccents(root);
      }
    }
    return cleanup;
  }
});
