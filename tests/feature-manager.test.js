import assert from "node:assert/strict";
import { beforeEach, describe, it } from "node:test";
import { FeatureManager } from "../scripts/core/feature-manager.js";

let storedSettings;

beforeEach(() => {
  storedSettings = new Map();
  globalThis.game = {
    settings: {
      get: (_namespace, key) => storedSettings.get(key) ?? false
    }
  };
});

describe("FeatureManager registration", () => {
  it("accepts a valid feature and assigns a stable setting key", () => {
    const manager = new FeatureManager();
    const feature = manager.register({ id: "sample-feature", enable() {} });

    assert.equal(feature.id, "sample-feature");
    assert.equal(feature.settingKey, "feature-sample-feature");
    assert.equal(feature.scope, "client");
    assert.equal(feature.defaultEnabled, false);
    assert.equal(feature.requiresReload, false);
  });

  it("rejects invalid identifiers, duplicate identifiers, and unsupported scopes", () => {
    const manager = new FeatureManager();

    assert.throws(
      () => manager.register({ id: "Invalid Feature", enable() {} }),
      /Invalid feature id/
    );

    manager.register({ id: "unique-feature", enable() {} });
    assert.throws(
      () => manager.register({ id: "unique-feature", enable() {} }),
      /already registered/
    );
    assert.throws(
      () => manager.register({ id: "bad-scope", scope: "session", enable() {} }),
      /unsupported settings scope/
    );
  });

  it("requires an enable function", () => {
    const manager = new FeatureManager();
    assert.throws(
      () => manager.register({ id: "missing-enable" }),
      /must provide an enable/
    );
  });
});

describe("FeatureManager lifecycle", () => {
  it("leaves features disabled when their saved setting is false", () => {
    const manager = new FeatureManager();
    let enableCount = 0;

    manager.register({
      id: "disabled-feature",
      enable() {
        enableCount += 1;
      }
    });

    manager.initialize();

    assert.equal(enableCount, 0);
    assert.equal(manager.isActive("disabled-feature"), false);
    assert.equal(manager.getFeatureStatus("disabled-feature").status, "disabled");
  });

  it("activates features enabled in saved settings during initialization", () => {
    const manager = new FeatureManager();
    let enableCount = 0;
    storedSettings.set("feature-start-on", true);

    manager.register({
      id: "start-on",
      enable() {
        enableCount += 1;
      }
    });

    manager.initialize();

    assert.equal(enableCount, 1);
    assert.equal(manager.isActive("start-on"), true);
    assert.deepEqual(manager.getActiveFeatureIds(), ["start-on"]);
    assert.equal(manager.getFeatureStatus("start-on").status, "active");
  });

  it("activates and cleans up a feature when its setting changes", () => {
    const manager = new FeatureManager();
    let enableCount = 0;
    let cleanupCount = 0;

    manager.register({
      id: "toggle-feature",
      enable() {
        enableCount += 1;
        return () => {
          cleanupCount += 1;
        };
      }
    });

    manager.initialize();
    manager.onSettingChanged("toggle-feature", true);
    manager.onSettingChanged("toggle-feature", true);

    assert.equal(enableCount, 1);
    assert.equal(manager.isActive("toggle-feature"), true);

    manager.onSettingChanged("toggle-feature", false);
    manager.onSettingChanged("toggle-feature", false);

    assert.equal(cleanupCount, 1);
    assert.equal(manager.isActive("toggle-feature"), false);
  });

  it("rolls back registered cleanup callbacks when activation fails partway through", () => {
    const manager = new FeatureManager();
    let rollbackCount = 0;
    storedSettings.set("feature-partial-activation", true);
    manager.register({
      id: "partial-activation",
      enable({ addCleanup }) {
        addCleanup(() => { rollbackCount += 1; });
        throw new Error("activation failed");
      }
    });

    manager.initialize();

    assert.equal(rollbackCount, 1);
    assert.equal(manager.isActive("partial-activation"), false);
    assert.equal(manager.getFeatureStatus("partial-activation").status, "activation-error");
  });

  it("keeps a feature marked active when its cleanup fails", () => {
    const manager = new FeatureManager();
    storedSettings.set("feature-cleanup-fails", true);
    manager.register({
      id: "cleanup-fails",
      enable() {
        return () => { throw new Error("cleanup failed"); };
      }
    });
    manager.initialize();
    manager.onSettingChanged("cleanup-fails", false);

    assert.equal(manager.isActive("cleanup-fails"), true);
    assert.equal(manager.getFeatureStatus("cleanup-fails").status, "cleanup-error");
  });

  it("does not apply reload-required changes until the next initialization", () => {
    const manager = new FeatureManager();
    let enableCount = 0;

    manager.register({
      id: "reload-feature",
      requiresReload: true,
      enable() {
        enableCount += 1;
      }
    });

    manager.initialize();
    manager.onSettingChanged("reload-feature", true);
    assert.equal(enableCount, 0);
    assert.equal(manager.isActive("reload-feature"), false);
    assert.equal(manager.getFeatureStatus("reload-feature").status, "pending-reload-enable");

    storedSettings.set("feature-reload-feature", true);
    const nextSessionManager = new FeatureManager();
    nextSessionManager.register({
      id: "reload-feature",
      requiresReload: true,
      enable() {
        enableCount += 1;
      }
    });
    nextSessionManager.initialize();

    assert.equal(enableCount, 1);
    assert.equal(nextSessionManager.isActive("reload-feature"), true);
    assert.equal(nextSessionManager.getFeatureStatus("reload-feature").status, "active");
  });

  it("initializes only once", () => {
    const manager = new FeatureManager();
    let enableCount = 0;
    storedSettings.set("feature-once-only", true);

    manager.register({
      id: "once-only",
      enable() {
        enableCount += 1;
      }
    });

    manager.initialize();
    manager.initialize();

    assert.equal(enableCount, 1);
  });

  it("ignores setting changes until initialization has completed", () => {
    const manager = new FeatureManager();
    let enableCount = 0;

    manager.register({
      id: "before-init",
      enable() {
        enableCount += 1;
      }
    });

    manager.onSettingChanged("before-init", true);
    assert.equal(enableCount, 0);

    storedSettings.set("feature-before-init", true);
    manager.initialize();

    assert.equal(enableCount, 1);
  });
});
