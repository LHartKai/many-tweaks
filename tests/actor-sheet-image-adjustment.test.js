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
  globalThis.foundry = {
    applications: {
      api: { DialogV2: { prompt: async () => null } }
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
    assert.match(html, /many-tweaks-actor-sheet-image-reset/);
    assert.match(html, /ResetCrop/);
  });

  it("resets the crop controls to the original framing in the live editor", async () => {
    let options;
    const values = { zoom: "2.25", x: "15", y: "85" };
    const outputs = { zoom: {}, x: {}, y: {} };
    let resetHandler;
    let inputHandler;
    const preview = { style: {} };
    const form = {
      elements: {
        zoom: { get value() { return values.zoom; } },
        x: { get value() { return values.x; } },
        y: { get value() { return values.y; } }
      }
    };
    const root = {
      querySelector(selector) {
        if (selector === ".many-tweaks-portrait-preview img") return preview;
        if (selector === ".many-tweaks-actor-sheet-image-reset") {
          return { addEventListener(_name, callback) { resetHandler = callback; } };
        }
        const inputMatch = selector.match(/^\\[name="(zoom|x|y)"\\]$/);
        if (inputMatch) return { value: values[inputMatch[1]] };
        const outputMatch = selector.match(/^\\[data-value-for="(zoom|x|y)"\\]$/);
        if (outputMatch) return outputs[outputMatch[1]];
        return null;
      },
      addEventListener(_name, callback) { inputHandler = callback; },
      querySelectorAll() { return []; }
    };

    await promptActorSheetImageAdjustment(actor, {
      current: { zoom: 2.25, x: 15, y: 85 },
      DialogV2: {
        async prompt(value) {
          options = value;
          value.render({}, { element: root });
          resetHandler({ preventDefault() {} });
          const resetValues = {
            zoom: Number(values.zoom),
            x: Number(values.x),
            y: Number(values.y)
          };
          assert.deepEqual(resetValues, { zoom: 1, x: 50, y: 50 });
          assert.equal(outputs.zoom.value, "100%");
          assert.equal(outputs.x.value, "50%");
          assert.equal(outputs.y.value, "50%");
          assert.equal(typeof inputHandler, "function");
          return null;
        }
      }
    });
    assert.match(options.content, /Restore original framing|ResetCrop/);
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

  it("adds the crop action to the ActorSheetV2 header and removes it on deactivation", async () => {
    const image = createImage(actor.img);
    const root = createRoot([image]);
    const application = {
      document: actor,
      element: root,
      options: { actions: {} },
      constructor: { name: "ActorSheetV2" }
    };
    globalThis.foundry.applications.api.DialogV2.prompt = async () => ({
      zoom: 1.7, x: 20, y: 80
    });
    const cleanup = actorSheetImageAdjustment.enable();
    hooks.get("renderApplicationV2")(application, root);

    const controls = [];
    hooks.get("getHeaderControlsApplicationV2")(application, controls);
    assert.equal(controls.length, 1);
    assert.equal(controls[0].action, "many-tweaks-actor-sheet-image-adjustment");
    assert.match(controls[0].label, /HeaderButtonLabel|Adjust image crop/);
    assert.equal(controls[0].icon, "fa-solid fa-crop-simple");
    assert.equal(typeof application.options.actions[controls[0].action], "function");

    let prevented = false;
    await application.options.actions[controls[0].action]({
      preventDefault() { prevented = true; }
    });
    assert.equal(prevented, true);
    assert.equal(image.style.getPropertyValue("transform"), "scale(1.7)");
    assert.equal(image.style.getPropertyValue("object-position"), "20% 80%");
    assert.deepEqual(settings["actor-sheet-image-adjustments"]["actor-a"], {
      zoom: 1.7, x: 20, y: 80
    });

    cleanup();
    assert.equal(application.options.actions[controls[0].action], undefined);
    assert.equal(hooks.has("getHeaderControlsApplicationV2"), false);
    assert.equal(hooks.has("getApplicationV1HeaderButtons"), false);
    assert.equal(image.style.getPropertyValue("transform"), "");
  });

  it("adds a crop action to legacy ActorSheet V1 headers", async () => {
    const image = createImage(actor.img);
    const root = createRoot([image]);
    const application = {
      object: actor,
      element: root,
      constructor: { name: "ActorSheet" }
    };
    const cleanup = actorSheetImageAdjustment.enable();
    hooks.get("renderApplicationV1")(application, root);

    const buttons = [];
    hooks.get("getApplicationV1HeaderButtons")(application, buttons);
    assert.equal(buttons.length, 1);
    assert.equal(buttons[0].class, "many-tweaks-actor-sheet-image-adjustment");
    assert.equal(buttons[0].icon, "fa-solid fa-crop-simple");
    assert.match(buttons[0].label, /HeaderButtonLabel|Adjust image crop/);

    let prevented = false;
    buttons[0].onclick({ preventDefault() { prevented = true; } });
    await new Promise((resolve) => setImmediate(resolve));
    assert.equal(prevented, true);
    cleanup();
  });

  it("ignores non-Actor applications, including owned Item sheets", () => {
    const image = createImage(actor.img);
    const cleanup = actorSheetImageAdjustment.enable();
    const itemApplication = {
      document: { id: "item-a", documentName: "Item" },
      actor
    };
    hooks.get("renderApplicationV2")(itemApplication, createRoot([image]));

    const controls = [];
    hooks.get("getHeaderControlsApplicationV2")(itemApplication, controls);
    assert.deepEqual(controls, []);
    assert.equal(itemApplication.options, undefined);
    cleanup();
  });
});
