import assert from "node:assert/strict";
import { before, describe, it } from "node:test";

let featureApi;
let hooks;
let renderOptions;

before(async () => {
  hooks = new Map();
  renderOptions = null;
  class ImagePopout {
    constructor(options) { renderOptions = options; }
    async render(force) { this.rendered = force; }
  }
  globalThis.foundry = {
    applications: { apps: { ImagePopout } },
    helpers: { media: { VideoHelper: { hasVideoExtension: (src) => /\.(mp4|webm)$/i.test(src) } } }
  };
  globalThis.game = { i18n: { localize: (key) => key } };
  globalThis.ui = { notifications: { info() {}, error() {} } };
  globalThis.Hooks = {
    on(name, callback) { hooks.set(name, callback); return 19; },
    off(name, id) { if (id === 19) hooks.delete(name); }
  };
  globalThis.document = {
    body: {
      classes: new Set(),
      classList: {
        add(value) { globalThis.document.body.classes.add(value); },
        remove(value) { globalThis.document.body.classes.delete(value); }
      }
    }
  };
  featureApi = await import("../scripts/features/core-css/better-thumbnails-display.js");
});

describe("Better Thumbnails Display — scene artwork", () => {
  it("prefers the initial level background and falls back to the Scene background", () => {
    assert.equal(featureApi.getSceneBackgroundSource({
      initialLevel: { background: { src: "levels/initial.webp" } },
      background: { src: "scene.webp" }
    }), "levels/initial.webp");
    assert.equal(featureApi.getSceneBackgroundSource({ background: { src: "scene.webp" } }), "scene.webp");
    assert.equal(featureApi.getSceneBackgroundSource({}), null);
  });

  it("recognizes video backgrounds", () => {
    assert.equal(featureApi.isVideoSource("maps/scene.webm"), true);
    assert.equal(featureApi.isVideoSource("maps/scene.webp"), false);
  });

  it("opens a static Scene background in Foundry ImagePopout", async () => {
    const scene = { uuid: "Compendium.pack.Scene.scene", name: "Old Town", background: { src: "maps/old-town.webp" } };
    const result = await featureApi.openSceneArtwork(scene);
    assert.equal(result.status, "opened");
    assert.equal(result.src, "maps/old-town.webp");
    assert.deepEqual(renderOptions, {
      src: "maps/old-town.webp", uuid: scene.uuid, shareable: true, window: { title: "Old Town" }
    });
  });
  it("loads a world Scene from a normal Collection.get method", async () => {
    const scene = { uuid: "Scene.world-scene", name: "World Scene", background: { src: "maps/world.webp" } };
    let requestedId = null;
    const app = {
      collection: {
        documentName: "Scene",
        get(id) { requestedId = id; return scene; }
      }
    };
    const { addSceneArtworkButtons } = featureApi;
    const button = {
      dataset: {},
      addEventListener(type, callback) { this.listener = callback; },
      setAttribute(name, value) { this[name] = value; },
      innerHTML: "",
      remove() {}
    };
    const row = {
      dataset: { entryId: "world-scene" },
      ownerDocument: { createElement: () => button },
      classList: { contains: () => false, add() {}, remove() {} },
      querySelector: () => null,
      append() {}
    };
    addSceneArtworkButtons(app, { querySelectorAll: () => [row] }, { error() {} });
    await button.listener({ preventDefault() {}, stopPropagation() {} });
    assert.equal(requestedId, "world-scene");
    assert.equal(renderOptions.src, "maps/world.webp");
  });

  it("generates a thumbnail before opening a video background", async () => {
    let thumbnailOptions = null;
    const scene = {
      uuid: "Compendium.pack.Scene.video", name: "Rainy City",
      background: { src: "maps/rainy-city.webm" },
      async createThumbnail(options) {
        thumbnailOptions = options;
        return { thumb: "data:image/webp;base64,preview" };
      }
    };
    const result = await featureApi.openSceneArtwork(scene);
    assert.deepEqual(thumbnailOptions, { width: 960, height: 540 });
    assert.equal(result.src, "data:image/webp;base64,preview");
    assert.equal(renderOptions.src, result.src);
  });

  it("returns a clear status when a Scene has no background artwork", async () => {
    assert.deepEqual(await featureApi.openSceneArtwork({ name: "Empty Scene" }), { status: "missing-image" });
  });
});

describe("Better Thumbnails Display — rendering lifecycle", () => {
  it("applies the CSS scope to an already-open detached window during activation", () => {
    const previousFoundry = globalThis.foundry;
    const mainDocument = globalThis.document;
    const detachedDocument = {
      body: {
        classes: new Set(),
        classList: {
          contains(value) { return detachedDocument.body.classes.has(value); },
          add(value) { detachedDocument.body.classes.add(value); },
          remove(value) { detachedDocument.body.classes.delete(value); }
        }
      }
    };
    const application = { element: { nodeType: 1, ownerDocument: detachedDocument } };
    globalThis.foundry = {
      applications: {
        apps: previousFoundry.applications.apps,
        api: { ApplicationV2: { *instances() { yield application; } } }
      },
      helpers: previousFoundry.helpers
    };
    const cleanup = featureApi.betterThumbnailsDisplay.enable({ logger: { error() {} } });
    assert.equal(detachedDocument.body.classes.has("many-tweaks-better-thumbnails"), true);
    hooks.get("closeApplicationV2")(application);
    assert.equal(detachedDocument.body.classes.has("many-tweaks-better-thumbnails"), false);
    cleanup();
    globalThis.foundry = previousFoundry;
    globalThis.document = mainDocument;
  });

  it("adds the visual class, decorates Scene compendium rows, and cleans up", async () => {
  it("applies the styling class to detached V2 FilePicker documents and releases it on close", () => {
    const mainDocument = globalThis.document;
    const detachedDocument = {
      body: {
        classes: new Set(),
        classList: {
          contains(value) { return detachedDocument.body.classes.has(value); },
          add(value) { detachedDocument.body.classes.add(value); },
          remove(value) { detachedDocument.body.classes.delete(value); }
        }
      }
    };
    const cleanup = featureApi.betterThumbnailsDisplay.enable({ logger: { error() {} } });
    const renderHook = hooks.get("renderApplicationV2");
    const closeHook = hooks.get("closeApplicationV2");
    const picker = { element: { ownerDocument: detachedDocument }, collection: null };

    renderHook(picker, { ownerDocument: detachedDocument, querySelectorAll: () => [] });
    assert.equal(detachedDocument.body.classes.has("many-tweaks-better-thumbnails"), true);
    closeHook(picker);
    assert.equal(detachedDocument.body.classes.has("many-tweaks-better-thumbnails"), false);
    cleanup();
    assert.equal(mainDocument.body.classes.has("many-tweaks-better-thumbnails"), false);
  });


    const bodyClasses = globalThis.document.body.classes;
    const cleanup = featureApi.betterThumbnailsDisplay.enable({ logger: { error() {} } });
    assert.equal(bodyClasses.has("many-tweaks-better-thumbnails"), true);
    const button = {
      dataset: {},
      addEventListener(type, callback) { this.listener = callback; },
      setAttribute(name, value) { this[name] = value; },
      innerHTML: ""
    };
    const row = {
      dataset: { entryId: "scene-1" },
      ownerDocument: { createElement: () => button },
      classList: { add(value) { this[value] = true; } },
      appended: [],
      querySelector() { return null; },
      append(element) {
        this.appended.push(element);
        element.remove = () => {
          this.appended = this.appended.filter((entry) => entry !== element);
        };
      }
    };
    const root = { querySelectorAll: () => [row] };
    const application = {
      collection: {
        documentName: "Scene",
        async getDocument(id) {
          assert.equal(id, "scene-1");
          return { name: "Test Scene", background: { src: "scene.webp" } };
        }
      }
    };
    const renderHook = hooks.get("renderApplicationV2");
    renderHook(application, {
      ...root, ownerDocument: globalThis.document, querySelectorAll: root.querySelectorAll
    });
    assert.equal(row.appended.length, 1);
    assert.equal(row.appended[0].dataset.action, "many-tweaks-scene-artwork");
    await row.appended[0].listener({ preventDefault() {}, stopPropagation() {} });
    assert.equal(renderOptions.src, "scene.webp");
    cleanup();
    assert.equal(row.appended.length, 0);
    assert.equal(bodyClasses.has("many-tweaks-better-thumbnails"), false);
    assert.equal(hooks.has("renderApplicationV1"), false);
    assert.equal(hooks.has("renderApplicationV2"), false);
    assert.equal(hooks.has("closeApplicationV1"), false);
    assert.equal(hooks.has("closeApplicationV2"), false);
  });
});
