import assert from "node:assert/strict";
import { before, describe, it } from "node:test";
import {
  applyPortraitAdjustmentToImage,
  applyPortraitAdjustmentToActor,
  applyPortraitAdjustmentsToDirectory,
  betterThumbnailsDisplay,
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
function createImage() { return { style: createStyle(), classList: createClassList(), isConnected: true }; }
function createRow(actorId, image = createImage()) {
  return {
    dataset: { entryId: actorId },
    getAttribute(name) { return name === "data-entry-id" ? actorId : null; },
    querySelector() { return image; },
    image
  };
}
before(() => {
  hooks = new Map();
  actors = new Map();
  globalThis.game = {
    i18n: { localize: (key) => key },
    actors: { get: (id) => actors.get(id) },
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
    actors.set("actor-a", { id: "actor-a", documentName: "Actor" });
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
    cleanup();
    assert.equal(hooks.has("getActorContextOptions"), false);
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
    const preview = { style: {} };
    const root = {
      querySelector(selector) {
        if (selector === ".many-tweaks-portrait-preview img") return preview;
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
          return null;
        }
      }
    });
    assert.equal(result, null);
    assert.equal(preview.style.transform, "scale(2.1)");
    assert.equal(preview.style.objectPosition, "30% 70%");
    assert.equal(preview.style.transformOrigin, "30% 70%");
    assert.equal(preview.style.clipPath, "inset(36.67% 36.67% 15.71% 15.71%)");
    assert.deepEqual(previewValues, [
      { zoom: 1.4, x: 30, y: 70 },
      { zoom: 2.1, x: 30, y: 70 },
      null
    ]);
  });

  it("returns null when the editor is cancelled", async () => {
    assert.equal(await promptPortraitAdjustment({ name: "Hero" }, {
      DialogV2: { prompt: async () => null }
    }), null);
  });
});
