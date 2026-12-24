import { getApplicationElement, getOpenApplications } from "../../core/application-utils.js";

const CONTENT_LINK_SELECTOR = "a.content-link";
const SUPPORTED_DOCUMENT_NAMES = new Set([
  "Actor",
  "JournalEntry",
  "JournalEntryPage"
]);

function readAttribute(element, name) {
  return element?.getAttribute?.(name) ?? null;
}

/**
 * Return the compendium collection id from a compendium document UUID.
 * Foundry compendium UUIDs use the form:
 * Compendium.<package>.<pack>.<documentId>
 */
export function getCompendiumPackId(uuid) {
  if (typeof uuid !== "string" || !uuid.startsWith("Compendium.")) return null;

  const segments = uuid.split(".");
  if (segments.length < 4) return null;

  return `${segments[1]}.${segments[2]}`;
}

/**
 * Resolve a content link to a document or compendium collection.
 * Unknown or unresolved targets deliberately return null: we only remove a
 * link when we can positively identify its target and test its permissions.
 */
export function resolveContentLinkTarget(link, { packs, fromUuidSync } = {}) {
  const uuid = readAttribute(link, "data-uuid");
  const explicitPackId = readAttribute(link, "data-pack");
  const packId = explicitPackId || getCompendiumPackId(uuid);

  if (packId) {
    try {
      return packs?.get?.(packId) ?? null;
    } catch {
      return null;
    }
  }

  if (!uuid || typeof fromUuidSync !== "function") return null;

  try {
    return fromUuidSync(uuid) ?? null;
  } catch {
    return null;
  }
}

/**
 * Determine whether a content link points to a target the current user
 * cannot access at LIMITED permission or higher.
 *
 * This helper fails open when a target cannot be resolved or permission
 * cannot be evaluated, avoiding the accidental removal of ordinary links.
 */
export function shouldDisguiseUnreachableLink(link, {
  user,
  packs,
  fromUuidSync,
  limitedPermission
} = {}) {
  if (!user || limitedPermission === undefined || limitedPermission === null) return false;

  const target = resolveContentLinkTarget(link, { packs, fromUuidSync });
  if (!target || typeof target.testUserPermission !== "function") return false;

  try {
    return !target.testUserPermission(user, limitedPermission);
  } catch {
    return false;
  }
}

/**
 * Replace inaccessible content links with their visible text, removing the
 * icon and link behavior while preserving the text label.
 *
 * @returns {number} Number of links replaced.
 */
export function disguiseUnreachableLinks(root, {
  user,
  packs,
  fromUuidSync,
  limitedPermission,
  createTextNode = (text) => globalThis.document.createTextNode(text),
  onReplace = null
} = {}) {
  if (!root || typeof root.querySelectorAll !== "function") return 0;

  const links = [...root.querySelectorAll(CONTENT_LINK_SELECTOR)];
  if (root.matches?.(CONTENT_LINK_SELECTOR)) links.unshift(root);

  let replaced = 0;

  for (const link of links) {
    if (!shouldDisguiseUnreachableLink(link, {
      user,
      packs,
      fromUuidSync,
      limitedPermission
    })) continue;

    const visibleText = typeof link.innerText === "string"
      ? link.innerText
      : (link.textContent ?? "");

    const replacement = createTextNode(visibleText);
    onReplace?.(link, replacement, visibleText);
    link.replaceWith(replacement);
    replaced += 1;
  }

  return replaced;
}

/**
 * Find the underlying document for either legacy ApplicationV1 sheets or
 * ApplicationV2 document sheets.
 */
export function getRenderedApplicationDocumentName(application) {
  const candidates = [
    application?.document,
    application?.object,
    application?.actor,
    application?.entry,
    application?.page
  ];

  for (const candidate of candidates) {
    if (SUPPORTED_DOCUMENT_NAMES.has(candidate?.documentName)) {
      return candidate.documentName;
    }
  }

  return null;
}

function getRenderedRoot(rootLike) {
  if (rootLike && typeof rootLike.querySelectorAll === "function") return rootLike;

  if (typeof rootLike?.get === "function") {
    const element = rootLike.get(0);
    if (element && typeof element.querySelectorAll === "function") return element;
  }

  const firstElement = rootLike?.[0];
  if (firstElement && typeof firstElement.querySelectorAll === "function") return firstElement;

  return null;
}

/**
 * Restore transformed anchors only while their replacement text node is still
 * in the DOM. This avoids overwriting any subsequent edits made by other code.
 */
export function restoreDisguisedLinks(replacements) {
  let restored = 0;
  for (const { original, replacement, expectedText } of [...(replacements ?? [])].reverse()) {
    if (!original || !replacement?.parentNode) continue;
    if (expectedText !== undefined && replacement.textContent !== expectedText) continue;
    replacement.replaceWith(original);
    restored += 1;
  }
  replacements?.splice?.(0, replacements.length);
  return restored;
}

export const disguiseUnreachableLinksFeature = Object.freeze({
  id: "disguise-unreachable-links",
  category: "tweaks",
  scope: "world",
  defaultEnabled: false,
  requiresReload: false,
  name: "MANY_TWEAKS.Features.DisguiseUnreachableLinks.Name",
  hint: "MANY_TWEAKS.Features.DisguiseUnreachableLinks.Hint",

  enable({ logger, addCleanup } = {}) {
    // The feature is intended to protect player-facing presentation.
    // GMs can always inspect all linked documents normally.
    if (!game.user || game.user.isGM) return undefined;

    const processRender = (application, renderedHtml) => {
      if (!getRenderedApplicationDocumentName(application)) return;

      const root = getRenderedRoot(renderedHtml);
      if (!root) return;

      try {
        // Drop references to text nodes left behind by a previous render of
        // this same Application. They are already detached and need no restore.
        const replacements = replacementsByApplication.get(application) ?? [];
        for (let index = replacements.length - 1; index >= 0; index--) {
          if (!replacements[index].replacement?.parentNode) replacements.splice(index, 1);
        }

        const replaced = disguiseUnreachableLinks(root, {
          user: game.user,
          packs: game.packs,
          fromUuidSync: globalThis.fromUuidSync,
          limitedPermission: globalThis.CONST?.DOCUMENT_OWNERSHIP_LEVELS?.LIMITED,
          onReplace: (original, replacement, expectedText) =>
            replacements.push({ original, replacement, expectedText })
        });
        if (replacements.length) replacementsByApplication.set(application, replacements);
        else replacementsByApplication.delete(application);

        if (replaced > 0) {
          logger?.debug?.(`Disguised ${replaced} unreachable content link(s).`);
        }
      } catch (error) {
        logger?.warn?.("Could not process unreachable content links.", error);
      }
    };

    const hookIds = [];
    const replacementsByApplication = new Map();
    const cleanup = () => {
      for (const [hookName, hookId] of hookIds) Hooks.off(hookName, hookId);
      hookIds.length = 0;
      restoreDisguisedLinks([...replacementsByApplication.values()].flat());
      replacementsByApplication.clear();
    };
    addCleanup?.(cleanup);
    const handleClose = (application) => {
      // Closed applications discard their document tree. Release the retained
      // node references rather than trying to restore links in a dead window.
      replacementsByApplication.delete(application);
    };
    hookIds.push(["renderApplicationV1", Hooks.on("renderApplicationV1", processRender)]);
    hookIds.push(["renderApplicationV2", Hooks.on("renderApplicationV2", processRender)]);
    hookIds.push(["closeApplicationV1", Hooks.on("closeApplicationV1", handleClose)]);
    hookIds.push(["closeApplicationV2", Hooks.on("closeApplicationV2", handleClose)]);

    for (const application of getOpenApplications()) {
      const root = getApplicationElement(application);
      if (root) processRender(application, root);
    }
    return cleanup;
  }
});
