const CONTEXT_MENU_ACTION = "many-tweaks-clear-folder";

function localize(key, fallback) {
  const value = game.i18n?.localize?.(key);
  return typeof value === "string" && value !== key ? value : fallback;
}

function format(key, data, fallback) {
  const value = game.i18n?.format?.(key, data);
  return typeof value === "string" && value !== key ? value : fallback;
}

function asDocumentArray(collection) {
  if (!collection) return [];
  if (Array.isArray(collection)) return collection;
  if (Array.isArray(collection.contents)) return collection.contents;
  if (typeof collection[Symbol.iterator] === "function") return [...collection];
  if (typeof collection.values === "function") return [...collection.values()];
  return [];
}

function getDocumentFolderId(document) {
  return document?.folder?.id
    ?? (typeof document?.folder === "string" ? document.folder : null);
}

/**
 * Return IDs for documents stored directly in a world folder.
 * Documents in child folders are deliberately excluded.
 *
 * @param {object} folder Foundry Folder document.
 * @returns {string[]}
 */
export function getDirectFolderDocumentIds(folder) {
  if (!folder?.id || folder.inCompendium === true || folder.compendium) return [];

  const collection = folder.documentCollection ?? folder.contents;
  const uniqueIds = new Set();

  for (const document of asDocumentArray(collection)) {
    if (!document?.id || getDocumentFolderId(document) !== folder.id) continue;
    uniqueIds.add(document.id);
  }

  return [...uniqueIds];
}

/**
 * Resolve the folder row associated with a v13+ context-menu callback element.
 * Foundry passes a plain HTMLElement to ContextMenuEntry callbacks.
 */
export function getFolderFromContextElement(element, folders = game.folders) {
  const row = element?.closest?.("[data-folder-id]")
    ?? (element?.dataset?.folderId ? element : null)
    ?? element?.parentElement
    ?? null;
  const folderId = row?.dataset?.folderId
    ?? element?.dataset?.folderId
    ?? element?.parentElement?.dataset?.folderId;
  if (!folderId) return null;

  return folders?.get?.(folderId)
    ?? [...(folders?.contents ?? [])].find((folder) => folder.id === folderId)
    ?? null;
}

function buildConfirmationContent(folder, count) {
  const content = document.createElement("div");
  const message = document.createElement("p");
  const detail = document.createElement("p");

  message.textContent = format(
    "MANY_TWEAKS.Features.FolderClearing.ConfirmMessage",
    { folder: folder.name, count },
    `This will permanently delete ${count} document(s) directly inside "${folder.name}".`
  );
  detail.textContent = localize(
    "MANY_TWEAKS.Features.FolderClearing.ConfirmDetail",
    "The folder itself and all subfolders will be kept. Documents inside subfolders will not be deleted."
  );

  content.append(message, detail);
  return content;
}

async function confirmFolderClearing(folder, count) {
  const DialogV2 = foundry.applications?.api?.DialogV2;
  if (typeof DialogV2?.confirm !== "function") {
    throw new Error("Foundry DialogV2.confirm is unavailable.");
  }

  return DialogV2.confirm({
    window: {
      title: format(
        "MANY_TWEAKS.Features.FolderClearing.ConfirmTitle",
        { folder: folder.name },
        `Clear folder: ${folder.name}`
      )
    },
    content: buildConfirmationContent(folder, count),
    modal: true,
    rejectClose: false
  });
}

/**
 * Clear only the documents directly assigned to a world folder.
 *
 * @param {object} folder Foundry Folder document.
 * @param {object} options
 * @param {boolean} options.isGM Whether the current user is the GM.
 * @param {(folder: object, count: number) => Promise<boolean>} options.confirm
 */
export async function clearFolderContents(folder, {
  isGM = game.user?.isGM === true,
  confirm = confirmFolderClearing
} = {}) {
  if (isGM !== true) return { status: "forbidden", deletedCount: 0 };

  const DocumentClass = folder?.documentClass;
  if (
    !folder?.id
    || folder.inCompendium === true
    || folder.compendium
    || typeof DocumentClass?.deleteDocuments !== "function"
  ) {
    return { status: "unsupported", deletedCount: 0 };
  }

  const requestedIds = getDirectFolderDocumentIds(folder);
  if (requestedIds.length === 0) return { status: "empty", deletedCount: 0 };

  const accepted = await confirm(folder, requestedIds.length);
  if (accepted !== true) return { status: "cancelled", deletedCount: 0 };

  // Re-check the selected IDs after the dialog closes. This avoids deleting
  // entries that were moved out of the folder while confirmation was open.
  const requested = new Set(requestedIds);
  const currentIds = getDirectFolderDocumentIds(folder)
    .filter((id) => requested.has(id));

  if (currentIds.length === 0) return { status: "empty", deletedCount: 0 };

  const deleted = await DocumentClass.deleteDocuments(currentIds);
  return {
    status: "cleared",
    deletedCount: Array.isArray(deleted) ? deleted.length : currentIds.length
  };
}

async function handleClearFolder(element, logger) {
  if (game.user?.isGM !== true) return;

  const folder = getFolderFromContextElement(element);
  if (!folder) {
    ui.notifications.warn(localize(
      "MANY_TWEAKS.Features.FolderClearing.FolderNotFound",
      "Could not identify the selected folder."
    ));
    return;
  }

  try {
    const result = await clearFolderContents(folder, { isGM: game.user.isGM });

    if (result.status === "empty") {
      ui.notifications.info(localize(
        "MANY_TWEAKS.Features.FolderClearing.Empty",
        "This folder has no documents directly inside it."
      ));
    } else if (result.status === "cleared") {
      ui.notifications.info(format(
        "MANY_TWEAKS.Features.FolderClearing.Success",
        { count: result.deletedCount, folder: folder.name },
        `Deleted ${result.deletedCount} document(s) from "${folder.name}".`
      ));
    }
  } catch (error) {
    logger?.error?.("Could not clear the selected Folder.", error);
    ui.notifications.error(localize(
      "MANY_TWEAKS.Features.FolderClearing.Failed",
      "The folder contents could not be deleted."
    ));
  }
}

export function addFolderClearingContextOption(application, entries, logger) {
  if (!Array.isArray(entries) || game.user?.isGM !== true) return;
  if (entries.some((entry) => entry.action === CONTEXT_MENU_ACTION)) return;

  // Foundry v14 ContextMenuEntry uses label/onClick/visible. The callback
  // receives (event, target), where target is the folder HTMLElement.
  entries.splice(Math.min(4, entries.length), 0, {
    action: CONTEXT_MENU_ACTION,
    label: localize(
      "MANY_TWEAKS.Features.FolderClearing.ContextMenuLabel",
      "Clear Folder Contents"
    ),
    icon: '<i class="fa-solid fa-broom"></i>',
    visible: () => game.user?.isGM === true,
    onClick: (_event, target) => handleClearFolder(target, logger)
  });
}

export const folderClearing = Object.freeze({
  id: "folder-clearing",
  category: "tweaks",
  scope: "world",
  defaultEnabled: false,
  requiresReload: false,
  name: "MANY_TWEAKS.Features.FolderClearing.Name",
  hint: "MANY_TWEAKS.Features.FolderClearing.Hint",

  enable({ logger, addCleanup } = {}) {
    let hookId = null;
    const cleanup = () => {
      if (hookId !== null) Hooks.off("getFolderContextOptions", hookId);
    };
    addCleanup?.(cleanup);
    hookId = Hooks.on("getFolderContextOptions", (application, entries) => {
      addFolderClearingContextOption(application, entries, logger);
    });
    return cleanup;
  }
});
