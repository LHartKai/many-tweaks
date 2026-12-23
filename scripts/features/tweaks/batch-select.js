const DIRECTORY_ITEM_SELECTOR = ".directory-item";
const SELECTED_CLASS = "many-tweaks-batch-selected";
const SELECTED_ATTRIBUTE = "data-many-tweaks-batch-selected";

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

/**
 * Detect the explicit multi-selection gesture.
 * Command + Shift is accepted as the macOS equivalent of Ctrl + Shift.
 */
export function isBatchSelectionGesture(event) {
  if (!event || event.button !== 0 || !event.shiftKey) return false;
  return event.ctrlKey === true || event.metaKey === true;
}

/**
 * Get a stable identity for a document, folder, or compendium row.
 * The result is scoped to the active directory tab by BatchSelectionState.
 */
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

  if (selected) {
    row.setAttribute?.(SELECTED_ATTRIBUTE, "true");
  } else {
    row.removeAttribute?.(SELECTED_ATTRIBUTE);
  }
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

    const handleClick = (event) => {
      handleBatchSelectionClick(event, selection);
    };

    const handleDirectoryRender = (application, element) => {
      if (!isDocumentDirectoryApplication(application)) return;

      const root = getRenderedRoot(element);
      const tabId = getApplicationTabId(application);
      if (!root || !tabId) return;

      applyBatchSelectionToDirectory(root, tabId, selection);
    };

    const handleSidebarTabChange = () => {
      selection.clear();
      clearRenderedSelection();
    };

    // Capture phase prevents the ordinary directory click handler from opening
    // a document or toggling a folder when the modifier-selection gesture is used.
    document.addEventListener("click", handleClick, true);

    const applicationV1Hook = Hooks.on("renderApplicationV1", handleDirectoryRender);
    const applicationV2Hook = Hooks.on("renderApplicationV2", handleDirectoryRender);
    const sidebarTabHook = Hooks.on("changeSidebarTab", handleSidebarTabChange);

    return () => {
      document.removeEventListener("click", handleClick, true);
      Hooks.off("renderApplicationV1", applicationV1Hook);
      Hooks.off("renderApplicationV2", applicationV2Hook);
      Hooks.off("changeSidebarTab", sidebarTabHook);
      selection.clear();
      clearRenderedSelection();
    };
  }
});
