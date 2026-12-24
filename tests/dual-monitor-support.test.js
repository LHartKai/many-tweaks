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
          screen: { isExtended: false, width: viewportWidth },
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

  setScreenLayout({ isExtended = false, screenWidth = 2000, viewportWidth = screenWidth } = {}) {
    const ownerWindow = this.element.ownerDocument.defaultView;
    ownerWindow.screen.isExtended = isExtended;
    ownerWindow.screen.width = screenWidth;
    ownerWindow.innerWidth = viewportWidth;
    ownerWindow.document.documentElement.clientWidth = viewportWidth;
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

describe("Dual Monitor Support — multi-screen detection", () => {
  it("requires the browser to report an extended display workspace", () => {
    assert.equal(featureApi.isHorizontallyExpandedAcrossScreens({
      screen: { isExtended: false, width: 1920 },
      viewportWidth: 3840
    }), false);
    assert.equal(featureApi.isHorizontallyExpandedAcrossScreens({
      screen: { isExtended: true, width: 1920 },
      viewportWidth: 3840
    }), true);
  });

  it("does not mistake an available second display for an expanded Foundry viewport", () => {
    assert.equal(featureApi.isHorizontallyExpandedAcrossScreens({
      screen: { isExtended: true, width: 1920 },
      viewportWidth: 1600
    }), false);
  });

  it("ignores small width differences caused by browser chrome or rounding", () => {
    assert.equal(featureApi.isHorizontallyExpandedAcrossScreens({
      screen: { isExtended: true, width: 1920 },
      viewportWidth: 1940
    }), false);
    assert.equal(featureApi.isHorizontallyExpandedAcrossScreens({
      screen: { isExtended: true, width: 1920 },
      viewportWidth: 1953
    }), true);
  });

  it("fails closed when display geometry is unavailable", () => {
    assert.equal(featureApi.isHorizontallyExpandedAcrossScreens({
      screen: { isExtended: true },
      viewportWidth: 3840
    }), false);
    assert.equal(featureApi.isHorizontallyExpandedAcrossScreens({
      screen: { isExtended: true, width: 1920 },
      viewportWidth: 0
    }), false);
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
    assert.equal(featureApi.shouldAutoPositionApplication({
      options: {},
      previousPosition: { left: 570 },
      hasFrame: true,
      side: "right",
      isSettingsConfig: true,
      isExpandedAcrossScreens: true
    }), true);
    assert.equal(featureApi.shouldAutoPositionApplication({
      options: { left: 570 },
      previousPosition: { left: 570 },
      hasFrame: true,
      side: "right",
      isSettingsConfig: true,
      isExpandedAcrossScreens: true
    }), true);
    assert.equal(featureApi.shouldAutoPositionApplication({
      options: { left: 777 },
      previousPosition: { left: 570 },
      hasFrame: true,
      side: "right",
      isSettingsConfig: true,
      isExpandedAcrossScreens: true
    }), false);
  });

  it("keeps native SettingsConfig centered when only one screen is available", () => {
    for (const side of ["left", "right"]) {
      preferredSide = side;
      const cleanup = featureApi.dualMonitorSupport.enable();
      const application = new SettingsConfig({ width: 780, viewportWidth: 2000 });
      application.setScreenLayout({ isExtended: false, screenWidth: 2000, viewportWidth: 2000 });

      application.setPosition({});

      assert.equal(application.position.left, 610);
      assert.equal(application.element.style.left, "610px");
      cleanup();
    }
  });

  it("positions SettingsConfig in the selected half only when the renderer spans multiple screens", () => {
    const expected = { left: 570, right: 2490 };
    for (const side of ["left", "right"]) {
      preferredSide = side;
      const cleanup = featureApi.dualMonitorSupport.enable();
      const application = new SettingsConfig({ width: 780, viewportWidth: 3840 });
      application.setScreenLayout({ isExtended: true, screenWidth: 1920, viewportWidth: 3840 });

      application.setPosition({});

      assert.equal(application.position.left, expected[side]);
      assert.equal(application.element.style.left, expected[side] + "px");
      cleanup();
    }
  });

  it("does not reposition SettingsConfig merely because a second display is connected", () => {
    preferredSide = "right";
    const cleanup = featureApi.dualMonitorSupport.enable();
    const application = new SettingsConfig({ width: 780, viewportWidth: 1600 });
    application.setScreenLayout({ isExtended: true, screenWidth: 1920, viewportWidth: 1600 });

    application.setPosition({});

    assert.equal(application.position.left, 410);
    cleanup();
  });

  it("does not reposition SettingsConfig across a wide single-screen viewport", () => {
    preferredSide = "right";
    const cleanup = featureApi.dualMonitorSupport.enable();
    const application = new SettingsConfig({ width: 780, viewportWidth: 3840 });
    application.setScreenLayout({ isExtended: false, screenWidth: 3840, viewportWidth: 3840 });

    application.setPosition({});

    assert.equal(application.position.left, 1530);
    cleanup();
  });

  it("adapts the cached native SettingsConfig when the renderer is expanded after its first opening", () => {
    preferredSide = "left";
    const cleanup = featureApi.dualMonitorSupport.enable();
    const application = new SettingsConfig({ width: 780, viewportWidth: 1920 });
    application.setScreenLayout({ isExtended: false, screenWidth: 1920, viewportWidth: 1920 });

    application.setPosition({});
    assert.equal(application.position.left, 570);

    application.setScreenLayout({ isExtended: true, screenWidth: 1920, viewportWidth: 3840 });
    preferredSide = "right";
    application.setPosition({ left: application.position.left });

    assert.equal(application.position.left, 2490);
    cleanup();
  });

  it("restores native centering when the side preference is changed to none on an expanded workspace", () => {
    preferredSide = "right";
    const cleanup = featureApi.dualMonitorSupport.enable();
    const application = new SettingsConfig({ width: 780, viewportWidth: 3840 });
    application.setScreenLayout({ isExtended: true, screenWidth: 1920, viewportWidth: 3840 });

    application.setPosition({});
    assert.equal(application.position.left, 2490);

    preferredSide = "none";
    application.setPosition({ left: application.position.left });

    assert.equal(application.position.left, 1530);
    cleanup();
  });

  it("restores a cached SettingsConfig to native centering when Dual Monitor Support is disabled", () => {
    preferredSide = "right";
    const cleanup = featureApi.dualMonitorSupport.enable();
    const application = new SettingsConfig({ width: 780, viewportWidth: 3840 });
    application.setScreenLayout({ isExtended: true, screenWidth: 1920, viewportWidth: 3840 });

    application.setPosition({});
    assert.equal(application.position.left, 2490);

    cleanup();

    assert.equal(application.position.left, 1530);
    assert.equal(application.element.style.left, "1530px");
  });

  it("clears the cached SettingsConfig coordinate when disabled after its window has closed", () => {
    preferredSide = "left";
    const cleanup = featureApi.dualMonitorSupport.enable();
    const application = new SettingsConfig({ width: 780, viewportWidth: 3840 });
    application.setScreenLayout({ isExtended: true, screenWidth: 1920, viewportWidth: 3840 });

    application.setPosition({});
    assert.equal(application.position.left, 570);

    application.element = null;
    cleanup();

    assert.equal(application.position.left, undefined);
  });

  it("restores native centering when the multi-screen workspace is no longer expanded", () => {
    preferredSide = "right";
    const cleanup = featureApi.dualMonitorSupport.enable();
    const application = new SettingsConfig({ width: 780, viewportWidth: 3840 });
    application.setScreenLayout({ isExtended: true, screenWidth: 1920, viewportWidth: 3840 });

    application.setPosition({});
    assert.equal(application.position.left, 2490);

    application.setScreenLayout({ isExtended: false, screenWidth: 1920, viewportWidth: 1920 });
    application.setPosition({ left: application.position.left });

    assert.equal(application.position.left, 570);
    cleanup();
  });

  it("preserves a manually moved SettingsConfig while the workspace is expanded", () => {
    preferredSide = "right";
    const cleanup = featureApi.dualMonitorSupport.enable();
    const application = new SettingsConfig({ width: 780, viewportWidth: 3840 });
    application.setScreenLayout({ isExtended: true, screenWidth: 1920, viewportWidth: 3840 });

    application.setPosition({});
    assert.equal(application.position.left, 2490);

    application.setPosition({ left: 777 });
    assert.equal(application.position.left, 777);

    application.setPosition({ top: 80 });
    assert.equal(application.position.left, 777);
    cleanup();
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
