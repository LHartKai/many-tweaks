import assert from "node:assert/strict";
import { before, describe, it } from "node:test";
import {
  addFontManagerEntry,
  customFonts,
  openNativeFontConfig
} from "../scripts/features/text-editor/custom-fonts.js";

let hookCallbacks;
let renderCount;

before(() => {
  hookCallbacks = new Map();
  renderCount = 0;
  globalThis.game = {
    user: { isGM: true },
    i18n: { localize: (key) => key }
  };
  globalThis.Hooks = {
    on(name, callback) { hookCallbacks.set(name, callback); return name; },
    off(name) { hookCallbacks.delete(name); }
  };
  globalThis.foundry = {
    applications: {
      settings: {
        menus: {
          FontConfig: class FontConfig {
            render(options) {
            assert.deepEqual(options, { force: true });
            renderCount += 1;
          }
          }
        }
      }
    }
  };
});

describe("Custom Fonts — native font manager", () => {
  it("adds a single GM-only action to the editor font dropdown", () => {
    const config = { fonts: { title: "Font", cssClass: "fonts", entries: [] } };
    assert.equal(addFontManagerEntry(config, { isGM: true }), true);
    assert.equal(addFontManagerEntry(config, { isGM: true }), false);
    assert.equal(config.fonts.entries.length, 1);
    assert.equal(config.fonts.entries[0].action, "many-tweaks-manage-custom-fonts");
    assert.equal(config.fonts.entries[0].group, 1);
    config.fonts.entries[0].cmd();
    assert.equal(renderCount, 1);
  });

  it("does not add the management action for players or without the native font dropdown", () => {
    const config = { fonts: { entries: [] } };
    assert.equal(addFontManagerEntry(config, { isGM: false }), false);
    assert.equal(config.fonts.entries.length, 0);
    assert.equal(addFontManagerEntry({}, { isGM: true }), false);
  });

  it("opens the native Foundry font manager when available", () => {
    assert.equal(openNativeFontConfig(), true);
    assert.equal(renderCount, 2);
  });

  it("catches synchronous errors while constructing or rendering the native font window", () => {
    const NativeFontConfig = globalThis.foundry.applications.settings.menus.FontConfig;
    globalThis.foundry.applications.settings.menus.FontConfig = class {
      render() { throw new Error("render failed"); }
    };
    assert.equal(openNativeFontConfig(), false);
    globalThis.foundry.applications.settings.menus.FontConfig = class {
      constructor() { throw new Error("constructor failed"); }
    };
    assert.equal(openNativeFontConfig(), false);
    globalThis.foundry.applications.settings.menus.FontConfig = NativeFontConfig;
  });

  it("does not fail when Foundry does not expose FontConfig", () => {
    const native = globalThis.foundry.applications.settings.menus.FontConfig;
    delete globalThis.foundry.applications.settings.menus.FontConfig;
    assert.equal(openNativeFontConfig(), false);
    globalThis.foundry.applications.settings.menus.FontConfig = native;
  });

  it("registers and removes its ProseMirror dropdown hook", () => {
    const cleanup = customFonts.enable();
    assert.equal(hookCallbacks.has("getProseMirrorMenuDropDowns"), true);
    cleanup();
    assert.equal(hookCallbacks.has("getProseMirrorMenuDropDowns"), false);
  });
});
