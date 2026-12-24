import assert from "node:assert/strict";
import { before, describe, it } from "node:test";

let registerSettings;
let featureManager;
let registeredMenus;

before(async () => {
  class ApplicationV2 {}
  const HandlebarsApplicationMixin = (Base) => class extends Base {};
  class FontConfig {}

  globalThis.foundry = {
    applications: {
      api: { ApplicationV2, HandlebarsApplicationMixin },
      settings: { menus: { FontConfig } }
    }
  };
  registeredMenus = [];
  globalThis.game = {
    settings: {
      registerMenu(_moduleId, key, definition) {
        registeredMenus.push({ key, definition });
      },
      register() {}
    }
  };
  globalThis.Hooks = {
    on(name) { return name; },
    off() {}
  };

  ({ featureManager } = await import("../scripts/core/feature-manager.js"));
  ({ registerSettings } = await import("../scripts/core/settings.js"));
});

describe("Many Tweaks settings menu registration order", () => {
  it("registers Configure Features before feature-specific settings and Custom Fonts", () => {
    featureManager.register({
      id: "settings-order-test",
      name: "Test feature",
      hint: "Test",
      scope: "world",
      defaultEnabled: false,
      enable() {},
      registerSettings() {
        game.settings.registerMenu("many-tweaks", "feature-specific-test", {
          name: "Feature-specific settings",
          label: "Configure",
          type: class FeatureSettings {}
        });
      }
    });

    registerSettings();

    assert.deepEqual(registeredMenus.map(({ key }) => key), [
      "settings",
      "feature-specific-test",
      "custom-fonts"
    ]);
    assert.equal(registeredMenus[0].definition.type.name, "ManyTweaksSettingsApp");
    assert.equal(registeredMenus[0].definition.restricted, false);
  });
});
