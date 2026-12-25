import assert from "node:assert/strict";
import { beforeEach, describe, it } from "node:test";

import {
  actorSheetImageAdjustment,
  applyActorSheetImageAdjustment,
  buildActorSheetImageEditorContent,
  editActorSheetImage,
  getActorSheetPortraitImages,
  promptActorSheetImageAdjustment
} from "../scripts/features/tweaks/actor-sheet-image-adjustment.js";

class TestContextMenu {
  static instances = [];

  constructor(container, selector, menuItems, options) {
    this.container = container;
    this.selector = selector;
    this.menuItems = menuItems;
    this.options = options;
    this.closed = false;
    this.opened = false;
    TestContextMenu.instances.push(this);
  }

  async render(target, options = {}) {
    this.opened = true;
    this.target = target;
    this.renderOptions = options;
  }

  isVisible(index, target = this.target) {
    const item = this.menuItems[index];
    return typeof item.visible === "function" ? item.visible(target) : item.visible !== false;
  }

  async select(index, target = this.target) {
    return this.menuItems[index]?.onClick?.({}, target);
  }

  async close() {
    this.closed = true;
  }
}

function createStyle() {
  const values = new Map();
  return {
    setProperty(name, value, priority = "") { values.set(name, { value: String(value), priority }); },
    getPropertyValue(name) { return values.get(name)?.value ?? ""; },
    getPropertyPriority(name) { return values.get(name)?.priority ?? ""; },
    removeProperty(name) { values.delete(name); }
  };
}

function createClassList() {
  const values = new Set();
  return {
    add(name) { values.add(name); },
    remove(name) { values.delete(name); },
    contains(name) { return values.has(name); }
  };
}

function createImage(src = "portraits/hero.webp") {
  const attributes = new Map([["src", src], ["data-edit", "img"]]);
  const listeners = new Map();
  return {
    style: createStyle(),
    classList: createClassList(),
    isConnected: true,
    src,
    currentSrc: src,
    getAttribute(name) { return attributes.get(name) ?? null; },
    setAttribute(name, value) { attributes.set(name, String(value)); },
    removeAttribute(name) { attributes.delete(name); },
    addEventListener(name, callback) { listeners.set(name, callback); },
    removeEventListener(name, callback) {
      if (listeners.get(name) === callback) listeners.delete(name);
    },
    dispatch(name, event) { listeners.get(name)?.(event); },
    closest(selector) {
      const className = selector.startsWith(".") ? selector.slice(1) : null;
      if (className && this.classList.contains(className)) return this;
      return null;
    },
    matches(selector) {
      return selector.includes('img[data-edit="img"]') || selector.includes("img.profile-img");
    },
    listeners
  };
}

function createActor(id = "actor-a", img = "portraits/hero.webp") {
  return { id, name: "Hero", img, documentName: "Actor" };
}

function createRoot(images) {
  const listeners = new Map();
  return {
    querySelectorAll(selector) {
      return selector.includes("img") ? images : [];
    },
    matches() { return false; },
    contains(element) { return images.includes(element); },
    addEventListener(name, callback, capture = false) {
      listeners.set(`${name}:${capture}`, callback);
    },
    removeEventListener(name, callback, capture = false) {
      const key = `${name}:${capture}`;
      if (listeners.get(key) === callback) listeners.delete(key);
    },
    dispatch(name, event) {
      listeners.get(`${name}:true`)?.(event);
      listeners.get(`${name}:false`)?.(event);
    },
    listeners
  };
}

let hooks;
let settings;
let actor;

beforeEach(() => {
  hooks = new Map();
  settings = {};
  actor = createActor();
  globalThis.document = { baseURI: "http://localhost/" };
  globalThis.game = {
    i18n: { localize: (key) => key },
    actors: { get: (id) => id === actor.id ? actor : null },
    settings: {
      register() {},
      get: (_moduleId, key) => settings[key] ?? {},
      async set(_moduleId, key, value) { settings[key] = value; }
    }
  };
  globalThis.ui = { notifications: { error() {} } };
  globalThis.Hooks = {
    on(name, callback) { hooks.set(name, callback); return name; },
    off(name) { hooks.delete(name); }
  };
  TestContextMenu.instances = [];
  globalThis.foundry = {
    applications: {
      api: { DialogV2: { prompt: async () => null } },
      ux: { ContextMenu: TestContextMenu }
    }
  };
});

describe("Actor Sheet Image Adjustment — targeting", () => {
  it("only finds editable actor images whose source matches actor.img", () => {
    const profile = createImage(actor.img);
    const other = createImage("tokens/hero.webp");
    const root = createRoot([profile, other]);
    assert.deepEqual(getActorSheetPortraitImages(root, actor), [profile]);
  });

  it("does not target an image placed in token configuration", () => {
    const image = createImage(actor.img);
    image.closest = (selector) => selector.includes(".token-config") ? {} : null;
    assert.deepEqual(getActorSheetPortraitImages(createRoot([image]), actor), []);
  });

  it("applies the sheet-specific adjustment only to the matching portrait", () => {
    const profile = createImage(actor.img);
    const other = createImage("tokens/hero.webp");
    assert.equal(
      applyActorSheetImageAdjustment(createRoot([profile, other]), actor, { zoom: 1.7, x: 20, y: 75 }),
      1
    );
    assert.equal(profile.style.getPropertyValue("transform"), "scale(1.7)");
    assert.equal(profile.style.getPropertyValue("object-position"), "20% 75%");
    assert.equal(other.style.getPropertyValue("transform"), "");
  });
});

describe("Actor Sheet Image Adjustment — editor", () => {
  it("builds an escaped editor with sheet-specific instructions", () => {
    const html = buildActorSheetImageEditorContent(
      { name: "Hero <One>", img: "portraits/hero.webp" },
      { zoom: 1.5, x: 25, y: 70 }
    );
    assert.match(html, /Hero &lt;One&gt;/);
    assert.match(html, /portraits\/hero\.webp/);
    assert.match(html, /name="zoom"[^>]*value="1.5"/);
    assert.match(html, /name="x"[^>]*value="25"/);
    assert.match(html, /name="y"[^>]*value="70"/);
    assert.match(html, /Actor sheets/);
  });

  it("uses DialogV2 and returns normalized framing values", async () => {
    let options;
    const result = await promptActorSheetImageAdjustment(actor, {
      current: { zoom: 1.4, x: 30, y: 70 },
      DialogV2: {
        async prompt(value) {
          options = value;
          return { zoom: 1.65, x: 22, y: 64 };
        }
      }
    });
    assert.match(options.content, /value="1.4"/);
    assert.equal(options.position.width, 520);
    assert.deepEqual(result, { zoom: 1.65, x: 22, y: 64 });
  });

  it("restores the prior crop when the editor is cancelled", async () => {
    const image = createImage(actor.img);
    const snapshots = new Map();
    await editActorSheetImage(actor, image, {
      snapshots,
      DialogV2: { prompt: async (options) => {
        options.render({}, {
          element: {
            querySelector(selector) {
              if (selector === ".many-tweaks-portrait-preview img") return { style: {} };
              return null;
            },
            addEventListener() {}
          }
        });
        return null;
      } }
    });
    assert.equal(image.style.getPropertyValue("transform"), "");
    assert.equal(snapshots.size, 0);
  });

  it("saves per-Actor sheet framing independently of other image settings", async () => {
    const image = createImage(actor.img);
    settings["actor-sidebar-portrait-adjustments"] = {
      "actor-a": { zoom: 1.4, x: 40, y: 60 }
    };
    await editActorSheetImage(actor, image, {
      DialogV2: { prompt: async () => ({ zoom: 2, x: 10, y: 90 }) }
    });
    assert.deepEqual(settings["actor-sheet-image-adjustments"]["actor-a"], {
      zoom: 2, x: 10, y: 90
    });
    assert.deepEqual(settings["actor-sidebar-portrait-adjustments"]["actor-a"], {
      zoom: 1.4, x: 40, y: 60
    });
    assert.equal(image.style.getPropertyValue("transform"), "scale(2)");
  });

  it("restores the last saved crop when persisting the new one fails", async () => {
    const image = createImage(actor.img);
    settings["actor-sheet-image-adjustments"] = {
      "actor-a": { zoom: 1.5, x: 35, y: 65 }
    };
    const settingsApi = {
      get: (_moduleId, key) => settings[key] ?? {},
      async set() { throw new Error("settings write failed"); }
    };
    await assert.rejects(editActorSheetImage(actor, image, {
      settings: settingsApi,
      DialogV2: { prompt: async () => ({ zoom: 2, x: 10, y: 90 }) }
    }), /settings write failed/);
    assert.equal(image.style.getPropertyValue("transform"), "scale(1.5)");
    assert.equal(image.style.getPropertyValue("object-position"), "35% 65%");
  });
});

describe("Actor Sheet Image Adjustment — lifecycle", () => {
  it("registers its client setting", () => {
    let registration;
    game.settings.register = (_moduleId, key, value) => { registration = { key, ...value }; };
    actorSheetImageAdjustment.registerSettings();
    assert.equal(registration.key, "actor-sheet-image-adjustments");
    assert.equal(registration.scope, "client");
    assert.equal(registration.config, false);
    assert.deepEqual(registration.default, {});
  });

  it("attaches Foundry's contextual menu only to an Actor sheet portrait and cleans up", () => {
    const image = createImage(actor.img);
    const root = createRoot([image]);
    const cleanup = actorSheetImageAdjustment.enable();
    const render = hooks.get("renderApplicationV2");
    render({ document: actor, constructor: { name: "ActorSheetV2" } }, root);

    assert.equal(image.classList.contains("many-tweaks-actor-sheet-image-adjustable"), true);
    assert.match(image.getAttribute("title"), /Right-click/);
    assert.equal(image.listeners.has("contextmenu"), false);
    assert.equal(TestContextMenu.instances.length, 1);

    const [menu] = TestContextMenu.instances;
    assert.equal(menu.selector, ".many-tweaks-actor-sheet-image-adjustable");
    assert.deepEqual(menu.options, {
      fixed: true,
      relative: "cursor",
      eventName: "many-tweaks-actor-sheet-contextmenu"
    });
    assert.equal(root.listeners.has("contextmenu:true"), true);
    assert.equal(menu.menuItems.length, 2);
    assert.match(menu.menuItems[0].label, /CropMenuLabel|Adjust image crop/);

    cleanup();
    assert.equal(menu.closed, true);
    assert.equal(root.listeners.has("contextmenu:true"), false);
    assert.equal(image.classList.contains("many-tweaks-actor-sheet-image-adjustable"), false);
    assert.equal(image.getAttribute("title"), null);
    assert.equal(hooks.has("renderApplicationV2"), false);
  });

  it("ignores applications without an Actor document", () => {
    const image = createImage(actor.img);
    const cleanup = actorSheetImageAdjustment.enable();
    hooks.get("renderApplicationV2")({ document: { id: "item-a", documentName: "Item" } }, createRoot([image]));
    assert.equal(image.listeners.has("contextmenu"), false);
    assert.equal(TestContextMenu.instances.length, 0);
    cleanup();
  });

  it("opens a contextual menu first, then opens the crop editor after selecting its action", async () => {
    const image = createImage(actor.img);
    const root = createRoot([image]);
    let promptCount = 0;
    globalThis.foundry.applications.api.DialogV2.prompt = async () => {
      promptCount += 1;
      return { zoom: 1.8, x: 15, y: 85 };
    };

    const cleanup = actorSheetImageAdjustment.enable();
    hooks.get("renderApplicationV2")({ document: actor, constructor: { name: "ActorSheetV2" } }, root);

    const [menu] = TestContextMenu.instances;
    let prevented = false;
    let propagationStopped = false;
    const contextEvent = {
      target: image,
      preventDefault() { prevented = true; },
      stopPropagation() { propagationStopped = true; }
    };
    root.dispatch("contextmenu", contextEvent);
    await Promise.resolve();

    assert.equal(prevented, true);
    assert.equal(propagationStopped, true);
    assert.equal(menu.opened, true);
    assert.equal(menu.target, image);
    assert.equal(menu.renderOptions.event, contextEvent);
    assert.equal(promptCount, 0, "right-click must open the menu, not the crop editor directly");
    assert.equal(menu.isVisible(0), true);

    await menu.select(0, image);
    await new Promise((resolve) => setImmediate(resolve));
    assert.equal(promptCount, 1);
    assert.deepEqual(settings["actor-sheet-image-adjustments"]["actor-a"], {
      zoom: 1.8, x: 15, y: 85
    });
    assert.equal(image.style.getPropertyValue("transform"), "scale(1.8)");
    assert.equal(menu.isVisible(1, image), true);

    await menu.select(1, image);
    assert.equal(settings["actor-sheet-image-adjustments"]["actor-a"], undefined);
    assert.equal(image.style.getPropertyValue("transform"), "");
    cleanup();
  });
});
