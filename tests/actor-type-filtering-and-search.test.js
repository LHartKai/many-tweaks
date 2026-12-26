import assert from "node:assert/strict";
import { describe, it } from "node:test";

import {
  ACTOR_TYPE_FILTER_BAR_CLASS,
  ACTOR_TYPE_FILTER_BUTTON_CLASS,
  actorTypeFilteringAndSearch,
  applyActorTypeFiltersToDirectory,
  getActorTypeFilterOptions
} from "../scripts/features/tweaks/actor-type-filtering-and-search.js";

function createFakeDocument() {
  const document = {
    defaultView: { Event: class FakeEvent {
      constructor(type, options = {}) {
        this.type = type;
        this.bubbles = options.bubbles ?? false;
      }
    } },
    createElement(tagName) {
      return createFakeElement(tagName, document);
    }
  };
  return document;
}

function createFakeElement(tagName, ownerDocument, classNames = []) {
  const classes = new Set(classNames);
  const attributes = new Map();
  const listeners = new Map();

  const element = {
    nodeType: 1,
    tagName: tagName.toUpperCase(),
    ownerDocument,
    parentElement: null,
    children: [],
    dataset: {},
    hidden: false,
    value: "",
    style: {
      display: "",
      removeProperty(name) {
        if (name === "display") this.display = "";
      }
    },
    classList: {
      add(name) { classes.add(name); },
      remove(name) { classes.delete(name); },
      contains(name) { return classes.has(name); },
      toggle(name, force) {
        const enabled = force ?? !classes.has(name);
        if (enabled) classes.add(name);
        else classes.delete(name);
        return enabled;
      }
    },
    set className(value) {
      classes.clear();
      for (const name of String(value ?? "").split(/\s+/).filter(Boolean)) classes.add(name);
    },
    get className() { return [...classes].join(" "); },
    setAttribute(name, value) {
      attributes.set(name, String(value));
      if (name.startsWith("data-")) {
        const key = name.slice(5).replace(/-([a-z])/g, (_match, letter) => letter.toUpperCase());
        this.dataset[key] = String(value);
      }
    },
    getAttribute(name) { return attributes.get(name) ?? null; },
    append(...children) {
      for (const child of children) {
        child.parentElement = this;
        this.children.push(child);
      }
    },
    after(element) {
      if (!this.parentElement) return;
      const siblings = this.parentElement.children;
      const index = siblings.indexOf(this);
      if (index < 0) return;
      element.parentElement = this.parentElement;
      siblings.splice(index + 1, 0, element);
    },
    insertBefore(element, reference) {
      const index = reference ? this.children.indexOf(reference) : -1;
      element.parentElement = this;
      if (index < 0) this.children.push(element);
      else this.children.splice(index, 0, element);
    },
    remove() {
      if (!this.parentElement) return;
      this.parentElement.children = this.parentElement.children.filter((child) => child !== this);
      this.parentElement = null;
    },
    addEventListener(name, callback) {
      const callbacks = listeners.get(name) ?? [];
      callbacks.push(callback);
      listeners.set(name, callbacks);
    },
    dispatchEvent(event) {
      const dispatched = {
        type: event.type,
        target: event.target ?? this,
        preventDefault: event.preventDefault?.bind(event) ?? (() => {}),
        stopPropagation: event.stopPropagation?.bind(event) ?? (() => {})
      };
      for (const callback of listeners.get(event.type) ?? []) callback(dispatched);
      return true;
    },
    matches(selector) {
      if (selector.startsWith(".")) return classes.has(selector.slice(1));
      if (selector === 'input[name="search"]' || selector === "input[name='search']") {
        return this.tagName === "INPUT" && this.getAttribute("name") === "search";
      }
      return false;
    },
    closest(selector) {
      let current = this;
      while (current) {
        if (current.matches?.(selector)) return current;
        current = current.parentElement;
      }
      return null;
    },
    contains(candidate) {
      if (candidate === this) return true;
      return this.children.some((child) => child.contains(candidate));
    },
    querySelectorAll(selector) {
      const matches = [];
      const visit = (parent) => {
        for (const child of parent.children) {
          if (selector.includes("input[name=")) {
            if (child.matches('input[name="search"]')) matches.push(child);
          } else if (selector.startsWith(".")) {
            if (child.matches(selector)) matches.push(child);
          }
          visit(child);
        }
      };
      visit(this);
      return matches;
    },
    querySelector(selector) {
      return this.querySelectorAll(selector)[0] ?? null;
    }
  };

  return element;
}

function makeDocumentRow(document, actor) {
  const row = createFakeElement("li", document, ["directory-item", "document"]);
  row.dataset.documentId = actor.id;
  return row;
}

function makeFolderRow(document, folder) {
  const row = createFakeElement("li", document, ["directory-item", "folder"]);
  row.dataset.folderId = folder.id;
  row.dataset.uuid = folder.uuid;
  return row;
}

function makeEvent(type, target) {
  return {
    type,
    target,
    preventDefault() { this.defaultPrevented = true; },
    stopPropagation() { this.propagationStopped = true; }
  };
}

describe("Actor Type Filtering and Search — type buttons", () => {
  it("derives button options from configured Actor types and reports live counts", () => {
    const actors = [
      { id: "actor-1", type: "npc" },
      { id: "actor-2", type: "character" },
      { id: "actor-3", type: "npc" }
    ];

    const options = getActorTypeFilterOptions(actors, {
      typeLabels: {
        npc: "Non-Player Character",
        character: "Player Character",
        vehicle: "Vehicle"
      },
      typeIcons: {
        npc: "fa-solid fa-dragon",
        character: "fa-solid fa-user",
        vehicle: "fa-solid fa-car"
      }
    });

    assert.deepEqual(options, [
      { type: "npc", label: "Non-Player Character", icon: "fa-solid fa-dragon", count: 2 },
      { type: "character", label: "Player Character", icon: "fa-solid fa-user", count: 1 },
      { type: "vehicle", label: "Vehicle", icon: "fa-solid fa-car", count: 0 }
    ]);
  });

  it("uses a fallback icon when a system has no type icon configured", () => {
    const [option] = getActorTypeFilterOptions(
      [{ id: "actor-1", type: "custom" }],
      { typeLabels: { custom: "Custom Actor" }, typeIcons: {} }
    );
    assert.equal(option.icon, "fa-solid fa-user");
  });

  it("assigns distinct fallback icons when types are missing or reuse another type's icon", () => {
    const options = getActorTypeFilterOptions(
      [
        { id: "actor-1", type: "alpha" },
        { id: "actor-2", type: "beta" },
        { id: "actor-3", type: "gamma" }
      ],
      {
        typeLabels: { alpha: "Alpha", beta: "Beta", gamma: "Gamma" },
        typeIcons: {
          alpha: "fa-solid fa-user",
          beta: "fa-solid fa-user"
        }
      }
    );

    assert.equal(new Set(options.map((option) => option.icon)).size, 3);
    assert.equal(options[0].icon, "fa-solid fa-user");
    assert.notEqual(options[1].icon, options[0].icon);
    assert.notEqual(options[2].icon, options[1].icon);
  });

  it("maps Portuguese system Actor types including the short Cena label to meaningful icons", () => {
    const actors = [
      { id: "actor-1", type: "npc" },
      { id: "actor-2", type: "personagem" },
      { id: "actor-3", type: "investigacao" },
      { id: "actor-4", type: "cena-acao" }
    ];
    const genericIcon = "fa-solid fa-user";
    const options = getActorTypeFilterOptions(actors, {
      typeLabels: {
        npc: "NPC",
        personagem: "Personagem",
        investigacao: "Investigação",
        "cena-acao": "Cena"
      },
      typeIcons: {
        npc: genericIcon,
        personagem: genericIcon,
        investigacao: genericIcon,
        "cena-acao": genericIcon
      }
    });
    const icons = Object.fromEntries(options.map((option) => [option.type, option.icon]));

    assert.equal(icons.npc, "fa-solid fa-user-secret");
    assert.equal(icons.personagem, "fa-solid fa-user");
    assert.equal(icons.investigacao, "fa-solid fa-magnifying-glass");
    assert.equal(icons["cena-acao"], "fa-solid fa-film");
    assert.equal(new Set(Object.values(icons)).size, 4);
  });

  it("maps English and camelCase Actor type names to the same semantic icons", () => {
    const actors = [
      { id: "actor-1", type: "nonPlayerCharacter" },
      { id: "actor-2", type: "playerCharacter" },
      { id: "actor-3", type: "animal" },
      { id: "actor-4", type: "vehicle" }
    ];
    const options = getActorTypeFilterOptions(actors, {
      typeLabels: {
        nonPlayerCharacter: "Non-Player Character",
        playerCharacter: "Player Character",
        animal: "Animal",
        vehicle: "Vehicle"
      },
      typeIcons: {}
    });
    const icons = Object.fromEntries(options.map((option) => [option.type, option.icon]));

    assert.equal(icons.nonPlayerCharacter, "fa-solid fa-user-secret");
    assert.equal(icons.playerCharacter, "fa-solid fa-user");
    assert.equal(icons.animal, "fa-solid fa-paw");
    assert.equal(icons.vehicle, "fa-solid fa-car");
    assert.equal(new Set(Object.values(icons)).size, 4);
  });
});

describe("Actor Type Filtering and Search — post-search filtering", () => {
  function makeDirectory() {
    const document = createFakeDocument();
    const characterFolder = {
      id: "folder-characters",
      uuid: "Folder.folder-characters",
      folder: null
    };
    const npcFolder = {
      id: "folder-npcs",
      uuid: "Folder.folder-npcs",
      folder: null
    };
    const actors = [
      { id: "character-1", name: "Mira", type: "character", folder: characterFolder },
      { id: "npc-1", name: "Goblin", type: "npc", folder: npcFolder }
    ];
    const collection = new Map(actors.map((actor) => [actor.id, actor]));
    const characterRow = makeDocumentRow(document, actors[0]);
    const npcRow = makeDocumentRow(document, actors[1]);
    const characterFolderRow = makeFolderRow(document, characterFolder);
    const npcFolderRow = makeFolderRow(document, npcFolder);
    const directory = createFakeElement("ol", document);
    for (const row of [characterRow, npcRow, characterFolderRow, npcFolderRow]) {
      directory.append(row);
    }

    return {
      document,
      actors,
      collection,
      directory,
      characterRow,
      npcRow,
      characterFolderRow,
      npcFolderRow
    };
  }

  it("applies the type filter after the native search and hides empty folders", () => {
    const {
      collection,
      directory,
      characterRow,
      npcRow,
      characterFolderRow,
      npcFolderRow
    } = makeDirectory();

    const result = applyActorTypeFiltersToDirectory(directory, collection, new Set(["npc"]));

    assert.deepEqual(result, { filtered: true, visibleActors: 1, totalActors: 2 });
    assert.equal(characterRow.style.display, "none");
    assert.equal(npcRow.style.display, "");
    assert.equal(characterFolderRow.style.display, "none");
    assert.equal(npcFolderRow.style.display, "");
    assert.equal(npcFolderRow.classList.contains("expanded"), true);
  });

  it("does not override entries already hidden by the native search", () => {
    const { collection, directory, characterRow, npcRow } = makeDirectory();
    characterRow.hidden = true;

    const result = applyActorTypeFiltersToDirectory(directory, collection, new Set(["npc"]));

    assert.deepEqual(result, { filtered: true, visibleActors: 1, totalActors: 1 });
    assert.equal(characterRow.hidden, true);
    assert.equal(characterRow.style.display, "");
    assert.equal(npcRow.style.display, "");
  });

  it("does nothing when no type button is active", () => {
    const { collection, directory, characterRow, npcRow } = makeDirectory();

    const result = applyActorTypeFiltersToDirectory(directory, collection, new Set());

    assert.deepEqual(result, { filtered: false, visibleActors: 0, totalActors: 0 });
    assert.equal(characterRow.style.display, "");
    assert.equal(npcRow.style.display, "");
  });
});

describe("Actor Type Filtering and Search — Monk-style integration", () => {
  it("adds native icon-only type controls beside the native search and reapplies it on click", () => {
    class ActorDirectory {
      constructor(root, collection) {
        this.element = root;
        this.collection = collection;
        this.documentName = "Actor";
        this.rendered = true;
        this.nativeSearchCalls = 0;
      }

      _onSearchFilter(_event, query, regex, html) {
        this.nativeSearchCalls += 1;
        for (const row of html.querySelectorAll(".directory-item")) {
          if (row.classList.contains("folder")) {
            row.hidden = false;
            row.style.display = "";
            continue;
          }

          const actor = this.collection.get(row.dataset.documentId);
          row.hidden = Boolean(query && !regex.test(actor?.name ?? ""));
          row.style.display = "";
        }
      }
    }

    const document = createFakeDocument();
    const root = createFakeElement("section", document);
    const header = createFakeElement("header", document, ["directory-header"]);
    const searchInput = createFakeElement("input", document);
    searchInput.setAttribute("name", "search");
    header.append(searchInput);
    root.append(header);

    const characterFolder = { id: "folder-characters", uuid: "Folder.folder-characters", folder: null };
    const npcFolder = { id: "folder-npcs", uuid: "Folder.folder-npcs", folder: null };
    const actors = [
      { id: "character-1", name: "Mira", type: "character", folder: characterFolder },
      { id: "npc-1", name: "Goblin", type: "npc", folder: npcFolder }
    ];
    const collection = new Map(actors.map((actor) => [actor.id, actor]));
    const list = createFakeElement("ol", document);
    const characterRow = makeDocumentRow(document, actors[0]);
    const npcRow = makeDocumentRow(document, actors[1]);
    const characterFolderRow = makeFolderRow(document, characterFolder);
    const npcFolderRow = makeFolderRow(document, npcFolder);
    for (const row of [characterRow, npcRow, characterFolderRow, npcFolderRow]) list.append(row);
    root.append(list);

    const application = new ActorDirectory(root, collection);
    searchInput.addEventListener("input", (event) => {
      const query = searchInput.value;
      const regex = query ? new RegExp(query, "i") : /.*/;
      application._onSearchFilter(event, query, regex, list);
    });

    globalThis.CONFIG = {
      Actor: {
        typeLabels: { character: "Character", npc: "NPC" },
        typeIcons: { character: "fa-solid fa-user", npc: "fa-solid fa-dragon" }
      }
    };
    globalThis.game = {
      actors: collection,
      folders: { _expanded: {} },
      i18n: { localize: (value) => value }
    };

    const hooks = new Map();
    let nextHookId = 0;
    globalThis.Hooks = {
      on(name, callback) {
        const id = ++nextHookId;
        const entries = hooks.get(name) ?? [];
        entries.push({ id, callback });
        hooks.set(name, entries);
        return id;
      },
      off(name, id) {
        hooks.set(name, (hooks.get(name) ?? []).filter((entry) => entry.id !== id));
      }
    };
    globalThis.foundry = {
      applications: {
        sidebar: { tabs: { ActorDirectory } },
        api: { ApplicationV2: { instances: () => [] } }
      }
    };

    const cleanup = actorTypeFilteringAndSearch.enable({ logger: { warn() {} } });
    const renderHook = hooks.get("renderActorDirectory")[0].callback;
    renderHook(application, root, {}, {});

    const toolbar = root.querySelector("." + ACTOR_TYPE_FILTER_BAR_CLASS);
    assert.ok(toolbar);
    assert.ok(toolbar.className.includes("action-buttons"));
    assert.ok(toolbar.className.includes("flexrow"));
    assert.equal(toolbar.parentElement, root);
    assert.equal(root.children.indexOf(toolbar), root.children.indexOf(header) + 1);
    assert.equal(root.children[2], list);
    assert.equal(header.children.includes(toolbar), false);
    assert.equal(root.querySelectorAll('input[name="search"]').length, 1);
    const typeButtons = toolbar.querySelectorAll("." + ACTOR_TYPE_FILTER_BUTTON_CLASS);
    assert.equal(typeButtons.length, 2);

    const characterButton = typeButtons.find((button) => button.dataset.actorType === "character");
    const npcButton = typeButtons.find((button) => button.dataset.actorType === "npc");
    assert.ok(characterButton);
    assert.ok(npcButton);
    assert.ok(characterButton.className.includes("inline-control"));
    assert.ok(characterButton.className.includes("icon"));
    assert.ok(characterButton.className.includes("fa-user"));
    assert.ok(npcButton.className.includes("fa-dragon"));
    assert.equal(characterButton.getAttribute("aria-label"), "Character");
    assert.equal(npcButton.getAttribute("aria-label"), "NPC");
    assert.equal(characterButton.getAttribute("data-tooltip"), "Character");
    assert.equal(npcButton.getAttribute("data-tooltip"), "NPC");
    assert.equal(characterButton.getAttribute("title"), null);
    assert.equal(npcButton.getAttribute("title"), null);
    assert.equal(characterButton.children.length, 0);
    assert.equal(npcButton.children.length, 0);
    assert.equal(root.querySelector(".many-tweaks-actor-type-filter-heading"), null);
    assert.equal(npcButton.getAttribute("aria-pressed"), "false");

    toolbar.dispatchEvent(makeEvent("click", npcButton));

    assert.equal(application.nativeSearchCalls, 1);
    assert.equal(npcButton.classList.contains("active"), true);
    assert.equal(characterRow.style.display, "none");
    assert.equal(npcRow.style.display, "");
    assert.equal(characterFolderRow.style.display, "none");
    assert.equal(npcFolderRow.classList.contains("expanded"), true);

    searchInput.value = "Goblin";
    searchInput.dispatchEvent(new document.defaultView.Event("input", { bubbles: true }));
    assert.equal(application.nativeSearchCalls, 2);
    assert.equal(npcRow.hidden, false);

    searchInput.value = "";
    searchInput.dispatchEvent(new document.defaultView.Event("input", { bubbles: true }));
    assert.equal(application.nativeSearchCalls, 3);
    assert.equal(characterRow.style.display, "none");
    assert.equal(npcRow.style.display, "");

    toolbar.dispatchEvent(makeEvent("click", npcButton));
    assert.equal(application.nativeSearchCalls, 4);
    assert.equal(npcButton.classList.contains("active"), false);
    assert.equal(characterRow.style.display, "");
    assert.equal(npcRow.style.display, "");

    toolbar.dispatchEvent(makeEvent("click", npcButton));
    assert.equal(application.nativeSearchCalls, 5);
    assert.equal(npcButton.classList.contains("active"), true);
    toolbar.dispatchEvent(makeEvent("click", characterButton));
    assert.equal(application.nativeSearchCalls, 6);
    assert.equal(characterButton.classList.contains("active"), true);
    assert.equal(characterRow.style.display, "");
    assert.equal(npcRow.style.display, "");

    toolbar.dispatchEvent(makeEvent("click", npcButton));
    assert.equal(application.nativeSearchCalls, 7);
    assert.equal(npcButton.classList.contains("active"), false);
    assert.equal(characterButton.classList.contains("active"), true);
    assert.equal(characterRow.style.display, "");
    assert.equal(npcRow.style.display, "none");

    toolbar.dispatchEvent(makeEvent("click", characterButton));
    assert.equal(application.nativeSearchCalls, 8);
    assert.equal(characterButton.classList.contains("active"), false);
    assert.equal(characterRow.style.display, "");
    assert.equal(npcRow.style.display, "");

    cleanup();
    assert.equal(hooks.get("renderActorDirectory").length, 0);
    assert.equal(application._onSearchFilter.name, "_onSearchFilter");
  });
});
