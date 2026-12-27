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


  it("registers the Self Only visibility option directly after its parent feature toggle", () => {
    const moduleSettings = registeredSettings.filter(({ moduleId }) => moduleId === "many-tweaks");
    const parentIndex = moduleSettings.findIndex(({ key }) => key === "feature-private-messages");
    const childIndex = moduleSettings.findIndex(({ key }) => key === "hide-self-only-from-others");
    const ghostDiceIndex = moduleSettings.findIndex(({ key }) => key === "apply-private-message-rules-to-ghost-dice");

    assert.ok(parentIndex >= 0, "missing Private Messages parent setting");
    assert.equal(childIndex, parentIndex + 1, "the first child setting must be registered directly beneath its parent");
    assert.equal(ghostDiceIndex, childIndex + 1, "the Ghost Dice child setting must follow the Self Only child setting");

    const child = moduleSettings[childIndex];
    assert.equal(child.definition.config, true);
    assert.equal(child.definition.type, Boolean);
    assert.equal(child.definition.default, false);
    assert.equal(child.definition.scope, "client", "the explicitly personal Self Only visibility preference remains per GM");

    const ghostDiceChild = moduleSettings[ghostDiceIndex];
    assert.equal(ghostDiceChild.definition.config, true);
    assert.equal(ghostDiceChild.definition.type, Boolean);
    assert.equal(ghostDiceChild.definition.default, true);
    assert.equal(ghostDiceChild.definition.scope, "world");

    const parent = moduleSettings[parentIndex];
    assert.equal(parent.definition.scope, "world", "Private Messages activation must be shared by all clients");
  });

  it("keeps feature-specific data settings hidden from the native activation list", () => {
    const featureSettingKeys = new Set(
      featureManager.getFeatures().map((feature) => feature.settingKey)
    );
    const auxiliarySettings = registeredSettings.filter(({ key }) =>
      !featureSettingKeys.has(key) && !["hide-self-only-from-others", "apply-private-message-rules-to-ghost-dice"].includes(key)
    );

    assert.deepEqual(
      auxiliarySettings.map(({ key }) => key).sort(),
      ["actor-sheet-image-adjustments", "actor-sidebar-portrait-adjustments", "configuration-organizer-layout"]
    );
    for (const registration of auxiliarySettings) {
      assert.equal(registration.definition.config, false);
      assert.equal(registration.definition.type, Object);
    }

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
