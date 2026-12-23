const DIRECTORY_ITEM_SELECTOR = ".directory-item";
const SELECTED_CLASS = "many-tweaks-batch-selected";
const SELECTED_ATTRIBUTE = "data-many-tweaks-batch-selected";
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

function clearRenderedSelection(root = globalThis.document) {
  for (const row of root?.querySelectorAll?.(`.${SELECTED_CLASS}`) ?? []) {
    setRowSelected(row, false);
  }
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
 * Create a versioned drag payload containing only selected documents.
 * Folders and compendium packs are not part of document batch moves.
 */
export function createBatchDragPayload({ tabId, documentName, selectedRows, sourceIdentity }) {
  if (!tabId || !documentName || sourceIdentity?.type !== "document") return null;

  const ids = [...new Set(
    [...(selectedRows ?? [])]
      .map(getDirectoryItemIdentity)
      .filter((identity) => identity?.type === "document")
      .map((identity) => identity.id)
  )];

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

function getSelectedRows(root) {
  const rows = [...(root?.querySelectorAll?.(`.${SELECTED_CLASS}`) ?? [])];
  if (root?.matches?.(`.${SELECTED_CLASS}`)) rows.unshift(root);
  return rows;
}

function handleBatchDragStart(event, contexts, selection) {
  const target = getSidebarDirectoryTarget(event.target);
  if (!target || target.identity.type !== "document" || !event.dataTransfer) return false;

  const context = getDirectoryContext(contexts, target.row);
  if (!context || context.tabId !== target.tabId) return false;
  if (!selection.has(target.tabId, target.identity.key)) return false;

  const payload = createBatchDragPayload({
    tabId: context.tabId,
    documentName: context.application.documentName,
    selectedRows: getSelectedRows(context.root),
    sourceIdentity: target.identity
  });
  if (!payload) return false;

  try {
    event.dataTransfer.setData(BATCH_DRAG_MIME, JSON.stringify(payload));
    event.dataTransfer.effectAllowed = "move";
    return true;
  } catch {
    return false;
  }
}

function localize(key, data = {}) {
  const i18n = globalThis.game?.i18n;
  if (typeof i18n?.format === "function") return i18n.format(key, data);
  return i18n?.localize?.(key) ?? key;
}

function handleBatchDrop(event, contexts, selection) {
  let raw;
  try {
    raw = event.dataTransfer?.getData(BATCH_DRAG_MIME);
  } catch {
    return false;
  }

  const payload = parseBatchDragPayload(raw);
  if (!payload) return false;

  const target = getSidebarDirectoryTarget(event.target);
  if (!target || target.identity.type !== "folder" || target.tabId !== payload.tabId) return false;

  const context = getDirectoryContext(contexts, target.row);
  if (
    !context
    || context.tabId !== payload.tabId
    || context.application.documentName !== payload.documentName
  ) {
    return false;
  }

  const folder = globalThis.game?.folders?.get?.(target.identity.id);
  if (!folder || folder.type !== payload.documentName) return false;

  // Intercept only a matching in-directory multi-document drop. Foundry's
  // native single-document and cross-directory drag/drop remain untouched.
  event.preventDefault();
  event.stopPropagation();
  event.stopImmediatePropagation?.();

  void moveBatchDocuments({
    ids: payload.ids,
    collection: context.application.collection,
    folder,
    user: globalThis.game?.user
  }).then(({ moved, failed, skipped }) => {
    if (moved > 0) {
      selection.clear();
      clearRenderedSelection(context.root);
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

    const handleClick = (event) => {
      handleBatchSelectionClick(event, selection);
    };

    const handleDragStart = (event) => {
      handleBatchDragStart(event, directoryContexts, selection);
    };

    const handleDrop = (event) => {
      handleBatchDrop(event, directoryContexts, selection);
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
      clearRenderedSelection();
    };

    // Capture phase adds our drag payload before Foundry's own directory
    // handlers. The default workflow remains available when no batch payload
    // is present or the drop target is not a compatible folder.
    document.addEventListener("click", handleClick, true);
    document.addEventListener("dragstart", handleDragStart, true);
    document.addEventListener("drop", handleDrop, true);

    const applicationV1Hook = Hooks.on("renderApplicationV1", handleDirectoryRender);
    const applicationV2Hook = Hooks.on("renderApplicationV2", handleDirectoryRender);
    const sidebarTabHook = Hooks.on("changeSidebarTab", handleSidebarTabChange);

    return () => {
      document.removeEventListener("click", handleClick, true);
      document.removeEventListener("dragstart", handleDragStart, true);
      document.removeEventListener("drop", handleDrop, true);
      Hooks.off("renderApplicationV1", applicationV1Hook);
      Hooks.off("renderApplicationV2", applicationV2Hook);
      Hooks.off("changeSidebarTab", sidebarTabHook);
      selection.clear();
      directoryContexts.clear();
      clearRenderedSelection();
    };
  }
});
