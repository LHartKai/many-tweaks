import assert from "node:assert/strict";
import { describe, it } from "node:test";

import {
  ACTOR_DIRECTORY_FILTERED_CLASS,
  actorTypeFilteringAndSearch,
  applyActorDirectoryTypeFilter,
  getActorDirectoryTypeEntries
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
  it("creates alphabetically sorted icon buttons with actor counts", () => {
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
    }, {
      npc: "fa-solid fa-dragon",
      character: "fa-solid fa-user",
      vehicle: "fa-solid fa-car"
    });

    assert.deepEqual(entries, [
      { type: "npc", label: "Non-Player Character", icon: "fa-solid fa-dragon", count: 2 },
      { type: "character", label: "Player Character", icon: "fa-solid fa-user", count: 1 },
      { type: "vehicle", label: "Vehicle", icon: "fa-solid fa-car", count: 1 }
    ]);
  });

  it("uses a fallback icon when a system does not define one for a type", () => {
    const [entry] = getActorDirectoryTypeEntries(
      [{ id: "1", type: "custom" }],
      { custom: "Custom Actor" },
      {}
    );
    assert.equal(entry.icon, "fa-solid fa-user-tag");
  });

  it("returns no type buttons when there are no Actors", () => {
    assert.deepEqual(getActorDirectoryTypeEntries([]), []);
  });
});

describe("Actor Type Filtering and Search — directory rows", () => {
  function makeDirectory() {
    const characterRow = createDirectoryNode({
      classNames: ["directory-item"],
      dataset: { documentId: "character-1" }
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
    return { root, actors, characterRow, npcRow, characterFolder, npcFolder };
  }

  it("filters Actors by type, hides folders without matches, and restores all rows", () => {
    const { root, actors, characterRow, npcRow, characterFolder, npcFolder } = makeDirectory();

    const filtered = applyActorDirectoryTypeFilter(root, actors, "npc");
    assert.deepEqual(filtered, { visible: 1, total: 2 });
    assert.equal(characterRow.classList.contains(ACTOR_DIRECTORY_FILTERED_CLASS), true);
    assert.equal(npcRow.classList.contains(ACTOR_DIRECTORY_FILTERED_CLASS), false);
    assert.equal(characterFolder.classList.contains(ACTOR_DIRECTORY_FILTERED_CLASS), true);
    assert.equal(npcFolder.classList.contains(ACTOR_DIRECTORY_FILTERED_CLASS), false);

    applyActorDirectoryTypeFilter(root, actors, "*");
    assert.equal(characterRow.classList.contains(ACTOR_DIRECTORY_FILTERED_CLASS), false);
    assert.equal(npcRow.classList.contains(ACTOR_DIRECTORY_FILTERED_CLASS), false);
    assert.equal(characterFolder.classList.contains(ACTOR_DIRECTORY_FILTERED_CLASS), false);
    assert.equal(npcFolder.classList.contains(ACTOR_DIRECTORY_FILTERED_CLASS), false);
  });

  it("supports row type metadata when a directory row does not expose its document ID", () => {
    const row = createDirectoryNode({
      classNames: ["directory-item"],
      dataset: { type: "npc" }
    });
    const root = createDirectoryNode({ children: [row] });

    const result = applyActorDirectoryTypeFilter(root, [], "npc");
    assert.deepEqual(result, { visible: 1, total: 1 });
    assert.equal(row.classList.contains(ACTOR_DIRECTORY_FILTERED_CLASS), false);

    applyActorDirectoryTypeFilter(root, [], "character");
    assert.equal(row.classList.contains(ACTOR_DIRECTORY_FILTERED_CLASS), true);
  });

  it("does not add or replace a search input; it only applies a type class to directory rows", () => {
    const { root, actors, characterRow, npcRow } = makeDirectory();
    const result = applyActorDirectoryTypeFilter(root, actors, "character");

    assert.deepEqual(result, { visible: 1, total: 2 });
    assert.equal(characterRow.classList.contains(ACTOR_DIRECTORY_FILTERED_CLASS), false);
    assert.equal(npcRow.classList.contains(ACTOR_DIRECTORY_FILTERED_CLASS), true);
  });

  it("shows all Actors when the type filter is omitted", () => {
    const row = createDirectoryNode({
      classNames: ["directory-item"],
      dataset: { documentId: "actor-1" }
    });
    const root = createDirectoryNode({ children: [row] });

    const result = applyActorDirectoryTypeFilter(root, [
      { id: "actor-1", name: "Test Actor", type: "character" }
    ]);

    assert.deepEqual(result, { visible: 1, total: 1 });
    assert.equal(row.classList.contains(ACTOR_DIRECTORY_FILTERED_CLASS), false);
  });
});

describe("Actor Type Filtering and Search — lifecycle", () => {
  it("registers both ActorDirectory-specific and generic V2 render hooks and cleans them up", () => {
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
      "renderActorDirectory",
      "renderApplicationV2",
      "createActor",
      "updateActor",
      "deleteActor"
    ]);

    cleanup();
    assert.deepEqual(removed, registered.map(({ name, hookId }) => ({ name, hookId })));
  });
});
