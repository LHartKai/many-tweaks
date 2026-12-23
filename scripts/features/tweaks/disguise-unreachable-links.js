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
  createTextNode = (text) => globalThis.document.createTextNode(text)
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

    link.replaceWith(createTextNode(visibleText));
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
        const replaced = disguiseUnreachableLinks(root, {
          user: game.user,
          packs: game.packs,
          fromUuidSync: globalThis.fromUuidSync,
          limitedPermission: globalThis.CONST?.DOCUMENT_OWNERSHIP_LEVELS?.LIMITED
        });

        if (replaced > 0) {
          logger?.debug?.(`Disguised ${replaced} unreachable content link(s).`);
        }
      } catch (error) {
        logger?.warn?.("Could not process unreachable content links.", error);
      }
    };

    const hookIds = [];
    const cleanup = () => {
      for (const [hookName, hookId] of hookIds) Hooks.off(hookName, hookId);
      hookIds.length = 0;
    };
    addCleanup?.(cleanup);
    hookIds.push(["renderApplicationV1", Hooks.on("renderApplicationV1", processRender)]);
    hookIds.push(["renderApplicationV2", Hooks.on("renderApplicationV2", processRender)]);
    return cleanup;
  }
});
