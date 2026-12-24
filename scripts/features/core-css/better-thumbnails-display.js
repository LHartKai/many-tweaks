import { getApplicationElement, getOpenApplications } from "../../core/application-utils.js";

const BODY_CLASS = "many-tweaks-better-thumbnails";
const BUTTON_CLASS = "many-tweaks-scene-artwork-button";
const BUTTON_ACTION = "many-tweaks-scene-artwork";

function localize(key, fallback) {
  const value = game.i18n?.localize?.(key);
  return typeof value === "string" && value !== key ? value : fallback;
}

export function getSceneBackgroundSource(scene) {
  const levels = scene?.levels?.contents
    ?? scene?.levels?.sorted
    ?? (Array.isArray(scene?.levels) ? scene.levels : []);
  const candidates = [
    scene?.initialLevel?.background?.src,
    scene?.firstLevel?.background?.src,
    ...levels.map((level) => level?.background?.src),
    scene?.background?.src,
    scene?.img
  ];
  return candidates.find((source) => typeof source === "string" && source.trim().length > 0)
    ?? null;
}

export function isVideoSource(source, videoHelper = foundry.helpers?.media?.VideoHelper) {
  if (typeof source !== "string" || !source) return false;
  if (typeof videoHelper?.hasVideoExtension === "function") return videoHelper.hasVideoExtension(source);
  return /\.(mp4|webm|m4v|ogv)(?:[?#].*)?$/i.test(source);
}

export async function openSceneArtwork(scene, {
  ImagePopout = foundry.applications?.apps?.ImagePopout,
  VideoHelper = foundry.helpers?.media?.VideoHelper
} = {}) {
  const background = getSceneBackgroundSource(scene);
  if (!background) return { status: "missing-image" };

  let src = background;
  if (isVideoSource(background, VideoHelper)) {
    if (typeof scene?.createThumbnail !== "function") {
      throw new Error("Scene.createThumbnail is unavailable for this video background.");
    }
    const thumbnail = await scene.createThumbnail({ width: 960, height: 540 });
    src = thumbnail?.thumb ?? null;
    if (!src) throw new Error("Foundry could not generate a preview for this Scene video.");
  }

  if (typeof ImagePopout !== "function") throw new Error("Foundry ImagePopout is unavailable.");
  const popout = new ImagePopout({
    src,
    uuid: scene.uuid,
    shareable: true,
    window: { title: scene.name }
  });
  await popout.render(true);
  return { status: "opened", popout, src };
}

async function handleArtworkClick(application, entryId, event, logger) {
  event?.preventDefault?.();
  event?.stopPropagation?.();
  event?.stopImmediatePropagation?.();
  try {
    const collection = application?.collection;
    const scene = typeof collection?.getDocument === "function"
      ? await collection.getDocument(entryId)
      : collection?.get?.(entryId);
    if (!scene) throw new Error("The selected compendium Scene could not be loaded.");
    const result = await openSceneArtwork(scene);
    if (result.status === "missing-image") {
      ui.notifications.info(localize(
        "MANY_TWEAKS.Features.BetterThumbnailsDisplay.NoSceneArtwork",
        "This Scene does not have a background image to preview."
      ));
    }
  } catch (error) {
    logger?.error?.("Could not open Scene artwork from the compendium.", error);
    ui.notifications.error(localize(
      "MANY_TWEAKS.Features.BetterThumbnailsDisplay.SceneArtworkFailed",
      "The Scene artwork could not be opened."
    ));
  }
}

export function addSceneArtworkButtons(application, element, logger, onButtonCreated = null) {
  if (application?.collection?.documentName !== "Scene") return 0;
  const root = element?.querySelectorAll ? element : application.element;
  const rows = root?.querySelectorAll?.(".directory-item[data-entry-id]") ?? [];
  let added = 0;
  for (const row of rows) {
    if (row.querySelector?.(`.${BUTTON_CLASS}`)) continue;
    const entryId = row.dataset?.entryId ?? row.getAttribute?.("data-entry-id") ?? null;
    if (!entryId || !row.ownerDocument?.createElement) continue;
    const hadEntryClass = row.classList?.contains?.("many-tweaks-scene-entry") === true;
    row.classList?.add("many-tweaks-scene-entry");
    const button = row.ownerDocument.createElement("button");
    button.type = "button";
    button.className = BUTTON_CLASS;
    button.dataset.action = BUTTON_ACTION;
    button.title = localize("MANY_TWEAKS.Features.BetterThumbnailsDisplay.ViewSceneArtwork", "View Scene artwork");
    button.setAttribute("aria-label", button.title);
    button.innerHTML = '<i class="fa-solid fa-image" aria-hidden="true"></i>';
    button.addEventListener("click", (event) => handleArtworkClick(application, entryId, event, logger));
    row.append(button);
    onButtonCreated?.(row, button, hadEntryClass);
    added += 1;
  }
  return added;
}

export const betterThumbnailsDisplay = Object.freeze({
  id: "better-thumbnails-display",
  category: "coreCss",
  scope: "client",
  defaultEnabled: false,
  requiresReload: false,
  name: "MANY_TWEAKS.Features.BetterThumbnailsDisplay.Name",
  hint: "MANY_TWEAKS.Features.BetterThumbnailsDisplay.Hint",
  enable({ logger, addCleanup } = {}) {
    const documentStates = new Map();
    const documentApplications = new Map();
    const insertedButtons = new Map();
    const hookIds = [];
    const addDocumentClass = (targetDocument, application = null) => {
      if (!targetDocument?.body) return;
      if (!documentStates.has(targetDocument)) {
        const hadClass = targetDocument.body.classList.contains?.(BODY_CLASS) === true;
        documentStates.set(targetDocument, { hadClass });
        targetDocument.body.classList.add(BODY_CLASS);
      }
      if (application) {
        if (!documentApplications.has(targetDocument)) documentApplications.set(targetDocument, new Set());
        documentApplications.get(targetDocument).add(application);
      }
    };
    const releaseApplicationDocument = (application) => {
      for (const [targetDocument, applications] of documentApplications) {
        if (!applications.delete(application) || applications.size > 0 || targetDocument === globalThis.document) continue;
        const state = documentStates.get(targetDocument);
        if (state && !state.hadClass) targetDocument.body?.classList.remove(BODY_CLASS);
        documentStates.delete(targetDocument);
        documentApplications.delete(targetDocument);
      }
    };
    const cleanup = () => {
      for (const [row, state] of insertedButtons) {
        state.button.remove?.();
        if (!state.hadEntryClass) row.classList?.remove?.("many-tweaks-scene-entry");
      }
      insertedButtons.clear();
      documentApplications.clear();
      for (const [targetDocument, state] of documentStates) {
        if (!state.hadClass) targetDocument.body?.classList.remove(BODY_CLASS);
      }
      documentStates.clear();
      for (const [hookName, hookId] of hookIds) Hooks.off(hookName, hookId);
      hookIds.length = 0;
    };
    addCleanup?.(cleanup);

    addDocumentClass(globalThis.document);
    const handleRender = (application, element) => {
      const root = element?.querySelectorAll ? element : getApplicationElement({ element }) ?? getApplicationElement(application);
      addDocumentClass(root?.ownerDocument ?? application?.element?.ownerDocument, application);
      if (application?.collection?.documentName !== "Scene") return;
      addSceneArtworkButtons(application, root, logger, (row, button, hadEntryClass) => {
        insertedButtons.set(row, { button, hadEntryClass, application });
      });
    };
    hookIds.push(["renderApplicationV1", Hooks.on("renderApplicationV1", handleRender)]);
    hookIds.push(["renderApplicationV2", Hooks.on("renderApplicationV2", handleRender)]);
    const handleClose = (application) => {
      for (const [row, state] of insertedButtons) {
        if (state.application === application) {
          state.button.remove?.();
          if (!state.hadEntryClass) row.classList?.remove?.("many-tweaks-scene-entry");
          insertedButtons.delete(row);
        }
      }
      releaseApplicationDocument(application);
    };
    hookIds.push(["closeApplicationV1", Hooks.on("closeApplicationV1", handleClose)]);
    hookIds.push(["closeApplicationV2", Hooks.on("closeApplicationV2", handleClose)]);

    for (const application of getOpenApplications()) {
      const root = getApplicationElement(application);
      if (root) handleRender(application, root);
    }
    return cleanup;
  }
});
