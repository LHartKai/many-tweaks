import assert from "node:assert/strict";
import { beforeEach, describe, it } from "node:test";
import {
  applyBatchSelectionToDirectory,
  BatchSelectionState,
  getDirectoryItemIdentity,
  handleBatchSelectionClick,
  isBatchSelectionGesture,
  batchSelect
} from "../scripts/features/tweaks/batch-select.js";

function makeClassList() {
  const classes = new Set();
  return {
    add(name) { classes.add(name); },
    remove(name) { classes.delete(name); },
    contains(name) { return classes.has(name); },
    toggle(name, force) {
      const shouldAdd = force ?? !classes.has(name);
      if (shouldAdd) classes.add(name);
      else classes.delete(name);
      return shouldAdd;
    }
  };
}

function makeRow(dataset = {}, tabId = "actors") {
  const attributes = new Map();
  const row = {
    nodeType: 1,
    dataset,
    classList: makeClassList(),
    parent: null,
    getAttribute(name) {
      return attributes.get(name) ?? null;
    },
    setAttribute(name, value) {
      attributes.set(name, value);
    },
    removeAttribute(name) {
      attributes.delete(name);
    },
    closest(selector) {
      if (selector === ".directory-item") return this;
      if (selector === ".sidebar-tab") return { id: tabId, dataset: {} };
      if (selector === "#sidebar") return {};
      return null;
    }
  };
  return row;
}

function makeClick(row, overrides = {}) {
  return {
    target: row,
    button: 0,
    ctrlKey: true,
    shiftKey: true,
    metaKey: false,
    defaultPrevented: false,
    propagationStopped: false,
    preventDefault() {
      this.defaultPrevented = true;
    },
    stopPropagation() {
      this.propagationStopped = true;
    },
    ...overrides
  };
}

describe("Batch Select — modifier gesture", () => {
  it("requires Ctrl or Command together with Shift and a primary click", () => {
    assert.equal(isBatchSelectionGesture({ button: 0, ctrlKey: true, shiftKey: true }), true);
    assert.equal(isBatchSelectionGesture({ button: 0, metaKey: true, shiftKey: true }), true);
    assert.equal(isBatchSelectionGesture({ button: 0, ctrlKey: true, shiftKey: false }), false);
    assert.equal(isBatchSelectionGesture({ button: 0, ctrlKey: false, shiftKey: true }), false);
    assert.equal(isBatchSelectionGesture({ button: 2, ctrlKey: true, shiftKey: true }), false);
  });
});

describe("Batch Select — directory identity", () => {
  it("recognizes folders", () => {
    assert.deepEqual(
      getDirectoryItemIdentity(makeRow({ folderId: "folder-1" })),
      { type: "folder", id: "folder-1", key: "folder:folder-1" }
    );
  });

  it("recognizes documents and compendium packs", () => {
    assert.deepEqual(
      getDirectoryItemIdentity(makeRow({ entryId: "actor-1" })),
      { type: "document", id: "actor-1", key: "document:actor-1" }
    );
    assert.deepEqual(
      getDirectoryItemIdentity(makeRow({ documentId: "item-1" })),
      { type: "document", id: "item-1", key: "document:item-1" }
    );
    assert.deepEqual(
      getDirectoryItemIdentity(makeRow({ pack: "world.items" })),
      { type: "pack", id: "world.items", key: "pack:world.items" }
    );
  });

  it("ignores rows without a supported document, folder, or pack identifier", () => {
    assert.equal(getDirectoryItemIdentity(makeRow({})), null);
    assert.equal(getDirectoryItemIdentity(null), null);
  });
});

describe("Batch Select — selection state", () => {
  let selection;

  beforeEach(() => {
    selection = new BatchSelectionState();
  });

  it("adds and removes items when toggled", () => {
    assert.equal(selection.toggle("actors", "document:a1"), true);
    assert.equal(selection.has("actors", "document:a1"), true);
    assert.equal(selection.size, 1);

    assert.equal(selection.toggle("actors", "document:a1"), false);
    assert.equal(selection.has("actors", "document:a1"), false);
    assert.equal(selection.size, 0);
  });

  it("keeps multiple items selected in the same tab", () => {
    selection.toggle("actors", "document:a1");
    selection.toggle("actors", "document:a2");
    selection.toggle("actors", "folder:f1");

    assert.equal(selection.size, 3);
    assert.deepEqual(selection.keys, ["document:a1", "document:a2", "folder:f1"]);
  });

  it("clears previous selections when another Sidebar tab is used", () => {
    selection.toggle("actors", "document:a1");
    selection.toggle("items", "document:i1");

    assert.equal(selection.has("actors", "document:a1"), false);
    assert.equal(selection.has("items", "document:i1"), true);
    assert.equal(selection.size, 1);
  });

  it("clears all selected keys", () => {
    selection.toggle("actors", "document:a1");
    selection.clear();

    assert.equal(selection.size, 0);
    assert.equal(selection.tabId, null);
  });
});

describe("Batch Select — click handling", () => {
  let selection;

  beforeEach(() => {
    selection = new BatchSelectionState();
  });

  it("selects a directory row and prevents its normal click action", () => {
    const row = makeRow({ entryId: "actor-1" });
    const event = makeClick(row);

    assert.equal(handleBatchSelectionClick(event, selection), true);
    assert.equal(event.defaultPrevented, true);
    assert.equal(event.propagationStopped, true);
    assert.equal(row.classList.contains("many-tweaks-batch-selected"), true);
    assert.equal(row.getAttribute("data-many-tweaks-batch-selected"), "true");
  });

  it("toggles a selected row off with the same modifier gesture", () => {
    const row = makeRow({ entryId: "actor-1" });

    handleBatchSelectionClick(makeClick(row), selection);
    handleBatchSelectionClick(makeClick(row), selection);

    assert.equal(selection.size, 0);
    assert.equal(row.classList.contains("many-tweaks-batch-selected"), false);
    assert.equal(row.getAttribute("data-many-tweaks-batch-selected"), null);
  });

  it("does not intercept ordinary clicks", () => {
    const row = makeRow({ entryId: "actor-1" });
    const event = makeClick(row, { shiftKey: false });

    assert.equal(handleBatchSelectionClick(event, selection), false);
    assert.equal(event.defaultPrevented, false);
    assert.equal(selection.size, 0);
  });

  it("does not intercept elements outside the Sidebar", () => {
    const row = makeRow({ entryId: "actor-1" });
    row.closest = (selector) => selector === ".directory-item" ? row : null;
    const event = makeClick(row);

    assert.equal(handleBatchSelectionClick(event, selection), false);
    assert.equal(event.defaultPrevented, false);
  });

  it("does not intercept unsupported directory rows", () => {
    const row = makeRow({});
    const event = makeClick(row);

    assert.equal(handleBatchSelectionClick(event, selection), false);
    assert.equal(event.defaultPrevented, false);
  });
});

describe("Batch Select — rendering and lifecycle", () => {
  it("reapplies selected state after a directory is re-rendered", () => {
    const selection = new BatchSelectionState();
    selection.toggle("actors", "document:actor-1");

    const selectedRow = makeRow({ entryId: "actor-1" });
    const unselectedRow = makeRow({ entryId: "actor-2" });
    const root = {
      querySelectorAll() {
        return [selectedRow, unselectedRow];
      }
    };

    assert.equal(applyBatchSelectionToDirectory(root, "actors", selection), 1);
    assert.equal(selectedRow.classList.contains("many-tweaks-batch-selected"), true);
    assert.equal(unselectedRow.classList.contains("many-tweaks-batch-selected"), false);
  });

  it("registers document and Sidebar hooks, then removes them during cleanup", () => {
    const listeners = new Map();
    const hooks = new Map();
    let nextId = 0;

    globalThis.document = {
      addEventListener(name, callback, capture) {
        listeners.set(name, { callback, capture });
      },
      removeEventListener(name, callback, capture) {
        const current = listeners.get(name);
        if (current?.callback === callback && current.capture === capture) listeners.delete(name);
      },
      querySelectorAll() {
        return [];
      }
    };
    globalThis.Hooks = {
      on(name, callback) {
        const id = ++nextId;
        hooks.set(id, { name, callback });
        return id;
      },
      off(name, id) {
        if (hooks.get(id)?.name === name) hooks.delete(id);
      }
    };

    const cleanup = batchSelect.enable();

    assert.equal(listeners.get("click")?.capture, true);
    assert.deepEqual(
      [...hooks.values()].map((hook) => hook.name).sort(),
      ["changeSidebarTab", "renderApplicationV1", "renderApplicationV2"]
    );

    cleanup();

    assert.equal(listeners.size, 0);
    assert.equal(hooks.size, 0);
  });

  it("clears selected rows when the Sidebar changes tabs", () => {
    const listeners = new Map();
    const hooks = new Map();
    let nextId = 0;
    const selectedRow = makeRow({ entryId: "actor-1" });

    globalThis.document = {
      addEventListener(name, callback, capture) {
        listeners.set(name, { callback, capture });
      },
      removeEventListener(name, callback, capture) {
        const current = listeners.get(name);
        if (current?.callback === callback && current.capture === capture) listeners.delete(name);
      },
      querySelectorAll() {
        return selectedRow.classList.contains("many-tweaks-batch-selected")
          ? [selectedRow]
          : [];
      }
    };
    globalThis.Hooks = {
      on(name, callback) {
        const id = ++nextId;
        hooks.set(id, { name, callback });
        return id;
      },
      off(name, id) {
        if (hooks.get(id)?.name === name) hooks.delete(id);
      }
    };

    const cleanup = batchSelect.enable();
    const clickListener = listeners.get("click").callback;
    clickListener(makeClick(selectedRow));

    assert.equal(
      selectedRow.classList.contains("many-tweaks-batch-selected"),
      true
    );

    const tabChange = [...hooks.values()].find((hook) => hook.name === "changeSidebarTab").callback;
    tabChange({ tabName: "items" });

    assert.equal(
      selectedRow.classList.contains("many-tweaks-batch-selected"),
      false
    );

    cleanup();
    assert.equal(listeners.size, 0);
    assert.equal(hooks.size, 0);
  });
});
