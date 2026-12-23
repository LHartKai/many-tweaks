const DIRECTORY_ITEM_SELECTOR = ".directory-item";
const SELECTED_CLASS = "many-tweaks-batch-selected";
const SELECTED_ATTRIBUTE = "data-many-tweaks-batch-selected";
const DROP_TARGET_CLASS = "many-tweaks-batch-drop-target";
export const BATCH_DRAG_MIME = "application/x-many-tweaks-batch+json";

function getElement(target) {
  if (target?.nodeType === 1 || typeof target?.closest === "function") return target;
  return target?.parentElement ?? null;
}

function getSidebarTabId(row) {
  const tab = row?.closest?.(".sidebar-tab");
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

export function getDirectoryItemIdentity(row) {
  const data = row?.dataset;
  if (!data) return null;

  if (data.folderId) {
    return { type: "folder", id: data.folderId, key: `folder:${data.folderId}` };
  }

  if (data.pack) {
    return { type: "pack", id: data.pack, key: `pack:${data.pack}` };
  }

  const entryId = data.entryId || data.documentId;
  if (entryId) {
    return { type: "document", id: entryId, key: `document:${entryId}` };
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
      return false;
    }

    this.#selected.add(key);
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

export function applyBatchSelectionToDirectory(root, tabId, selection) {
  if (!root || !tabId || !selection) return 0;

  const rows = [...(root.querySelectorAll?.(DIRECTORY_ITEM_SELECTOR) ?? [])];
  if (root.matches?.(DIRECTORY_ITEM_SELECTOR)) rows.unshift(root);

  let selectedCount = 0;
  for (const row of rows) {
    const identity = getDirectoryItemIdentity(row);
    const selected = Boolean(identity && selection.has(tabId, identity.key));
    setRowSelected(row, selected);
    if (selected) selectedCount += 1;
  }

  return selectedCount;
}

function clearRenderedDropTargets(root = globalThis.document) {
  for (const row of root?.querySelectorAll?.("." + DROP_TARGET_CLASS) ?? []) {
    row.classList?.remove(DROP_TARGET_CLASS);
  }
}

function clearRenderedSelection(root = globalThis.document) {
  for (const row of root?.querySelectorAll?.("." + SELECTED_CLASS) ?? []) {
    setRowSelected(row, false);
  }
  clearRenderedDropTargets(root);
}
function getSidebarDirectoryTarget(eventTarget) {
  const target = getElement(eventTarget);
  const row = target?.closest?.(DIRECTORY_ITEM_SELECTOR);
  if (!row || !row.closest?.("#sidebar")) return null;

  const tabId = getSidebarTabId(row);
  const identity = getDirectoryItemIdentity(row);
  if (!tabId || !identity) return null;

  return { row, tabId, identity };
}

export function handleBatchSelectionClick(event, selection) {
  if (!isBatchSelectionGesture(event)) return false;

  const target = getSidebarDirectoryTarget(event.target);
  if (!target) return false;

  event.preventDefault();
  event.stopPropagation();

  const selected = selection.toggle(target.tabId, target.identity.key);
  setRowSelected(target.row, selected);
  return true;
}

/**
 * A regular click ends the current multi-selection. The modifier gesture is
 * handled separately so each Ctrl/Command + Shift click can add or remove rows.
 */
export function clearBatchSelectionOnOtherClick(event, selection) {
  if (!event || isBatchSelectionGesture(event) || selection?.size === 0) return false;
  selection.clear();
  return true;
}

/**
 * Build the drag payload from selection state, not DOM classes. This keeps
 * filtered, collapsed, or temporarily re-rendered rows in the batch.
 */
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

export async function moveBatchDocuments({ ids, collection, folder, user }) {
  if (!Array.isArray(ids) || !collection || !folder?.id || !user) {
    return { moved: 0, failed: 0, skipped: 0 };
  }

  const uniqueIds = [...new Set(ids)];
  const documents = uniqueIds.map((id) => collection.get?.(id));
  const missing = documents.filter((document) => !document).length;
  const validDocuments = documents.filter(Boolean);
  const denied = validDocuments.filter((document) =>
    typeof document.canUserModify === "function"
      && !document.canUserModify(user, "update")
  ).length;

  // Do not perform a partial move if any selected document is missing or
  // cannot be updated by the current user.
  if (missing > 0 || denied > 0) {
    return { moved: 0, failed: missing + denied, skipped: 0 };
  }

  const pending = validDocuments.filter((document) => document.folder?.id !== folder.id);
  const skipped = validDocuments.length - pending.length;
  const results = await Promise.allSettled(
    pending.map((document) => document.update({ folder: folder.id }))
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

function getDirectoryContext(contexts, row) {
  for (const [root, context] of contexts) {
    if (root === row || root.contains?.(row)) return { ...context, root };
  }
  return null;
}

function getCompatibleFolderDropTarget(eventTarget, contexts, payload) {
  if (!payload) return null;

  const target = getSidebarDirectoryTarget(eventTarget);
  if (!target || target.identity.type !== "folder" || target.tabId !== payload.tabId) return null;

  const context = getDirectoryContext(contexts, target.row);
  if (
    !context
    || context.tabId !== payload.tabId
    || context.application.documentName !== payload.documentName
  ) {
    return null;
  }

  const folder = globalThis.game?.folders?.get?.(target.identity.id);
  if (!folder || folder.type !== payload.documentName) return null;

  return { ...target, context, folder };
}

export function handleBatchDragStart(event, contexts, selection) {
  const target = getSidebarDirectoryTarget(event.target);
  if (!target || target.identity.type !== "document" || !event.dataTransfer) return null;

  const context = getDirectoryContext(contexts, target.row);
  if (!context || context.tabId !== target.tabId) return null;
  if (!selection.has(target.tabId, target.identity.key)) return null;

  const payload = createBatchDragPayload({
    tabId: context.tabId,
    documentName: context.application.documentName,
    selectedKeys: selection.keys,
    sourceIdentity: target.identity
  });
  if (!payload) return null;

  // The in-memory payload is the primary source during this drag. The
  // DataTransfer entry is retained as a fallback for browser/app boundaries.
  try {
    event.dataTransfer.setData(BATCH_DRAG_MIME, JSON.stringify(payload));
    event.dataTransfer.effectAllowed = "move";
  } catch {
    // The active drag session still carries the payload.
  }

  return payload;
}

export function handleBatchDragOver(event, contexts, activePayload) {
  const dropTarget = getCompatibleFolderDropTarget(event.target, contexts, activePayload);
  if (!dropTarget) return false;

  // Browsers dispatch "drop" only when the target opts in during dragover.
  event.preventDefault();
  if (event.dataTransfer) {
    try {
      event.dataTransfer.dropEffect = "move";
    } catch {
      // Some browser DataTransfer implementations expose a read-only property.
    }
  }
  dropTarget.row.classList?.add(DROP_TARGET_CLASS);
  return true;
}

function localize(key, data = {}) {
  const i18n = globalThis.game?.i18n;
  if (typeof i18n?.format === "function") return i18n.format(key, data);
  return i18n?.localize?.(key) ?? key;
}

export function handleBatchDrop(event, contexts, selection, activePayload) {
  let transferPayload = null;
  try {
    transferPayload = parseBatchDragPayload(event.dataTransfer?.getData(BATCH_DRAG_MIME));
  } catch {
    // Continue with the in-memory drag-session payload.
  }

  const payload = transferPayload ?? activePayload;
  const dropTarget = getCompatibleFolderDropTarget(event.target, contexts, payload);
  if (!dropTarget) return false;

  event.preventDefault();
  event.stopPropagation();
  event.stopImmediatePropagation?.();

  const { context, folder } = dropTarget;
  void moveBatchDocuments({
    ids: payload.ids,
    collection: context.application.collection,
    folder,
    user: globalThis.game?.user
  }).then(({ moved, failed, skipped }) => {
    if (moved > 0) {
      selection.clear();
      clearRenderedSelection();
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

  enable() {
    const selection = new BatchSelectionState();
    const directoryContexts = new Map();
    let activeDragPayload = null;

    const handleClick = (event) => {
      if (handleBatchSelectionClick(event, selection)) return;
      if (clearBatchSelectionOnOtherClick(event, selection)) clearRenderedSelection();
    };

    const handleDragStart = (event) => {
      activeDragPayload = handleBatchDragStart(event, directoryContexts, selection);
    };

    const handleDragOver = (event) => {
      if (handleBatchDragOver(event, directoryContexts, activeDragPayload)) return;
      clearRenderedDropTargets();
    };

    const handleDrop = (event) => {
      handleBatchDrop(event, directoryContexts, selection, activeDragPayload);
    };

    const handleDragEnd = () => {
      activeDragPayload = null;
      clearRenderedDropTargets();
    };

    const handleDirectoryRender = (application, element) => {
      if (!isDocumentDirectoryApplication(application)) return;

      const root = getRenderedRoot(element);
      const tabId = getApplicationTabId(application);
      if (!root || !tabId) return;

      for (const [existingRoot, context] of directoryContexts) {
        if (context.application === application && existingRoot !== root) {
          directoryContexts.delete(existingRoot);
        }
      }

      directoryContexts.set(root, { application, tabId });
      applyBatchSelectionToDirectory(root, tabId, selection);
    };

    const handleSidebarTabChange = () => {
      selection.clear();
      activeDragPayload = null;
      clearRenderedSelection();
    };

    document.addEventListener("click", handleClick, true);
    document.addEventListener("dragstart", handleDragStart, true);
    document.addEventListener("dragover", handleDragOver, true);
    document.addEventListener("drop", handleDrop, true);
    document.addEventListener("dragend", handleDragEnd, true);

    const applicationV1Hook = Hooks.on("renderApplicationV1", handleDirectoryRender);
    const applicationV2Hook = Hooks.on("renderApplicationV2", handleDirectoryRender);
    const sidebarTabHook = Hooks.on("changeSidebarTab", handleSidebarTabChange);

    return () => {
      document.removeEventListener("click", handleClick, true);
      document.removeEventListener("dragstart", handleDragStart, true);
      document.removeEventListener("dragover", handleDragOver, true);
      document.removeEventListener("drop", handleDrop, true);
      document.removeEventListener("dragend", handleDragEnd, true);
      Hooks.off("renderApplicationV1", applicationV1Hook);
      Hooks.off("renderApplicationV2", applicationV2Hook);
      Hooks.off("changeSidebarTab", sidebarTabHook);
      selection.clear();
      activeDragPayload = null;
      directoryContexts.clear();
      clearRenderedSelection();
    };
  }
});
