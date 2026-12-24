import assert from "node:assert/strict";
import { before, describe, it } from "node:test";
import {
  getNativeFontConfig,
  loadChangedFontDefinitions,
  registerCustomFontsRuntime,
  registerCustomFontsSettingsMenu
} from "../scripts/features/text-editor/custom-fonts.js";

let hooks;
let definitions;
let menuRegistration;
let loadedFonts;

before(() => {
  hooks = new Map();
  definitions = {};
  menuRegistration = null;
  loadedFonts = [];
  class FontConfig {
    static SETTING = "fonts";
    static async loadFont(family, definition) {
      loadedFonts.push([family, definition]);
      return true;
    }
  }
  globalThis.foundry = { applications: { settings: { menus: { FontConfig } } } };
  globalThis.game = {
    i18n: { localize: (key) => key },
    settings: {
      registerMenu(...args) { menuRegistration = args; },
      get(namespace, key) {
        assert.equal(namespace, "core");
        assert.equal(key, "fonts");
        return definitions;
      }
    }
  };
  globalThis.Hooks = {
    on(name, callback) { hooks.set(name, callback); return callback; },
    off(name, callback) {
      if (hooks.get(name) === callback) hooks.delete(name);
    }
  };
});

describe("Custom Fonts — module settings menu", () => {
  it("registers the native FontConfig as a GM-only submenu", () => {
    assert.equal(registerCustomFontsSettingsMenu(), true);
    assert.equal(menuRegistration[0], "many-tweaks");
    assert.equal(menuRegistration[1], "custom-fonts");
    assert.equal(menuRegistration[2].restricted, true);
    assert.equal(menuRegistration[2].type, getNativeFontConfig());
    assert.equal(menuRegistration[2].icon, "fa-solid fa-font");
  });
});

describe("Custom Fonts — dynamic world font loading", () => {
  it("loads only new and changed font definitions", async () => {
    const previous = {
      "Auralis Display": { editor: true, fonts: [{ urls: ["fonts/auralis.woff2"] }] },
      "Auralis Text": { editor: true, fonts: [{ urls: ["fonts/text.woff2"] }] }
    };
    const next = {
      ...previous,
      "Auralis Display": { editor: true, fonts: [{ urls: ["fonts/auralis-v2.woff2"] }] },
      "New Font": { editor: true, fonts: [{ urls: ["fonts/new.woff2"] }] }
    };
    const result = await loadChangedFontDefinitions(next, previous);
    assert.deepEqual(result.loaded.sort(), ["Auralis Display", "New Font"]);
    assert.deepEqual(result.failed, []);
    assert.equal(loadedFonts.length, 2);
  });

  it("continues loading when one font definition fails", async () => {
    class PartiallyFailingFontConfig {
      static async loadFont(family) {
        if (family === "Broken") throw new Error("invalid font URL");
        return true;
      }
    }
    const result = await loadChangedFontDefinitions({
      Broken: { editor: true, fonts: [{ urls: ["broken.woff2"] }] },
      Good: { editor: true, fonts: [{ urls: ["good.woff2"] }] },
      Invalid: null
    }, {}, PartiallyFailingFontConfig);
    assert.deepEqual(result.loaded, ["Good"]);
    assert.deepEqual(result.failed, ["Broken"]);
  });

  it("loads newly-saved definitions when core.fonts is updated", async () => {
    const cleanup = registerCustomFontsRuntime();
    await hooks.get("ready")();
    const before = loadedFonts.length;
    definitions = { "Newly Added": { editor: true, fonts: [{ urls: ["fonts/added.woff2"] }] } };
    await hooks.get("updateSetting")({ key: "core.fonts", id: "core.fonts" });
    assert.equal(loadedFonts.length, before + 1);
    assert.deepEqual(loadedFonts.at(-1), ["Newly Added", definitions["Newly Added"]]);
    cleanup();
    assert.equal(hooks.has("ready"), false);
    assert.equal(hooks.has("updateSetting"), false);
  });

  it("ignores unrelated setting updates", async () => {
    const cleanup = registerCustomFontsRuntime();
    const before = loadedFonts.length;
    await hooks.get("updateSetting")({ key: "core.theme", id: "core.theme" });
    assert.equal(loadedFonts.length, before);
    cleanup();
  });
});
