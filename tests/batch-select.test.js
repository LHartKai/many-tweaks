import assert from "node:assert/strict";
import { beforeEach, describe, it } from "node:test";
import {
  applyBatchSelectionToDirectory,
  BATCH_DRAG_MIME,
  BatchSelectionState,
  createBatchDragPayload,
  getDirectoryItemIdentity,
  getDirectoryDropTarget,
  getSelectedContextMenuTargets,
  wrapBatchContextMenuOptions,
  getSelectedContextMenuDocuments,
  deleteSelectedDocumentsWithOneConfirmation,
  updateSelectionAfterBatchDelete,
  isDeleteContextMenuOption,
  handleBatchDragStart,
  handleBatchSelectionClick,
  isBatchContextMenuInteraction,
  clearBatchSelectionOnOtherClick,
  isBatchSelectionGesture,
  moveBatchDocuments,
  parseBatchDragPayload,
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
    getAttribute(name) { return attributes.get(name) ?? null; },
    setAttribute(name, value) { attributes.set(name, value); },
    removeAttribute(name) { attributes.delete(name); },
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
    preventDefault() { this.defaultPrevented = true; },
    stopPropagation() { this.propagationStopped = true; },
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
  it("treats entries opened from a Compendium pack as visual-only selection identities", () => {
    class Compendium {}
    const row = makeRow({ entryId: "entry-1" }, "compendium-pack");
    const root = { contains: (element) => element === row };
    const application = new Compendium();
    application.documentName = "Actor";
    application.collection = { collection: "world.monsters", documentName: "Actor" };
    application.tabName = "compendium-pack";
    const contexts = new Map([[root, { application, tabId: "compendium-pack" }]]);
    const selection = new BatchSelectionState();

    assert.equal(handleBatchSelectionClick(makeClick(row), selection, contexts), true);
    assert.deepEqual(selection.keys, ["compendium-entry:world.monsters:entry-1"]);
    assert.equal(createBatchDragPayload({
      tabId: "compendium-pack",
      documentName: "Actor",
      sourceIdentity: { type: "compendium-entry", id: "entry-1" },
      selectedKeys: selection.keys
    }), null);
  });

  it("recognizes folders", () => {
    assert.deepEqual(getDirectoryItemIdentity(makeRow({ folderId: "folder-1" })), {
      type: "folder", id: "folder-1", key: "folder:folder-1"
    });
  });

  it("recognizes documents and compendium packs", () => {
    assert.deepEqual(getDirectoryItemIdentity(makeRow({ entryId: "actor-1" })), {
      type: "document", id: "actor-1", key: "document:actor-1"
    });
    assert.deepEqual(getDirectoryItemIdentity(makeRow({ documentId: "item-1" })), {
      type: "document", id: "item-1", key: "document:item-1"
    });
    assert.deepEqual(getDirectoryItemIdentity(makeRow({ pack: "world.items" })), {
      type: "pack", id: "world.items", key: "pack:world.items"
    });
  });

  it("ignores rows without a supported document, folder, or pack identifier", () => {
    assert.equal(getDirectoryItemIdentity(makeRow({})), null);
    assert.equal(getDirectoryItemIdentity(null), null);
  });
});

describe("Batch Select — selection state", () => {
  let selection;
  beforeEach(() => { selection = new BatchSelectionState(); });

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

  it("removes one key without disturbing the remaining selection", () => {
    selection.toggle("actors", "document:a1");
    selection.toggle("actors", "document:a2");
    assert.equal(selection.remove("actors", "document:a1"), true);
    assert.deepEqual(selection.keys, ["document:a2"]);
    assert.equal(selection.tabId, "actors");
  });

  it("resets the selected tab after toggling off the final key", () => {
    selection.toggle("actors", "document:a1");
    selection.toggle("actors", "document:a1");
    assert.equal(selection.size, 0);
    assert.equal(selection.tabId, null);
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
  beforeEach(() => { selection = new BatchSelectionState(); });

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

describe("Batch Select — batch Delete", () => {
  function makeDirectoryContext(rows, application = null) {
    const root = {
      querySelectorAll(selector) {
        if (selector === ".directory-item") return rows.filter((row) => !row.dataset.folderId);
        if (selector === ".folder[data-folder-id]") return rows.filter((row) => row.dataset.folderId);
        return [];
      },
      contains(element) { return rows.includes(element); }
    };
    const app = application ?? {
      documentName: "Actor",
      collection: {},
      tabName: "actors"
    };
    return {
      root,
      application: app,
      contexts: new Map([[root, { application: app, tabId: app.tabName }]])
    };
  }

  it("recognizes only Delete-labelled context actions", () => {
    assert.equal(isDeleteContextMenuOption({ name: "DOCUMENT.Delete" }), true);
    assert.equal(isDeleteContextMenuOption({ label: "Delete" }), true);
    assert.equal(isDeleteContextMenuOption({ title: "Excluir" }), true);
    assert.equal(isDeleteContextMenuOption({ name: "DOCUMENT.Export" }), false);
    assert.equal(isDeleteContextMenuOption({ label: "Toggle hidden" }), false);
  });

  it("resolves all selected documents with the clicked document first", async () => {
    const documents = new Map();
    for (const id of ["actor-a", "actor-b"]) {
      documents.set(id, { id, async deleteDialog() { return this; }, async delete() { return this; } });
    }
    const first = makeRow({ entryId: "actor-a" });
    const second = makeRow({ entryId: "actor-b" });
    const application = {
      documentName: "Actor",
      collection: { get: (id) => documents.get(id) },
      tabName: "actors"
    };
    const { contexts } = makeDirectoryContext([first, second], application);
    const resolved = await getSelectedContextMenuDocuments(first, [second, first], contexts, application);
    assert.deepEqual(resolved.map((document) => document.id), ["actor-a", "actor-b"]);
  });

  it("confirms once, then deletes every selected document rather than reusing the clicked callback closure", async () => {
    const calls = [];
    const documents = new Map();
    for (const id of ["actor-a", "actor-b", "actor-c"]) {
      documents.set(id, {
        id,
        async deleteDialog() { calls.push(`confirm:${id}`); return this; },
        async delete() { calls.push(`delete:${id}`); return this; }
      });
    }
    const first = makeRow({ entryId: "actor-a" });
    const second = makeRow({ entryId: "actor-b" });
    const third = makeRow({ entryId: "actor-c" });
    const application = {
      documentName: "Actor",
      collection: { get: (id) => documents.get(id) },
      tabName: "actors"
    };
    const { contexts } = makeDirectoryContext([first, second, third], application);
    const selection = new BatchSelectionState();
    for (const id of ["actor-a", "actor-b", "actor-c"]) selection.toggle("actors", `document:${id}`);

    let nativeCallbackCount = 0;
    const option = { label: "Delete", onClick: () => { nativeCallbackCount += 1; } };
    wrapBatchContextMenuOptions(
      [option],
      (target) => getSelectedContextMenuTargets(target, contexts, selection, application),
      new WeakSet(),
      (target, rows) => getSelectedContextMenuDocuments(target, rows, contexts, application)
    );

    const result = await option.onClick({}, first);
    assert.deepEqual(calls, ["confirm:actor-a", "delete:actor-b", "delete:actor-c"]);
    assert.equal(nativeCallbackCount, 0);
    assert.deepEqual(result, {
      confirmed: true, deleted: 3, failed: 0,
      deletedIds: ["actor-a", "actor-b", "actor-c"], failedIds: []
    });
  });


  it("keeps only failed rows selected after a partially successful batch delete", async () => {
    const first = makeRow({ entryId: "actor-a" });
    const second = makeRow({ entryId: "actor-b" });
    const third = makeRow({ entryId: "actor-c" });
    const documents = new Map([
      ["actor-a", { id: "actor-a", async deleteDialog() { return this; }, async delete() { return this; } }],
      ["actor-b", { id: "actor-b", async delete() { throw new Error("permission denied"); } }],
      ["actor-c", { id: "actor-c", async delete() { return this; } }]
    ]);
    const application = {
      documentName: "Actor",
      collection: { get: (id) => documents.get(id) },
      tabName: "actors"
    };
    const { contexts } = makeDirectoryContext([first, second, third], application);
    const selection = new BatchSelectionState();
    for (const id of ["actor-a", "actor-b", "actor-c"]) selection.toggle("actors", `document:${id}`);
    for (const row of [first, second, third]) row.classList.add("many-tweaks-batch-selected");

    const option = { label: "Delete", onClick() {} };
    wrapBatchContextMenuOptions(
      [option],
      (target) => getSelectedContextMenuTargets(target, contexts, selection, application),
      new WeakSet(),
      (target, rows) => getSelectedContextMenuDocuments(target, rows, contexts, application),
      (rows, result) => updateSelectionAfterBatchDelete(
        rows, result, selection, application, "actors"
      )
    );

    const result = await option.onClick({}, first);
    assert.deepEqual(result.deletedIds, ["actor-a", "actor-c"]);
    assert.deepEqual(result.failedIds, ["actor-b"]);
    assert.deepEqual(selection.keys, ["document:actor-b"]);
    assert.equal(second.classList.contains("many-tweaks-batch-selected"), true);
    assert.equal(first.classList.contains("many-tweaks-batch-selected"), false);
    assert.equal(third.classList.contains("many-tweaks-batch-selected"), false);
  });

  it("does not delete any remaining documents when the single confirmation is cancelled", async () => {
    const calls = [];
    const documents = new Map([
      ["actor-a", {
        id: "actor-a",
        async deleteDialog() { calls.push("confirm"); return undefined; },
        async delete() { calls.push("delete:actor-a"); return this; }
      }],
      ["actor-b", {
        id: "actor-b",
        async delete() { calls.push("delete:actor-b"); return this; }
      }]
    ]);
    const first = makeRow({ entryId: "actor-a" });
    const second = makeRow({ entryId: "actor-b" });
    const application = {
      documentName: "Actor",
      collection: { get: (id) => documents.get(id) },
      tabName: "actors"
    };
    const { contexts } = makeDirectoryContext([first, second], application);
    const selection = new BatchSelectionState();
    selection.toggle("actors", "document:actor-a");
    selection.toggle("actors", "document:actor-b");
    const option = { label: "Delete", onClick: () => assert.fail("Native single-item callback must not run.") };

    wrapBatchContextMenuOptions(
      [option],
      (target) => getSelectedContextMenuTargets(target, contexts, selection, application),
      new WeakSet(),
      (target, rows) => getSelectedContextMenuDocuments(target, rows, contexts, application)
    );
    const result = await option.onClick({}, first);
    assert.deepEqual(calls, ["confirm"]);
    assert.deepEqual(result, {
      confirmed: false, deleted: 0, failed: 0, deletedIds: [], failedIds: []
    });
  });

  it("continues to invoke non-Delete actions individually", async () => {
    const first = makeRow({ entryId: "actor-a" });
    const second = makeRow({ entryId: "actor-b" });
    const { contexts, application } = makeDirectoryContext([first, second]);
    const selection = new BatchSelectionState();
    selection.toggle("actors", "document:actor-a");
    selection.toggle("actors", "document:actor-b");
    const calls = [];
    const option = {
      name: "DOCUMENT.Export",
      onClick(_event, target) { calls.push(target.dataset.entryId); }
    };

    wrapBatchContextMenuOptions(
      [option],
      (target) => getSelectedContextMenuTargets(target, contexts, selection, application)
    );
    await option.onClick({}, first);
    assert.deepEqual(calls, ["actor-a", "actor-b"]);
  });
});

describe("Batch Select — bulk context menu actions", () => {
  function makeDirectoryContext(rows, application = null) {
    const root = {
      querySelectorAll(selector) {
        if (selector === ".directory-item") return rows.filter((row) => !row.dataset.folderId);
        if (selector === ".folder[data-folder-id]") return rows.filter((row) => row.dataset.folderId);
        return [];
      },
      contains(element) { return rows.includes(element); }
    };
    const app = application ?? {
      documentName: "Actor",
      collection: {},
      tabName: "actors"
    };
    return {
      root,
      application: app,
      contexts: new Map([[root, { application: app, tabId: app.tabName }]])
    };
  }

  it("resolves every selected row in the same directory when the context menu is opened on a selected row", () => {
    const first = makeRow({ entryId: "actor-a" });
    const second = makeRow({ entryId: "actor-b" });
    const third = makeRow({ entryId: "actor-c" });
    const { contexts, application } = makeDirectoryContext([first, second, third]);
    const selection = new BatchSelectionState();
    selection.toggle("actors", "document:actor-a");
    selection.toggle("actors", "document:actor-b");

    assert.deepEqual(
      getSelectedContextMenuTargets(first, contexts, selection, application),
      [first, second]
    );
  });

  it("keeps a right-click on an unselected row scoped to that row only", () => {
    const first = makeRow({ entryId: "actor-a" });
    const second = makeRow({ entryId: "actor-b" });
    const { contexts, application } = makeDirectoryContext([first, second]);
    const selection = new BatchSelectionState();
    selection.toggle("actors", "document:actor-a");
    selection.toggle("actors", "document:actor-b");

    const third = makeRow({ entryId: "actor-c" });
    assert.deepEqual(
      getSelectedContextMenuTargets(third, contexts, selection, application),
      [third]
    );
  });

  it("does not mix selected folders with selected documents for a document context menu", () => {
    const documentRow = makeRow({ entryId: "actor-a" });
    const secondDocumentRow = makeRow({ entryId: "actor-b" });
    const folderRow = makeRow({ folderId: "folder-a" });
    const { contexts, application } = makeDirectoryContext([
      documentRow, secondDocumentRow, folderRow
    ]);
    const selection = new BatchSelectionState();
    selection.toggle("actors", "document:actor-a");
    selection.toggle("actors", "document:actor-b");
    selection.toggle("actors", "folder:folder-a");

    assert.deepEqual(
      getSelectedContextMenuTargets(documentRow, contexts, selection, application),
      [documentRow, secondDocumentRow]
    );
  });

  it("runs a native context-menu action for every selected target, in order", async () => {
    const first = makeRow({ entryId: "actor-a" });
    const second = makeRow({ entryId: "actor-b" });
    const { contexts, application } = makeDirectoryContext([first, second]);
    const selection = new BatchSelectionState();
    selection.toggle("actors", "document:actor-a");
    selection.toggle("actors", "document:actor-b");
    const calls = [];
    const option = {
      label: "Toggle hidden",
      async onClick(event, target) {
        calls.push({ event, id: target.dataset.entryId });
      }
    };

    assert.equal(wrapBatchContextMenuOptions(
      [option],
      (target) => getSelectedContextMenuTargets(target, contexts, selection, application)
    ), 1);
    const event = { type: "pointerup" };
    await option.onClick(event, first);

    assert.deepEqual(calls, [
      { event, id: "actor-a" },
      { event, id: "actor-b" }
    ]);
  });

  it("does not share confirmation dialogs for non-Delete context actions", async () => {
    const first = makeRow({ entryId: "actor-a" });
    const second = makeRow({ entryId: "actor-b" });
    const { contexts, application } = makeDirectoryContext([first, second]);
    const selection = new BatchSelectionState();
    selection.toggle("actors", "document:actor-a");
    selection.toggle("actors", "document:actor-b");

    const previousFoundry = globalThis.foundry;
    try {
      let confirmationCount = 0;
    const dialogV2 = {
      async confirm() {
        confirmationCount += 1;
        return true;
      }
    };
    globalThis.foundry = { applications: { api: { DialogV2: dialogV2 } } };

    const option = {
      name: "DOCUMENT.Export",
      onClick: () => dialogV2.confirm()
    };
    wrapBatchContextMenuOptions(
      [option],
      (target) => getSelectedContextMenuTargets(target, contexts, selection, application)
    );

    await option.onClick({}, first);
    assert.equal(confirmationCount, 2);
    } finally {
      if (previousFoundry === undefined) delete globalThis.foundry;
      else globalThis.foundry = previousFoundry;
    }
  });

  it("checks each target's visibility condition before invoking the action", async () => {
    const first = makeRow({ entryId: "actor-a" });
    const second = makeRow({ entryId: "actor-b" });
    const { contexts, application } = makeDirectoryContext([first, second]);
    const selection = new BatchSelectionState();
    selection.toggle("actors", "document:actor-a");
    selection.toggle("actors", "document:actor-b");
    const calls = [];
    const option = {
      label: "Open",
      visible: (target) => target.dataset.entryId !== "actor-b",
      onClick(_event, target) { calls.push(target.dataset.entryId); }
    };

    wrapBatchContextMenuOptions(
      [option],
      (target) => getSelectedContextMenuTargets(target, contexts, selection, application)
    );
    await option.onClick({}, first);
    assert.deepEqual(calls, ["actor-a"]);
  });

  it("does not fan out an action when the clicked row is not part of the current selection", async () => {
    const first = makeRow({ entryId: "actor-a" });
    const second = makeRow({ entryId: "actor-b" });
    const third = makeRow({ entryId: "actor-c" });
    const { contexts, application } = makeDirectoryContext([first, second, third]);
    const selection = new BatchSelectionState();
    selection.toggle("actors", "document:actor-a");
    selection.toggle("actors", "document:actor-b");
    const calls = [];
    const option = {
      onClick(_event, target) { calls.push(target.dataset.entryId); }
    };

    wrapBatchContextMenuOptions(
      [option],
      (target) => getSelectedContextMenuTargets(target, contexts, selection, application)
    );
    await option.onClick({}, third);
    assert.deepEqual(calls, ["actor-c"]);
  });

  it("keeps the legacy callback field working for folder and older directory menus", async () => {
    const folderA = makeRow({ folderId: "folder-a" });
    const folderB = makeRow({ folderId: "folder-b" });
    const { contexts, application } = makeDirectoryContext([folderA, folderB]);
    const selection = new BatchSelectionState();
    selection.toggle("actors", "folder:folder-a");
    selection.toggle("actors", "folder:folder-b");
    const calls = [];
    const option = {
      callback(target) { calls.push(target.dataset.folderId); }
    };

    wrapBatchContextMenuOptions(
      [option],
      (target) => getSelectedContextMenuTargets(target, contexts, selection, application)
    );
    await option.callback(folderA);
    assert.deepEqual(calls, ["folder-a", "folder-b"]);
  });
});

describe("Batch Select — drag payload", () => {
  it("creates a payload only when at least two selected documents include the dragged row", () => {
    const payload = createBatchDragPayload({
      tabId: "actors",
      documentName: "Actor",
      sourceIdentity: { type: "document", id: "a1" },
      selectedRows: [
        makeRow({ entryId: "a1" }),
        makeRow({ entryId: "a2" }),
        makeRow({ folderId: "f1" }),
        makeRow({ pack: "world.actors" })
      ]
    });

    assert.deepEqual(payload, {
      version: 1,
      tabId: "actors",
      documentName: "Actor",
      ids: ["a1", "a2"]
    });
  });

  it("does not create a payload for one document or a folder drag", () => {
    const selectedRows = [makeRow({ entryId: "a1" }), makeRow({ entryId: "a2" })];
    assert.equal(createBatchDragPayload({
      tabId: "actors",
      documentName: "Actor",
      sourceIdentity: { type: "document", id: "a1" },
      selectedRows: [selectedRows[0]]
    }), null);
    assert.equal(createBatchDragPayload({
      tabId: "actors",
      documentName: "Actor",
      sourceIdentity: { type: "folder", id: "f1" },
      selectedRows
    }), null);
  });

  it("validates and deduplicates the serialized payload", () => {
    const encoded = JSON.stringify({
      version: 1, tabId: "actors", documentName: "Actor", ids: ["a1", "a2", "a1"]
    });
    assert.deepEqual(parseBatchDragPayload(encoded), {
      version: 1, tabId: "actors", documentName: "Actor", ids: ["a1", "a2"]
    });
    assert.equal(parseBatchDragPayload("invalid"), null);
    assert.equal(parseBatchDragPayload(JSON.stringify({ version: 1, ids: ["a1"] })), null);
  });
});

describe("Batch Select — document moves", () => {
  it("moves all selected documents into the target folder", async () => {
    const updates = [];
    const user = { id: "user-1" };
    const documents = ["a1", "a2"].map((id) => ({
      id,
      folder: null,
      canUserModify: () => true,
      async update(data) { updates.push({ id, data }); }
    }));
    const collection = { get: (id) => documents.find((document) => document.id === id) };
    const result = await moveBatchDocuments({
      ids: ["a1", "a2"],
      collection,
      folder: { id: "folder-1" },
      user
    });

    assert.equal(result.moved, 2);
    assert.equal(result.failed, 0);
    assert.equal(updates.length, 2);
    assert.deepEqual(updates[0].data, { folder: "folder-1" });
  });

  it("skips documents already in the destination folder", async () => {
    const document = {
      id: "a1",
      folder: { id: "folder-1" },
      canUserModify: () => true,
      async update() { assert.fail("No update should be required."); }
    };
    const result = await moveBatchDocuments({
      ids: ["a1", "a1"],
      collection: { get: () => document },
      folder: { id: "folder-1" },
      user: { id: "user-1" }
    });

    assert.deepEqual(result, { moved: 0, failed: 0, skipped: 1 });
  });

  it("does not partially move when a selected document cannot be updated", async () => {
    let updateCount = 0;
    const documents = [
      { id: "a1", folder: null, canUserModify: () => true, async update() { updateCount += 1; } },
      { id: "a2", folder: null, canUserModify: () => false, async update() { updateCount += 1; } }
    ];
    const result = await moveBatchDocuments({
      ids: ["a1", "a2"],
      collection: { get: (id) => documents.find((document) => document.id === id) },
      folder: { id: "folder-1" },
      user: { id: "user-1" }
    });

    assert.deepEqual(result, { moved: 0, failed: 2, skipped: 0 });
    assert.equal(updateCount, 0);
  });

  it("counts every selected document as failed when a missing document aborts the move", async () => {
    let updateCount = 0;
    const document = {
      id: "a1", folder: null, canUserModify: () => true,
      async update() { updateCount += 1; }
    };
    const result = await moveBatchDocuments({
      ids: ["a1", "missing"],
      collection: { get: (id) => id === "a1" ? document : null },
      folder: { id: "folder-1" },
      user: { id: "user-1" }
    });

    assert.deepEqual(result, { moved: 0, failed: 2, skipped: 0 });
    assert.equal(updateCount, 0);
  });

  it("skips already-destined documents before checking edit permissions", async () => {
    let updateCount = 0;
    const documents = [
      {
        id: "already-there",
        folder: { id: "folder-1" },
        canUserModify: () => false,
        async update() { assert.fail("No update is needed for this document."); }
      },
      {
        id: "needs-moving",
        folder: null,
        canUserModify: () => true,
        async update(data) {
          updateCount += 1;
          assert.deepEqual(data, { folder: "folder-1" });
        }
      }
    ];
    const result = await moveBatchDocuments({
      ids: ["already-there", "needs-moving"],
      collection: { get: (id) => documents.find((document) => document.id === id) },
      folder: { id: "folder-1" },
      user: { id: "user-1" }
    });

    assert.deepEqual(result, { moved: 1, failed: 0, skipped: 1 });
    assert.equal(updateCount, 1);
  });

  it("reports individual update failures", async () => {
    const documents = [
      { id: "a1", folder: null, canUserModify: () => true, async update() {} },
      { id: "a2", folder: null, canUserModify: () => true, async update() { throw new Error("nope"); } }
    ];
    const result = await moveBatchDocuments({
      ids: ["a1", "a2"],
      collection: { get: (id) => documents.find((document) => document.id === id) },
      folder: { id: "folder-1" },
      user: { id: "user-1" }
    });

    assert.deepEqual(result, { moved: 1, failed: 1, skipped: 0 });
  });
});

describe("Batch Select — rendering and lifecycle", () => {
  it("reapplies selected state after a directory is re-rendered", () => {
    const selection = new BatchSelectionState();
    selection.toggle("actors", "document:actor-1");
    const selectedRow = makeRow({ entryId: "actor-1" });
    const unselectedRow = makeRow({ entryId: "actor-2" });
    const root = { querySelectorAll: () => [selectedRow, unselectedRow] };

    assert.equal(applyBatchSelectionToDirectory(root, "actors", selection), 1);
    assert.equal(selectedRow.classList.contains("many-tweaks-batch-selected"), true);
    assert.equal(unselectedRow.classList.contains("many-tweaks-batch-selected"), false);
  });

  it("registers click, drag, and drop listeners plus Sidebar hooks, then cleans them up", () => {
    const listeners = new Map();
    const hooks = new Map();
    let nextId = 0;

    globalThis.document = {
      addEventListener(name, callback, capture) {
        listeners.set(`${name}:${capture}`, callback);
      },
      removeEventListener(name, callback, capture) {
        const key = `${name}:${capture}`;
        if (listeners.get(key) === callback) listeners.delete(key);
      },
      querySelectorAll: () => []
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
    assert.equal(typeof listeners.get("click:true"), "function");
    assert.equal(typeof listeners.get("dragstart:true"), "function");
    assert.equal(typeof listeners.get("dragover:true"), "function");
    assert.equal(typeof listeners.get("drop:true"), "function");
    assert.equal(typeof listeners.get("dragend:true"), "function");
    const registeredHookNames = [...hooks.values()].map((hook) => hook.name);
    for (const hookName of [
      "changeSidebarTab",
      "closeApplicationV1",
      "closeApplicationV2",
      "renderApplicationV1",
      "renderApplicationV2",
      "getEntryContextAbstractSidebarTab",
      "getFolderContextAbstractSidebarTab",
      "getActorContextOptions",
      "getItemContextOptions",
      "getJournalEntryContextOptions",
      "getMacroContextOptions",
      "getPlaylistContextOptions",
      "getRollTableContextOptions",
      "getSceneContextOptions",
      "getSidebarTabEntryContext",
      "getSidebarTabFolderContext"
    ]) assert.ok(registeredHookNames.includes(hookName), `Expected ${hookName} to be registered`);

    cleanup();
    assert.equal(listeners.size, 0);
    assert.equal(hooks.size, 0);
  });

  it("registers already-open detached directories and listens in their ownerDocument", () => {
    const hooks = new Map();
    let nextId = 0;
    const makeDocument = () => {
      const listeners = new Map();
      return {
        listeners,
        addEventListener(name, callback, capture) { listeners.set(`${name}:${capture}`, callback); },
        removeEventListener(name, callback, capture) {
          const key = `${name}:${capture}`;
          if (listeners.get(key) === callback) listeners.delete(key);
        },
        querySelectorAll: () => []
      };
    };
    const mainDocument = makeDocument();
    const detachedDocument = makeDocument();
    const row = makeRow({ entryId: "actor-popout" }, "actors");
    detachedDocument.querySelectorAll = (selector) => (
      selector === ".many-tweaks-batch-selected"
      && row.classList.contains("many-tweaks-batch-selected")
        ? [row]
        : []
    );
    const root = {
      ownerDocument: detachedDocument,
      querySelectorAll: () => [row],
      contains: (element) => element === row
    };
    const application = {
      documentName: "Actor",
      collection: {},
      tabName: "actors",
      element: root
    };
    globalThis.document = mainDocument;
    globalThis.ui = { windows: {} };
    globalThis.foundry = {
      applications: {
        api: {
          ApplicationV2: {
            *instances() { yield application; }
          }
        }
      }
    };
    globalThis.Hooks = {
      on(name, callback) { hooks.set(++nextId, { name, callback }); return nextId; },
      off(name, id) { hooks.delete(id); }
    };

    const cleanup = batchSelect.enable();
    assert.equal(typeof mainDocument.listeners.get("click:true"), "function");
    assert.equal(typeof detachedDocument.listeners.get("click:true"), "function");

    const click = makeClick(row);
    detachedDocument.listeners.get("click:true")(click);
    assert.equal(row.classList.contains("many-tweaks-batch-selected"), true);

    const closeHook = [...hooks.values()].find((hook) => hook.name === "closeApplicationV2").callback;
    closeHook(application);
    assert.equal(detachedDocument.listeners.size, 0);
    assert.equal(row.classList.contains("many-tweaks-batch-selected"), false);
    assert.equal(typeof mainDocument.listeners.get("click:true"), "function");

    cleanup();
    assert.equal(mainDocument.listeners.size, 0);
    assert.equal(detachedDocument.listeners.size, 0);
  });

  it("clears selected rows when the Sidebar changes tabs", () => {
    const listeners = new Map();
    const hooks = new Map();
    let nextId = 0;
    const selectedRow = makeRow({ entryId: "actor-1" });

    globalThis.document = {
      addEventListener(name, callback, capture) {
        listeners.set(`${name}:${capture}`, callback);
      },
      removeEventListener(name, callback, capture) {
        const key = `${name}:${capture}`;
        if (listeners.get(key) === callback) listeners.delete(key);
      },
      querySelectorAll() {
        return selectedRow.classList.contains("many-tweaks-batch-selected") ? [selectedRow] : [];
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
    listeners.get("click:true")(makeClick(selectedRow));

    assert.equal(selectedRow.classList.contains("many-tweaks-batch-selected"), true);
    const tabChange = [...hooks.values()].find((hook) => hook.name === "changeSidebarTab").callback;
    tabChange({ tabName: "items" });
    assert.equal(selectedRow.classList.contains("many-tweaks-batch-selected"), false);

    cleanup();
    assert.equal(listeners.size, 0);
  });
});


describe("Batch Select — automatic clearing", () => {
  it("keeps the selected batch while clicking an option inside Foundry's context menu", () => {
    const selection = new BatchSelectionState();
    selection.toggle("actors", "document:actor-a");
    selection.toggle("actors", "document:actor-b");

    const menu = {};
    const menuItem = {
      closest(selector) {
        return selector.includes(".context-menu") ? menu : null;
      }
    };
    const event = { target: menuItem, button: 0 };

    assert.equal(isBatchContextMenuInteraction(event), true);
    assert.equal(clearBatchSelectionOnOtherClick(event, selection), false);
    assert.equal(selection.size, 2);
    assert.deepEqual(selection.keys, ["document:actor-a", "document:actor-b"]);
  });

  it("still clears the selected batch when clicking outside the context menu", () => {
    const selection = new BatchSelectionState();
    selection.toggle("actors", "document:actor-a");
    selection.toggle("actors", "document:actor-b");

    const outsideTarget = { closest: () => null };
    assert.equal(clearBatchSelectionOnOtherClick({ target: outsideTarget, button: 0 }, selection), true);
    assert.equal(selection.size, 0);
  });
  it("clears the whole selection on an ordinary click", async () => {
    const { clearBatchSelectionOnOtherClick } = await import("../scripts/features/tweaks/batch-select.js");
    const selection = new BatchSelectionState();
    selection.toggle("actors", "document:a1");
    selection.toggle("actors", "document:a2");

    assert.equal(clearBatchSelectionOnOtherClick({ button: 0 }, selection), true);
    assert.equal(selection.size, 0);
    assert.equal(selection.tabId, null);
  });

  it("does not clear the selection while using the modifier gesture", async () => {
    const { clearBatchSelectionOnOtherClick } = await import("../scripts/features/tweaks/batch-select.js");
    const selection = new BatchSelectionState();
    selection.toggle("actors", "document:a1");

    assert.equal(
      clearBatchSelectionOnOtherClick({ button: 0, ctrlKey: true, shiftKey: true }, selection),
      false
    );
    assert.equal(selection.size, 1);
  });
});

describe("Batch Select — drag session reliability", () => {
  it("builds the batch from selection state even when a selected row is not rendered", () => {
    const payload = createBatchDragPayload({
      tabId: "actors",
      documentName: "Actor",
      sourceIdentity: { type: "document", id: "a1" },
      selectedKeys: ["document:a1", "document:a2", "folder:f1", "pack:world.actors"]
    });

    assert.deepEqual(payload, {
      version: 1,
      tabId: "actors",
      documentName: "Actor",
      ids: ["a1", "a2"]
    });
  });

  it("accepts folder dragover and prevents default so the browser dispatches drop", async () => {
    const { handleBatchDragOver } = await import("../scripts/features/tweaks/batch-select.js");
    const folderRow = makeRow({ folderId: "folder-1" });
    const root = {
      contains: (row) => row === folderRow,
      querySelectorAll: () => []
    };
    const application = {
      documentName: "Actor",
      collection: {},
      tabName: "actors"
    };
    const contexts = new Map([[root, { application, tabId: "actors" }]]);
    const payload = {
      version: 1,
      tabId: "actors",
      documentName: "Actor",
      ids: ["a1", "a2"]
    };
    const event = {
      target: folderRow,
      prevented: false,
      dataTransfer: { dropEffect: "none" },
      preventDefault() { this.prevented = true; }
    };

    globalThis.game = {
      folders: { get: (id) => id === "folder-1" ? { id, type: "Actor" } : null }
    };

    assert.equal(handleBatchDragOver(event, contexts, payload), true);
    assert.equal(event.prevented, true);
    assert.equal(event.dataTransfer.dropEffect, "move");
    assert.equal(folderRow.classList.contains("many-tweaks-batch-drop-target"), true);
  });

  it("rejects a folder belonging to another directory document type", async () => {
    const { handleBatchDragOver } = await import("../scripts/features/tweaks/batch-select.js");
    const folderRow = makeRow({ folderId: "folder-1" });
    const root = {
      contains: (row) => row === folderRow,
      querySelectorAll: () => []
    };
    const application = {
      documentName: "Item",
      collection: {},
      tabName: "items"
    };
    const contexts = new Map([[root, { application, tabId: "items" }]]);
    globalThis.game = {
      folders: { get: () => ({ id: "folder-1", type: "Item" }) }
    };
    const event = {
      target: folderRow,
      prevented: false,
      preventDefault() { this.prevented = true; }
    };

    assert.equal(handleBatchDragOver(event, contexts, {
      version: 1, tabId: "actors", documentName: "Actor", ids: ["a1", "a2"]
    }), false);
    assert.equal(event.prevented, false);
  });
});

describe("Batch Select — integration safeguards", () => {
  it("keeps the internal selection highlighted when a drag is cancelled", () => {
    const listeners = new Map();
    const hooks = new Map();
    let nextId = 0;
    const row = makeRow({ entryId: "actor-1" });

    globalThis.document = {
      addEventListener(name, callback, capture) {
        listeners.set(name + ":" + capture, callback);
      },
      removeEventListener(name, callback, capture) {
        const key = name + ":" + capture;
        if (listeners.get(key) === callback) listeners.delete(key);
      },
      querySelectorAll(selector) {
        return selector === ".many-tweaks-batch-selected" && row.classList.contains("many-tweaks-batch-selected")
          ? [row]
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
    listeners.get("click:true")(makeClick(row));
    assert.equal(row.classList.contains("many-tweaks-batch-selected"), true);

    listeners.get("dragend:true")();

    assert.equal(row.classList.contains("many-tweaks-batch-selected"), true);
    cleanup();
  });

  it("builds a drag payload from selected IDs even when the rendered directory is incomplete", () => {
    const payload = createBatchDragPayload({
      tabId: "actors",
      documentName: "Actor",
      selectedKeys: ["document:a1", "document:a2", "document:a3"],
      sourceIdentity: { type: "document", id: "a2" }
    });
    assert.deepEqual(payload.ids, ["a1", "a2", "a3"]);
  });
});


describe("Batch Select — drop fallback", () => {
  it("uses the active drag-session payload when the browser does not return the custom DataTransfer type", async () => {
    const { handleBatchDrop } = await import("../scripts/features/tweaks/batch-select.js");
    const folderRow = makeRow({ folderId: "folder-1" });
    const root = {
      contains: (row) => row === folderRow,
      querySelectorAll: () => []
    };
    const updates = [];
    const documents = ["a1", "a2"].map((id) => ({
      id,
      folder: null,
      canUserModify: () => true,
      async update(data) { updates.push({ id, data }); }
    }));
    const application = {
      documentName: "Actor",
      collection: { get: (id) => documents.find((document) => document.id === id) },
      tabName: "actors"
    };
    const contexts = new Map([[root, { application, tabId: "actors" }]]);
    const selection = new BatchSelectionState();
    const payload = {
      version: 1,
      tabId: "actors",
      documentName: "Actor",
      ids: ["a1", "a2"]
    };

    globalThis.game = {
      user: { id: "user-1" },
      folders: { get: (id) => id === "folder-1" ? { id, type: "Actor" } : null },
      i18n: { format: (key) => key, localize: (key) => key }
    };
    globalThis.ui = { notifications: { info() {}, warn() {}, error() {} } };

    const event = {
      target: folderRow,
      dataTransfer: { getData: () => "" },
      prevented: false,
      stopped: false,
      immediateStopped: false,
      preventDefault() { this.prevented = true; },
      stopPropagation() { this.stopped = true; },
      stopImmediatePropagation() { this.immediateStopped = true; }
    };

    assert.equal(handleBatchDrop(event, contexts, selection, payload), true);
    assert.equal(event.prevented, true);
    assert.equal(event.stopped, true);
    assert.equal(event.immediateStopped, true);

    await new Promise((resolve) => setImmediate(resolve));
    assert.equal(updates.length, 2);
    assert.deepEqual(updates[0].data, { folder: "folder-1" });
  });
});


describe("Batch Select — folder root and canvas drops", () => {
  it("moves every selected document to the directory root with folder null", async () => {
    const updates = [];
    const documents = ["a1", "a2", "a3"].map((id) => ({
      id,
      folder: { id: "old-folder" },
      canUserModify: () => true,
      async update(data) {
        updates.push({ id, data });
      }
    }));
    const result = await moveBatchDocuments({
      ids: ["a1", "a2", "a3"],
      collection: { get: (id) => documents.find((document) => document.id === id) },
      folder: null,
      user: { id: "gm" }
    });

    assert.deepEqual(result, { moved: 3, failed: 0, skipped: 0 });
    assert.equal(updates.length, 3);
    assert.ok(updates.every(({ data }) => data.folder === null));
  });

  it("enables dropping the selected batch into the empty directory area", async () => {
    const { handleBatchDragOver } = await import("../scripts/features/tweaks/batch-select.js");
    const classes = makeClassList();
    const blankArea = {
      nodeType: 1,
      closest: () => null
    };
    const directoryList = {
      classList: classes,
      contains: (element) => element === blankArea
    };
    const root = {
      contains: (element) => element === blankArea,
      querySelector: (selector) => selector === ".directory-list" ? directoryList : null
    };
    const application = {
      documentName: "Actor",
      collection: {},
      tabName: "actors"
    };
    const contexts = new Map([[root, { application, tabId: "actors" }]]);
    const payload = {
      version: 1,
      tabId: "actors",
      documentName: "Actor",
      ids: ["a1", "a2"]
    };
    const event = {
      target: blankArea,
      prevented: false,
      dataTransfer: { dropEffect: "none" },
      preventDefault() { this.prevented = true; }
    };

    assert.equal(handleBatchDragOver(event, contexts, payload), true);
    assert.equal(event.prevented, true);
    assert.equal(event.dataTransfer.dropEffect, "move");
    assert.equal(classes.contains("many-tweaks-batch-root-drop-target"), true);
  });

  it("creates token documents for all selected Actors around the canvas drop point", async () => {
    const { createBatchActorTokens } = await import("../scripts/features/tweaks/batch-select.js");
    const received = [];
    const actors = ["a1", "a2", "a3", "a4"].map((id) => ({
      id,
      canUserModify: () => true,
      async getTokenDocument() {
        return {
          width: 1,
          height: 1,
          toObject() {
            return { actorId: id, width: 1, height: 1, x: 0, y: 0 };
          },
          getSnappedPosition({ x, y }) {
            return { x: Math.round(x / 100) * 100, y: Math.round(y / 100) * 100 };
          }
        };
      }
    }));
    const scene = {
      canUserModify: () => true,
      async createEmbeddedDocuments(type, data) {
        received.push({ type, data });
        return data.map((entry) => ({ ...entry }));
      }
    };
    const canvas = {
      dimensions: { size: 100 },
      canvasCoordinatesFromClient: ({ x, y }) => ({ x: x + 500, y: y + 400 })
    };
    const result = await createBatchActorTokens({
      ids: ["a1", "a2", "a3", "a4"],
      collection: { get: (id) => actors.find((actor) => actor.id === id) },
      scene,
      canvas,
      user: { id: "gm" },
      clientX: 100,
      clientY: 150
    });

    assert.deepEqual(result, { created: 4, failed: 0 });
    assert.equal(received.length, 1);
    assert.equal(received[0].type, "Token");
    assert.equal(received[0].data.length, 4);
    assert.equal(new Set(received[0].data.map((token) => String(token.x) + "," + String(token.y))).size, 4);
  });

  it("does not create any tokens if one selected Actor is missing or not editable", async () => {
    const { createBatchActorTokens } = await import("../scripts/features/tweaks/batch-select.js");
    let createCalls = 0;
    const actor = {
      id: "a1",
      canUserModify: () => true,
      async getTokenDocument() {
        return { width: 1, height: 1, toObject: () => ({ actorId: "a1" }) };
      }
    };
    const scene = {
      canUserModify: () => true,
      async createEmbeddedDocuments() {
        createCalls += 1;
        return [];
      }
    };
    const canvas = {
      canvasCoordinatesFromClient: ({ x, y }) => ({ x, y }),
      dimensions: { size: 100 }
    };

    const missing = await createBatchActorTokens({
      ids: ["a1", "missing"],
      collection: { get: (id) => id === "a1" ? actor : null },
      scene,
      canvas,
      user: { id: "gm" },
      clientX: 0,
      clientY: 0
    });

    const denied = await createBatchActorTokens({
      ids: ["a1"],
      collection: { get: () => ({ ...actor, canUserModify: () => false }) },
      scene,
      canvas,
      user: { id: "player" },
      clientX: 0,
      clientY: 0
    });

    assert.deepEqual(missing, { created: 0, failed: 2 });
    assert.deepEqual(denied, { created: 0, failed: 1 });
    assert.equal(createCalls, 0);
  });
});


describe("Batch Select — complete drop routing", () => {
  it("intercepts a root-directory drop and moves the full selection out of folders", async () => {
    const { handleBatchDrop } = await import("../scripts/features/tweaks/batch-select.js");
    const updates = [];
    const docs = ["a1", "a2"].map((id) => ({
      id,
      folder: { id: "folder-1" },
      canUserModify: () => true,
      async update(data) { updates.push({ id, data }); }
    }));
    const blankArea = { nodeType: 1, closest: () => null };
    const list = { classList: makeClassList(), contains: (element) => element === blankArea };
    const root = {
      contains: (element) => element === blankArea,
      querySelector: (selector) => selector === ".directory-list" ? list : null
    };
    const application = {
      documentName: "Actor",
      collection: { get: (id) => docs.find((document) => document.id === id) },
      tabName: "actors"
    };
    const contexts = new Map([[root, { application, tabId: "actors" }]]);
    const selection = new BatchSelectionState();

    globalThis.game = {
      user: { id: "gm" },
      i18n: { format: (key) => key, localize: (key) => key }
    };
    globalThis.ui = { notifications: { info() {}, warn() {}, error() {} } };

    const event = {
      target: blankArea,
      dataTransfer: { getData: () => "" },
      prevented: false,
      stopped: false,
      preventDefault() { this.prevented = true; },
      stopPropagation() { this.stopped = true; },
      stopImmediatePropagation() {}
    };
    const payload = {
      version: 1,
      tabId: "actors",
      documentName: "Actor",
      ids: ["a1", "a2"]
    };

    assert.equal(handleBatchDrop(event, contexts, selection, payload), true);
    assert.equal(event.prevented, true);
    assert.equal(event.stopped, true);
    await new Promise((resolve) => setImmediate(resolve));
    assert.equal(updates.length, 2);
    assert.ok(updates.every(({ data }) => data.folder === null));
  });

  it("intercepts a canvas drop and creates every selected Actor token in one scene operation", async () => {
    const { handleBatchDrop } = await import("../scripts/features/tweaks/batch-select.js");
    const board = {
      nodeType: 1,
      classList: makeClassList(),
      closest: (selector) => selector === "#board" ? board : null
    };
    const root = { contains: () => false };
    const actors = ["a1", "a2", "a3"].map((id) => ({
      id,
      canUserModify: () => true,
      async getTokenDocument() {
        return {
          width: 1,
          height: 1,
          toObject: () => ({ actorId: id, width: 1, height: 1, x: 0, y: 0 }),
          getSnappedPosition: ({ x, y }) => ({ x, y })
        };
      }
    }));
    const application = {
      documentName: "Actor",
      collection: { get: (id) => actors.find((actor) => actor.id === id) },
      tabName: "actors"
    };
    const contexts = new Map([[root, { application, tabId: "actors" }]]);
    const selection = new BatchSelectionState();
    const createdOperations = [];
    const scene = {
      canUserModify: () => true,
      async createEmbeddedDocuments(type, data) {
        createdOperations.push({ type, data });
        return data.map((entry) => ({ ...entry }));
      }
    };

    globalThis.canvas = {
      ready: true,
      scene,
      dimensions: { size: 100 },
      app: { renderer: { canvas: board } },
      canvasCoordinatesFromClient: ({ x, y }) => ({ x, y })
    };
    globalThis.game = {
      user: { id: "gm" },
      i18n: { format: (key) => key, localize: (key) => key }
    };
    globalThis.ui = { notifications: { info() {}, warn() {}, error() {} } };

    const event = {
      target: board,
      clientX: 300,
      clientY: 400,
      dataTransfer: { getData: () => "" },
      prevented: false,
      stopped: false,
      preventDefault() { this.prevented = true; },
      stopPropagation() { this.stopped = true; },
      stopImmediatePropagation() {}
    };
    const payload = {
      version: 1,
      tabId: "actors",
      documentName: "Actor",
      ids: ["a1", "a2", "a3"]
    };

    assert.equal(handleBatchDrop(event, contexts, selection, payload), true);
    assert.equal(event.prevented, true);
    assert.equal(event.stopped, true);
    await new Promise((resolve) => setImmediate(resolve));
    assert.equal(createdOperations.length, 1);
    assert.equal(createdOperations[0].type, "Token");
    assert.equal(createdOperations[0].data.length, 3);
  });
});


describe("Batch Select — Actor sheet transfers", () => {
  it("recognizes an Actor sheet as a valid destination for selected Items", async () => {
    const { getActorSheetDropTarget } = await import("../scripts/features/tweaks/batch-select.js");
    const child = { nodeType: 1, closest: () => null };
    const actor = { documentName: "Actor", id: "actor-1" };
    const application = { actor };
    const root = { contains: (element) => element === child };
    const contexts = new Map([[root, { application, actor }]]);
    const payload = {
      version: 1,
      tabId: "items",
      documentName: "Item",
      ids: ["item-1", "item-2"]
    };

    const target = getActorSheetDropTarget(child, contexts, payload);
    assert.equal(target.type, "actor-sheet");
    assert.equal(target.actor, actor);
    assert.equal(target.application, application);
  });

  it("creates all selected Items as embedded documents on a V2 Actor", async () => {
    const { createBatchOwnedItems } = await import("../scripts/features/tweaks/batch-select.js");
    const calls = [];
    const items = ["item-1", "item-2", "item-3"].map((id) => ({
      id,
      toObject() {
        return { _id: id, name: id, type: "loot", folder: "folder-1", sort: 100 };
      }
    }));
    const actor = {
      documentName: "Actor",
      canUserModify: () => true,
      async createEmbeddedDocuments(type, data) {
        calls.push({ type, data });
        return data.map((entry, index) => ({ id: String(index), ...entry }));
      }
    };

    const result = await createBatchOwnedItems({
      ids: ["item-1", "item-2", "item-3"],
      collection: { get: (id) => items.find((item) => item.id === id) },
      actor,
      application: {},
      user: { id: "gm" }
    });

    assert.deepEqual(result, { created: 3, failed: 0 });
    assert.equal(calls.length, 1);
    assert.equal(calls[0].type, "Item");
    assert.equal(calls[0].data.length, 3);
    assert.ok(calls[0].data.every((item) => !("_id" in item) && !("folder" in item) && !("sort" in item)));
  });

  it("counts every selected Item as failed when a missing source Item aborts creation", async () => {
    const { createBatchOwnedItems } = await import("../scripts/features/tweaks/batch-select.js");
    let createCalls = 0;
    const sourceItem = {
      id: "item-1",
      toObject: () => ({ _id: "item-1", name: "Item 1", type: "loot" })
    };
    const actor = {
      documentName: "Actor",
      canUserModify: () => true,
      async createEmbeddedDocuments() { createCalls += 1; return []; }
    };
    const result = await createBatchOwnedItems({
      ids: ["item-1", "missing-item"],
      collection: { get: (id) => id === "item-1" ? sourceItem : null },
      actor,
      application: {},
      user: { id: "gm" }
    });

    assert.deepEqual(result, { created: 0, failed: 2 });
    assert.equal(createCalls, 0);
  });

  it("uses the ActorSheet V1 array-aware item creation helper when available", async () => {
    const { createBatchOwnedItems } = await import("../scripts/features/tweaks/batch-select.js");
    const sourceItems = ["item-1", "item-2"].map((id) => ({
      id,
      toObject: () => ({ _id: id, name: id, type: "loot" })
    }));
    let received = null;
    const actor = {
      documentName: "Actor",
      canUserModify: () => true,
      async createEmbeddedDocuments() {
        assert.fail("The V1 sheet helper should be preferred.");
      }
    };
    const application = {
      async _onDropItemCreate(itemData) {
        received = itemData;
        return itemData.map((data) => data);
      }
    };

    const result = await createBatchOwnedItems({
      ids: ["item-1", "item-2"],
      collection: { get: (id) => sourceItems.find((item) => item.id === id) },
      actor,
      application,
      event: {},
      user: { id: "gm" }
    });

    assert.deepEqual(result, { created: 2, failed: 0 });
    assert.equal(received.length, 2);
    assert.ok(received.every((item) => !("_id" in item)));
  });

  it("refuses the complete transfer when the Actor cannot be updated", async () => {
    const { createBatchOwnedItems } = await import("../scripts/features/tweaks/batch-select.js");
    let calls = 0;
    const item = { id: "item-1", toObject: () => ({ _id: "item-1", name: "Item" }) };
    const result = await createBatchOwnedItems({
      ids: ["item-1"],
      collection: { get: () => item },
      actor: {
        documentName: "Actor",
        canUserModify: () => false,
        async createEmbeddedDocuments() { calls += 1; return []; }
      },
      user: { id: "player" }
    });

    assert.deepEqual(result, { created: 0, failed: 1 });
    assert.equal(calls, 0);
  });
});

describe("Batch Select — directory root destinations", () => {
  it("accepts a non-interactive root/header destination outside .directory-list", async () => {
    const { getDirectoryDropTarget } = await import("../scripts/features/tweaks/batch-select.js");
    const headerArea = {
      nodeType: 1,
      closest: () => null
    };
    const root = {
      contains: (element) => element === headerArea,
      querySelector: () => null
    };
    const application = {
      documentName: "Item",
      collection: {},
      tabName: "items"
    };
    const contexts = new Map([[root, { application, tabId: "items" }]]);
    const payload = {
      version: 1,
      tabId: "items",
      documentName: "Item",
      ids: ["item-1", "item-2"]
    };

    const target = getDirectoryDropTarget(headerArea, contexts, payload);
    assert.equal(target.folder, null);
    assert.equal(target.isRoot, true);
  });

  it("does not treat a drop outside the registered directory as a source-root drop", async () => {
    const outsideElement = {
      nodeType: 1,
      closest: () => null
    };
    const root = {
      contains: () => false,
      querySelector: () => null
    };
    const application = { documentName: "Item", collection: {}, tabName: "items" };
    const contexts = new Map([[root, { application, tabId: "items" }]]);
    const payload = {
      version: 1, tabId: "items", documentName: "Item", ids: ["item-1", "item-2"]
    };

    assert.equal(getDirectoryDropTarget(outsideElement, contexts, payload), null);
  });

  it("does not treat directory buttons or inputs as root drop targets", async () => {
    const { getDirectoryDropTarget } = await import("../scripts/features/tweaks/batch-select.js");
    const button = {
      nodeType: 1,
      closest: (selector) => (
        selector === "button, input, textarea, select, a"
        || selector === "button, input, textarea, select, a, .directory-item"
      ) ? button : null
    };
    const root = {
      contains: (element) => element === button,
      querySelector: () => null
    };
    const application = { documentName: "Item", collection: {}, tabName: "items" };
    const contexts = new Map([[root, { application, tabId: "items" }]]);
    const payload = {
      version: 1, tabId: "items", documentName: "Item", ids: ["item-1", "item-2"]
    };

    assert.equal(getDirectoryDropTarget(button, contexts, payload), null);
  });
});


describe("Batch Select — Foundry v14 directory drag targets", () => {
  it("prefers an entry ID over the containing folder ID on a directory row", () => {
    assert.deepEqual(getDirectoryItemIdentity(makeRow({
      entryId: "item-1",
      folderId: "parent-folder"
    })), {
      type: "document",
      id: "item-1",
      key: "document:item-1"
    });
  });

  it("recognizes a folder container as a folder drop target", () => {
    const folder = { id: "folder-1", type: "Item" };
    const folderContainer = {
      nodeType: 1,
      dataset: { folderId: "folder-1" },
      classList: makeClassList(),
      closest(selector) {
        if (selector === ".folder[data-folder-id]" || selector === "[data-folder-id].folder") return this;
        if (selector === ".sidebar-tab") return { id: "items", dataset: {} };
        if (selector === "#sidebar") return {};
        return null;
      }
    };
    const root = {
      contains: (element) => element === folderContainer
    };
    const application = {
      documentName: "Item",
      collection: { get() {} },
      tabName: "items"
    };
    const contexts = new Map([[root, { application, tabId: "items" }]]);
    globalThis.game = { folders: { get: (id) => id === "folder-1" ? folder : null } };

    const target = getDirectoryDropTarget(folderContainer, contexts, {
      version: 1,
      tabId: "items",
      documentName: "Item",
      ids: ["item-a", "item-b"]
    });

    assert.equal(target.folder, folder);
    assert.equal(target.isRoot, false);
    assert.equal(target.row, folderContainer);
  });

  it("treats a root-level document row as a root destination for the complete batch", () => {
    const row = makeRow({ entryId: "root-item" }, "items");
    const root = { contains: () => false };
    const application = {
      documentName: "Item",
      collection: { get() {} },
      tabName: "items"
    };
    const contexts = new Map([[root, { application, tabId: "items" }]]);

    const target = getDirectoryDropTarget(row, contexts, {
      version: 1,
      tabId: "items",
      documentName: "Item",
      ids: ["item-a", "item-b"]
    });

    assert.equal(target.folder, null);
    assert.equal(target.isRoot, true);
  });

  it("moves all selected documents to the parent folder when dropped on a child row", () => {
    const folder = { id: "folder-1", type: "Item" };
    const parentFolder = {
      dataset: { folderId: "folder-1" },
      closest(selector) {
        if (selector === ".folder[data-folder-id]" || selector === "[data-folder-id].folder") return this;
        return null;
      }
    };
    const row = makeRow({ entryId: "item-in-folder" }, "items");
    row.closest = (selector) => {
      if (selector === ".directory-item") return row;
      if (selector === ".folder[data-folder-id]" || selector === "[data-folder-id].folder") return parentFolder;
      if (selector === ".sidebar-tab") return { id: "items", dataset: {} };
      if (selector === "#sidebar") return {};
      return null;
    };
    const root = { contains: () => false };
    const application = {
      documentName: "Item",
      collection: { get() {} },
      tabName: "items"
    };
    const contexts = new Map([[root, { application, tabId: "items" }]]);
    globalThis.game = { folders: { get: () => folder } };

    const target = getDirectoryDropTarget(row, contexts, {
      version: 1,
      tabId: "items",
      documentName: "Item",
      ids: ["item-a", "item-b"]
    });

    assert.equal(target.folder, folder);
    assert.equal(target.isRoot, false);
  });

  it("builds a multi-document drag payload when the application root does not contain the row node", () => {
    const selection = new BatchSelectionState();
    selection.toggle("items", "document:item-a");
    selection.toggle("items", "document:item-b");
    const row = makeRow({ entryId: "item-a", folderId: "folder-parent" }, "items");
    const root = { contains: () => false };
    const application = {
      documentName: "Item",
      collection: { get() {} },
      tabName: "items"
    };
    const contexts = new Map([[root, { application, tabId: "items" }]]);
    const stored = new Map();
    const event = {
      target: row,
      dataTransfer: {
        effectAllowed: "none",
        setData(type, value) { stored.set(type, value); }
      }
    };

    const payload = handleBatchDragStart(event, contexts, selection);

    assert.deepEqual(payload, {
      version: 1,
      tabId: "items",
      documentName: "Item",
      ids: ["item-a", "item-b"]
    });
    assert.equal(JSON.parse(stored.get(BATCH_DRAG_MIME)).ids.length, 2);
    assert.equal(event.dataTransfer.effectAllowed, "copyMove");
  });
});


describe("Batch Select — end-to-end bulk drop interception", () => {
  it("moves the full selection when dropped over a root-level document row", async () => {
    const { handleBatchDrop } = await import("../scripts/features/tweaks/batch-select.js");
    const updates = [];
    const docs = ["item-a", "item-b", "item-c"].map((id) => ({
      id,
      folder: { id: "nested-folder" },
      canUserModify: () => true,
      async update(data) { updates.push({ id, data }); }
    }));
    const row = makeRow({ entryId: "root-item" }, "items");
    const root = { contains: () => false };
    const application = {
      documentName: "Item",
      collection: { get: (id) => docs.find((doc) => doc.id === id) },
      tabName: "items"
    };
    const contexts = new Map([[root, { application, tabId: "items" }]]);
    const event = {
      target: row,
      dataTransfer: { getData: () => "" },
      prevented: false,
      stopped: false,
      preventDefault() { this.prevented = true; },
      stopPropagation() { this.stopped = true; },
      stopImmediatePropagation() {}
    };
    globalThis.game = {
      user: { id: "gm" },
      i18n: { format: (key) => key, localize: (key) => key }
    };
    globalThis.ui = { notifications: { info() {}, warn() {}, error() {} } };

    const handled = handleBatchDrop(event, contexts, new BatchSelectionState(), {
      version: 1,
      tabId: "items",
      documentName: "Item",
      ids: ["item-a", "item-b", "item-c"]
    });

    assert.equal(handled, true);
    assert.equal(event.prevented, true);
    assert.equal(event.stopped, true);
    await new Promise((resolve) => setImmediate(resolve));
    assert.equal(updates.length, 3);
    assert.ok(updates.every(({ data }) => data.folder === null));
  });

  it("moves the full selection when dropped on the real folder wrapper rather than a directory-item", async () => {
    const { handleBatchDrop } = await import("../scripts/features/tweaks/batch-select.js");
    const updates = [];
    const docs = ["item-a", "item-b"].map((id) => ({
      id,
      folder: null,
      canUserModify: () => true,
      async update(data) { updates.push({ id, data }); }
    }));
    const folderContainer = {
      nodeType: 1,
      dataset: { folderId: "destination-folder" },
      classList: makeClassList(),
      closest(selector) {
        if (selector === ".folder[data-folder-id]" || selector === "[data-folder-id].folder") return this;
        if (selector === ".sidebar-tab") return { id: "items", dataset: {} };
        if (selector === "#sidebar") return {};
        return null;
      }
    };
    const root = { contains: (element) => element === folderContainer };
    const application = {
      documentName: "Item",
      collection: { get: (id) => docs.find((doc) => doc.id === id) },
      tabName: "items"
    };
    const contexts = new Map([[root, { application, tabId: "items" }]]);
    const destinationFolder = { id: "destination-folder", type: "Item" };
    globalThis.game = {
      user: { id: "gm" },
      folders: { get: (id) => id === destinationFolder.id ? destinationFolder : null },
      i18n: { format: (key) => key, localize: (key) => key }
    };
    globalThis.ui = { notifications: { info() {}, warn() {}, error() {} } };
    const event = {
      target: folderContainer,
      dataTransfer: { getData: () => "" },
      preventDefault() {},
      stopPropagation() {},
      stopImmediatePropagation() {}
    };

    assert.equal(handleBatchDrop(event, contexts, new BatchSelectionState(), {
      version: 1,
      tabId: "items",
      documentName: "Item",
      ids: ["item-a", "item-b"]
    }), true);
    await new Promise((resolve) => setImmediate(resolve));
    assert.equal(updates.length, 2);
    assert.ok(updates.every(({ data }) => data.folder === "destination-folder"));
  });

  it("clears selected source rows after a partial Item creation to prevent duplicate retries", async () => {
    const { handleBatchDrop } = await import("../scripts/features/tweaks/batch-select.js");
    const items = ["item-a", "item-b", "item-c"].map((id) => ({
      id,
      toObject() { return { _id: id, name: id, type: "loot" }; }
    }));
    const sourceApplication = {
      documentName: "Item",
      collection: { get: (id) => items.find((item) => item.id === id) },
      tabName: "items"
    };
    const sourceRoot = { contains: () => false };
    const sourceContexts = new Map([[sourceRoot, { application: sourceApplication, tabId: "items" }]]);
    const target = { nodeType: 1 };
    const actor = {
      documentName: "Actor",
      canUserModify: () => true,
      async createEmbeddedDocuments(type, data) {
        assert.equal(type, "Item");
        return data.slice(0, 1).map((entry) => ({ id: "created-item", ...entry }));
      }
    };
    const sheetRoot = { contains: (element) => element === target };
    const sheetContexts = new Map([[sheetRoot, { application: { actor }, actor }]]);
    const selection = new BatchSelectionState();
    selection.toggle("items", "document:item-a");
    selection.toggle("items", "document:item-b");
    selection.toggle("items", "document:item-c");
    let cleared = false;
    globalThis.game = {
      user: { id: "gm" },
      i18n: { format: (key) => key, localize: (key) => key }
    };
    globalThis.ui = { notifications: { info() {}, warn() {}, error() {} } };

    assert.equal(handleBatchDrop({
      target,
      preventDefault() {},
      stopPropagation() {},
      stopImmediatePropagation() {}
    }, sourceContexts, selection, {
      version: 1, tabId: "items", documentName: "Item", ids: ["item-a", "item-b", "item-c"]
    }, sheetContexts, () => { cleared = true; }), true);

    await new Promise((resolve) => setImmediate(resolve));
    assert.equal(selection.size, 0);
    assert.equal(cleared, true);
  });

  it("does not cancel a native ActorSheet drop when the source directory has closed", async () => {
    const { handleBatchDrop } = await import("../scripts/features/tweaks/batch-select.js");
    const itemTarget = { nodeType: 1 };
    const actor = { documentName: "Actor", canUserModify: () => true };
    const sheetRoot = { contains: (element) => element === itemTarget };
    const sheetContexts = new Map([[sheetRoot, { application: { actor }, actor }]]);
    const event = {
      target: itemTarget,
      defaultPrevented: false,
      propagationStopped: false,
      preventDefault() { this.defaultPrevented = true; },
      stopPropagation() { this.propagationStopped = true; },
      stopImmediatePropagation() {}
    };

    const handled = handleBatchDrop(
      event,
      new Map(),
      new BatchSelectionState(),
      { version: 1, tabId: "items", documentName: "Item", ids: ["item-a", "item-b"] },
      sheetContexts
    );

    assert.equal(handled, false);
    assert.equal(event.defaultPrevented, false);
    assert.equal(event.propagationStopped, false);
  });

  it("routes all selected Items into an ActorSheet from the document-level drop handler", async () => {
    const { handleBatchDrop } = await import("../scripts/features/tweaks/batch-select.js");
    const items = ["item-a", "item-b", "item-c"].map((id) => ({
      id,
      toObject() { return { _id: id, name: id, type: "loot" }; }
    }));
    const sourceApplication = {
      documentName: "Item",
      collection: { get: (id) => items.find((item) => item.id === id) },
      tabName: "items"
    };
    const sourceRoot = { contains: () => false };
    const sourceContexts = new Map([
      [sourceRoot, { application: sourceApplication, tabId: "items" }]
    ]);
    const sheetTarget = { nodeType: 1 };
    let createdItemCount = 0;
    const actor = {
      documentName: "Actor",
      canUserModify: () => true,
      async createEmbeddedDocuments(type, data) {
        assert.equal(type, "Item");
        createdItemCount = data.length;
        return data.map((item, index) => ({ id: String(index), ...item }));
      }
    };
    const sheetApplication = { actor };
    const sheetRoot = { contains: (element) => element === sheetTarget };
    const sheetContexts = new Map([
      [sheetRoot, { application: sheetApplication, actor }]
    ]);
    globalThis.game = {
      user: { id: "gm" },
      i18n: { format: (key) => key, localize: (key) => key }
    };
    globalThis.ui = { notifications: { info() {}, warn() {}, error() {} } };
    const event = {
      target: sheetTarget,
      preventDefault() {},
      stopPropagation() {},
      stopImmediatePropagation() {}
    };

    assert.equal(handleBatchDrop(
      event,
      sourceContexts,
      new BatchSelectionState(),
      { version: 1, tabId: "items", documentName: "Item", ids: ["item-a", "item-b", "item-c"] },
      sheetContexts
    ), true);
    await new Promise((resolve) => setImmediate(resolve));
    assert.equal(createdItemCount, 3);
  });
});
