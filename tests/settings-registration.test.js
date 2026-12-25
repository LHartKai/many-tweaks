import assert from "node:assert/strict";
import { before, describe, it } from "node:test";

let registerSettings;
let registerFeatures;
let featureManager;
let registeredSettings;
let registeredMenus;

before(async () => {
  class ApplicationV2 {}
  const HandlebarsApplicationMixin = (Base) => class extends Base {};

  class FontConfig {
    static SETTING = "fonts";
    static async loadFont() { return true; }
  }
  globalThis.foundry = {
    applications: {
      api: { ApplicationV2, HandlebarsApplicationMixin },
      settings: { menus: { FontConfig } }
    }
  };
  registeredSettings = [];
  registeredMenus = [];
  globalThis.game = {
    settings: {
      register(moduleId, key, definition) {
        registeredSettings.push({ moduleId, key, definition });
      },
      registerMenu(moduleId, key, definition) {
        registeredMenus.push({ moduleId, key, definition });
      }
    }
  };
  globalThis.Hooks = {
    on(name) { return name; },
    off() {}
  };

  ({ featureManager } = await import("../scripts/core/feature-manager.js"));
  ({ registerFeatures } = await import("../scripts/features/index.js"));
  ({ registerSettings } = await import("../scripts/core/settings.js"));

  registerFeatures(featureManager);
  registerSettings();
});

describe("Many Tweaks native module settings", () => {
  it("registers Foundry native FontConfig as the GM-only Custom Fonts submenu", () => {
    assert.deepEqual(registeredMenus.map(({ key }) => key), ["custom-fonts"]);
    const menu = registeredMenus[0];
    assert.equal(menu.moduleId, "many-tweaks");
    assert.equal(menu.definition.type, globalThis.foundry.applications.settings.menus.FontConfig);
    assert.equal(menu.definition.restricted, true);
    assert.equal(menu.definition.icon, "fa-solid fa-font");
  });

  it("registers every feature activation as a native Boolean setting", () => {
    const features = featureManager.getFeatures();
    assert.deepEqual(
      features.map((feature) => feature.id).sort(),
      ["batch-select", "better-thumbnails-display", "configuration-organizer"]
    );

    for (const feature of features) {
      const registration = registeredSettings.find(({ moduleId, key }) =>
        moduleId === "many-tweaks" && key === feature.settingKey
      );
      assert.ok(registration, `missing setting for ${feature.id}`);
      assert.equal(registration.definition.config, true, `${feature.id} must appear in native settings`);
      assert.equal(registration.definition.type, Boolean, `${feature.id} must remain Boolean`);
      assert.equal(registration.definition.default, false, `${feature.id} must default to false`);
      assert.equal(registration.definition.scope, "client");
      assert.equal(typeof registration.definition.onChange, "function");
    }
  });

  it("keeps feature-specific data settings hidden from the native activation list", () => {
    const featureSettingKeys = new Set(
      featureManager.getFeatures().map((feature) => feature.settingKey)
    );
    const auxiliarySettings = registeredSettings.filter(({ key }) => !featureSettingKeys.has(key));

    assert.deepEqual(
      auxiliarySettings.map(({ key }) => key).sort(),
      ["actor-sidebar-portrait-adjustments", "configuration-organizer-layout"]
    );
    for (const registration of auxiliarySettings) {
      assert.equal(registration.definition.config, false);
      assert.equal(registration.definition.type, Object);
    }
  });
});
