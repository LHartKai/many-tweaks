import assert from "node:assert/strict";
import { before, describe, it } from "node:test";

let featureApi;
let hookCallbacks;
let registeredSetting;

function createClassList(initial = []) {
  const values = new Set(initial);
  return {
    add(value) { values.add(value); },
    remove(value) { values.delete(value); },
    contains(value) { return values.has(value); }
  };
}
function createStyle(initial = {}) {
  const properties = new Map(Object.entries(initial).map(([key, value]) => [key, { value, priority: "" }]));
  return {
    setProperty(key, value, priority = "") { properties.set(key, { value: String(value), priority }); },
    getPropertyValue(key) { return properties.get(key)?.value ?? ""; },
    getPropertyPriority(key) { return properties.get(key)?.priority ?? ""; },
    removeProperty(key) { properties.delete(key); }
  };
}
function createDocument({ variable = "", bodyClass = false } = {}) {
  return {
    documentElement: { style: createStyle(variable ? { "--many-tweaks-folder-padding": variable } : {}) },
    body: { classList: createClassList(bodyClass ? ["many-tweaks-better-folder-structure"] : []) }
  };
}

before(async () => {
  hookCallbacks = new Map();
  registeredSetting = null;
  globalThis.game = {
    settings: {
      register(moduleId, key, data) { registeredSetting = { moduleId, key, data }; },
      get(moduleId, key) {
        assert.equal(moduleId, "many-tweaks");
        assert.equal(key, "folder-structure-padding");
        return 4;
      }
    }
  };
  globalThis.Hooks = {
    on(name, callback) { hookCallbacks.set(name, callback); return 23; },
    off(name, id) { if (id === 23) hookCallbacks.delete(name); }
  };
  globalThis.document = createDocument();
  featureApi = await import("../scripts/features/core-css/better-folder-structure.js");
});

describe("Better Folder Structure — setting", () => {
  it("registers a shared 1–3 px divider thickness setting with a 2 px default", () => {
    featureApi.registerBetterFolderStructureSettings();
    assert.equal(registeredSetting.moduleId, "many-tweaks");
    assert.equal(registeredSetting.key, "folder-structure-padding");
    assert.equal(registeredSetting.data.scope, "world");
    assert.equal(registeredSetting.data.default, 2);
    assert.deepEqual(registeredSetting.data.range, { min: 1, max: 3, step: 1 });
    assert.equal(registeredSetting.data.type, Number);
  });

  it("clamps invalid padding to supported bounds", () => {
    const doc = createDocument();
    globalThis.document = doc;
    const cleanup = featureApi.betterFolderStructure.enable();
    registeredSetting.data.onChange(50);
    assert.equal(doc.documentElement.style.getPropertyValue("--many-tweaks-folder-padding"), "3px");
    registeredSetting.data.onChange(-5);
    assert.equal(doc.documentElement.style.getPropertyValue("--many-tweaks-folder-padding"), "1px");
    cleanup();
  });
});

describe("Better Folder Structure — folder color accents", () => {
  it("uses each Folder's own color for its nested divider and restores the original style", () => {
    const style = createStyle({ "--many-tweaks-folder-accent": "purple" });
    const subdirectory = { style };
    const row = { dataset: { folderId: "folder-a" }, querySelector() { return subdirectory; } };
    const root = { querySelectorAll: () => [row] };
    const snapshots = new Map();
    assert.equal(featureApi.applyFolderAccentsToRoot(root, {
      get: (id) => id === "folder-a" ? { id, color: "#d20b0b" } : null
    }, snapshots), 1);
    assert.equal(style.getPropertyValue("--many-tweaks-folder-accent"), "#d20b0b");
    assert.equal(featureApi.restoreFolderAccents(snapshots), 1);
    assert.equal(style.getPropertyValue("--many-tweaks-folder-accent"), "purple");
    assert.equal(snapshots.size, 0);
  });
});

describe("Better Folder Structure — document styling lifecycle", () => {
  it("applies styling to main and detached ApplicationV2 documents and restores prior values", () => {
    const mainDocument = createDocument({ variable: "2px" });
    const detachedDocument = createDocument();
    globalThis.document = mainDocument;
    const cleanup = featureApi.betterFolderStructure.enable();
    assert.equal(mainDocument.body.classList.contains("many-tweaks-better-folder-structure"), true);
    assert.equal(mainDocument.documentElement.style.getPropertyValue("--many-tweaks-folder-padding"), "4px");
    const detachedApplication = {};
    hookCallbacks.get("renderApplicationV2")(detachedApplication, { ownerDocument: detachedDocument });
    assert.equal(detachedDocument.body.classList.contains("many-tweaks-better-folder-structure"), true);
    assert.equal(detachedDocument.documentElement.style.getPropertyValue("--many-tweaks-folder-padding"), "4px");
    hookCallbacks.get("closeApplicationV2")(detachedApplication);
    assert.equal(detachedDocument.body.classList.contains("many-tweaks-better-folder-structure"), false);
    assert.equal(detachedDocument.documentElement.style.getPropertyValue("--many-tweaks-folder-padding"), "");
    cleanup();
    assert.equal(mainDocument.body.classList.contains("many-tweaks-better-folder-structure"), false);
    assert.equal(mainDocument.documentElement.style.getPropertyValue("--many-tweaks-folder-padding"), "2px");
    assert.equal(detachedDocument.body.classList.contains("many-tweaks-better-folder-structure"), false);
    assert.equal(detachedDocument.documentElement.style.getPropertyValue("--many-tweaks-folder-padding"), "");
    assert.equal(hookCallbacks.has("renderApplicationV2"), false);
    assert.equal(hookCallbacks.has("closeApplicationV2"), false);
  });

  it("styles an already-open detached application and restores it when the window closes", () => {
    const previousFoundry = globalThis.foundry;
    const mainDocument = createDocument();
    const detachedDocument = createDocument();
    const application = { element: { nodeType: 1, ownerDocument: detachedDocument } };
    globalThis.document = mainDocument;
    globalThis.foundry = {
      applications: { api: { ApplicationV2: { *instances() { yield application; } } } }
    };
    const cleanup = featureApi.betterFolderStructure.enable();

    assert.equal(detachedDocument.body.classList.contains("many-tweaks-better-folder-structure"), true);
    hookCallbacks.get("closeApplicationV2")(application);
    assert.equal(detachedDocument.body.classList.contains("many-tweaks-better-folder-structure"), false);
    assert.equal(detachedDocument.documentElement.style.getPropertyValue("--many-tweaks-folder-padding"), "");
    cleanup();
    globalThis.foundry = previousFoundry;
  });

  it("preserves an existing body class", () => {
    const doc = createDocument({ bodyClass: true });
    globalThis.document = doc;
    const cleanup = featureApi.betterFolderStructure.enable();
    cleanup();
    assert.equal(doc.body.classList.contains("many-tweaks-better-folder-structure"), true);
  });
});
