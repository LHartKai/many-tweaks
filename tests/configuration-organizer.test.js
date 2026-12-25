import { test } from "node:test";
import assert from "node:assert/strict";

import {
  buildConfigurationOrganizerGroups,
  getOrderedConfigurationFolders,
  getActiveConfigurationModules,
  moveConfigurationModule,
  moveConfigurationFolder,
  deleteConfigurationFolder,
  clearConfigurationFolder,
  renameConfigurationFolder,
  normalizeConfigurationOrganizerLayout,
  reorderConfigurationFolder,
  setConfigurationFolderCollapsed,
  setConfigurationFolderOrderMode,
  setConfigurationFolderSortMode,
  setUnorganizedConfigurationModuleSortMode,
  isConfigurationOrganizerBatchSelectionGesture,
  getConfigurationOrganizerBatchModuleIds
} from "../scripts/features/tweaks/configuration-organizer-state.js";

const FIXED = ["core", "ordem-paranormal-2"];

test("Configuration Organizer batch selection uses Ctrl + Shift + left-click independently", () => {
  assert.equal(isConfigurationOrganizerBatchSelectionGesture({
    button: 0, ctrlKey: true, shiftKey: true
  }), true);
  assert.equal(isConfigurationOrganizerBatchSelectionGesture({
    button: 0, ctrlKey: false, shiftKey: true
  }), false);
  assert.equal(isConfigurationOrganizerBatchSelectionGesture({
    button: 0, ctrlKey: true, shiftKey: false
  }), false);
  assert.equal(isConfigurationOrganizerBatchSelectionGesture({
    button: 2, ctrlKey: true, shiftKey: true
  }), false);
});

test("dragging a selected organizer module resolves the active selection in selection order", () => {
  const available = [
    { id: "alpha" },
    { id: "beta" },
    { id: "gamma" },
    { id: "delta" }
  ];
  assert.deepEqual(
    getConfigurationOrganizerBatchModuleIds("beta", new Set(["gamma", "beta", "alpha"]), available),
    ["gamma", "beta", "alpha"]
  );
  assert.deepEqual(
    getConfigurationOrganizerBatchModuleIds("delta", new Set(["gamma", "beta"]), available),
    ["delta"]
  );
  assert.deepEqual(
    getConfigurationOrganizerBatchModuleIds("core", new Set(["core", "alpha"]), available),
    []
  );
});

test("Core and the active game system cannot be placed in user folders", () => {
  const layout = normalizeConfigurationOrganizerLayout({
    folders: [{
      id: "interface",
      name: "Interface",
      modules: ["core", "ordem-paranormal-2", "monks-little-details"]
    }],
    unorganized: ["system", "token-mirror-button"]
  }, FIXED);

  assert.deepEqual(layout.folders[0].modules, ["monks-little-details"]);
  assert.deepEqual(layout.unorganized, ["token-mirror-button"]);
});

test("layout normalization removes duplicate and invalid module assignments", () => {
  const layout = normalizeConfigurationOrganizerLayout({
    folders: [
      { id: "one", name: "One", modules: ["module-a", "module-a", "module-b"] },
      { id: "two", name: "Two", modules: ["module-b", "module-c"] },
      { id: "two", name: "Duplicate folder", modules: ["module-d"] },
      { id: "empty-name", name: "   ", modules: ["module-e"] },
      null
    ],
    unorganized: ["module-c", "module-f", "", null]
  });

  assert.deepEqual(layout.folders.map((folder) => folder.id), ["one", "two"]);
  assert.deepEqual(layout.folders[0].modules, ["module-a", "module-b"]);
  assert.deepEqual(layout.folders[1].modules, ["module-c"]);
  assert.deepEqual(layout.unorganized, ["module-f"]);
});

test("module assignments remain saved while modules are temporarily inactive", () => {
  const layout = normalizeConfigurationOrganizerLayout({
    folders: [{
      id: "interface",
      name: "Interface",
      modules: ["monks-little-details", "token-mirror-button"]
    }],
    unorganized: ["dice-so-nice"]
  });

  const groups = buildConfigurationOrganizerGroups(
    [{ id: "monks-little-details", name: "Monk's Little Details" }],
    layout
  );

  assert.deepEqual(groups.folders[0].modules.map((module) => module.id), ["monks-little-details"]);
  assert.deepEqual(groups.unorganized, []);
  assert.deepEqual(layout.folders[0].modules, ["monks-little-details", "token-mirror-button"]);
  assert.deepEqual(layout.unorganized, ["dice-so-nice"]);
});

test("the same module ID resolves to the same folder across Game Settings and Controls Configuration", () => {
  const layout = normalizeConfigurationOrganizerLayout({
    version: 2,
    folders: [{
      id: "tweaks",
      name: "Tweaks",
      modules: ["dice-so-nice", "lib-wrapper"]
    }],
    unorganized: []
  });

  const visibleModulesByMenu = {
    gameSettings: [
      { id: "dice-so-nice", name: "Dice So Nice" },
      { id: "lib-wrapper", name: "libWrapper" }
    ],
    controlsConfiguration: [
      { id: "dice-so-nice", name: "Dice So Nice" }
    ]
  };

  for (const modules of Object.values(visibleModulesByMenu)) {
    const groups = buildConfigurationOrganizerGroups(modules, layout, FIXED, "en");
    const tweaks = groups.folders.find((folder) => folder.id === "tweaks");
    assert.ok(tweaks);
    assert.ok(tweaks.modules.some((module) => module.id === "dice-so-nice"));
    assert.ok(tweaks.modules.every((module) =>
      ["dice-so-nice", "lib-wrapper"].includes(module.id)
    ));
  }
});

test("a module assigned before activation appears in its shared folder in Controls Configuration after activation", () => {
  const layout = normalizeConfigurationOrganizerLayout({
    version: 2,
    folders: [{
      id: "tweaks",
      name: "Tweaks",
      modules: ["dice-so-nice", "inactive-helper"]
    }],
    unorganized: []
  });

  const controlsConfigurationBeforeActivation = buildConfigurationOrganizerGroups([
    { id: "dice-so-nice", name: "Dice So Nice" }
  ], layout, FIXED, "en");
  assert.deepEqual(
    controlsConfigurationBeforeActivation.folders[0].modules.map((module) => module.id),
    ["dice-so-nice"]
  );

  const controlsConfigurationAfterActivation = buildConfigurationOrganizerGroups([
    { id: "inactive-helper", name: "Inactive Helper" }
  ], layout, FIXED, "en");
  assert.deepEqual(
    controlsConfigurationAfterActivation.folders[0].modules.map((module) => module.id),
    ["inactive-helper"]
  );
});

test("modules can be moved from a selected folder pane to another sidebar folder", () => {
  const initial = {
    folders: [
      { id: "one", name: "One", sortMode: "alphabetical", modules: ["module-a"] },
      { id: "two", name: "Two", sortMode: "manual", modules: ["module-b"] }
    ],
    unorganized: []
  };

  const moved = moveConfigurationModule(initial, "module-a", "two");
  assert.deepEqual(moved.folders[0].modules, []);
  assert.deepEqual(moved.folders[1].modules, ["module-b", "module-a"]);

  const reordered = moveConfigurationModule(moved, "module-a", "two", "module-b");
  assert.deepEqual(reordered.folders[1].modules, ["module-a", "module-b"]);
});

test("modules can be moved into folders and back to the unorganized list", () => {
  const initial = {
    folders: [{ id: "interface", name: "Interface", modules: ["module-a"] }],
    unorganized: ["module-b"]
  };

  const grouped = moveConfigurationModule(initial, "module-b", "interface");
  assert.deepEqual(grouped.folders[0].modules, ["module-a", "module-b"]);
  assert.deepEqual(grouped.unorganized, []);

  const ungrouped = moveConfigurationModule(grouped, "module-a", null);
  assert.deepEqual(ungrouped.folders[0].modules, ["module-b"]);
  assert.deepEqual(ungrouped.unorganized, ["module-a"]);
});

test("modules can be reordered before another module in the same folder", () => {
  const initial = {
    folders: [{
      id: "interface",
      name: "Interface",
      sortMode: "manual",
      modules: ["module-a", "module-b", "module-c"]
    }],
    unorganized: []
  };

  const reordered = moveConfigurationModule(initial, "module-c", "interface", "module-a");
  assert.deepEqual(reordered.folders[0].modules, ["module-c", "module-a", "module-b"]);
});

test("move helper refuses to move Core and the active system", () => {
  const initial = {
    folders: [{ id: "interface", name: "Interface", modules: ["module-a"] }],
    unorganized: []
  };

  const afterCore = moveConfigurationModule(initial, "core", "interface", null, FIXED);
  const afterSystem = moveConfigurationModule(afterCore, "ordem-paranormal-2", "interface", null, FIXED);

  assert.deepEqual(afterSystem, normalizeConfigurationOrganizerLayout(initial, FIXED));
});

test("an invalid destination folder does not lose an existing module assignment", () => {
  const initial = {
    folders: [{ id: "interface", name: "Interface", modules: ["module-a"] }],
    unorganized: []
  };

  const unchanged = moveConfigurationModule(initial, "module-a", "missing-folder");
  assert.deepEqual(unchanged, normalizeConfigurationOrganizerLayout(initial));
});

test("dropping a module onto itself does not change its position", () => {
  const initial = {
    folders: [{ id: "interface", name: "Interface", modules: ["module-a", "module-b"] }],
    unorganized: []
  };

  const unchanged = moveConfigurationModule(initial, "module-a", "interface", "module-a");
  assert.deepEqual(unchanged, normalizeConfigurationOrganizerLayout(initial));
});

test("folder collapsed state can be toggled independently of its active modules", () => {
  const initial = {
    folders: [{
      id: "interface",
      name: "Interface",
      modules: ["module-a", "module-b"],
      collapsed: false
    }],
    unorganized: []
  };

  const collapsed = setConfigurationFolderCollapsed(initial, "interface", true);
  assert.equal(collapsed.folders[0].collapsed, true);
  assert.deepEqual(collapsed.folders[0].modules, ["module-a", "module-b"]);

  const expanded = setConfigurationFolderCollapsed(collapsed, "interface", false);
  assert.equal(expanded.folders[0].collapsed, false);
  assert.deepEqual(expanded.folders[0].modules, ["module-a", "module-b"]);
});

test("setting collapse state for an unknown folder does not alter the layout", () => {
  const initial = {
    folders: [{ id: "interface", name: "Interface", modules: ["module-a"] }],
    unorganized: []
  };

  const unchanged = setConfigurationFolderCollapsed(initial, "missing-folder", true);
  assert.deepEqual(unchanged, normalizeConfigurationOrganizerLayout(initial));
});

test("alphabetical folders sort module categories by localized display name", () => {
  const layout = {
    folders: [{
      id: "interface",
      name: "Interface",
      sortMode: "alphabetical",
      modules: ["module-z", "module-10", "module-a", "module-2"]
    }],
    unorganized: []
  };
  const modules = [
    { id: "module-z", name: "Zulu" },
    { id: "module-10", name: "Module 10" },
    { id: "module-a", name: "Alpha" },
    { id: "module-2", name: "Module 2" }
  ];

  const groups = buildConfigurationOrganizerGroups(modules, layout, [], "en");
  assert.deepEqual(
    groups.folders[0].modules.map((module) => module.id),
    ["module-a", "module-2", "module-10", "module-z"]
  );
  assert.equal(groups.folders[0].sortMode, "alphabetical");
});

test("manual folders preserve the user's saved module order", () => {
  const layout = {
    folders: [{
      id: "interface",
      name: "Interface",
      sortMode: "manual",
      modules: ["module-z", "module-a", "module-2"]
    }],
    unorganized: []
  };
  const modules = [
    { id: "module-z", name: "Zulu" },
    { id: "module-a", name: "Alpha" },
    { id: "module-2", name: "Module 2" }
  ];

  const groups = buildConfigurationOrganizerGroups(modules, layout, [], "en");
  assert.deepEqual(
    groups.folders[0].modules.map((module) => module.id),
    ["module-z", "module-a", "module-2"]
  );
});

test("alphabetical folder mode ignores manual insertion positions when moving modules", () => {
  const initial = {
    folders: [{
      id: "interface",
      name: "Interface",
      sortMode: "alphabetical",
      modules: ["module-z", "module-a"]
    }],
    unorganized: ["module-m"]
  };

  const moved = moveConfigurationModule(initial, "module-m", "interface", "module-a");
  const groups = buildConfigurationOrganizerGroups([
    { id: "module-z", name: "Zulu" },
    { id: "module-a", name: "Alpha" },
    { id: "module-m", name: "Mike" }
  ], moved, [], "en");

  assert.deepEqual(
    groups.folders[0].modules.map((module) => module.id),
    ["module-a", "module-m", "module-z"]
  );
});

test("folder sorting mode can switch between manual and alphabetical", () => {
  const initial = {
    folders: [{
      id: "interface",
      name: "Interface",
      modules: ["module-b", "module-a"]
    }],
    unorganized: []
  };

  const alphabetical = setConfigurationFolderSortMode(initial, "interface", "alphabetical");
  assert.equal(alphabetical.folders[0].sortMode, "alphabetical");
  assert.deepEqual(alphabetical.folders[0].modules, ["module-b", "module-a"]);

  const manual = setConfigurationFolderSortMode(alphabetical, "interface", "manual");
  assert.equal(manual.folders[0].sortMode, "manual");
  assert.deepEqual(manual.folders[0].modules, ["module-b", "module-a"]);
});


test("new folders use alphabetical module sorting by default", () => {
  const layout = normalizeConfigurationOrganizerLayout({
    version: 2,
    folders: [{ id: "interface", name: "Interface", modules: ["module-z", "module-a"] }],
    unorganized: []
  });
  const groups = buildConfigurationOrganizerGroups([
    { id: "module-z", name: "Zulu" },
    { id: "module-a", name: "Alpha" }
  ], layout, [], "en");

  assert.equal(layout.folders[0].sortMode, "alphabetical");
  assert.deepEqual(groups.folders[0].modules.map((module) => module.id), ["module-a", "module-z"]);
});

test("legacy version-one manual defaults migrate to alphabetical sorting", () => {
  const layout = normalizeConfigurationOrganizerLayout({
    version: 1,
    folders: [
      { id: "interface", name: "Interface", sortMode: "manual", modules: ["z", "a"] }
    ],
    unorganized: []
  });

  assert.equal(layout.version, 2);
  assert.equal(layout.folders[0].sortMode, "alphabetical");
});

test("the unorganized source list includes only modules active in the current world", () => {
  const modules = getActiveConfigurationModules([
    { id: "active-a", active: true, title: "Active A" },
    { id: "inactive", active: false, title: "Inactive Module" },
    { id: "missing-state", title: "Unknown State" },
    { id: "active-b", active: true, name: "Active B" },
    { id: "", active: true, title: "Invalid" }
  ]);

  assert.deepEqual(modules, [
    { id: "active-a", name: "Active A" },
    { id: "active-b", name: "Active B" }
  ]);
});

test("folder list defaults to alphabetical order and assigns sequential positions", () => {
  const layout = normalizeConfigurationOrganizerLayout({
    version: 2,
    folders: [
      { id: "z", name: "Zulu", modules: [] },
      { id: "a", name: "Alpha", modules: [] },
      { id: "m", name: "Module 2", modules: [] },
      { id: "n", name: "Module 10", modules: [] }
    ],
    unorganized: []
  });

  const folders = getOrderedConfigurationFolders(layout, "en");
  assert.deepEqual(folders.map((folder) => folder.id), ["a", "m", "n", "z"]);
  assert.deepEqual(folders.map((folder) => folder.position), [1, 2, 3, 4]);
});

test("switching to alphabetical and back restores saved manual folder positions", () => {
  const initial = {
    version: 2,
    folderOrderMode: "manual",
    folders: [
      { id: "third", name: "Charlie", modules: [] },
      { id: "first", name: "Alpha", modules: [] },
      { id: "second", name: "Bravo", modules: [] }
    ],
    unorganized: []
  };
  const alphabetical = setConfigurationFolderOrderMode(initial, "alphabetical");
  assert.deepEqual(getOrderedConfigurationFolders(alphabetical, "en").map((folder) => folder.id),
    ["first", "second", "third"]);
  const manual = setConfigurationFolderOrderMode(alphabetical, "manual");
  assert.deepEqual(manual.folders.map((folder) => folder.id), ["third", "first", "second"]);
  assert.deepEqual(getOrderedConfigurationFolders(manual, "en").map((folder) => folder.id),
    ["third", "first", "second"]);
});

test("switching to manual keeps the last saved manual position sequence", () => {
  const initial = {
    version: 2,
    folderOrderMode: "alphabetical",
    folders: [
      { id: "z", name: "Zulu", modules: [] },
      { id: "a", name: "Alpha", modules: [] },
      { id: "m", name: "Middle", modules: [] }
    ],
    unorganized: []
  };

  const manual = setConfigurationFolderOrderMode(initial, "manual");
  assert.equal(manual.folderOrderMode, "manual");
  assert.deepEqual(manual.folders.map((folder) => folder.id), ["z", "a", "m"]);
});

test("switching folder list back to alphabetical sorts by folder name", () => {
  const initial = {
    version: 2,
    folderOrderMode: "manual",
    folders: [
      { id: "z", name: "Zulu", modules: [] },
      { id: "a", name: "Alpha", modules: [] }
    ],
    unorganized: []
  };

  const alphabetical = setConfigurationFolderOrderMode(initial, "alphabetical");
  assert.equal(alphabetical.folderOrderMode, "alphabetical");
  assert.deepEqual(getOrderedConfigurationFolders(alphabetical, "en").map((folder) => folder.id), ["a", "z"]);
});

test("numbering a folder moves it to the requested position and shifts the other folders", () => {
  const initial = {
    version: 2,
    folderOrderMode: "alphabetical",
    folders: [
      { id: "a", name: "Alpha", modules: [] },
      { id: "b", name: "Bravo", modules: [] },
      { id: "c", name: "Charlie", modules: [] },
      { id: "d", name: "Delta", modules: [] }
    ],
    unorganized: []
  };

  const moved = reorderConfigurationFolder(initial, "d", 3, "en");
  assert.equal(moved.folderOrderMode, "manual");
  assert.deepEqual(moved.folders.map((folder) => folder.id), ["a", "b", "d", "c"]);
  assert.deepEqual(getOrderedConfigurationFolders(moved, "en").map((folder) => folder.position), [1, 2, 3, 4]);
});

test("the most recently numbered folder claims an occupied position", () => {
  const initial = {
    version: 2,
    folderOrderMode: "manual",
    folders: [
      { id: "a", name: "Alpha", modules: [] },
      { id: "b", name: "Bravo", modules: [] },
      { id: "c", name: "Charlie", modules: [] },
      { id: "d", name: "Delta", modules: [] }
    ],
    unorganized: []
  };

  const firstAssignment = reorderConfigurationFolder(initial, "d", 3, "en");
  const secondAssignment = reorderConfigurationFolder(firstAssignment, "b", 3, "en");

  assert.deepEqual(firstAssignment.folders.map((folder) => folder.id), ["a", "b", "d", "c"]);
  assert.deepEqual(secondAssignment.folders.map((folder) => folder.id), ["a", "d", "b", "c"]);
  assert.deepEqual(
    getOrderedConfigurationFolders(secondAssignment, "en").map(({ id, position }) => ({ id, position })),
    [
      { id: "a", position: 1 },
      { id: "d", position: 2 },
      { id: "b", position: 3 },
      { id: "c", position: 4 }
    ]
  );
});

test("folders can be reordered by drag placement and switch to manual order", () => {
  const initial = {
    version: 2,
    folderOrderMode: "alphabetical",
    folders: [
      { id: "a", name: "Alpha", modules: ["module-a"] },
      { id: "b", name: "Bravo", modules: ["module-b"] },
      { id: "c", name: "Charlie", modules: ["module-c"] }
    ],
    unorganized: []
  };

  const before = moveConfigurationFolder(initial, "c", "a", "before", "en");
  assert.deepEqual(before.folders.map((folder) => folder.id), ["c", "a", "b"]);
  assert.equal(before.folderOrderMode, "manual");

  const after = moveConfigurationFolder(before, "c", "a", "after", "en");
  assert.deepEqual(after.folders.map((folder) => folder.id), ["a", "c", "b"]);

  const end = moveConfigurationFolder(after, "a", null, "end", "en");
  assert.deepEqual(end.folders.map((folder) => folder.id), ["c", "b", "a"]);
  assert.deepEqual(
    getOrderedConfigurationFolders(end, "en").map((folder) => folder.position),
    [1, 2, 3]
  );
});

test("deleting a folder moves its modules to Unorganized", () => {
  const initial = {
    folders: [
      { id: "one", name: "One", modules: ["module-a", "module-b"] },
      { id: "two", name: "Two", modules: ["module-c"] }
    ],
    unorganized: ["module-d"]
  };

  const deleted = deleteConfigurationFolder(initial, "one");
  assert.deepEqual(deleted.folders.map((folder) => folder.id), ["two"]);
  assert.deepEqual(deleted.unorganized, ["module-d", "module-a", "module-b"]);
});

test("clearing a folder moves its modules to Unorganized but keeps the folder", () => {
  const initial = {
    folders: [{ id: "one", name: "One", modules: ["module-a", "module-b"] }],
    unorganized: ["module-c"]
  };

  const cleared = clearConfigurationFolder(initial, "one");
  assert.deepEqual(cleared.folders.map((folder) => folder.id), ["one"]);
  assert.deepEqual(cleared.folders[0].modules, []);
  assert.deepEqual(cleared.unorganized, ["module-c", "module-a", "module-b"]);
});

test("renaming a folder preserves its ID and module assignments", () => {
  const initial = {
    folders: [{ id: "one", name: "One", modules: ["module-a"] }],
    unorganized: []
  };

  const renamed = renameConfigurationFolder(initial, "one", "  Renamed Folder  ");
  assert.equal(renamed.folders[0].id, "one");
  assert.equal(renamed.folders[0].name, "Renamed Folder");
  assert.deepEqual(renamed.folders[0].modules, ["module-a"]);
});

test("folder numbering clamps values to the first and last available positions", () => {
  const initial = {
    version: 2,
    folders: [
      { id: "a", name: "Alpha", modules: [] },
      { id: "b", name: "Bravo", modules: [] },
      { id: "c", name: "Charlie", modules: [] }
    ],
    unorganized: []
  };

  const first = reorderConfigurationFolder(initial, "c", -10);
  assert.deepEqual(first.folders.map((folder) => folder.id), ["c", "a", "b"]);

  const last = reorderConfigurationFolder(first, "c", 999);
  assert.deepEqual(last.folders.map((folder) => folder.id), ["a", "b", "c"]);
});


test("Configuration Organizer adds a direct frame button to both native settings windows", async () => {
  const previousFoundry = globalThis.foundry;
  const previousHooks = globalThis.Hooks;
  const previousGame = globalThis.game;

  class ApplicationV2 {}
  class SettingsConfig extends ApplicationV2 {
    _getFrameButtons() { return [{ action: "close", icon: "fa-solid fa-xmark", label: "Close" }]; }
    _onClickAction() { return "native-action"; }
  }
  class ControlsConfig extends ApplicationV2 {
    _getFrameButtons() { return []; }
    _onClickAction() { return "native-action"; }
  }

  const hookCallbacks = new Map();
  let nextHookId = 0;
  globalThis.foundry = {
    applications: {
      api: {
        ApplicationV2,
        HandlebarsApplicationMixin: (Base) => class extends Base {}
      },
      settings: { SettingsConfig },
      sidebar: { apps: { ControlsConfig } }
    }
  };
  globalThis.Hooks = {
    on(name, callback) {
      const id = ++nextHookId;
      hookCallbacks.set(name, { id, callback });
      return id;
    },
    off(name, idOrCallback) {
      const registration = hookCallbacks.get(name);
      if (registration?.id === idOrCallback || registration?.callback === idOrCallback) {
        hookCallbacks.delete(name);
      }
    }
  };
  globalThis.game = {
    i18n: { localize: (key) => key },
    settings: { get: () => ({}) },
    system: { id: "test-system" },
    modules: { contents: [] }
  };

  let cleanup;
  let settingsOriginal;
  let settingsActionOriginal;
  let controlsOriginal;
  let settingsApplication;
  let controlsApplication;
  try {
    const { configurationOrganizer } = await import("../scripts/features/tweaks/configuration-organizer.js");
    settingsOriginal = SettingsConfig.prototype._getFrameButtons;
    settingsActionOriginal = SettingsConfig.prototype._onClickAction;
    controlsOriginal = ControlsConfig.prototype._getFrameButtons;

    cleanup = configurationOrganizer.enable({ logger: { warn() {}, error() {} } });
    const renderHook = hookCallbacks.get("renderApplicationV2")?.callback;
    assert.equal(typeof renderHook, "function");

    settingsApplication = new SettingsConfig();
    settingsApplication.options = { actions: {} };
    settingsApplication.element = { querySelectorAll: () => [] };
    renderHook(settingsApplication, null);
    const settingsButtons = settingsApplication._getFrameButtons({});
    assert.equal(settingsButtons[0].action, "many-tweaks-configuration-organizer");
    assert.equal(settingsButtons.some((button) => button.action === "close"), true);
    assert.equal(settingsApplication.options.actions["many-tweaks-configuration-organizer"] instanceof Function, true);

    controlsApplication = new ControlsConfig();
    controlsApplication.options = { actions: {} };
    controlsApplication.element = { querySelectorAll: () => [] };
    renderHook(controlsApplication, null);
    const controlsButtons = controlsApplication._getFrameButtons({});
    assert.equal(controlsButtons[0].action, "many-tweaks-configuration-organizer");

    const unrelatedApplication = new ApplicationV2();
    const unrelatedButtons = [{ action: "close" }];
    unrelatedApplication._getFrameButtons = () => unrelatedButtons;
    assert.deepEqual(unrelatedApplication._getFrameButtons({}), unrelatedButtons);

    assert.notEqual(SettingsConfig.prototype._getFrameButtons, settingsOriginal);
    assert.notEqual(SettingsConfig.prototype._onClickAction, settingsActionOriginal);
  } finally {
    cleanup?.();
    globalThis.foundry = previousFoundry;
    globalThis.Hooks = previousHooks;
    globalThis.game = previousGame;
  }

  assert.equal(hookCallbacks.has("renderApplicationV2"), false);
  assert.equal(SettingsConfig.prototype._getFrameButtons, settingsOriginal);
  assert.equal(SettingsConfig.prototype._onClickAction, settingsActionOriginal);
  assert.equal(ControlsConfig.prototype._getFrameButtons, controlsOriginal);
  assert.equal("many-tweaks-configuration-organizer" in settingsApplication.options.actions, false);
  assert.equal("many-tweaks-configuration-organizer" in controlsApplication.options.actions, false);
});


test("unorganized modules default to alphabetical order", () => {
  const layout = normalizeConfigurationOrganizerLayout({
    unorganized: ["module-z", "module-a", "module-m"]
  });
  const groups = buildConfigurationOrganizerGroups([
    { id: "module-z", name: "Zulu" },
    { id: "module-a", name: "Alpha" },
    { id: "module-m", name: "Mike" }
  ], layout, [], "en");

  assert.equal(groups.unorganizedSortMode, "alphabetical");
  assert.deepEqual(groups.unorganized.map((module) => module.id), [
    "module-a", "module-m", "module-z"
  ]);
});

test("unorganized modules preserve manual order and allow insertion before another module", () => {
  const initial = normalizeConfigurationOrganizerLayout({
    unorganizedSortMode: "manual",
    unorganized: ["module-z", "module-a"]
  });
  const modules = [
    { id: "module-z", name: "Zulu" },
    { id: "module-a", name: "Alpha" },
    { id: "module-m", name: "Mike" }
  ];
  const moved = moveConfigurationModule(initial, "module-m", null, "module-a");
  const groups = buildConfigurationOrganizerGroups(modules, moved, [], "en");

  assert.equal(groups.unorganizedSortMode, "manual");
  assert.deepEqual(groups.unorganized.map((module) => module.id), [
    "module-z", "module-m", "module-a"
  ]);
});

test("unorganized sort mode can switch between alphabetical and manual", () => {
  const initial = normalizeConfigurationOrganizerLayout({
    unorganizedSortMode: "manual",
    unorganized: ["module-z", "module-a"]
  });
  const alphabetical = setUnorganizedConfigurationModuleSortMode(initial, "alphabetical");
  assert.equal(alphabetical.unorganizedSortMode, "alphabetical");
  const manual = setUnorganizedConfigurationModuleSortMode(alphabetical, "manual");
  assert.equal(manual.unorganizedSortMode, "manual");
  assert.deepEqual(manual.unorganized, ["module-z", "module-a"]);
});
