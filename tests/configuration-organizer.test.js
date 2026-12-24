import { test } from "node:test";
import assert from "node:assert/strict";

import {
  buildConfigurationOrganizerGroups,
  moveConfigurationModule,
  normalizeConfigurationOrganizerLayout,
  setConfigurationFolderCollapsed,
  setConfigurationFolderSortMode
} from "../scripts/features/tweaks/configuration-organizer-state.js";

const FIXED = ["core", "ordem-paranormal-2"];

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
