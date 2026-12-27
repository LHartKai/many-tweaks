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
  globalThis.foundry = {
    applications: {
      api: { ApplicationV2, HandlebarsApplicationMixin },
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
  it("does not register a duplicate settings window or menu", () => {
    assert.deepEqual(registeredMenus, []);
  });

  it("registers every feature activation as a native Boolean setting", () => {
    const features = featureManager.getFeatures();
    assert.deepEqual(
      features.map((feature) => feature.id).sort(),
      ["actor-sheet-image-adjustment", "actor-type-filtering-and-search", "batch-select", "better-thumbnails-display", "configuration-organizer", "easy-prototype-token", "private-messages"]
    );

    for (const feature of features) {
      const registration = registeredSettings.find(({ moduleId, key }) =>
        moduleId === "many-tweaks" && key === feature.settingKey
      );
      assert.ok(registration, `missing setting for ${feature.id}`);
      assert.equal(registration.definition.config, true, `${feature.id} must appear in native settings`);
      assert.equal(registration.definition.type, Boolean, `${feature.id} must remain Boolean`);
      assert.equal(registration.definition.default, false, `${feature.id} must default to false`);
      assert.equal(registration.definition.scope, feature.scope);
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
      ["actor-sheet-image-adjustments", "actor-sidebar-portrait-adjustments", "configuration-organizer-layout", "private-messages-hide-other-self-only"]
    );
    const hiddenAuxiliarySettings = auxiliarySettings.filter(({ key }) =>
      key !== "private-messages-hide-other-self-only"
    );
    for (const registration of hiddenAuxiliarySettings) {
      assert.equal(registration.definition.config, false);
      assert.equal(registration.definition.type, Object);
    }

    const hideSelfOnly = auxiliarySettings.find(({ key }) =>
      key === "private-messages-hide-other-self-only"
    );
    assert.equal(hideSelfOnly.definition.config, true);
    assert.equal(hideSelfOnly.definition.type, Boolean);
    assert.equal(hideSelfOnly.definition.default, false);
    assert.equal(hideSelfOnly.definition.scope, "user");

    const organizerLayout = auxiliarySettings.find(({ key }) =>
      key === "configuration-organizer-layout"
    );
    assert.ok(organizerLayout);
    assert.equal(
      organizerLayout.definition.scope,
      "user",
      "Configuration Organizer folders must be isolated per user and world"
    );

    for (const key of ["actor-sheet-image-adjustments", "actor-sidebar-portrait-adjustments"]) {
      const registration = auxiliarySettings.find((setting) => setting.key === key);
      assert.equal(registration.definition.scope, "user", `${key} must be isolated per user and world`);
    }
  });
});
