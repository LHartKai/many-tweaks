import assert from "node:assert/strict";
import { before, describe, it } from "node:test";
import {
  applyPortraitAdjustmentToImage,
  applyPortraitAdjustmentToActor,
  applyPortraitAdjustmentsToDirectory,
  applyPortraitAdjustmentsToChat,
  applyPortraitAdjustmentsToCombatTracker,
  betterThumbnailsDisplay,
  editActorSidebarPortrait,
  buildPortraitEditorContent,
  getActorIdFromContextTarget,
  getPortraitAdjustment,
  getPortraitTransformStyles,
  normalizePortraitAdjustment,
  promptPortraitAdjustment
} from "../scripts/features/core-css/better-thumbnails-display.js";

let hooks;
let actors;
function createStyle() {
  const values = new Map();
  return {
    setProperty(name, value, priority = "") { values.set(name, { value: String(value), priority }); },
    getPropertyValue(name) { return values.get(name)?.value ?? ""; },
    getPropertyPriority(name) { return values.get(name)?.priority ?? ""; },
    removeProperty(name) { values.delete(name); }
  };
}
function createClassList(initial = []) {
  const values = new Set(initial);
  return {
    add(name) { values.add(name); },
    remove(name) { values.delete(name); },
    contains(name) { return values.has(name); }
  };
}
function createImage(src = "portraits/default.webp") {
  return {
    style: createStyle(),
    classList: createClassList(),
    isConnected: true,
    src,
    currentSrc: src,
    getAttribute(name) { return name === "src" ? src : null; },
    closest() { return null; }
  };
}
function createRow(actorId, image = createImage(`portraits/${actorId}.webp`)) {
  return {
    dataset: { entryId: actorId },
    getAttribute(name) { return name === "data-entry-id" ? actorId : null; },
    querySelector() { return image; },
    querySelectorAll(selector) { return selector === "img" ? [image] : []; },
    image
  };
}
before(() => {
  hooks = new Map();
  actors = new Map([
    ["actor-a", { id: "actor-a", name: "Actor A", img: "portraits/actor-a.webp", documentName: "Actor" }],
    ["actor-b", { id: "actor-b", name: "Actor B", img: "portraits/actor-b.webp", documentName: "Actor" }]
  ]);
  globalThis.game = {
    i18n: { localize: (key) => key },
    actors: { get: (id) => actors.get(id), values: () => actors.values(), contents: [...actors.values()] },
    combats: { contents: [] },
    settings: { get: () => ({}), async set() {} }
  };
  globalThis.ui = { notifications: { warn() {}, error() {} } };
  globalThis.Hooks = {
    on(name, callback) { hooks.set(name, callback); return name; },
    off(name) { hooks.delete(name); }
  };
  globalThis.foundry = { applications: { api: { DialogV2: { prompt: async () => null } } } };
  globalThis.document = { querySelectorAll: () => [] };
});

describe("Actor Sidebar Portrait Adjustment — settings", () => {
  it("clamps zoom and positions", () => {
    assert.deepEqual(normalizePortraitAdjustment({ zoom: 4, x: -10, y: 128 }), { zoom: 3, x: 0, y: 100 });
    assert.deepEqual(normalizePortraitAdjustment({ zoom: 0.2, x: "42", y: "67" }), { zoom: 1, x: 42, y: 67 });
  });
  it("reads actor-specific settings and defaults to native framing", () => {
    assert.deepEqual(getPortraitAdjustment({ actorA: { zoom: 1.6, x: 28, y: 72 } }, "actorA"), { zoom: 1.6, x: 28, y: 72 });
    assert.deepEqual(getPortraitAdjustment({}, "actorB"), { zoom: 1, x: 50, y: 50 });
  });
  it("builds an escaped editor preview without changing the source image", () => {
    const html = buildPortraitEditorContent({ name: "Hero <One>", img: "portraits/hero.webp" }, { zoom: 1.5, x: 25, y: 70 });
    assert.match(html, /portraits\/hero\.webp/);
    assert.match(html, /Hero &lt;One&gt;/);
    assert.match(html, /name="zoom"[^>]*value="1.5"/);
    assert.match(html, /name="x"[^>]*value="25"/);
    assert.match(html, /name="y"[^>]*value="70"/);
    assert.match(html, /many-tweaks-portrait-reset/);
    assert.match(html, /Restore original framing/);
    assert.doesNotMatch(html, /filter\s*:/i);
  });
});

describe("Actor Sidebar Portrait Adjustment — image framing", () => {
  it("applies only zoom and focal position without overriding native object-fit", () => {
    const image = createImage();
    const snapshots = new Map();
    applyPortraitAdjustmentToImage(image, { zoom: 1.8, x: 35, y: 65 }, snapshots);
    assert.equal(image.style.getPropertyValue("object-position"), "35% 65%");
    assert.equal(image.style.getPropertyValue("transform"), "scale(1.8)");
    assert.equal(image.style.getPropertyValue("transform-origin"), "35% 65%");
    assert.equal(image.style.getPropertyValue("object-fit"), "");
    assert.equal(image.style.getPropertyValue("clip-path"), "inset(28.89% 28.89% 15.56% 15.56%)");
    assert.equal(image.classList.contains("many-tweaks-actor-portrait-adjusted"), true);
  });
  it("lets horizontal and vertical focal controls reach all four image edges while zoomed", () => {
    const topLeft = getPortraitTransformStyles({ zoom: 2, x: 0, y: 0 });
    assert.equal(topLeft.transformOrigin, "0% 0%");
    assert.equal(topLeft.clipPath, "inset(0% 50% 50% 0%)");

    const bottomRight = getPortraitTransformStyles({ zoom: 2, x: 100, y: 100 });
    assert.equal(bottomRight.transformOrigin, "100% 100%");
    assert.equal(bottomRight.clipPath, "inset(50% 0% 0% 50%)");

    const topRight = getPortraitTransformStyles({ zoom: 2, x: 100, y: 0 });
    assert.equal(topRight.transformOrigin, "100% 0%");
    assert.equal(topRight.clipPath, "inset(0% 0% 50% 50%)");

    const bottomLeft = getPortraitTransformStyles({ zoom: 2, x: 0, y: 100 });
    assert.equal(bottomLeft.transformOrigin, "0% 100%");
    assert.equal(bottomLeft.clipPath, "inset(50% 50% 0% 0%)");
  });

  it("restores pre-existing styles when reset to native framing", () => {
    const image = createImage();
    image.style.setProperty("object-position", "right center");
    const snapshots = new Map();
    applyPortraitAdjustmentToImage(image, { zoom: 2, x: 20, y: 80 }, snapshots);
    applyPortraitAdjustmentToImage(image, { zoom: 1, x: 50, y: 50 }, snapshots);
    assert.equal(image.style.getPropertyValue("object-position"), "right center");
    assert.equal(image.style.getPropertyValue("transform"), "");
    assert.equal(image.style.getPropertyValue("clip-path"), "");
    assert.equal(snapshots.size, 0);
  });
  it("applies live slider previews to the matching Actor row", () => {
    const rowA = createRow("actor-a");
    const rowB = createRow("actor-b");
    const snapshots = new Map();
    assert.equal(applyPortraitAdjustmentToActor(
      { querySelectorAll: () => [rowA, rowB] },
      "actor-a",
      { zoom: 2, x: 10, y: 80 },
      snapshots
    ), 1);
    assert.equal(rowA.image.style.getPropertyValue("transform"), "scale(2)");
    assert.equal(rowA.image.style.getPropertyValue("object-position"), "10% 80%");
    assert.equal(rowB.image.style.getPropertyValue("transform"), "");
  });

  it("applies per-Actor settings only to matching directory rows", () => {
    const rowA = createRow("actor-a");
    const rowB = createRow("actor-b");
    assert.equal(applyPortraitAdjustmentsToDirectory(
      { querySelectorAll: () => [rowA, rowB] },
      { get: (id) => actors.get(id) },
      { "actor-a": { zoom: 1.5, x: 35, y: 60 } },
      new Map()
    ), 1);
    assert.equal(rowA.image.style.getPropertyValue("transform"), "scale(1.5)");
    assert.equal(rowB.image.style.getPropertyValue("transform"), "");
  });
});

describe("Actor portrait framing — additional interface surfaces", () => {
  it("applies the saved adjustment to Actor portraits inside chat messages", () => {
    const actor = actors.get("actor-a");
    const image = createImage(actor.img);
    const message = {
      querySelectorAll(selector) { return selector === "img" ? [image] : []; }
    };
    const root = {
      querySelectorAll(selector) { return selector === ".chat-message" ? [message] : []; }
    };
    const applied = applyPortraitAdjustmentsToChat(
      root,
      game.actors,
      { "actor-a": { zoom: 1.7, x: 22, y: 68 } },
      new Map()
    );
    assert.equal(applied, 1);
    assert.equal(image.style.getPropertyValue("transform"), "scale(1.7)");
    assert.equal(image.style.getPropertyValue("object-position"), "22% 68%");
  });


  it("does not guess which Actor owns a shared portrait when the chat image has no label", () => {
    const sharedSource = "portraits/shared.webp";
    const sharedActors = [
      { ...actors.get("actor-a"), img: sharedSource },
      { ...actors.get("actor-b"), img: sharedSource }
    ];
    const image = createImage(sharedSource);
    const message = { querySelectorAll: () => [image] };
    const root = { querySelectorAll: () => [message] };

    assert.equal(applyPortraitAdjustmentsToChat(
      root,
      sharedActors,
      {
        "actor-a": { zoom: 1.5, x: 20, y: 20 },
        "actor-b": { zoom: 2, x: 80, y: 80 }
      },
      new Map()
    ), 0);
    assert.equal(image.style.getPropertyValue("transform"), "");
  });

  it("uses the chat image label to resolve a shared portrait to the matching Actor", () => {
    const sharedSource = "portraits/shared.webp";
    const sharedActors = [
      { ...actors.get("actor-a"), img: sharedSource },
      { ...actors.get("actor-b"), img: sharedSource }
    ];
    const image = createImage(sharedSource);
    image.getAttribute = (name) => name === "alt" ? "Actor B" : name === "src" ? sharedSource : null;
    const message = { querySelectorAll: () => [image] };
    const root = { querySelectorAll: () => [message] };

    assert.equal(applyPortraitAdjustmentsToChat(
      root,
      sharedActors,
      {
        "actor-a": { zoom: 1.5, x: 20, y: 20 },
        "actor-b": { zoom: 2, x: 80, y: 80 }
      },
      new Map()
    ), 1);
    assert.equal(image.style.getPropertyValue("transform"), "scale(2)");
    assert.equal(image.style.getPropertyValue("object-position"), "80% 80%");
  });


  it("does not guess when the chat label also matches multiple Actors sharing a portrait", () => {
    const sharedSource = "portraits/shared.webp";
    const sharedActors = [
      { ...actors.get("actor-a"), name: "Shared Name", img: sharedSource },
      { ...actors.get("actor-b"), name: "Shared Name", img: sharedSource }
    ];
    const image = createImage(sharedSource);
    image.getAttribute = (name) => name === "alt" ? "Shared Name" : name === "src" ? sharedSource : null;
    const message = { querySelectorAll: () => [image] };
    const root = { querySelectorAll: () => [message] };

    assert.equal(applyPortraitAdjustmentsToChat(
      root,
      sharedActors,
      {
        "actor-a": { zoom: 1.5, x: 20, y: 20 },
        "actor-b": { zoom: 2, x: 80, y: 80 }
      },
      new Map()
    ), 0);
    assert.equal(image.style.getPropertyValue("transform"), "");
  });

  it("does not apply the Actor crop to a chat image that is not actor.img", () => {
    const actor = actors.get("actor-a");
    const tokenImage = createImage("tokens/actor-a-token.webp");
    const message = { querySelectorAll: () => [tokenImage] };
    const root = { querySelectorAll: () => [message] };
    assert.equal(applyPortraitAdjustmentsToChat(
      root,
      game.actors,
      { "actor-a": { zoom: 1.8, x: 10, y: 90 } },
      new Map()
    ), 0);
    assert.equal(tokenImage.style.getPropertyValue("transform"), "");
  });

  it("applies the Actor framing to the Combat Tracker's default token-fallback thumbnail", () => {
    const actor = {
      ...actors.get("actor-a"),
      prototypeToken: { texture: { src: "tokens/prototype.webp" } }
    };
    const image = createImage("tokens/scene-token.webp");
    const combatant = {
      id: "combatant-a",
      actor,
      actorId: actor.id,
      _source: {},
      token: { texture: { src: "tokens/scene-token.webp" } }
    };
    const row = {
      dataset: { combatantId: "combatant-a" },
      getAttribute(name) { return name === "data-combatant-id" ? "combatant-a" : null; },
      querySelectorAll(selector) { return selector === "img" ? [image] : []; }
    };
    const combat = { combatants: new Map([["combatant-a", combatant]]) };
    const originalTokenSource = combatant.token.texture.src;
    const originalPrototypeSource = actor.prototypeToken.texture.src;

    assert.equal(applyPortraitAdjustmentsToCombatTracker(
      { querySelectorAll: () => [row] },
      { contents: [combat] },
      { "actor-a": { zoom: 1.6, x: 35, y: 72 } },
      new Map()
    ), 1);
    assert.equal(image.style.getPropertyValue("transform"), "scale(1.6)");
    assert.equal(combatant.token.texture.src, originalTokenSource);
    assert.equal(actor.prototypeToken.texture.src, originalPrototypeSource);
  });

  it("applies framing to the Combat Tracker thumbnail even when it shares the Prototype Token source", () => {
    const actor = {
      ...actors.get("actor-a"),
      img: "portraits/prototype-shared.webp",
      prototypeToken: { texture: { src: "portraits/prototype-shared.webp" } }
    };
    const image = createImage(actor.img);
    const combatant = {
      id: "combatant-a",
      actor,
      _source: {},
      token: { texture: { src: actor.prototypeToken.texture.src } }
    };
    const row = {
      dataset: { combatantId: "combatant-a" },
      getAttribute(name) { return name === "data-combatant-id" ? "combatant-a" : null; },
      querySelectorAll(selector) { return selector === "img" ? [image] : []; }
    };
    const combat = { combatants: new Map([["combatant-a", combatant]]) };

    assert.equal(applyPortraitAdjustmentsToCombatTracker(
      { querySelectorAll: () => [row] },
      { contents: [combat] },
      { "actor-a": { zoom: 1.9, x: 5, y: 95 } },
      new Map()
    ), 1);
    assert.equal(image.style.getPropertyValue("transform"), "scale(1.9)");
    assert.equal(actor.prototypeToken.texture.src, "portraits/prototype-shared.webp");
  });

  it("skips matching Actor images when they are inside an Actor sheet", () => {
    const image = createImage(actors.get("actor-a").img);
    image.closest = (selector) => selector.includes(".actor-sheet") ? {} : null;
    const message = { querySelectorAll: () => [image] };
    const root = { querySelectorAll: () => [message] };
    assert.equal(applyPortraitAdjustmentsToChat(
      root,
      game.actors,
      { "actor-a": { zoom: 2, x: 5, y: 95 } },
      new Map()
    ), 0);
    assert.equal(image.style.getPropertyValue("transform"), "");
  });

  it("does not target Actor sheet contents or Prototype Token configuration", () => {
    const actorImage = createImage(actors.get("actor-a").img);
    const actorSheet = {
      matches: () => false,
      querySelectorAll: () => []
    };
    const tokenConfigImage = createImage("tokens/prototype.webp");
    const tokenConfig = {
      matches: () => false,
      querySelectorAll: () => []
    };
    assert.equal(applyPortraitAdjustmentsToChat(actorSheet, game.actors, {
      "actor-a": { zoom: 2, x: 50, y: 50 }
    }), 0);
    assert.equal(applyPortraitAdjustmentsToCombatTracker(tokenConfig, game.combats, {
      "actor-a": { zoom: 2, x: 50, y: 50 }
    }), 0);
    assert.equal(actorImage.style.getPropertyValue("transform"), "");
    assert.equal(tokenConfigImage.style.getPropertyValue("transform"), "");
  });
});

describe("Actor Sidebar Portrait Adjustment — v14 context menu and dialog", () => {
  it("resolves the Actor from a v14 context target", () => {
    const row = { dataset: { entryId: "actor-a" } };
    assert.equal(getActorIdFromContextTarget({ closest: () => row }), "actor-a");
  });
  it("adds an Actor context action and removes the hook on cleanup", () => {
    const cleanup = betterThumbnailsDisplay.enable();
    const items = [];
    hooks.get("getActorContextOptions")({}, items);
    assert.equal(items.length, 1);
    assert.equal(items[0].action, "many-tweaks-adjust-actor-portrait");
    assert.equal(typeof items[0].onClick, "function");
    assert.equal(hooks.has("renderChatMessageHTML"), true);
    assert.equal(hooks.has("renderCombatTracker"), true);
    cleanup();
    assert.equal(hooks.has("getActorContextOptions"), false);
    assert.equal(hooks.has("renderChatMessageHTML"), false);
    assert.equal(hooks.has("renderCombatTracker"), false);
  });
  it("applies saved framing from renderChatMessageHTML and cleans up its hook", () => {
    const actor = actors.get("actor-a");
    const image = createImage(actor.img);
    const messageHtml = {
      isConnected: false,
      matches(selector) { return selector === ".chat-message"; },
      querySelectorAll(selector) { return selector === "img" ? [image] : []; }
    };
    const previousGet = game.settings.get;
    game.settings.get = (_moduleId, key) => key === "actor-sidebar-portrait-adjustments"
      ? { "actor-a": { zoom: 1.75, x: 24, y: 66 } }
      : {};
    const cleanup = betterThumbnailsDisplay.enable();
    assert.equal(typeof hooks.get("renderChatMessageHTML"), "function");
    hooks.get("renderChatMessageHTML")({}, messageHtml);
    assert.equal(image.style.getPropertyValue("transform"), "scale(1.75)");
    assert.equal(image.style.getPropertyValue("object-position"), "24% 66%");
    cleanup();
    game.settings.get = previousGet;
    assert.equal(image.style.getPropertyValue("transform"), "");
  });

  it("uses DialogV2 and returns normalized values", async () => {
    let options;
    const result = await promptPortraitAdjustment({ name: "Hero", img: "hero.webp" }, {
      current: { zoom: 1.4, x: 30, y: 70 },
      DialogV2: { async prompt(value) { options = value; return { zoom: 1.65, x: 22, y: 64 }; } }
    });
    assert.match(options.content, /value="1.4"/);
    assert.equal(typeof options.render, "function");
    assert.deepEqual(result, { zoom: 1.65, x: 22, y: 64 });
  });
  it("updates the Sidebar preview as sliders move and restores saved framing on cancel", async () => {
    const inputs = {
      zoom: { value: "1.4" },
      x: { value: "30" },
      y: { value: "70" }
    };
    const outputs = new Map();
    const listeners = new Map();
    const resetListeners = new Map();
    const resetButton = {
      addEventListener(name, callback) { resetListeners.set(name, callback); },
      click() { resetListeners.get("click")?.({ preventDefault() {} }); }
    };
    const preview = { style: {} };
    const root = {
      querySelector(selector) {
        if (selector === ".many-tweaks-portrait-preview img") return preview;
        if (selector === ".many-tweaks-portrait-reset") return resetButton;
        const inputName = ["zoom", "x", "y"].find((name) => selector === `[name="${name}"]`);
        if (inputName) return inputs[inputName];
        const outputName = ["zoom", "x", "y"].find((name) => selector === `[data-value-for="${name}"]`);
        if (outputName) {
          if (!outputs.has(outputName)) outputs.set(outputName, { value: "" });
          return outputs.get(outputName);
        }
        return null;
      },
      addEventListener(name, callback) { listeners.set(name, callback); }
    };
    const previewValues = [];
    const result = await promptPortraitAdjustment({ name: "Hero", img: "hero.webp" }, {
      current: { zoom: 1.4, x: 30, y: 70 },
      onPreview: (value) => previewValues.push(value),
      DialogV2: {
        async prompt(options) {
          options.render({}, { element: root });
          inputs.zoom.value = "2.1";
          listeners.get("input")();
          resetButton.click();
          return null;
        }
      }
    });
    assert.equal(result, null);
    assert.deepEqual(inputs, {
      zoom: { value: "1" },
      x: { value: "50" },
      y: { value: "50" }
    });
    assert.equal(preview.style.transform, "scale(1)");
    assert.equal(preview.style.objectPosition, "50% 50%");
    assert.equal(preview.style.transformOrigin, "50% 50%");
    assert.equal(preview.style.clipPath, "inset(0% 0% 0% 0%)");
    assert.deepEqual(previewValues, [
      { zoom: 1.4, x: 30, y: 70 },
      { zoom: 2.1, x: 30, y: 70 },
      { zoom: 1, x: 50, y: 50 },
      null
    ]);
  });

  it("returns null when the editor is cancelled", async () => {
    assert.equal(await promptPortraitAdjustment({ name: "Hero" }, {
      DialogV2: { prompt: async () => null }
    }), null);
  });

  it("restores the saved framing when saving a live preview fails", async () => {
    const image = createImage(actors.get("actor-a").img);
    const row = createRow("actor-a", image);
    const previousDocument = globalThis.document;
    const previousGet = game.settings.get;
    const previousSet = game.settings.set;
    const previousDialog = globalThis.foundry.applications.api.DialogV2;

    globalThis.document = {
      baseURI: "http://localhost/",
      querySelectorAll(selector) {
        return selector.startsWith(".directory-item") ? [row] : [];
      }
    };
    game.settings.get = (_moduleId, key) => key === "actor-sidebar-portrait-adjustments" ? {} : {};
    game.settings.set = async () => { throw new Error("settings write failed"); };
    globalThis.foundry.applications.api.DialogV2 = {
      prompt: async () => ({ zoom: 2, x: 25, y: 75 })
    };

    const cleanup = betterThumbnailsDisplay.enable();
    try {
      await assert.rejects(editActorSidebarPortrait(actors.get("actor-a")), /settings write failed/);
      assert.equal(image.style.getPropertyValue("transform"), "");
      assert.equal(image.style.getPropertyValue("object-position"), "");
    } finally {
      cleanup();
      globalThis.document = previousDocument;
      game.settings.get = previousGet;
      game.settings.set = previousSet;
      globalThis.foundry.applications.api.DialogV2 = previousDialog;
    }
  });
});
