import { MODULE_ID } from "../../core/constants.js";
import { getApplicationElement, getOpenApplications } from "../../core/application-utils.js";

const SETTING_KEY = "actor-sidebar-portrait-adjustments";
const CONTEXT_ACTION = "many-tweaks-adjust-actor-portrait";
const ADJUSTED_CLASS = "many-tweaks-actor-portrait-adjusted";
const STYLE_PROPERTIES = ["object-position", "transform", "transform-origin", "clip-path"];
let activeController = null;

function localize(key, fallback = key) {
  const value = globalThis.game?.i18n?.localize?.(key);
  return typeof value === "string" && value !== key ? value : fallback;
}
function clamp(value, min, max, fallback) {
  const number = Number(value);
  return Number.isFinite(number) ? Math.min(max, Math.max(min, number)) : fallback;
}

export function normalizePortraitAdjustment(value = {}) {
  return {
    zoom: Math.round(clamp(value.zoom, 1, 3, 1) * 100) / 100,
    x: Math.round(clamp(value.x, 0, 100, 50)),
    y: Math.round(clamp(value.y, 0, 100, 50))
  };
}
export function getPortraitAdjustment(settings, actorId) {
  return normalizePortraitAdjustment(settings?.[actorId]);
}
export function getActorIdFromContextTarget(target) {
  const row = target?.closest?.("[data-entry-id], [data-document-id]");
  const id = row?.dataset?.entryId
    ?? row?.dataset?.documentId
    ?? row?.getAttribute?.("data-entry-id")
    ?? row?.getAttribute?.("data-document-id");
  return typeof id === "string" && id.length ? id : null;
}
function findPortraitImage(row) {
  return row?.querySelector?.("img.thumbnail, img.actor-image, img") ?? null;
}
function getStyleSnapshot(style) {
  return Object.fromEntries(STYLE_PROPERTIES.map((property) => [
    property,
    { value: style?.getPropertyValue?.(property) ?? "", priority: style?.getPropertyPriority?.(property) ?? "" }
  ]));
}
function restorePortraitImage(image, state) {
  if (!image || !state) return;
  for (const property of STYLE_PROPERTIES) {
    const original = state.styles[property];
    if (original?.value) image.style.setProperty(property, original.value, original.priority);
    else image.style.removeProperty(property);
  }
  if (!state.hadClass) image.classList?.remove?.(ADJUSTED_CLASS);
}

export function getPortraitTransformStyles(adjustment = {}) {
  const { zoom, x, y } = normalizePortraitAdjustment(adjustment);
  const overflow = (1 - 1 / zoom) * 100;
  const percent = (value) => `${Math.round(value * 100) / 100}%`;
  return {
    objectPosition: `${x}% ${y}%`,
    transform: `scale(${zoom})`,
    transformOrigin: `${x}% ${y}%`,
    // Move the clipped viewport with the focal point. Combined with the same
    // transform origin, this makes the visible crop reach all four image edges.
    clipPath: `inset(${percent(y * overflow / 100)} ${percent((100 - x) * overflow / 100)} ${percent((100 - y) * overflow / 100)} ${percent(x * overflow / 100)})`
  };
}

export function applyPortraitAdjustmentToImage(image, adjustment, snapshots = new Map()) {
  if (!image?.style) return false;
  const normalized = normalizePortraitAdjustment(adjustment);
  const isDefault = normalized.zoom === 1 && normalized.x === 50 && normalized.y === 50;
  if (isDefault) {
    const prior = snapshots.get(image);
    if (prior) {
      restorePortraitImage(image, prior);
      snapshots.delete(image);
    }
    return true;
  }
  if (!snapshots.has(image)) {
    snapshots.set(image, {
      styles: getStyleSnapshot(image.style),
      hadClass: image.classList?.contains?.(ADJUSTED_CLASS) === true
    });
  }
  const styles = getPortraitTransformStyles(normalized);
  image.style.setProperty("object-position", styles.objectPosition);
  image.style.setProperty("transform", styles.transform);
  image.style.setProperty("transform-origin", styles.transformOrigin);
  image.style.setProperty("clip-path", styles.clipPath);
  image.classList?.add?.(ADJUSTED_CLASS);
  return true;
}

export function applyPortraitAdjustmentsToDirectory(root, actors, settings, snapshots = new Map()) {
  if (!root?.querySelectorAll) return 0;
  let applied = 0;
  for (const row of root.querySelectorAll(".directory-item.actor, .directory-item[data-entry-id], .directory-item[data-document-id]")) {
    const actorId = row.dataset?.entryId ?? row.dataset?.documentId
      ?? row.getAttribute?.("data-entry-id") ?? row.getAttribute?.("data-document-id");
    const actor = actorId ? actors?.get?.(actorId) : null;
    if (!actor || actor.documentName !== "Actor") continue;
    const image = findPortraitImage(row);
    if (!image || !imageMatchesActorPortrait(image, actor)) continue;
    const adjustment = getPortraitAdjustment(settings, actor.id);
    applyPortraitAdjustmentToImage(image, adjustment, snapshots);
    if (adjustment.zoom !== 1 || adjustment.x !== 50 || adjustment.y !== 50) applied += 1;
  }
  return applied;
}
export function applyPortraitAdjustmentToActor(root, actorId, adjustment, snapshots = new Map()) {
  if (!root?.querySelectorAll || !actorId) return 0;
  let applied = 0;
  for (const row of root.querySelectorAll(".directory-item.actor, .directory-item[data-entry-id], .directory-item[data-document-id]")) {
    const rowActorId = row.dataset?.entryId ?? row.dataset?.documentId
      ?? row.getAttribute?.("data-entry-id") ?? row.getAttribute?.("data-document-id");
    if (rowActorId !== actorId) continue;
    const image = findPortraitImage(row);
    const actor = game.actors?.get?.(actorId);
    if (!image || (actor && !imageMatchesActorPortrait(image, actor))) continue;
    applyPortraitAdjustmentToImage(image, adjustment, snapshots);
    applied += 1;
  }
  return applied;
}

function getImageSourceValues(image) {
  return [
    image?.getAttribute?.("src"),
    image?.dataset?.src,
    image?.currentSrc,
    image?.src
  ].filter((value) => typeof value === "string" && value.trim().length);
}

function normalizeImageSource(source) {
  if (typeof source !== "string" || !source.trim()) return null;
  const base = globalThis.document?.baseURI ?? "http://localhost/";
  try {
    return new URL(source, base).href;
  } catch {
    return source.trim();
  }
}

export function imageMatchesActorPortrait(image, actor) {
  if (!image || !actor?.img) return false;
  const actorSource = normalizeImageSource(actor.img);
  return getImageSourceValues(image).some((source) => normalizeImageSource(source) === actorSource);
}

function getActorCollection(actorCollection) {
  if (Array.isArray(actorCollection?.contents)) return actorCollection.contents;
  if (typeof actorCollection?.values === "function") return [...actorCollection.values()];
  if (Array.isArray(actorCollection)) return actorCollection;
  return [];
}

function getElementsIncludingRoot(root, selector) {
  if (!root) return [];
  const elements = [...(root.querySelectorAll?.(selector) ?? [])];
  if (root.matches?.(selector)) elements.unshift(root);
  return elements;
}

function isExcludedPortraitSurface(image) {
  return Boolean(image?.closest?.([
    ".actor-sheet",
    ".application.actor",
    ".sheet.actor",
    "[data-application-class*='ActorSheet']",
    "#token-config",
    ".token-config",
    ".prototype-token",
    ".many-tweaks-portrait-editor",
    "#board",
    "#canvas",
    ".canvas"
  ].join(",")));
}

function getActorForChatPortrait(image, actors) {
  if (!imageMatchesAnyActor(image, actors)) return null;

  const matches = getActorCollection(actors).filter((actor) => imageMatchesActorPortrait(image, actor));
  if (matches.length <= 1) return matches[0] ?? null;

  const caption = image.closest?.("figure")?.querySelector?.("figcaption")?.textContent?.trim();
  const label = caption || image.getAttribute?.("alt")?.trim() || image.getAttribute?.("title")?.trim();
  // Several Actors may intentionally share the same portrait asset. Without
  // a matching caption/alt/title there is no reliable way to pick their
  // individual framing, so leave the image untouched rather than guessing.
  if (!label) return null;
  const labeledMatches = matches.filter((actor) => actor.name === label);
  return labeledMatches.length === 1 ? labeledMatches[0] : null;
}

function imageMatchesAnyActor(image, actors) {
  return getActorCollection(actors).some((actor) => imageMatchesActorPortrait(image, actor));
}

export function applyPortraitAdjustmentsToChat(root, actors, settings, snapshots = new Map()) {
  if (!root?.querySelectorAll) return 0;
  let applied = 0;

  for (const message of getElementsIncludingRoot(root, ".chat-message")) {
    for (const image of message.querySelectorAll?.("img") ?? []) {
      if (isExcludedPortraitSurface(image)) continue;
      const actor = getActorForChatPortrait(image, actors);
      if (!actor) continue;

      const adjustment = getPortraitAdjustment(settings, actor.id);
      applyPortraitAdjustmentToImage(image, adjustment, snapshots);
      if (adjustment.zoom !== 1 || adjustment.x !== 50 || adjustment.y !== 50) applied += 1;
    }
  }
  return applied;
}

function findCombatant(combats, combatantId) {
  const collections = [
    globalThis.game?.combat,
    ...(combats?.contents ?? (typeof combats?.values === "function" ? [...combats.values()] : []))
  ];
  for (const combat of collections) {
    const combatant = combat?.combatants?.get?.(combatantId);
    if (combatant) return combatant;
  }
  return null;
}

function getExplicitCombatantImage(combatant) {
  if (combatant?._source && Object.hasOwn(combatant._source, "img")) {
    return combatant._source.img || null;
  }
  const source = combatant?.toObject?.();
  if (source && Object.hasOwn(source, "img")) return source.img || null;
  // Do not use combatant.img as a fallback: in Foundry it may resolve to the
  // scene token thumbnail when no custom Combatant image has been configured.
  return null;
}

function getTokenImageSources(combatant, actor) {
  return [
    combatant?.token?.texture?.src,
    combatant?.token?.document?.texture?.src,
    combatant?.token?.document?._source?.texture?.src,
    actor?.prototypeToken?.texture?.src,
    actor?.prototypeToken?._source?.texture?.src
  ].filter((value) => typeof value === "string" && value.trim().length);
}

export function applyPortraitAdjustmentsToCombatTracker(root, combats, settings, snapshots = new Map()) {
  if (!root?.querySelectorAll) return 0;
  let applied = 0;

  for (const row of getElementsIncludingRoot(root, ".combatant[data-combatant-id]")) {
    const combatantId = row.dataset?.combatantId ?? row.getAttribute?.("data-combatant-id");
    const combatant = combatantId ? findCombatant(combats, combatantId) : null;
    const actorId = combatant?.actor?.id ?? combatant?.actorId
      ?? row.dataset?.actorId ?? row.getAttribute?.("data-actor-id");
    const actor = combatant?.actor ?? (actorId ? game.actors?.get?.(actorId) : null);
    if (!actor?.id) continue;

    // The Combat Tracker is an interface surface: frame the thumbnail belonging
    // to this Combatant row, regardless of whether Foundry resolved it from a
    // custom Combatant image or its token fallback. This changes only the rendered
    // tracker element; it never writes to the Token or Prototype Token document.
    const images = [...(row.querySelectorAll?.("img") ?? [])];
    const image = images.find((candidate) =>
      candidate.matches?.(".token-image, .token-portrait, .combatant-portrait")
    ) ?? images[0];
    if (!image || isExcludedPortraitSurface(image)) continue;

    const adjustment = getPortraitAdjustment(settings, actor.id);
    applyPortraitAdjustmentToImage(image, adjustment, snapshots);
    if (adjustment.zoom !== 1 || adjustment.x !== 50 || adjustment.y !== 50) applied += 1;
  }
  return applied;
}

function escapeHTML(value) {
  return String(value ?? "").replace(/[&<>"']/g, (character) => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"
  })[character]);
}

export function buildPortraitEditorContent(actor, adjustment) {
  const value = normalizePortraitAdjustment(adjustment);
  const src = escapeHTML(actor?.img ?? "");
  const name = escapeHTML(actor?.name ?? "Actor");
  return `
    <form class="many-tweaks-portrait-editor">
      <p class="hint">${localize("MANY_TWEAKS.Features.BetterThumbnailsDisplay.PortraitEditorHint", "Adjust how this Actor's image is framed in the Foundry Sidebar. This does not change the original image.")}</p>
      <div class="many-tweaks-portrait-preview" aria-label="${name}"><img src="${src}" alt="${name}"></div>
      <label class="many-tweaks-portrait-control">
        <span>${localize("MANY_TWEAKS.Features.BetterThumbnailsDisplay.Zoom", "Zoom")}</span>
        <output data-value-for="zoom">${Math.round(value.zoom * 100)}%</output>
        <input name="zoom" type="range" min="1" max="3" step="0.05" value="${value.zoom}">
      </label>
      <label class="many-tweaks-portrait-control">
        <span>${localize("MANY_TWEAKS.Features.BetterThumbnailsDisplay.HorizontalPosition", "Horizontal position")}</span>
        <output data-value-for="x">${value.x}%</output>
        <input name="x" type="range" min="0" max="100" step="1" value="${value.x}">
      </label>
      <label class="many-tweaks-portrait-control">
        <span>${localize("MANY_TWEAKS.Features.BetterThumbnailsDisplay.VerticalPosition", "Vertical position")}</span>
        <output data-value-for="y">${value.y}%</output>
        <input name="y" type="range" min="0" max="100" step="1" value="${value.y}">
      </label>
      <button type="button" class="many-tweaks-portrait-reset">
        <i class="fa-solid fa-rotate-left" aria-hidden="true"></i>
        ${localize("MANY_TWEAKS.Features.BetterThumbnailsDisplay.ResetPortrait", "Restore original framing")}
      </button>
    </form>
  `;
}

export async function promptPortraitAdjustment(actor, {
  DialogV2 = globalThis.foundry?.applications?.api?.DialogV2,
  current = normalizePortraitAdjustment(),
  onPreview = () => {}
} = {}) {
  if (typeof DialogV2?.prompt !== "function") throw new Error("Foundry DialogV2 is unavailable.");
  const result = await DialogV2.prompt({
    window: {
      title: localize("MANY_TWEAKS.Features.BetterThumbnailsDisplay.PortraitEditorTitle", "Adjust Sidebar Portrait"),
      icon: "fa-solid fa-image",
      resizable: true
    },
    position: { width: 520 },
    content: buildPortraitEditorContent(actor, current),
    render: (_event, dialog) => {
      const root = dialog.element;
      const preview = root.querySelector(".many-tweaks-portrait-preview img");
      if (!preview) return;
      const updatePreview = () => {
        const zoom = clamp(root.querySelector('[name="zoom"]')?.value, 1, 3, current.zoom);
        const x = clamp(root.querySelector('[name="x"]')?.value, 0, 100, current.x);
        const y = clamp(root.querySelector('[name="y"]')?.value, 0, 100, current.y);
        const styles = getPortraitTransformStyles({ zoom, x, y });
        preview.style.objectPosition = styles.objectPosition;
        preview.style.transform = styles.transform;
        preview.style.transformOrigin = styles.transformOrigin;
        preview.style.clipPath = styles.clipPath;
        onPreview({ zoom, x, y });
        for (const key of ["zoom", "x", "y"]) {
          const output = root.querySelector(`[data-value-for="${key}"]`);
          const input = root.querySelector(`[name="${key}"]`);
          if (output && input) output.value = key === "zoom"
            ? `${Math.round(zoom * 100)}%` : `${Math.round(Number(input.value))}%`;
        }
      };
      root.addEventListener("input", updatePreview);
      root.querySelector(".many-tweaks-portrait-reset")?.addEventListener("click", (event) => {
        event.preventDefault();
        for (const [key, value] of Object.entries({ zoom: 1, x: 50, y: 50 })) {
          const input = root.querySelector(`[name="${key}"]`);
          if (input) input.value = String(value);
        }
        updatePreview();
      });
      updatePreview();
    },
    ok: {
      label: localize("MANY_TWEAKS.Features.BetterThumbnailsDisplay.SavePortrait", "Save framing"),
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

export async function editActorSidebarPortrait(actor) {
  if (!actor?.id) return false;
  const currentSettings = game.settings.get(MODULE_ID, SETTING_KEY) ?? {};
  const current = getPortraitAdjustment(currentSettings, actor.id);
  const next = await promptPortraitAdjustment(actor, {
    current,
    onPreview: (adjustment) => activeController?.preview?.(actor.id, adjustment)
  });
  if (!next) return false;
  const settings = { ...currentSettings };
  if (next.zoom === 1 && next.x === 50 && next.y === 50) delete settings[actor.id];
  else settings[actor.id] = next;
  try {
    await game.settings.set(MODULE_ID, SETTING_KEY, settings);
  } catch (error) {
    // A live preview has already been applied. Restore the last saved values
    // when persistence fails so an unsaved crop is not left on screen.
    activeController?.refresh();
    throw error;
  }
  activeController?.refresh();
  return true;
}

export function registerBetterThumbnailsDisplaySettings() {
  game.settings.register(MODULE_ID, SETTING_KEY, {
    name: "MANY_TWEAKS.Features.BetterThumbnailsDisplay.Settings.PortraitAdjustments",
    hint: "MANY_TWEAKS.Features.BetterThumbnailsDisplay.Settings.PortraitAdjustmentsHint",
    scope: "client",
    config: false,
    type: Object,
    default: {}
  });
}

function isActorDirectoryApplication(application) {
  return application?.collection?.documentName === "Actor"
    || application?.documentName === "Actor"
    || application?.constructor?.name === "ActorDirectory";
}

export const betterThumbnailsDisplay = Object.freeze({
  id: "better-thumbnails-display",
  category: "coreCss",
  scope: "client",
  defaultEnabled: false,
  requiresReload: false,
  name: "MANY_TWEAKS.Features.BetterThumbnailsDisplay.Name",
  hint: "MANY_TWEAKS.Features.BetterThumbnailsDisplay.Hint",
  registerSettings: registerBetterThumbnailsDisplaySettings,
  enable({ logger, addCleanup } = {}) {
    const snapshots = new Map();
    const hookIds = [];
    const applyToRoot = (root) => {
      if (!root?.querySelectorAll) return;
      for (const [image, snapshot] of snapshots) {
        if (image.isConnected === false) {
          restorePortraitImage(image, snapshot);
          snapshots.delete(image);
        }
      }
      try {
        const settings = game.settings.get(MODULE_ID, SETTING_KEY) ?? {};
        applyPortraitAdjustmentsToDirectory(root, game.actors, settings, snapshots);
        applyPortraitAdjustmentsToChat(root, game.actors, settings, snapshots);
        applyPortraitAdjustmentsToCombatTracker(root, game.combats, settings, snapshots);
      } catch (error) {
        logger?.warn?.("Could not apply Actor Sidebar portrait framing.", error);
      }
    };
    const applyToApplication = (application, element) => {
      const root = element?.querySelectorAll ? element : getApplicationElement(application);
      if (!root) return;
      // The same saved Actor portrait adjustment is reused by supported UI
      // surfaces, without touching Actor sheets, token configuration, or canvas tokens.
      applyToRoot(root);
    };
    const handleContextOptions = (_application, menuItems) => {
      if (!Array.isArray(menuItems) || menuItems.some((entry) => entry?.action === CONTEXT_ACTION)) return;
      menuItems.push({
        action: CONTEXT_ACTION,
        label: localize("MANY_TWEAKS.Features.BetterThumbnailsDisplay.ContextMenuLabel", "Adjust Sidebar portrait…"),
        icon: '<i class="fa-solid fa-image" aria-hidden="true"></i>',
        visible: () => true,
        onClick: async (_event, target) => {
          const actorId = getActorIdFromContextTarget(target);
          const actor = actorId ? game.actors.get(actorId) : null;
          if (!actor) {
            ui.notifications.warn(localize("MANY_TWEAKS.Features.BetterThumbnailsDisplay.ActorNotFound", "Could not identify the selected Actor."));
            return;
          }
          try {
            await editActorSidebarPortrait(actor);
          } catch (error) {
            logger?.error?.("Could not adjust Actor Sidebar portrait.", error);
            ui.notifications.error(localize("MANY_TWEAKS.Features.BetterThumbnailsDisplay.SaveFailed", "The Actor portrait adjustment could not be saved."));
          }
        }
      });
    };
    const getDirectoryRoots = () => {
      const roots = new Set();
      if (globalThis.document?.querySelectorAll) roots.add(globalThis.document);
      for (const application of getOpenApplications()) {
        const root = getApplicationElement(application);
        if (root) roots.add(root);
      }
      return roots;
    };
    const refresh = () => {
      for (const root of getDirectoryRoots()) applyToRoot(root);
    };
    const preview = (actorId, adjustment) => {
      const saved = game.settings.get(MODULE_ID, SETTING_KEY) ?? {};
      const value = adjustment ?? getPortraitAdjustment(saved, actorId);
      for (const root of getDirectoryRoots()) {
        applyPortraitAdjustmentToActor(root, actorId, value, snapshots);
        applyPortraitAdjustmentsToChat(root, game.actors, { ...saved, [actorId]: value }, snapshots);
        applyPortraitAdjustmentsToCombatTracker(root, game.combats, { ...saved, [actorId]: value }, snapshots);
      }
    };
    const cleanup = () => {
      for (const [hookName, hookId] of hookIds) Hooks.off(hookName, hookId);
      hookIds.length = 0;
      for (const [image, snapshot] of snapshots) restorePortraitImage(image, snapshot);
      snapshots.clear();
      if (activeController?.refresh === refresh) activeController = null;
    };
    addCleanup?.(cleanup);
    activeController = { refresh, preview };
    hookIds.push(["getActorContextOptions", Hooks.on("getActorContextOptions", handleContextOptions)]);
    hookIds.push(["renderApplicationV1", Hooks.on("renderApplicationV1", applyToApplication)]);
    hookIds.push(["renderApplicationV2", Hooks.on("renderApplicationV2", applyToApplication)]);
    hookIds.push(["renderActorDirectory", Hooks.on("renderActorDirectory", applyToApplication)]);
    hookIds.push(["renderChatMessageHTML", Hooks.on("renderChatMessageHTML", (_message, html) => {
      const root = html?.querySelectorAll ? html : html?.[0];
      if (root) applyToRoot(root);
    })]);
    hookIds.push(["renderCombatTracker", Hooks.on("renderCombatTracker", applyToApplication)]);
    refresh();
    return cleanup;
  }
});
