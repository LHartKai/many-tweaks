const DIRECTORY_ITEM_SELECTOR = ".directory-item";
const SELECTED_CLASS = "many-tweaks-batch-selected";
const SELECTED_ATTRIBUTE = "data-many-tweaks-batch-selected";
const DROP_TARGET_CLASS = "many-tweaks-batch-drop-target";
const ROOT_DROP_TARGET_CLASS = "many-tweaks-batch-root-drop-target";
const CANVAS_DROP_TARGET_CLASS = "many-tweaks-batch-canvas-drop-target";
export const BATCH_DRAG_MIME = "application/x-many-tweaks-batch+json";

function getElement(target) {
  if (target?.nodeType === 1 || typeof target?.closest === "function") return target;
  return target?.parentElement ?? null;
}

function getSidebarTabId(row) {
  const tab = row?.closest?.(".sidebar-tab")
    ?? row?.closest?.("#sidebar [data-tab]")
    ?? row?.closest?.("#sidebar .tab[id]");
  if (!tab) return null;

  return tab.dataset?.tab
    || tab.getAttribute?.("data-tab")
    || tab.id
    || null;
}

export function isBatchSelectionGesture(event) {
  if (!event || event.button !== 0 || !event.shiftKey) return false;
  return event.ctrlKey === true || event.metaKey === true;
}

function isCompendiumDirectoryApplication(application) {
  const Compendium = globalThis.foundry?.applications?.sidebar?.apps?.Compendium;
  if (typeof Compendium === "function" && application instanceof Compendium) return true;
  return application?.constructor?.name === "Compendium";
}

export function getDirectoryItemIdentity(row, { application = null } = {}) {
  const data = row?.dataset;
  if (!data) return null;

  const entryId = data.entryId || data.documentId;
  if (entryId && isCompendiumDirectoryApplication(application)) {
    const packId = application?.collection?.collection
      ?? application?.options?.pack
      ?? application?.id
      ?? "unknown-pack";
    return {
      type: "compendium-entry",
      id: entryId,
      packId,
      key: `compendium-entry:${packId}:${entryId}`
    };
  }
  if (entryId) {
    return { type: "document", id: entryId, key: `document:${entryId}` };
  }

  if (data.pack) {
    return { type: "pack", id: data.pack, key: `pack:${data.pack}` };
  }

  if (data.folderId) {
    return { type: "folder", id: data.folderId, key: `folder:${data.folderId}` };
  }

  return null;
}

export class BatchSelectionState {
  #tabId = null;
  #selected = new Set();

  get tabId() {
    return this.#tabId;
  }

  get size() {
    return this.#selected.size;
  }

  get keys() {
    return [...this.#selected];
  }

  has(tabId, key) {
    return this.#tabId === tabId && this.#selected.has(key);
  }

  toggle(tabId, key) {
    if (this.#tabId !== tabId) {
      this.clear();
      this.#tabId = tabId;
    }

    if (this.#selected.has(key)) {
      this.#selected.delete(key);
      if (this.#selected.size === 0) this.#tabId = null;
      return false;
    }

    this.#selected.add(key);
    return true;
  }

  remove(tabId, key) {
    if (this.#tabId !== tabId || !this.#selected.delete(key)) return false;
    if (this.#selected.size === 0) this.#tabId = null;
    return true;
  }

  clear() {
    this.#selected.clear();
    this.#tabId = null;
  }
}

function setRowSelected(row, selected) {
  row.classList?.toggle(SELECTED_CLASS, selected);
  if (selected) row.setAttribute?.(SELECTED_ATTRIBUTE, "true");
  else row.removeAttribute?.(SELECTED_ATTRIBUTE);
}

export function applyBatchSelectionToDirectory(root, tabId, selection, application = null) {
  if (!root || !tabId || !selection) return 0;

  const rows = [...(root.querySelectorAll?.(DIRECTORY_ITEM_SELECTOR) ?? [])];
  if (root.matches?.(DIRECTORY_ITEM_SELECTOR)) rows.unshift(root);

  let selectedCount = 0;
  for (const row of rows) {
    const identity = getDirectoryItemIdentity(row, { application });
    const selected = Boolean(identity && selection.has(tabId, identity.key));
    setRowSelected(row, selected);
    if (selected) selectedCount += 1;
  }

  return selectedCount;
}

function clearRenderedDropTargets(root = globalThis.document) {
  for (const selector of [
    "." + DROP_TARGET_CLASS,
    "." + ROOT_DROP_TARGET_CLASS,
    "." + CANVAS_DROP_TARGET_CLASS,
    ".many-tweaks-batch-sheet-drop-target"
  ]) {
    for (const element of root?.querySelectorAll?.(selector) ?? []) {
      element.classList?.remove(selector.slice(1));
    }
  }
}

function clearRenderedSelection(root = globalThis.document) {
  for (const row of root?.querySelectorAll?.("." + SELECTED_CLASS) ?? []) {
    setRowSelected(row, false);
  }
  clearRenderedDropTargets(root);
}

function getSidebarDirectoryTarget(eventTarget, contexts = null) {
  const target = getElement(eventTarget);
  if (!target) return null;

  const row = target.closest?.(DIRECTORY_ITEM_SELECTOR);
  const folderContainer = target.closest?.(".folder[data-folder-id]")
    ?? target.closest?.("[data-folder-id].folder");
  const selectionRow = row ?? folderContainer;
  if (!selectionRow) return null;

  const context = contexts
    ? getDirectoryContext(contexts, selectionRow)
    : null;
  // Sidebar rows are supported without a registered application for backwards
  // compatibility; detached directory windows are accepted only when registered.
  if (!target.closest?.("#sidebar") && !context) return null;

  const tabId = context?.tabId ?? getSidebarTabId(selectionRow);
  const identity = getDirectoryItemIdentity(selectionRow, {
    application: context?.application ?? null
  });
  if (!tabId || !identity) return null;

  return { row: selectionRow, tabId, identity, context };
}

export function handleBatchSelectionClick(event, selection, contexts = null) {
  if (!isBatchSelectionGesture(event)) return false;

  const target = getSidebarDirectoryTarget(event.target, contexts);
  if (!target) return false;

  event.preventDefault();
  event.stopPropagation();

  const selected = selection.toggle(target.tabId, target.identity.key);
  setRowSelected(target.row, selected);
  return true;
}

export function isBatchContextMenuInteraction(event) {
  const target = getContextMenuTargetElement(event?.target);
  if (!target) return false;

  // Foundry v14 renders ContextMenu as a menu element. Keep the selected
  // directory rows while the user is interacting with that menu so that
  // wrapped native actions can still resolve the complete batch.
  return Boolean(target.closest?.(
    ".context-menu, #context-menu, [role='menu'], [data-context-menu]"
  ));
}

export function clearBatchSelectionOnOtherClick(event, selection) {
  if (!event || isBatchSelectionGesture(event) || selection?.size === 0) return false;
  if (isBatchContextMenuInteraction(event)) return false;
  selection.clear();
  return true;
}

export function createBatchDragPayload({
  tabId,
  documentName,
  selectedKeys,
  selectedRows,
  sourceIdentity
}) {
  if (!tabId || !documentName || sourceIdentity?.type !== "document") return null;

  let ids = [];
  if (Array.isArray(selectedKeys)) {
    ids = selectedKeys
      .filter((key) => typeof key === "string" && key.startsWith("document:"))
      .map((key) => key.slice("document:".length));
  } else {
    ids = [...(selectedRows ?? [])]
      .map(getDirectoryItemIdentity)
      .filter((identity) => identity?.type === "document")
      .map((identity) => identity.id);
  }

  ids = [...new Set(ids)];
  if (ids.length < 2 || !ids.includes(sourceIdentity.id)) return null;

  return { version: 1, tabId, documentName, ids };
}

export function parseBatchDragPayload(raw) {
  if (typeof raw !== "string" || !raw) return null;

  try {
    const payload = JSON.parse(raw);
    if (
      payload?.version !== 1
      || typeof payload.tabId !== "string"
      || !payload.tabId
      || typeof payload.documentName !== "string"
      || !payload.documentName
      || !Array.isArray(payload.ids)
      || payload.ids.length < 2
      || payload.ids.some((id) => typeof id !== "string" || !id)
    ) {
      return null;
    }

    return {
      version: 1,
      tabId: payload.tabId,
      documentName: payload.documentName,
      ids: [...new Set(payload.ids)]
    };
  } catch {
    return null;
  }
}

export async function moveBatchDocuments({ ids, collection, folder = null, user }) {
  if (!Array.isArray(ids) || !collection || !user) {
    return { moved: 0, failed: 0, skipped: 0 };
  }
  if (folder !== null && !folder?.id) {
    return { moved: 0, failed: ids.length, skipped: 0 };
  }

  const destinationFolderId = folder?.id ?? null;
  const uniqueIds = [...new Set(ids)];
  const documents = uniqueIds.map((id) => collection.get?.(id));
  const missing = documents.filter((document) => !document).length;
  const validDocuments = documents.filter(Boolean);
  const pending = validDocuments.filter((document) =>
    (document.folder?.id ?? null) !== destinationFolderId
  );
  const skipped = validDocuments.length - pending.length;
  const denied = pending.filter((document) =>
    typeof document.canUserModify === "function"
      && !document.canUserModify(user, "update")
  ).length;

  // Documents already in the destination need no permission check. Keep the
  // move atomic for documents that actually require an update.
  if (missing > 0) {
    return { moved: 0, failed: uniqueIds.length, skipped: 0 };
  }
  if (denied > 0) {
    return { moved: 0, failed: pending.length, skipped };
  }
  const results = await Promise.allSettled(
    pending.map((document) => document.update({ folder: destinationFolderId }))
  );

  return {
    moved: results.filter((result) => result.status === "fulfilled").length,
    failed: results.filter((result) => result.status === "rejected").length,
    skipped
  };
}

function isDocumentDirectoryApplication(application) {
  return Boolean(
    application
    && typeof application.documentName === "string"
    && application.collection
  );
}

function getApplicationTabId(application) {
  const candidates = [
    application?.tabName,
    application?.id,
    application?.options?.id
  ];

  return candidates.find((candidate) =>
    typeof candidate === "string" && candidate.length > 0
  ) ?? null;
}

function getRenderedRoot(element) {
  if (element && typeof element.querySelectorAll === "function") return element;

  const firstElement = typeof element?.get === "function"
    ? element.get(0)
    : element?.[0];

  return firstElement && typeof firstElement.querySelectorAll === "function"
    ? firstElement
    : null;
}

function getDirectoryContext(contexts, element) {
  const target = getElement(element);
  if (!target) return null;

  for (const [root, context] of contexts) {
    if (root === target || root.contains?.(target)) return { ...context, root };
  }

  const tabId = getSidebarTabId(target);
  if (!tabId) return null;
  for (const [root, context] of contexts) {
    if (context.tabId === tabId) return { ...context, root };
  }
  return null;
}

function getDirectoryContextForApplication(contexts, application) {
  for (const [root, context] of contexts) {
    if (context.application === application) return { ...context, root };
  }

  const root = getRenderedRoot(application?.element);
  const tabId = getApplicationTabId(application);
  if (!root || !tabId || !isDocumentDirectoryApplication(application)) return null;
  return { root, application, tabId };
}

function getContextMenuTargetElement(target) {
  if (target?.nodeType === 1 || typeof target?.closest === "function") return target;
  const firstElement = typeof target?.get === "function" ? target.get(0) : target?.[0];
  return firstElement?.nodeType === 1 ? firstElement : getElement(target);
}

function getContextMenuDirectoryRow(target) {
  const element = getContextMenuTargetElement(target);
  if (!element) return null;
  return element.closest?.(DIRECTORY_ITEM_SELECTOR)
    ?? element.closest?.(".folder[data-folder-id]")
    ?? (element.matches?.(DIRECTORY_ITEM_SELECTOR) || element.matches?.(".folder[data-folder-id]")
      ? element
      : null);
}

export function getSelectedContextMenuTargets(target, contexts, selection, application = null) {
  const clickedRow = getContextMenuDirectoryRow(target);
  if (!clickedRow) return [];

  const context = getDirectoryContext(contexts, clickedRow)
    ?? getDirectoryContextForApplication(contexts, application);
  if (!context?.root || !context.tabId) return [clickedRow];

  const clickedIdentity = getDirectoryItemIdentity(clickedRow, {
    application: context.application
  });
  if (!clickedIdentity || selection?.size < 2
    || !selection.has(context.tabId, clickedIdentity.key)) {
    return [clickedRow];
  }

  const rows = new Set([
    ...(context.root.querySelectorAll?.(DIRECTORY_ITEM_SELECTOR) ?? []),
    ...(context.root.querySelectorAll?.(".folder[data-folder-id]") ?? [])
  ]);
  if (context.root.matches?.(DIRECTORY_ITEM_SELECTOR)
    || context.root.matches?.(".folder[data-folder-id]")) rows.add(context.root);

  const selectedRows = [...rows].filter((row) => {
    const identity = getDirectoryItemIdentity(row, { application: context.application });
    if (!identity || identity.type !== clickedIdentity.type) return false;
    if (identity.type === "compendium-entry" && identity.packId !== clickedIdentity.packId) return false;
    return selection.has(context.tabId, identity.key);
  });

  return selectedRows.length > 1 ? selectedRows : [clickedRow];
}

function isContextMenuOptionVisible(option, target) {
  const condition = option?.visible ?? option?.condition;
  if (typeof condition === "boolean") return condition;
  if (typeof condition !== "function") return true;
  try {
    return condition.call(option, target) !== false;
  } catch (error) {
    globalThis.console?.warn?.("[Many Tweaks] Could not evaluate a Batch Select context-menu condition.", error);
    return false;
  }
}

export function isDeleteContextMenuOption(option) {
  const values = [option?.action, option?.name, option?.label, option?.title, option?.id]
    .filter((value) => typeof value === "string" && value.trim())
    .flatMap((value) => {
      const localized = globalThis.game?.i18n?.localize?.(value);
      return [value, ...(localized && localized !== value ? [localized] : [])];
    });

  return values.some((value) =>
    /(?:^|[.\s:_-])(?:delete|deletar|excluir|apagar)(?:$|[.\s:_-])/i.test(value.trim())
  );
}

export async function getSelectedContextMenuDocuments(clickedTarget, selectedRows, contexts, application = null) {
  const clickedRow = getContextMenuDirectoryRow(clickedTarget);
  if (!clickedRow) return [];

  const context = getDirectoryContext(contexts, clickedRow)
    ?? getDirectoryContextForApplication(contexts, application);
  if (!context?.application) return [];

  const rows = [clickedRow, ...(selectedRows ?? []).filter((row) => row !== clickedRow)];
  const documents = [];
  const seenIds = new Set();

  for (const row of rows) {
    const identity = getDirectoryItemIdentity(row, { application: context.application });
    if (!identity || seenIds.has(identity.key)) continue;
    seenIds.add(identity.key);

    const collection = identity.type === "folder"
      ? globalThis.game?.folders
      : context.application.collection;

    let document = collection?.get?.(identity.id) ?? null;
    if (!document && identity.type === "compendium-entry") {
      document = await collection?.getDocument?.(identity.id) ?? null;
    }
    if (!document) return [];
    documents.push(document);
  }

  return documents;
}

export async function deleteSelectedDocumentsWithOneConfirmation(documents) {
  const uniqueDocuments = [];
  const seenIds = new Set();

  for (const document of documents ?? []) {
    if (!document?.id || seenIds.has(document.id)) continue;
    seenIds.add(document.id);
    uniqueDocuments.push(document);
  }

  const allIds = uniqueDocuments.map((document) => document.id);
  if (uniqueDocuments.length < 2) {
    return {
      confirmed: false, deleted: 0, failed: uniqueDocuments.length,
      deletedIds: [], failedIds: allIds
    };
  }

  if (uniqueDocuments.some((document) => typeof document.delete !== "function")) {
    return {
      confirmed: false, deleted: 0, failed: uniqueDocuments.length,
      deletedIds: [], failedIds: allIds
    };
  }

  const [confirmationDocument, ...remainingDocuments] = uniqueDocuments;
  if (typeof confirmationDocument.deleteDialog !== "function") {
    return {
      confirmed: false, deleted: 0, failed: uniqueDocuments.length,
      deletedIds: [], failedIds: allIds
    };
  }

  // The native confirmation is shown once and deletes the first selected document.
  // The remaining documents are deleted directly, without additional dialogs.
  const confirmedDocument = await confirmationDocument.deleteDialog();
  if (!confirmedDocument) {
    return { confirmed: false, deleted: 0, failed: 0, deletedIds: [], failedIds: [] };
  }

  const deletedIds = [confirmationDocument.id];
  const failedIds = [];
  for (const document of remainingDocuments) {
    try {
      const result = await document.delete();
      if (result) deletedIds.push(document.id);
      else failedIds.push(document.id);
    } catch (error) {
      failedIds.push(document.id);
      globalThis.console?.error?.("[Many Tweaks] Could not delete a selected document during Batch Select.", error);
    }
  }

  return {
    confirmed: true,
    deleted: deletedIds.length,
    failed: failedIds.length,
    deletedIds,
    failedIds
  };
}

function notifyBatchDeleteUnavailable() {
  const message = globalThis.game?.i18n?.localize?.(
    "MANY_TWEAKS.Features.BatchSelect.DeleteBatchUnavailable"
  );
  globalThis.ui?.notifications?.warn?.(message && message !== "MANY_TWEAKS.Features.BatchSelect.DeleteBatchUnavailable"
    ? message
    : "Could not resolve every selected document. Nothing was deleted.");
}

function notifyBatchDeleteError() {
  const message = globalThis.game?.i18n?.localize?.(
    "MANY_TWEAKS.Features.BatchSelect.DeleteBatchError"
  );
  globalThis.ui?.notifications?.error?.(message && message !== "MANY_TWEAKS.Features.BatchSelect.DeleteBatchError"
    ? message
    : "The batch delete operation could not be completed.");
}

export function updateSelectionAfterBatchDelete(rows, result, selection, application, tabId) {
  const deletedIds = new Set(result?.deletedIds ?? []);
  for (const row of rows ?? []) {
    const identity = getDirectoryItemIdentity(row, { application });
    if (!identity || !deletedIds.has(identity.id)) continue;
    selection.remove(tabId, identity.key);
    setRowSelected(row, false);
  }
}

export function wrapBatchContextMenuOptions(
  menuItems,
  resolveTargets,
  wrappedEntries = new WeakSet(),
  resolveDeleteDocuments = null,
  onDeleteComplete = null
) {
  if (!Array.isArray(menuItems) || typeof resolveTargets !== "function") return 0;
  let wrapped = 0;

  for (const option of menuItems) {
    if (!option || typeof option !== "object" || wrappedEntries.has(option)) continue;
    const callbackKey = typeof option.onClick === "function"
      ? "onClick"
      : typeof option.callback === "function"
        ? "callback"
        : null;
    if (!callbackKey) continue;

    const originalCallback = option[callbackKey];
    option[callbackKey] = function (...args) {
      const event = callbackKey === "onClick" ? args[0] : null;
      const clickedTarget = callbackKey === "onClick" ? args[1] : args[0];
      const targets = resolveTargets(clickedTarget);
      if (!Array.isArray(targets) || targets.length < 2) {
        return originalCallback.apply(this, args);
      }

      const eligibleTargets = targets.filter((target) => isContextMenuOptionVisible(option, target));
      if (!eligibleTargets.length) return undefined;

      if (isDeleteContextMenuOption(option)) {
        return (async () => {
          try {
            if (typeof resolveDeleteDocuments !== "function") {
              notifyBatchDeleteUnavailable();
              return undefined;
            }

            const documents = await resolveDeleteDocuments(clickedTarget, eligibleTargets);
            if (!Array.isArray(documents) || documents.length !== eligibleTargets.length) {
              notifyBatchDeleteUnavailable();
              return undefined;
            }

            const result = await deleteSelectedDocumentsWithOneConfirmation(documents);
            if (result.confirmed && typeof onDeleteComplete === "function") {
              try {
                onDeleteComplete(eligibleTargets, result);
              } catch (error) {
                globalThis.console?.error?.("[Many Tweaks] Could not reconcile the Batch Select state after deletion.", error);
              }
            }
            if (result.failed > 0) {
              const message = globalThis.game?.i18n?.format?.(
                "MANY_TWEAKS.Features.BatchSelect.DeleteBatchPartial",
                { deleted: result.deleted, failed: result.failed }
              );
              globalThis.ui?.notifications?.warn?.(
                message && message !== "MANY_TWEAKS.Features.BatchSelect.DeleteBatchPartial"
                  ? message
                  : `Deleted ${result.deleted} item(s); ${result.failed} could not be deleted.`
              );
            }
            return result;
          } catch (error) {
            globalThis.console?.error?.("[Many Tweaks] Batch Select could not complete the selected deletion.", error);
            notifyBatchDeleteError();
            return {
              confirmed: false, deleted: 0, failed: eligibleTargets.length,
              deletedIds: [], failedIds: []
            };
          }
        })();
      }

      // Other context actions continue to invoke their native callbacks individually.
      // This preserves callbacks that close over the document used to build the menu.
      return eligibleTargets.reduce((pending, target) => pending.then(() => (
        callbackKey === "onClick"
          ? originalCallback.call(this, event, target)
          : originalCallback.call(this, target)
      )), Promise.resolve());
    };

    wrappedEntries.add(option);
    wrapped += 1;
  }

  return wrapped;
}

function getDirectoryContextByTab(contexts, tabId, documentName) {
  for (const [root, context] of contexts) {
    if (
      context.tabId === tabId
      && (!documentName || context.application.documentName === documentName)
    ) {
      return { ...context, root };
    }
  }
  return null;
}

export function getDirectoryDropTarget(eventTarget, contexts, payload) {
  const element = getElement(eventTarget);
  if (!element || !payload) return null;

  const row = element.closest?.(DIRECTORY_ITEM_SELECTOR) ?? null;
  const folderContainer = element.closest?.(".folder[data-folder-id]")
    ?? element.closest?.("[data-folder-id].folder");

  // Do not treat directory controls as a root drop area. A draggable document
  // row may contain an anchor, so the row/folder checks take precedence.
  if (!row && !folderContainer && element.closest?.("button, input, textarea, select, a")) {
    return null;
  }

  const tabId = getSidebarTabId(element);
  if (tabId && tabId !== payload.tabId) return null;

  const context = getDirectoryContext(contexts, element)
    ?? (tabId === payload.tabId
      ? getDirectoryContextByTab(contexts, payload.tabId, payload.documentName)
      : null);
  if (
    !context
    || context.tabId !== payload.tabId
    || context.application.documentName !== payload.documentName
    || isCompendiumDirectoryApplication(context.application)
  ) {
    return null;
  }

  // Foundry v14 normally uses a .folder wrapper with data-folder-id. Also
  // support directory variants that put the folder ID on the row itself.
  const rowIdentity = row ? getDirectoryItemIdentity(row) : null;
  const folderId = folderContainer?.dataset?.folderId
    ?? folderContainer?.getAttribute?.("data-folder-id")
    ?? (rowIdentity?.type === "folder" ? rowIdentity.id : null);
  if (folderId) {
    const folder = globalThis.game?.folders?.get?.(folderId);
    if (!folder || folder.type !== payload.documentName) return null;
    return {
      context,
      folder,
      row: folderContainer ?? row,
      tabId: context.tabId,
      isRoot: false
    };
  }

  // If the drop lands on a document row inside a folder, use that containing
  // folder. If it lands on a root-level document, treat it as a root drop.
  if (row) {
    const parentFolder = row.closest?.(".folder[data-folder-id]")
      ?? row.closest?.("[data-folder-id].folder");
    const parentFolderId = parentFolder?.dataset?.folderId
      ?? parentFolder?.getAttribute?.("data-folder-id");
    const folder = parentFolderId
      ? globalThis.game?.folders?.get?.(parentFolderId)
      : null;

    if (parentFolderId && (!folder || folder.type !== payload.documentName)) return null;
    return {
      context,
      folder,
      row: parentFolder ?? row,
      tabId: context.tabId,
      isRoot: !parentFolderId
    };
  }

  // Any non-interactive area in the matching directory can be used to move
  // documents back to folder: null.
  const directoryList = context.root.querySelector?.(".directory-list");
  const rootElement = directoryList
    && (directoryList === element || directoryList.contains?.(element))
    ? directoryList
    : context.root;

  return {
    context,
    folder: null,
    row: rootElement,
    tabId: context.tabId,
    isRoot: true
  };
}

function getCanvasDropTarget(eventTarget) {
  const element = getElement(eventTarget);
  if (!element) return null;

  const canvasInstance = globalThis.canvas;
  const renderer = canvasInstance?.app?.renderer;
  const views = [
    renderer?.canvas,
    renderer?.view,
    canvasInstance?.app?.view
  ].filter(Boolean);

  for (const view of views) {
    if (view === element || view.contains?.(element)) {
      return element.closest?.("#board") ?? view.closest?.("#board") ?? view;
    }
  }

  return element.closest?.("#board") ?? null;
}

function isCanvasBatchPayload(payload) {
  return payload?.documentName === "Actor"
    && Array.isArray(payload.ids)
    && payload.ids.length >= 2;
}

function getActorFromApplication(application) {
  const candidates = [
    application?.actor,
    application?.document,
    application?.object
  ];
  return candidates.find((candidate) =>
    candidate?.documentName === "Actor"
    || candidate?.constructor?.metadata?.name === "Actor"
  ) ?? null;
}

function getActorSheetContext(contexts, element) {
  const target = getElement(element);
  if (!target) return null;

  for (const [root, context] of contexts) {
    if (root === target || root.contains?.(target)) return { ...context, root };
  }
  return null;
}

export function getActorSheetDropTarget(eventTarget, sheetContexts, payload) {
  if (payload?.documentName !== "Item" || !Array.isArray(payload.ids) || payload.ids.length < 2) {
    return null;
  }

  const context = getActorSheetContext(sheetContexts, eventTarget);
  if (!context?.actor) return null;
  return { type: "actor-sheet", ...context };
}

function getItemSourceContext(directoryContexts, payload) {
  for (const [root, context] of directoryContexts) {
    if (
      context.tabId === payload.tabId
      && context.application.documentName === "Item"
      && context.application.collection
      && !isCompendiumDirectoryApplication(context.application)
    ) {
      return { ...context, root };
    }
  }
  return null;
}

/**
 * Create several owned Items on an Actor sheet. Legacy ActorSheet exposes
 * _onDropItemCreate(itemData, event) with an array-aware contract; V2 uses
 * the Actor document's embedded-document creation API.
 */
export async function createBatchOwnedItems({ ids, collection, actor, application, event, user }) {
  if (!Array.isArray(ids) || !collection || !actor || !user) {
    return { created: 0, failed: Array.isArray(ids) ? ids.length : 0 };
  }

  if (typeof actor.canUserModify === "function" && !actor.canUserModify(user, "update")) {
    return { created: 0, failed: ids.length };
  }

  const uniqueIds = [...new Set(ids)];
  const sourceItems = uniqueIds.map((id) => collection.get?.(id));
  const missing = sourceItems.filter((item) => !item).length;
  const validItems = sourceItems.filter(Boolean);

  if (missing > 0) return { created: 0, failed: uniqueIds.length };

  const itemData = validItems.map((item) => {
    const data = item.toObject();
    delete data._id;
    delete data.folder;
    delete data.sort;
    return data;
  });

  let created;
  if (typeof application?._onDropItemCreate === "function") {
    created = await application._onDropItemCreate(itemData, event);
  } else if (typeof actor.createEmbeddedDocuments === "function") {
    created = await actor.createEmbeddedDocuments("Item", itemData);
  } else {
    return { created: 0, failed: itemData.length };
  }

  const createdCount = Array.isArray(created) ? created.length : 0;
  return {
    created: createdCount,
    failed: Math.max(0, itemData.length - createdCount)
  };
}

function getBatchDropTarget(eventTarget, contexts, sheetContexts, payload) {
  const actorSheetTarget = getActorSheetDropTarget(eventTarget, sheetContexts, payload);
  if (actorSheetTarget) return actorSheetTarget;

  if (isCanvasBatchPayload(payload)) {
    const canvasRoot = getCanvasDropTarget(eventTarget);
    if (canvasRoot) return { type: "canvas", element: canvasRoot };
  }

  const directoryTarget = getDirectoryDropTarget(eventTarget, contexts, payload);
  if (directoryTarget) return { type: "directory", ...directoryTarget };
  return null;
}

export function handleBatchDragStart(event, contexts, selection) {
  const target = getSidebarDirectoryTarget(event.target, contexts);
  if (!target || target.identity.type !== "document") return null;

  const context = getDirectoryContext(contexts, target.row)
    ?? getDirectoryContextByTab(contexts, target.tabId);
  if (!context || context.tabId !== target.tabId) return null;
  if (!selection.has(target.tabId, target.identity.key)) return null;

  const payload = createBatchDragPayload({
    tabId: context.tabId,
    documentName: context.application.documentName,
    selectedKeys: selection.keys,
    sourceIdentity: target.identity
  });
  if (!payload) return null;

  // Keep the payload in memory for the entire drag session. Some native drop
  // targets consume or replace custom DataTransfer types while the drag travels.
  try {
    event.dataTransfer?.setData?.(BATCH_DRAG_MIME, JSON.stringify(payload));
    if (event.dataTransfer) event.dataTransfer.effectAllowed = "copyMove";
  } catch {
    // The in-memory payload remains available as the reliable fallback.
  }

  return payload;
}

export function handleBatchDragOver(event, contexts, activePayload, sheetContexts = new Map()) {
  const target = getBatchDropTarget(event.target, contexts, sheetContexts, activePayload);
  if (!target) return false;

  event.preventDefault();
  if (event.dataTransfer) {
    try {
      event.dataTransfer.dropEffect = target.type === "canvas" || target.type === "actor-sheet" ? "copy" : "move";
    } catch {
      // Some browser DataTransfer implementations expose a read-only property.
    }
  }

  const dropElement = target.type === "canvas" ? target.element
    : target.type === "actor-sheet" ? target.root
      : target.row;
  dropElement?.classList?.add(
    target.type === "canvas"
      ? CANVAS_DROP_TARGET_CLASS
      : target.type === "actor-sheet"
        ? "many-tweaks-batch-sheet-drop-target"
        : target.isRoot
          ? ROOT_DROP_TARGET_CLASS
          : DROP_TARGET_CLASS
  );
  return true;
}

function localize(key, data = {}) {
  const i18n = globalThis.game?.i18n;
  if (typeof i18n?.format === "function") return i18n.format(key, data);
  return i18n?.localize?.(key) ?? key;
}

export async function createBatchActorTokens({
  ids,
  collection,
  scene,
  canvas: canvasInstance,
  user,
  clientX,
  clientY
}) {
  if (
    !Array.isArray(ids)
    || !collection
    || !scene
    || !canvasInstance?.canvasCoordinatesFromClient
    || !user
    || !Number.isFinite(clientX)
    || !Number.isFinite(clientY)
  ) {
    return { created: 0, failed: Array.isArray(ids) ? ids.length : 0 };
  }

  if (
    typeof scene.canUserModify === "function"
    && !scene.canUserModify(user, "update")
  ) {
    return { created: 0, failed: ids.length };
  }

  const uniqueIds = [...new Set(ids)];
  const actors = uniqueIds.map((id) => collection.get?.(id));
  const missing = actors.filter((actor) => !actor).length;
  const validActors = actors.filter(Boolean);
  const denied = validActors.filter((actor) =>
    typeof actor.canUserModify === "function"
      && !actor.canUserModify(user, "update")
  ).length;

  // Avoid placing only a subset of the selected actors.
  if (missing > 0 || denied > 0) {
    return { created: 0, failed: uniqueIds.length };
  }

  const origin = canvasInstance.canvasCoordinatesFromClient({ x: clientX, y: clientY });
  if (!Number.isFinite(origin?.x) || !Number.isFinite(origin?.y)) {
    return { created: 0, failed: validActors.length };
  }

  const tokenDocuments = await Promise.all(
    validActors.map((actor) => actor.getTokenDocument())
  );
  const gridSize = Number(
    canvasInstance.dimensions?.size
      ?? canvasInstance.grid?.size
      ?? scene.dimensions?.size
      ?? scene.grid?.size
      ?? 100
  ) || 100;
  const columns = Math.ceil(Math.sqrt(tokenDocuments.length));
  const rows = Math.ceil(tokenDocuments.length / columns);
  const maxWidth = Math.max(1, ...tokenDocuments.map((token) => Number(token.width) || 1));
  const maxHeight = Math.max(1, ...tokenDocuments.map((token) => Number(token.height) || 1));
  const cellWidth = maxWidth * gridSize;
  const cellHeight = maxHeight * gridSize;
  const startX = origin.x - (columns * cellWidth) / 2;
  const startY = origin.y - (rows * cellHeight) / 2;

  const tokenData = tokenDocuments.map((token, index) => {
    const column = index % columns;
    const row = Math.floor(index / columns);
    const width = Number(token.width) || 1;
    const height = Number(token.height) || 1;
    const x = startX + column * cellWidth + ((maxWidth - width) * gridSize) / 2;
    const y = startY + row * cellHeight + ((maxHeight - height) * gridSize) / 2;
    const snapped = typeof token.getSnappedPosition === "function"
      ? token.getSnappedPosition({ x, y, width, height })
      : { x, y };
    const data = token.toObject();
    delete data._id;
    data.x = snapped.x;
    data.y = snapped.y;
    return data;
  });

  const created = await scene.createEmbeddedDocuments("Token", tokenData);
  return {
    created: created.length,
    failed: tokenData.length - created.length
  };
}

function notifyMoveResult({ moved, failed, skipped }) {
  if (moved > 0) {
    globalThis.ui?.notifications?.info?.(
      localize("MANY_TWEAKS.Features.BatchSelect.Moved", { count: moved })
    );
  }
  if (failed > 0) {
    globalThis.ui?.notifications?.warn?.(
      localize("MANY_TWEAKS.Features.BatchSelect.MoveFailed", { count: failed })
    );
  }
  if (moved === 0 && failed === 0 && skipped > 0) {
    globalThis.ui?.notifications?.info?.(
      localize("MANY_TWEAKS.Features.BatchSelect.AlreadyInFolder")
    );
  }
}

export function handleBatchDrop(
  event,
  contexts,
  selection,
  activePayload,
  sheetContexts = new Map(),
  clearSelectionUI = clearRenderedSelection
) {
  let transferPayload = null;
  try {
    transferPayload = parseBatchDragPayload(event.dataTransfer?.getData(BATCH_DRAG_MIME));
  } catch {
    // Continue with the in-memory drag-session payload.
  }

  const payload = transferPayload ?? activePayload;
  const target = getBatchDropTarget(event.target, contexts, sheetContexts, payload);
  if (!target) return false;

  // Validate the source before cancelling the browser/Foundry drop. A source
  // directory can close while a drag is in progress; in that case let Foundry
  // perform its native single-item drop rather than swallowing the event.
  const itemSourceContext = target.type === "actor-sheet"
    ? getItemSourceContext(contexts, payload)
    : null;
  const actorSourceContext = target.type === "canvas"
    ? [...contexts.values()].find((entry) =>
      entry.tabId === payload.tabId
      && entry.application.documentName === "Actor"
      && !isCompendiumDirectoryApplication(entry.application)
    )
    : null;
  if (target.type === "actor-sheet" && !itemSourceContext) return false;
  if (target.type === "canvas" && !actorSourceContext?.application?.collection) return false;

  event.preventDefault();
  event.stopPropagation();
  event.stopImmediatePropagation?.();

  if (target.type === "actor-sheet") {
    const sourceContext = itemSourceContext;

    void createBatchOwnedItems({
      ids: payload.ids,
      collection: sourceContext.application.collection,
      actor: target.actor,
      application: target.application,
      event,
      user: globalThis.game?.user
    }).then(({ created, failed }) => {
      if (created > 0) {
        // Clear the complete batch after any confirmed creation. Retaining the
        // entire selection after a partial result could duplicate successful copies.
        selection.clear();
        clearSelectionUI();
        globalThis.ui?.notifications?.info?.(
          localize("MANY_TWEAKS.Features.BatchSelect.ItemsAdded", { count: created })
        );
      }
      if (failed > 0) {
        globalThis.ui?.notifications?.warn?.(
          localize("MANY_TWEAKS.Features.BatchSelect.ItemsAddFailed", { count: failed })
        );
      }
    }).catch((error) => {
      globalThis.console?.error?.("Many Tweaks | Batch Select could not add Items to the Actor.", error);
      globalThis.ui?.notifications?.error?.(
        localize("MANY_TWEAKS.Features.BatchSelect.ItemsAddError")
      );
    });
    return true;
  }

  if (target.type === "canvas") {
    const canvasInstance = globalThis.canvas;
    const scene = canvasInstance?.scene;
    void createBatchActorTokens({
      ids: payload.ids,
      collection: actorSourceContext.application.collection,
      scene,
      canvas: canvasInstance,
      user: globalThis.game?.user,
      clientX: event.clientX,
      clientY: event.clientY
    }).then(({ created, failed }) => {
      if (created > 0) {
        // Some tokens may already have been committed. Do not offer the full
        // source selection for another drop, which could duplicate those tokens.
        selection.clear();
        clearSelectionUI();
        globalThis.ui?.notifications?.info?.(
          localize("MANY_TWEAKS.Features.BatchSelect.TokensCreated", { count: created })
        );
      }
      if (failed > 0) {
        globalThis.ui?.notifications?.warn?.(
          localize("MANY_TWEAKS.Features.BatchSelect.TokenCreationFailed", { count: failed })
        );
      }
    }).catch((error) => {
      globalThis.console?.error?.("Many Tweaks | Batch Select could not create tokens.", error);
      globalThis.ui?.notifications?.error?.(
        localize("MANY_TWEAKS.Features.BatchSelect.TokenCreationError")
      );
    });
    return true;
  }

  void moveBatchDocuments({
    ids: payload.ids,
    collection: target.context.application.collection,
    folder: target.folder,
    user: globalThis.game?.user
  }).then((result) => {
    // Keep the selection after a partial move so the failed documents can be retried.
    // Documents already moved will be skipped by the next attempt.
    if (result.failed === 0) {
      selection.clear();
      clearSelectionUI();
    }
    notifyMoveResult(result);
  }).catch((error) => {
    globalThis.console?.error?.("Many Tweaks | Batch Select could not move documents.", error);
    globalThis.ui?.notifications?.error?.(
      localize("MANY_TWEAKS.Features.BatchSelect.MoveError")
    );
  });

  return true;
}

export const batchSelect = Object.freeze({
  id: "batch-select",
  category: "tweaks",
  scope: "client",
  defaultEnabled: false,
  requiresReload: false,
  name: "MANY_TWEAKS.Features.BatchSelect.Name",
  hint: "MANY_TWEAKS.Features.BatchSelect.Hint",

  enable({ addCleanup } = {}) {
    const selection = new BatchSelectionState();
    const directoryContexts = new Map();
    const actorSheetContexts = new Map();
    let activeDragPayload = null;

    const documentListeners = new Map();
    const clearAllRenderedSelection = () => {
      for (const targetDocument of documentListeners.keys()) clearRenderedSelection(targetDocument);
    };
    const attachDocument = (targetDocument) => {
      if (!targetDocument?.addEventListener || documentListeners.has(targetDocument)) return;
      targetDocument.addEventListener("click", handleClick, true);
      targetDocument.addEventListener("dragstart", handleDragStart, true);
      targetDocument.addEventListener("dragover", handleDragOver, true);
      targetDocument.addEventListener("drop", handleDrop, true);
      targetDocument.addEventListener("dragend", handleDragEnd, true);
      documentListeners.set(targetDocument, true);
    };
    const handleClick = (event) => {
      if (handleBatchSelectionClick(event, selection, directoryContexts)) return;
      if (clearBatchSelectionOnOtherClick(event, selection)) clearAllRenderedSelection();
    };

    const handleDragStart = (event) => {
      activeDragPayload = handleBatchDragStart(event, directoryContexts, selection);
    };

    const handleDragOver = (event) => {
      if (handleBatchDragOver(event, directoryContexts, activeDragPayload, actorSheetContexts)) return;
      for (const targetDocument of documentListeners.keys()) clearRenderedDropTargets(targetDocument);
    };

    const handleDrop = (event) => {
      handleBatchDrop(
        event,
        directoryContexts,
        selection,
        activeDragPayload,
        actorSheetContexts,
        clearAllRenderedSelection
      );
    };

    const handleDragEnd = () => {
      activeDragPayload = null;
      for (const targetDocument of documentListeners.keys()) clearRenderedDropTargets(targetDocument);
    };

    const handleDirectoryRender = (application, element) => {
      handleActorSheetRender(application, element);
      if (!isDocumentDirectoryApplication(application)) return;

      const root = getRenderedRoot(application?.element) ?? getRenderedRoot(element);
      const tabId = getApplicationTabId(application);
      if (!root || !tabId) return;
      attachDocument(root.ownerDocument);

      const staleDocuments = [];
      for (const [existingRoot, context] of directoryContexts) {
        if (context.application === application && existingRoot !== root) {
          staleDocuments.push(existingRoot.ownerDocument);
          directoryContexts.delete(existingRoot);
        }
      }
      for (const staleDocument of staleDocuments) releaseUnusedDocument(staleDocument);

      directoryContexts.set(root, { application, tabId });
      applyBatchSelectionToDirectory(root, tabId, selection, application);
    };

    const handleActorSheetRender = (application, element) => {
      const actor = getActorFromApplication(application);
      if (!actor) return;

      const root = getRenderedRoot(application?.element) ?? getRenderedRoot(element);
      if (!root) return;
      attachDocument(root.ownerDocument);

      const staleDocuments = [];
      for (const [existingRoot, context] of actorSheetContexts) {
        if (context.application === application && existingRoot !== root) {
          staleDocuments.push(existingRoot.ownerDocument);
          actorSheetContexts.delete(existingRoot);
        }
      }
      for (const staleDocument of staleDocuments) releaseUnusedDocument(staleDocument);
      actorSheetContexts.set(root, { application, actor });
    };

    const handleSidebarTabChange = () => {
      selection.clear();
      activeDragPayload = null;
      clearAllRenderedSelection();
    };

    const removeDocumentListeners = (targetDocument) => {
      if (!targetDocument || !documentListeners.has(targetDocument)) return;
      targetDocument.removeEventListener("click", handleClick, true);
      targetDocument.removeEventListener("dragstart", handleDragStart, true);
      targetDocument.removeEventListener("dragover", handleDragOver, true);
      targetDocument.removeEventListener("drop", handleDrop, true);
      targetDocument.removeEventListener("dragend", handleDragEnd, true);
      clearRenderedSelection(targetDocument);
      documentListeners.delete(targetDocument);
    };

    const releaseUnusedDocument = (targetDocument) => {
      if (!targetDocument || targetDocument === globalThis.document) return;
      const stillInUse = [...directoryContexts.keys(), ...actorSheetContexts.keys()]
        .some((root) => root.ownerDocument === targetDocument);
      if (!stillInUse) removeDocumentListeners(targetDocument);
    };

    const unregisterApplication = (application) => {
      const affectedDocuments = new Set();
      const closedTabs = new Set();
      for (const [root, context] of directoryContexts) {
        if (context.application !== application) continue;
        affectedDocuments.add(root.ownerDocument);
        closedTabs.add(context.tabId);
        directoryContexts.delete(root);
      }
      for (const [root, context] of actorSheetContexts) {
        if (context.application !== application) continue;
        affectedDocuments.add(root.ownerDocument);
        actorSheetContexts.delete(root);
      }

      for (const targetDocument of affectedDocuments) releaseUnusedDocument(targetDocument);
      for (const tabId of closedTabs) {
        const tabStillOpen = [...directoryContexts.values()].some((context) => context.tabId === tabId);
        if (selection.tabId === tabId && !tabStillOpen) {
          selection.clear();
          activeDragPayload = null;
          clearAllRenderedSelection();
        }
      }
    };

    const hookIds = [];
    const cleanup = () => {
      for (const targetDocument of documentListeners.keys()) {
        targetDocument.removeEventListener("click", handleClick, true);
        targetDocument.removeEventListener("dragstart", handleDragStart, true);
        targetDocument.removeEventListener("dragover", handleDragOver, true);
        targetDocument.removeEventListener("drop", handleDrop, true);
        targetDocument.removeEventListener("dragend", handleDragEnd, true);
      }
      for (const targetDocument of documentListeners.keys()) clearRenderedSelection(targetDocument);
      documentListeners.clear();
      for (const [hookName, hookId] of hookIds) Hooks.off(hookName, hookId);
      hookIds.length = 0;
      selection.clear();
      activeDragPayload = null;
      directoryContexts.clear();
      actorSheetContexts.clear();
    };
    addCleanup?.(cleanup);

    attachDocument(globalThis.document);

    hookIds.push(["renderApplicationV1", Hooks.on("renderApplicationV1", handleDirectoryRender)]);
    hookIds.push(["renderApplicationV2", Hooks.on("renderApplicationV2", handleDirectoryRender)]);
    hookIds.push(["closeApplicationV1", Hooks.on("closeApplicationV1", unregisterApplication)]);
    hookIds.push(["closeApplicationV2", Hooks.on("closeApplicationV2", unregisterApplication)]);
    hookIds.push(["changeSidebarTab", Hooks.on("changeSidebarTab", handleSidebarTabChange)]);

    const wrappedContextEntries = new WeakSet();
    const handleApplicationContextOptions = (application, menuItems) => {
      const context = getDirectoryContextForApplication(directoryContexts, application);
      if (!context) return;
      wrapBatchContextMenuOptions(
        menuItems,
        (target) => getSelectedContextMenuTargets(target, directoryContexts, selection, application),
        wrappedContextEntries,
        (target, rows) => getSelectedContextMenuDocuments(
          target, rows, directoryContexts, application
        ),
        (rows, result) => updateSelectionAfterBatchDelete(
          rows, result, selection, application, context.tabId
        )
      );
    };
    const handleSidebarContextOptions = (html, menuItems) => {
      const root = getRenderedRoot(html);
      const context = root ? getDirectoryContext(directoryContexts, root) : null;
      if (!context) return;
      wrapBatchContextMenuOptions(
        menuItems,
        (target) => getSelectedContextMenuTargets(target, directoryContexts, selection, context.application),
        wrappedContextEntries,
        (target, rows) => getSelectedContextMenuDocuments(
          target, rows, directoryContexts, context.application
        ),
        (rows, result) => updateSelectionAfterBatchDelete(
          rows, result, selection, context.application, context.tabId
        )
      );
    };
    const handleGenericContextOptions = (applicationOrRoot, menuItems) => {
      if (isDocumentDirectoryApplication(applicationOrRoot)) {
        handleApplicationContextOptions(applicationOrRoot, menuItems);
      } else {
        handleSidebarContextOptions(applicationOrRoot, menuItems);
      }
    };

    // ApplicationV2 document and sidebar context menus.
    for (const hookName of [
      "getEntryContextAbstractSidebarTab",
      "getFolderContextAbstractSidebarTab",
      "getActorContextOptions",
      "getItemContextOptions",
      "getJournalEntryContextOptions",
      "getMacroContextOptions",
      "getPlaylistContextOptions",
      "getRollTableContextOptions",
      "getSceneContextOptions",
      "getCardContextOptions",
      "getCardsContextOptions"
    ]) {
      hookIds.push([hookName, Hooks.on(hookName, handleApplicationContextOptions)]);
    }

    // Legacy and module-provided Sidebar context hooks use a rendered root instead
    // of the ApplicationV2 instance. Both paths use the same row resolver.
    for (const hookName of [
      "getSidebarTabEntryContext",
      "getSidebarTabFolderContext",
      "getApplicationEntryContext"
    ]) {
      hookIds.push([hookName, Hooks.on(hookName, handleGenericContextOptions)]);
    }

    // Enabling the feature while directories or sheets are already open must
    // register their DOM roots and attach the corresponding ownerDocument listeners.
    const ApplicationV2 = globalThis.foundry?.applications?.api?.ApplicationV2;
    const existingV2 = typeof ApplicationV2?.instances === "function"
      ? [...ApplicationV2.instances()]
      : [];
    const existingV1 = Object.values(globalThis.ui?.windows ?? {});
    for (const application of [...existingV2, ...existingV1]) {
      const root = getRenderedRoot(application?.element);
      if (!root) continue;
      handleDirectoryRender(application, root);
    }

    return cleanup;
  }
});
