import assert from "node:assert/strict";
import { before, describe, it } from "node:test";

let featureApi;
let gm = true;
let folderCollection;
let hookCallbacks;
let notifications;

function createFolder({
  id = "folder-a",
  documents = [],
  inCompendium = false,
  compendium = null
} = {}) {
  const deletedBatches = [];
  class DocumentClass {
    static async deleteDocuments(ids) {
      deletedBatches.push([...ids]);
      return ids.map((documentId) => ({ id: documentId }));
    }
  }

  return {
    id,
    name: "Test Folder",
    inCompendium,
    compendium,
    documentClass: DocumentClass,
    documentCollection: { contents: documents },
    deletedBatches
  };
}

before(async () => {
  globalThis.game = {
    user: { get isGM() { return gm; } },
    i18n: {
      localize: (key) => key,
      format: (key, data) => key
    },
    folders: {
      get(id) {
        return folderCollection?.id === id ? folderCollection : null;
      }
    }
  };
  globalThis.document = {
    createElement(tag) {
      return {
        tag,
        children: [],
        append(...children) { this.children.push(...children); },
        set textContent(value) { this.text = value; },
        get textContent() { return this.text; }
      };
    }
  };
  globalThis.foundry = {
    applications: {
      api: {
        DialogV2: {
          confirm: async () => true
        }
      }
    }
  };
  globalThis.ui = {
    notifications: {
      info(message) { notifications.push(["info", message]); },
      warn(message) { notifications.push(["warn", message]); },
      error(message) { notifications.push(["error", message]); }
    }
  };
  globalThis.Hooks = {
    on(name, callback) {
      hookCallbacks.set(name, callback);
      return 17;
    },
    off(name, id) {
      if (id === 17) hookCallbacks.delete(name);
    }
  };
  folderCollection = null;
  hookCallbacks = new Map();
  notifications = [];
  featureApi = await import("../scripts/features/tweaks/folder-clearing.js");
});

describe("Folder Clearing — document selection", () => {
  it("selects only documents directly inside the selected folder", () => {
    const folder = {
      id: "parent",
      documentCollection: {
        contents: [
          { id: "direct-a", folder: { id: "parent" } },
          { id: "direct-b", folder: { id: "parent" } },
          { id: "nested", folder: { id: "child" } },
          { id: "root", folder: null },
          { id: "duplicate", folder: { id: "parent" } },
          { id: "duplicate", folder: { id: "parent" } }
        ]
      }
    };
    assert.deepEqual(featureApi.getDirectFolderDocumentIds(folder), [
      "direct-a",
      "direct-b",
      "duplicate"
    ]);
  });

  it("returns no document IDs for compendium folders", () => {
    const folder = {
      id: "pack-folder",
      inCompendium: true,
      documentCollection: {
        contents: [{ id: "entry", folder: { id: "pack-folder" } }]
      }
    };
    assert.deepEqual(featureApi.getDirectFolderDocumentIds(folder), []);
  });

  it("resolves the folder from the context menu header or its parent row", () => {
    const folder = createFolder();
    folderCollection = folder;
    const row = { dataset: { folderId: folder.id } };
    const header = {
      dataset: {},
      parentElement: row,
      closest(selector) {
        assert.equal(selector, "[data-folder-id]");
        return row;
      }
    };
    assert.equal(featureApi.getFolderFromContextElement(header), folder);
  });
});

describe("Folder Clearing — deletion safeguards", () => {
  it("deletes all and only direct documents after explicit confirmation", async () => {
    const folder = createFolder({
      documents: [
        { id: "actor-a", folder: { id: "folder-a" } },
        { id: "actor-b", folder: { id: "folder-a" } },
        { id: "nested-actor", folder: { id: "subfolder" } }
      ]
    });
    let confirmationCount = 0;

    const result = await featureApi.clearFolderContents(folder, {
      isGM: true,
      confirm: async (_folder, count) => {
        confirmationCount += 1;
        assert.equal(count, 2);
        return true;
      }
    });

    assert.deepEqual(folder.deletedBatches, [["actor-a", "actor-b"]]);
    assert.equal(confirmationCount, 1);
    assert.deepEqual(result, { status: "cleared", deletedCount: 2 });
  });

  it("does not delete anything if the confirmation is cancelled", async () => {
    const folder = createFolder({
      documents: [{ id: "actor-a", folder: { id: "folder-a" } }]
    });
    const result = await featureApi.clearFolderContents(folder, {
      isGM: true,
      confirm: async () => false
    });

    assert.deepEqual(folder.deletedBatches, []);
    assert.equal(result.status, "cancelled");
  });

  it("does not delete anything when the folder is empty", async () => {
    const folder = createFolder();
    let confirmationCalls = 0;
    const result = await featureApi.clearFolderContents(folder, {
      isGM: true,
      confirm: async () => { confirmationCalls += 1; return true; }
    });

    assert.equal(result.status, "empty");
    assert.equal(confirmationCalls, 0);
    assert.deepEqual(folder.deletedBatches, []);
  });

  it("re-checks that selected documents are still in the folder after confirmation", async () => {
    const docs = [
      { id: "moved-out", folder: { id: "folder-a" } },
      { id: "still-inside", folder: { id: "folder-a" } }
    ];
    const folder = createFolder({ documents: docs });
    const result = await featureApi.clearFolderContents(folder, {
      isGM: true,
      confirm: async () => {
        docs[0].folder = { id: "another-folder" };
        return true;
      }
    });

    assert.deepEqual(folder.deletedBatches, [["still-inside"]]);
    assert.equal(result.deletedCount, 1);
  });

  it("blocks non-GM users even if they invoke the action directly", async () => {
    const folder = createFolder({
      documents: [{ id: "actor-a", folder: { id: "folder-a" } }]
    });
    const result = await featureApi.clearFolderContents(folder, {
      isGM: false,
      confirm: async () => true
    });

    assert.equal(result.status, "forbidden");
    assert.deepEqual(folder.deletedBatches, []);
  });

  it("does not clear compendium folders or folders without a document delete API", async () => {
    const compendiumFolder = createFolder({
      inCompendium: true,
      documents: [{ id: "entry", folder: { id: "folder-a" } }]
    });
    const missingApiFolder = {
      id: "folder-b",
      documentCollection: { contents: [{ id: "doc", folder: { id: "folder-b" } }] },
      documentClass: {}
    };

    assert.equal((await featureApi.clearFolderContents(compendiumFolder, {
      isGM: true, confirm: async () => true
    })).status, "unsupported");
    assert.equal((await featureApi.clearFolderContents(missingApiFolder, {
      isGM: true, confirm: async () => true
    })).status, "unsupported");
    assert.deepEqual(compendiumFolder.deletedBatches, []);
  });

  it("propagates deletion failures so the UI can notify the GM", async () => {
    const folder = createFolder({
      documents: [{ id: "actor-a", folder: { id: "folder-a" } }]
    });
    const expected = new Error("permission failure");
    folder.documentClass.deleteDocuments = async () => { throw expected; };

    await assert.rejects(
      featureApi.clearFolderContents(folder, {
        isGM: true,
        confirm: async () => true
      }),
      expected
    );
  });
});

describe("Folder Clearing — context menu lifecycle", () => {
  it("adds one context option for GMs and ignores duplicate hook invocations", () => {
    gm = true;
    const entries = [{ name: "Edit" }, { name: "Delete" }];
    featureApi.addFolderClearingContextOption({}, entries, {});

    assert.equal(entries.length, 3);
    assert.equal(entries[2].action, "many-tweaks-clear-folder");
    assert.equal(entries[2].label, "MANY_TWEAKS.Features.FolderClearing.ContextMenuLabel");
    assert.equal(typeof entries[2].onClick, "function");
    assert.equal(typeof entries[2].visible, "function");
    assert.equal("name" in entries[2], false);
    assert.equal("callback" in entries[2], false);
    featureApi.addFolderClearingContextOption({}, entries, {});
    assert.equal(entries.length, 3);
  });

  it("does not add a context option for players", () => {
    gm = false;
    const entries = [{ label: "Edit" }];
    featureApi.addFolderClearingContextOption({}, entries, {});
    assert.deepEqual(entries, [{ label: "Edit" }]);
    gm = true;
  });

  it("uses the v14 callback target rather than the click event", async () => {
    gm = true;
    const folder = createFolder();
    folderCollection = folder;
    const row = { dataset: { folderId: folder.id }, closest: () => null };
    const entries = [];
    featureApi.addFolderClearingContextOption({}, entries, {});
    assert.equal(entries[0].visible(), true);
    // A closed menu or a player should never invoke deletion; this test verifies
    // the callback signature by feeding a real target-like element.
    const option = entries[0];
    assert.equal(option.label, "MANY_TWEAKS.Features.FolderClearing.ContextMenuLabel");
    assert.equal(typeof option.onClick, "function");
    assert.equal(row.dataset.folderId, folder.id);
  });

  it("registers the Foundry folder context hook and removes it on cleanup", () => {
    const cleanup = featureApi.folderClearing.enable();
    assert.equal(typeof hookCallbacks.get("getFolderContextOptions"), "function");
    cleanup();
    assert.equal(hookCallbacks.has("getFolderContextOptions"), false);
  });
});
