import assert from "node:assert/strict";
import { describe, it } from "node:test";

import {
  ACTOR_DIRECTORY_FILTERED_CLASS,
  actorTypeFilteringAndSearch,
  applyActorDirectoryFilters,
  getActorDirectoryTypeEntries,
  matchesActorDirectoryFilter
} from "../scripts/features/tweaks/actor-type-filtering-and-search.js";

function createClassList(initial = []) {
  const classes = new Set(initial);
  return {
    add(value) { classes.add(value); },
    remove(value) { classes.delete(value); },
    contains(value) { return classes.has(value); },
    toggle(value, force) {
      const enabled = force ?? !classes.has(value);
      if (enabled) classes.add(value);
      else classes.delete(value);
      return enabled;
    }
  };
}

function createDirectoryNode({
  classNames = [],
  dataset = {},
  children = [],
  folderId = null
} = {}) {
  const attributes = new Map();
  const node = {
    nodeType: 1,
    dataset,
    children,
    classList: createClassList(classNames),
    ownerDocument: null,
    getAttribute(name) {
      if (name === "data-folder-id" && folderId) return folderId;
      return attributes.get(name) ?? null;
    },
    setAttribute(name, value) { attributes.set(name, String(value)); },
    removeAttribute(name) { attributes.delete(name); },
    matches(selector) {
      return selector === ".directory-item" && this.classList.contains("directory-item");
    },
    querySelectorAll(selector) {
      const descendants = [];
      const visit = (parent) => {
        for (const child of parent.children ?? []) {
          descendants.push(child);
          visit(child);
        }
      };
      visit(this);

      if (selector === ".directory-item") {
        return descendants.filter((element) => element.classList.contains("directory-item"));
      }
      if (selector === ".folder[data-folder-id], li.folder, .folder") {
        return descendants.filter((element) => element.classList.contains("folder"));
      }
      return [];
    },
    compareDocumentPosition() { return 0; }
  };
  return node;
}

describe("Actor Type Filtering and Search — type choices", () => {
  it("creates alphabetically sorted type choices with actor counts", () => {
    const entries = getActorDirectoryTypeEntries([
      { id: "1", type: "npc" },
      { id: "2", type: "character" },
      { id: "3", type: "npc" },
      { id: "4", type: "vehicle" },
      { id: "5", type: "" }
    ], {
      npc: "Non-Player Character",
      character: "Player Character",
      vehicle: "Vehicle"
    });

    assert.deepEqual(entries, [
      { type: "npc", label: "Non-Player Character", count: 2 },
      { type: "character", label: "Player Character", count: 1 },
      { type: "vehicle", label: "Vehicle", count: 1 }
    ]);
  });

  it("returns no type buttons when the directory has no visible Actors", () => {
    assert.deepEqual(getActorDirectoryTypeEntries([]), []);
  });
});

describe("Actor Type Filtering and Search — matching", () => {
  it("combines type selection and text search", () => {
    const actor = { id: "1", name: "Áurea da Floresta", type: "npc" };

    assert.equal(matchesActorDirectoryFilter(actor, { type: "npc", query: "aurea" }, {
      npc: "Non-Player Character"
    }), true);
    assert.equal(matchesActorDirectoryFilter(actor, { type: "character", query: "aurea" }), false);
    assert.equal(matchesActorDirectoryFilter(actor, { type: "npc", query: "vehicle" }, {
      npc: "Non-Player Character"
    }), false);
  });

  it("searches both Actor names and the localized type label without accent sensitivity", () => {
    const actor = { id: "1", name: "Guardião", type: "guardian" };
    const labels = { guardian: "Protetor Místico" };

    assert.equal(matchesActorDirectoryFilter(actor, { query: "guardiao" }, labels), true);
    assert.equal(matchesActorDirectoryFilter(actor, { query: "protetor mistico" }, labels), true);
    assert.equal(matchesActorDirectoryFilter(actor, { query: "NPC" }, labels), false);
  });

  it("shows all types when no type or search query is active", () => {
    assert.equal(matchesActorDirectoryFilter({ name: "Hero", type: "character" }), true);
  });
});

describe("Actor Type Filtering and Search — directory rows", () => {
  it("filters Actor rows, hides folders without matches, and restores them when cleared", () => {
    const characterRow = createDirectoryNode({
      classNames: ["directory-item"],
      dataset: { entryId: "character-1" }
    });
    const npcRow = createDirectoryNode({
      classNames: ["directory-item"],
      dataset: { entryId: "npc-1" }
    });
    const characterFolder = createDirectoryNode({
      classNames: ["folder"],
      folderId: "folder-characters",
      children: [characterRow]
    });
    const npcFolder = createDirectoryNode({
      classNames: ["folder"],
      folderId: "folder-npcs",
      children: [npcRow]
    });
    const root = createDirectoryNode({
      children: [characterFolder, npcFolder]
    });
    const actors = [
      { id: "character-1", name: "Mira", type: "character" },
      { id: "npc-1", name: "Goblin", type: "npc" }
    ];

    const filtered = applyActorDirectoryFilters(root, actors, { type: "npc", query: "" });
    assert.deepEqual(filtered, { visible: 1, total: 2 });
    assert.equal(characterRow.classList.contains(ACTOR_DIRECTORY_FILTERED_CLASS), true);
    assert.equal(npcRow.classList.contains(ACTOR_DIRECTORY_FILTERED_CLASS), false);
    assert.equal(characterFolder.classList.contains(ACTOR_DIRECTORY_FILTERED_CLASS), true);
    assert.equal(npcFolder.classList.contains(ACTOR_DIRECTORY_FILTERED_CLASS), false);

    const searched = applyActorDirectoryFilters(root, actors, { type: "npc", query: "mira" });
    assert.deepEqual(searched, { visible: 0, total: 2 });
    assert.equal(npcFolder.classList.contains(ACTOR_DIRECTORY_FILTERED_CLASS), true);

    applyActorDirectoryFilters(root, actors, { type: "*", query: "" });
    assert.equal(characterRow.classList.contains(ACTOR_DIRECTORY_FILTERED_CLASS), false);
    assert.equal(npcRow.classList.contains(ACTOR_DIRECTORY_FILTERED_CLASS), false);
    assert.equal(characterFolder.classList.contains(ACTOR_DIRECTORY_FILTERED_CLASS), false);
    assert.equal(npcFolder.classList.contains(ACTOR_DIRECTORY_FILTERED_CLASS), false);
  });

  it("defaults to showing all actors when the filter state is omitted", () => {
    const row = createDirectoryNode({
      classNames: ["directory-item"],
      dataset: { entryId: "actor-1" }
    });
    const root = createDirectoryNode({ children: [row] });

    const result = applyActorDirectoryFilters(root, [
      { id: "actor-1", name: "Test Actor", type: "character" }
    ]);

    assert.deepEqual(result, { visible: 1, total: 1 });
    assert.equal(row.classList.contains(ACTOR_DIRECTORY_FILTERED_CLASS), false);
  });
});

describe("Actor Type Filtering and Search — lifecycle", () => {
  it("registers render and Actor collection hooks and removes them on deactivation", () => {
    class ActorDirectory {}
    const registered = [];
    const removed = [];
    globalThis.foundry = {
      applications: { sidebar: { tabs: { ActorDirectory } } }
    };
    globalThis.Hooks = {
      on(name, callback) {
        const hookId = name + "-id";
        registered.push({ name, callback, hookId });
        return hookId;
      },
      off(name, hookId) { removed.push({ name, hookId }); }
    };

    const cleanup = actorTypeFilteringAndSearch.enable({ logger: { warn() {} } });

    assert.deepEqual(registered.map(({ name }) => name), [
      "renderApplicationV2",
      "createActor",
      "updateActor",
      "deleteActor"
    ]);

    cleanup();
    assert.deepEqual(removed, registered.map(({ name, hookId }) => ({ name, hookId })));
  });
});
