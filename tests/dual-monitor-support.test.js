import assert from "node:assert/strict";
import { before, describe, it } from "node:test";

let featureApi;
let preferredSide = "left";
let registeredSettings = [];

class StringField {
  constructor(options = {}) {
    this.options = options;
  }
}

class ApplicationV2 {
  constructor({
    left = 0,
    width = 600,
    scale = 1,
    hasFrame = true,
    viewportWidth = 2000
  } = {}) {
    this.position = { left, width, scale };
    this.hasFrame = hasFrame;
    this.element = {
      style: { left: `${left}px` },
      ownerDocument: {
        defaultView: {
          innerWidth: viewportWidth,
          document: { documentElement: { clientWidth: viewportWidth } }
        }
      },
      getBoundingClientRect: () => ({ width: width * scale })
    };
  }

  setPosition(options = {}) {
    this.position = { ...this.position, ...options };
    this.element.style.left = `${this.position.left}px`;
    return this.position;
  }
}

class SettingsConfig extends ApplicationV2 {
  constructor(options = {}) {
    super(options);
    this.id = "settings-config";
    // Native ApplicationV2 starts with an unresolved left coordinate. On its
    // first position pass, _updatePosition centers the 780px SettingsConfig.
    this.position.left = undefined;
    this.element.style.left = "";
  }

  setPosition(options = {}) {
    Object.assign(this.position, options);
    const viewportWidth = this.element.ownerDocument.defaultView.innerWidth;
    const left = this.position.left
      ?? (viewportWidth - this.position.width * this.position.scale) / 2;
    this.position.left = left;
    this.element.style.left = left + "px";
    return this.position;
  }
}

before(async () => {
  globalThis.foundry = {
    applications: { api: { ApplicationV2 }, settings: { SettingsConfig } },
    data: { fields: { StringField } }
  };
  globalThis.game = {
    i18n: { localize: (key) => key },
    settings: {
      get(moduleId, key) {
        assert.equal(moduleId, "many-tweaks");
        assert.equal(key, "dual-monitor-side");
        return preferredSide;
      },
      register(moduleId, key, data) {
        registeredSettings.push({ moduleId, key, data });
      }
    }
  };
  featureApi = await import("../scripts/features/tweaks/dual-monitor-support.js");
});

describe("Dual Monitor Support — positioning calculation", () => {
  it("centers a dialog in the left half of a wide viewport", () => {
    assert.equal(featureApi.calculateDualMonitorLeft({
      viewportWidth: 2000,
      applicationWidth: 600,
      scale: 1,
      side: "left"
    }), 200);
  });

  it("centers a dialog in the right half of a wide viewport", () => {
    assert.equal(featureApi.calculateDualMonitorLeft({
      viewportWidth: 2000,
      applicationWidth: 600,
      scale: 1,
      side: "right"
    }), 1200);
  });

  it("accounts for ApplicationV2 scaling", () => {
    assert.equal(featureApi.calculateDualMonitorLeft({
      viewportWidth: 2000,
      applicationWidth: 600,
      scale: 1.5,
      side: "right"
    }), 1050);
  });

  it("clamps wide dialogs to the available viewport", () => {
    assert.equal(featureApi.calculateDualMonitorLeft({
      viewportWidth: 2000,
      applicationWidth: 1400,
      scale: 1,
      side: "right"
    }), 600);
  });

  it("returns null for disabled, invalid, or unusable dimensions", () => {
    assert.equal(featureApi.calculateDualMonitorLeft({
      viewportWidth: 2000,
      applicationWidth: 600,
      side: "none"
    }), null);
    assert.equal(featureApi.calculateDualMonitorLeft({
      viewportWidth: 0,
      applicationWidth: 600,
      side: "left"
    }), null);
    assert.equal(featureApi.calculateDualMonitorLeft({
      viewportWidth: 2000,
      applicationWidth: 0,
      side: "left"
    }), null);
  });
});

describe("Dual Monitor Support — automatic positioning rules", () => {
  it("only targets new framed applications with no explicit position", () => {
    assert.equal(featureApi.shouldAutoPositionApplication({
      options: {},
      previousPosition: { left: 0 },
      hasFrame: true,
      side: "left"
    }), true);
    assert.equal(featureApi.shouldAutoPositionApplication({
      options: { left: 125 },
      previousPosition: { left: 0 },
      hasFrame: true,
      side: "left"
    }), false);
    assert.equal(featureApi.shouldAutoPositionApplication({
      options: { left: 0 },
      previousPosition: { left: 0 },
      hasFrame: true,
      side: "left"
    }), false);
    assert.equal(featureApi.shouldAutoPositionApplication({
      options: {},
      previousPosition: { left: 300 },
      hasFrame: true,
      side: "left"
    }), false);
    assert.equal(featureApi.shouldAutoPositionApplication({
      options: {},
      previousPosition: { left: 0 },
      hasFrame: false,
      side: "left"
    }), false);
    assert.equal(featureApi.shouldAutoPositionApplication({
      options: {},
      previousPosition: { left: 0 },
      hasFrame: true,
      side: "right",
      isSettingsConfig: true
    }), false);
  });

  it("never repositions Foundry's native SettingsConfig, even when Dual Monitor is set to left or right", () => {
    for (const side of ["left", "right"]) {
      preferredSide = side;
      const cleanup = featureApi.dualMonitorSupport.enable();
      const application = new SettingsConfig({ width: 780, viewportWidth: 2000 });

      application.setPosition({});

      // Match Foundry's own ApplicationV2 centering: (2000 - 780) / 2.
      assert.equal(application.position.left, 610);
      assert.equal(application.element.style.left, "610px");
      cleanup();
    }
  });

  it("uses the application's own renderer viewport, not the global window", () => {
    preferredSide = "left";
    globalThis.window = { innerWidth: 4000 };
    const cleanup = featureApi.dualMonitorSupport.enable();
    const application = new ApplicationV2({ width: 400, viewportWidth: 1200 });

    application.setPosition({});

    assert.equal(application.position.left, 100);
    assert.equal(application.element.style.left, "100px");
    cleanup();
    delete globalThis.window;
  });

  it("supports the right half in a desktop-style Chromium renderer", () => {
    preferredSide = "right";
    const cleanup = featureApi.dualMonitorSupport.enable();
    const application = new ApplicationV2({ width: 600, viewportWidth: 2000 });

    application.setPosition({});

    assert.equal(application.position.left, 1200);
    assert.equal(application.element.style.left, "1200px");
    cleanup();
  });

  it("does not override explicit or previously assigned positions", () => {
    preferredSide = "right";
    const cleanup = featureApi.dualMonitorSupport.enable();
    const explicit = new ApplicationV2({ width: 600 });
    explicit.setPosition({ left: 125 });

    const existing = new ApplicationV2({ left: 250, width: 600 });
    existing.setPosition({});

    assert.equal(explicit.position.left, 125);
    assert.equal(existing.position.left, 250);
    cleanup();
  });
  it("preserves an explicit zero left after the application's first positioning", () => {
    preferredSide = "right";
    const cleanup = featureApi.dualMonitorSupport.enable();
    const application = new ApplicationV2({ width: 600 });
    application.setPosition({});
    assert.equal(application.position.left, 1200);

    application.setPosition({ left: 0 });
    assert.equal(application.position.left, 0);

    application.setPosition({ top: 80 });
    assert.equal(application.position.left, 0);
    cleanup();
  });



  it("becomes inert after deactivation even if another module wrapped it later", () => {
    preferredSide = "left";
    const cleanup = featureApi.dualMonitorSupport.enable();
    const ourWrapper = ApplicationV2.prototype.setPosition;
    const anotherModuleWrapper = function (...args) {
      return ourWrapper.apply(this, args);
    };
    ApplicationV2.prototype.setPosition = anotherModuleWrapper;

    cleanup();
    const application = new ApplicationV2({ width: 600 });
    application.setPosition({});

    assert.equal(application.position.left, 0);
    assert.equal(ApplicationV2.prototype.setPosition, anotherModuleWrapper);
    ApplicationV2.prototype.setPosition = ourWrapper;
  });

  it("ignores applications without a frame and restores the original method", () => {
    preferredSide = "left";
    const original = ApplicationV2.prototype.setPosition;
    const cleanup = featureApi.dualMonitorSupport.enable();
    const frameless = new ApplicationV2({ width: 600, hasFrame: false });

    frameless.setPosition({});

    assert.equal(frameless.position.left, 0);
    assert.notEqual(ApplicationV2.prototype.setPosition, original);
    cleanup();
    assert.equal(ApplicationV2.prototype.setPosition, original);
  });
});

describe("Dual Monitor Support — settings", () => {
  it("registers a client-side left/right/none setting", () => {
    registeredSettings = [];
    featureApi.registerDualMonitorSupportSettings();

    assert.equal(registeredSettings.length, 1);
    const setting = registeredSettings[0];
    assert.equal(setting.moduleId, "many-tweaks");
    assert.equal(setting.key, "dual-monitor-side");
    assert.equal(setting.data.scope, "client");
    assert.equal(setting.data.default, "none");
    assert.deepEqual(
      Object.keys(setting.data.type.options.choices),
      ["none", "left", "right"]
    );
  });
});
