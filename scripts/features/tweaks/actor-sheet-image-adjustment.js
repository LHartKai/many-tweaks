import { MODULE_ID } from "../../core/constants.js";
import { getApplicationElement } from "../../core/application-utils.js";
import {
  applyPortraitAdjustmentToImage,
  getPortraitAdjustment,
  getPortraitTransformStyles,
  imageMatchesActorPortrait,
  normalizePortraitAdjustment
} from "../core-css/better-thumbnails-display.js";

const SETTING_KEY = "actor-sheet-image-adjustments";
const ADJUSTABLE_CLASS = "many-tweaks-actor-sheet-image-adjustable";
const IMAGE_SELECTOR = 'img[data-edit="img"], img[data-action="editImage"], img.profile-img';
const DEFAULT_ADJUSTMENT = Object.freeze({ zoom: 1, x: 50, y: 50 });
const contextMenusByRoot = new WeakMap();
let activeContextMenuActions = null;

function localize(key, fallback = key) {
  const value = globalThis.game?.i18n?.localize?.(key);
  return typeof value === "string" && value !== key ? value : fallback;
}

function escapeHTML(value) {
  return String(value ?? "").replace(/[&<>"']/g, (character) => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"
  })[character]);
}

function getOrCreateActorSheetContextMenu(root) {
  const existing = contextMenusByRoot.get(root);
  if (existing) return existing;

  const ContextMenuApi = globalThis.foundry?.applications?.ux?.ContextMenu;
  const ContextMenuClass = ContextMenuApi?.implementation ?? ContextMenuApi;
  if (typeof ContextMenuClass !== "function") return null;

  const menuItems = [
    {
      label: localize(
        "MANY_TWEAKS.Features.ActorSheetImageAdjustment.CropMenuLabel",
        "Adjust image crop…"
      ),
      icon: '<i class="fa-solid fa-crop-simple" aria-hidden="true"></i>',
      onClick: (_event, target) => activeContextMenuActions?.edit(target)
    },
    {
      label: localize(
        "MANY_TWEAKS.Features.ActorSheetImageAdjustment.ResetCropMenuLabel",
        "Restore original framing"
      ),
      icon: '<i class="fa-solid fa-rotate-left" aria-hidden="true"></i>',
      visible: (target) => activeContextMenuActions?.hasAdjustment(target) === true,
      onClick: (_event, target) => activeContextMenuActions?.reset(target)
    }
  ];

  // Use Foundry's own ContextMenu implementation so positioning, dismissal,
  // keyboard handling, and visual styling match the rest of the interface.
  const menu = new ContextMenuClass(
    root,
    "." + ADJUSTABLE_CLASS,
    menuItems,
    {
      fixed: true,
      relative: "cursor",
      // The feature binds the native contextmenu event itself and calls render()
      // explicitly. A private event name prevents a second, implicit listener.
      eventName: "many-tweaks-actor-sheet-contextmenu"
    }
  );
  contextMenusByRoot.set(root, menu);
  return menu;
}

function getActorDocument(application) {
  const candidates = [application?.document, application?.actor, application?.object];
  return candidates.find((candidate) => candidate?.documentName === "Actor" && candidate?.id) ?? null;
}

function getApplicationRoot(application, element) {
  if (element?.querySelectorAll) return element;
  if (element?.[0]?.querySelectorAll) return element[0];
  return getApplicationElement(application);
}

function getActorSheetImages(root, actor) {
  if (!root?.querySelectorAll || !actor?.img) return [];
  const images = [...root.querySelectorAll(IMAGE_SELECTOR)];
  if (root.matches?.(IMAGE_SELECTOR)) images.unshift(root);
  return [...new Set(images)].filter((image) => {
    if (!imageMatchesActorPortrait(image, actor)) return false;
    return !image.closest?.("#token-config, .token-config, .prototype-token, .actor-directory, .directory");
  });
}

export function getActorSheetPortraitImages(root, actor) {
  return getActorSheetImages(root, actor);
}

export function applyActorSheetImageAdjustment(root, actor, adjustment, snapshots = new Map()) {
  const images = getActorSheetImages(root, actor);
  for (const image of images) applyPortraitAdjustmentToImage(image, adjustment, snapshots);
  return images.length;
}

export function buildActorSheetImageEditorContent(actor, adjustment) {
  const value = normalizePortraitAdjustment(adjustment);
  const src = escapeHTML(actor?.img ?? "");
  const name = escapeHTML(actor?.name ?? "Actor");
  return `
    <form class="many-tweaks-portrait-editor many-tweaks-actor-sheet-image-editor">
      <p class="hint">${localize(
        "MANY_TWEAKS.Features.ActorSheetImageAdjustment.EditorHint",
        "Adjust how this Actor's image is framed in Actor sheets. This is a personal display setting and does not modify the original image or the Sidebar framing."
      )}</p>
      <div class="many-tweaks-portrait-preview" aria-label="${name}"><img src="${src}" alt="${name}"></div>
      <label class="many-tweaks-portrait-control">
        <span>${localize("MANY_TWEAKS.Features.ActorSheetImageAdjustment.Zoom", "Zoom")}</span>
        <output data-value-for="zoom">${Math.round(value.zoom * 100)}%</output>
        <input name="zoom" type="range" min="1" max="3" step="0.05" value="${value.zoom}">
      </label>
      <label class="many-tweaks-portrait-control">
        <span>${localize("MANY_TWEAKS.Features.ActorSheetImageAdjustment.HorizontalPosition", "Horizontal position")}</span>
        <output data-value-for="x">${value.x}%</output>
        <input name="x" type="range" min="0" max="100" step="1" value="${value.x}">
      </label>
      <label class="many-tweaks-portrait-control">
        <span>${localize("MANY_TWEAKS.Features.ActorSheetImageAdjustment.VerticalPosition", "Vertical position")}</span>
        <output data-value-for="y">${value.y}%</output>
        <input name="y" type="range" min="0" max="100" step="1" value="${value.y}">
      </label>
    </form>
  `;
}

export async function promptActorSheetImageAdjustment(actor, {
  DialogV2 = globalThis.foundry?.applications?.api?.DialogV2,
  current = DEFAULT_ADJUSTMENT,
  onPreview = () => {}
} = {}) {
  if (typeof DialogV2?.prompt !== "function") {
    throw new Error("Foundry DialogV2 is unavailable.");
  }

  const result = await DialogV2.prompt({
    window: {
      title: localize(
        "MANY_TWEAKS.Features.ActorSheetImageAdjustment.EditorTitle",
        "Adjust Actor Sheet Image"
      ),
      icon: "fa-solid fa-image",
      resizable: true
    },
    position: { width: 520 },
    content: buildActorSheetImageEditorContent(actor, current),
    render: (_event, dialog) => {
      const root = dialog.element;
      const preview = root.querySelector(".many-tweaks-portrait-preview img");
      if (!preview) return;

      const updatePreview = () => {
        const zoom = Number(root.querySelector('[name="zoom"]')?.value ?? current.zoom);
        const x = Number(root.querySelector('[name="x"]')?.value ?? current.x);
        const y = Number(root.querySelector('[name="y"]')?.value ?? current.y);
        const adjustment = normalizePortraitAdjustment({ zoom, x, y });
        const styles = getPortraitTransformStyles(adjustment);
        preview.style.objectPosition = styles.objectPosition;
        preview.style.transform = styles.transform;
        preview.style.transformOrigin = styles.transformOrigin;
        preview.style.clipPath = styles.clipPath;
        onPreview(adjustment);

        for (const key of ["zoom", "x", "y"]) {
          const output = root.querySelector(`[data-value-for="${key}"]`);
          const input = root.querySelector(`[name="${key}"]`);
          if (output && input) {
            output.value = key === "zoom"
              ? `${Math.round(adjustment.zoom * 100)}%`
              : `${adjustment[key]}%`;
          }
        }
      };

      root.addEventListener("input", updatePreview);
      updatePreview();
    },
    ok: {
      label: localize(
        "MANY_TWEAKS.Features.ActorSheetImageAdjustment.Save",
        "Save framing"
      ),
      callback: (_event, button, dialog) => {
        const form = button.form ?? dialog.element.querySelector("form");
        return normalizePortraitAdjustment({
          zoom: form.elements.zoom.value,
          x: form.elements.x.value,
          y: form.elements.y.value
        });
      }
    },
    rejectClose: false
  });

  const normalized = result ? normalizePortraitAdjustment(result) : null;
  onPreview(normalized);
  return normalized;
}

export async function editActorSheetImage(actor, image, {
  settings = globalThis.game?.settings,
  DialogV2,
  snapshots = new Map(),
  onSaved = () => {}
} = {}) {
  if (!actor?.id || !image?.style || !settings?.get || !settings?.set) return false;

  const currentSettings = settings.get(MODULE_ID, SETTING_KEY) ?? {};
  const current = getPortraitAdjustment(currentSettings, actor.id);
  const preview = (adjustment) => {
    applyPortraitAdjustmentToImage(image, adjustment ?? current, snapshots);
  };

  const next = await promptActorSheetImageAdjustment(actor, {
    current,
    ...(DialogV2 ? { DialogV2 } : {}),
    onPreview: preview
  });
  if (!next) return false;

  const updatedSettings = { ...currentSettings };
  if (
    next.zoom === DEFAULT_ADJUSTMENT.zoom
    && next.x === DEFAULT_ADJUSTMENT.x
    && next.y === DEFAULT_ADJUSTMENT.y
  ) {
    delete updatedSettings[actor.id];
  } else {
    updatedSettings[actor.id] = next;
  }

  try {
    await settings.set(MODULE_ID, SETTING_KEY, updatedSettings);
  } catch (error) {
    preview(current);
    throw error;
  }

  preview(next);
  onSaved(actor.id, next);
  return true;
}

export function registerActorSheetImageAdjustmentSettings() {
  game.settings.register(MODULE_ID, SETTING_KEY, {
    name: "MANY_TWEAKS.Features.ActorSheetImageAdjustment.Settings.Name",
    hint: "MANY_TWEAKS.Features.ActorSheetImageAdjustment.Settings.Hint",
    scope: "client",
    config: false,
    type: Object,
    default: {}
  });
}

export const actorSheetImageAdjustment = Object.freeze({
  id: "actor-sheet-image-adjustment",
  category: "tweaks",
  scope: "client",
  defaultEnabled: false,
  requiresReload: false,
  name: "MANY_TWEAKS.Features.ActorSheetImageAdjustment.Name",
  hint: "MANY_TWEAKS.Features.ActorSheetImageAdjustment.Hint",
  registerSettings: registerActorSheetImageAdjustmentSettings,

  enable({ logger } = {}) {
    const snapshots = new Map();
    const boundImages = new Map();
    const hookIds = [];
    const contextMenusInUse = new Set();
    const contextMenuBindings = new Map();

    const restoreImage = (image, binding) => {
      if (binding.originalTitle == null) image.removeAttribute?.("title");
      else image.setAttribute?.("title", binding.originalTitle);
      image.classList?.remove?.(ADJUSTABLE_CLASS);
    };

    const pruneDisconnectedImages = () => {
      for (const [image, binding] of boundImages) {
        if (image.isConnected === false) {
          restoreImage(image, binding);
          boundImages.delete(image);
          const snapshot = snapshots.get(image);
          if (snapshot) {
            applyPortraitAdjustmentToImage(image, DEFAULT_ADJUSTMENT, snapshots);
          }
        }
      }
    };

    const refresh = (actorId = null) => {
      const settings = game.settings.get(MODULE_ID, SETTING_KEY) ?? {};
      for (const [image, binding] of boundImages) {
        if (actorId && binding.actorId !== actorId) continue;
        if (!binding.actor) continue;
        applyPortraitAdjustmentToImage(image, getPortraitAdjustment(settings, binding.actorId), snapshots);
      }
    };

    const resolveBinding = (target) => {
      const image = target?.matches?.(IMAGE_SELECTOR)
        ? target
        : target?.closest?.("." + ADJUSTABLE_CLASS);
      const binding = image ? boundImages.get(image) : null;
      return binding ? { image, binding } : null;
    };

    const handleContextEdit = (target) => {
      const resolved = resolveBinding(target);
      if (!resolved) return;
      const { image, binding } = resolved;
      void editActorSheetImage(binding.actor, image, {
        snapshots,
        onSaved: (actorId) => refresh(actorId)
      }).catch((error) => {
        logger?.error?.("Could not adjust Actor sheet image framing.", error);
        globalThis.ui?.notifications?.error?.(localize(
          "MANY_TWEAKS.Features.ActorSheetImageAdjustment.SaveFailed",
          "Could not save the Actor sheet image framing."
        ));
      });
    };

    const hasSavedAdjustment = (target) => {
      const resolved = resolveBinding(target);
      if (!resolved) return false;
      const { actorId } = resolved.binding;
      const adjustment = getPortraitAdjustment(
        game.settings.get(MODULE_ID, SETTING_KEY) ?? {},
        actorId
      );
      return adjustment.zoom !== 1 || adjustment.x !== 50 || adjustment.y !== 50;
    };

    const resetAdjustment = async (target) => {
      const resolved = resolveBinding(target);
      if (!resolved) return;
      const { binding } = resolved;
      const currentSettings = game.settings.get(MODULE_ID, SETTING_KEY) ?? {};
      if (!Object.hasOwn(currentSettings, binding.actorId)) return;

      const updatedSettings = { ...currentSettings };
      delete updatedSettings[binding.actorId];
      try {
        await game.settings.set(MODULE_ID, SETTING_KEY, updatedSettings);
        refresh(binding.actorId);
      } catch (error) {
        logger?.error?.("Could not reset Actor sheet image framing.", error);
        globalThis.ui?.notifications?.error?.(localize(
          "MANY_TWEAKS.Features.ActorSheetImageAdjustment.SaveFailed",
          "Could not save the Actor sheet image framing."
        ));
      }
    };

    const contextMenuActions = {
      edit: handleContextEdit,
      hasAdjustment: hasSavedAdjustment,
      reset: resetAdjustment
    };
    activeContextMenuActions = contextMenuActions;

    const applyToApplication = (application, element) => {
      const actor = getActorDocument(application);
      if (!actor) return;
      const root = getApplicationRoot(application, element);
      if (!root) return;

      pruneDisconnectedImages();
      const images = getActorSheetImages(root, actor);
      if (!images.length) return;

      const settings = game.settings.get(MODULE_ID, SETTING_KEY) ?? {};
      for (const image of images) {
        const currentBinding = boundImages.get(image);
        if (!currentBinding) {
          const originalTitle = image.getAttribute?.("title") ?? null;
          const hint = localize(
            "MANY_TWEAKS.Features.ActorSheetImageAdjustment.ContextHint",
            "Right-click to open image crop options"
          );
          image.classList?.add?.(ADJUSTABLE_CLASS);
          image.setAttribute?.("title", originalTitle ? `${originalTitle} — ${hint}` : hint);
          boundImages.set(image, { actorId: actor.id, actor, originalTitle });
        } else if (currentBinding.actorId !== actor.id) {
          restoreImage(image, currentBinding);
          const originalTitle = image.getAttribute?.("title") ?? null;
          image.classList?.add?.(ADJUSTABLE_CLASS);
          boundImages.set(image, { actorId: actor.id, actor, originalTitle });
        }
        applyPortraitAdjustmentToImage(image, getPortraitAdjustment(settings, actor.id), snapshots);
      }

      const contextMenu = getOrCreateActorSheetContextMenu(root);
      if (!contextMenu) {
        logger?.warn?.("Foundry ContextMenu is unavailable; Actor sheet image crop options were not attached.");
        return;
      }

      // ContextMenu instances created outside an Application's own
      // _createContextMenu lifecycle are not guaranteed to receive the
      // Application's delegated event binding. Bind the sheet target explicitly
      // and open the public ContextMenu API with the original MouseEvent.
      if (!contextMenuBindings.has(root)) {
        const handlePortraitContextMenu = (event) => {
          const image = event.target?.closest?.("." + ADJUSTABLE_CLASS);
          if (!image || !root.contains?.(image) || !boundImages.has(image)) return;
          event.preventDefault();
          event.stopPropagation?.();
          void contextMenu.render(image, { event }).catch((error) => {
            logger?.error?.("Could not open Actor sheet image crop menu.", error);
          });
        };
        root.addEventListener("contextmenu", handlePortraitContextMenu, true);
        contextMenuBindings.set(root, handlePortraitContextMenu);
      }
      contextMenusInUse.add(contextMenu);
    };

    const cleanup = () => {
      for (const [hookName, hookId] of hookIds) Hooks.off(hookName, hookId);
      hookIds.length = 0;
      for (const [root, handler] of contextMenuBindings) {
        root.removeEventListener?.("contextmenu", handler, true);
        contextMenusByRoot.delete(root);
      }
      contextMenuBindings.clear();
      for (const menu of contextMenusInUse) {
        void menu.close?.({ animate: false });
      }
      contextMenusInUse.clear();
      for (const [image, binding] of boundImages) restoreImage(image, binding);
      boundImages.clear();
      if (activeContextMenuActions === contextMenuActions) activeContextMenuActions = null;
      for (const [image] of snapshots) {
        applyPortraitAdjustmentToImage(image, DEFAULT_ADJUSTMENT, snapshots);
      }
      snapshots.clear();
    };

    hookIds.push(["renderApplicationV1", Hooks.on("renderApplicationV1", applyToApplication)]);
    hookIds.push(["renderApplicationV2", Hooks.on("renderApplicationV2", applyToApplication)]);
    return cleanup;
  }
});
