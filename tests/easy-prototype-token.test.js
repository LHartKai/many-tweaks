import assert from "node:assert/strict";
import { describe, it } from "node:test";

import {
  EASY_PROTOTYPE_TOKEN_ACTION,
  easyPrototypeToken
} from "../scripts/features/tweaks/easy-prototype-token.js";

function createActorSheetV2Class() {
  class ActorSheetV2 {
    static DEFAULT_OPTIONS = {
      window: {
        controls: [
          {
            action: "configurePrototypeToken",
            icon: "fa-solid fa-user",
            label: "Configure Prototype Token",
            ownership: "OWNER"
          },
          {
            action: "showPortraitArtwork",
            icon: "fa-solid fa-image",
            label: "Show Portrait"
          }
        ]
      }
    };

    constructor(controls = ActorSheetV2.DEFAULT_OPTIONS.window.controls) {
      this.options = { window: { controls } };
      this.rendered = false;
    }

    _getHeaderControls() {
      return this.options.window.controls;
    }

    _getFrameButtons() {
      return [{ action: "native-frame-action", icon: "fa-solid fa-gear", label: "Native" }];
    }
  }

  return ActorSheetV2;
}

function enableFeature(ActorSheetV2) {
  globalThis.foundry = {
    applications: {
      sheets: { ActorSheetV2 },
      api: {}
    }
  };
  return easyPrototypeToken.enable({ logger: { warn() {} } });
}

describe("Easy Prototype Token", () => {
  it("moves the native Prototype Token action from the overflow menu to frame buttons", () => {
    const ActorSheetV2 = createActorSheetV2Class();
    const cleanup = enableFeature(ActorSheetV2);
    const sheet = new ActorSheetV2();

    const menuControls = sheet._getHeaderControls();
    assert.deepEqual(
      menuControls.map(({ action }) => action),
      ["showPortraitArtwork"]
    );

    // The sheet's native options are left untouched so the menu can be
    // restored exactly when the feature is disabled.
    assert.deepEqual(
      sheet.options.window.controls.map(({ action }) => action),
      ["configurePrototypeToken", "showPortraitArtwork"]
    );

    const frameButtons = sheet._getFrameButtons();
    assert.deepEqual(
      frameButtons.map(({ action }) => action),
      ["native-frame-action", EASY_PROTOTYPE_TOKEN_ACTION]
    );

    const tokenButton = frameButtons.find(({ action }) => action === EASY_PROTOTYPE_TOKEN_ACTION);
    assert.equal(tokenButton.icon, "fa-solid fa-user");
    assert.equal(tokenButton.label, "Configure Prototype Token");
    assert.equal(tokenButton.ownership, "OWNER");

    cleanup();
    assert.deepEqual(
      sheet._getHeaderControls().map(({ action }) => action),
      ["configurePrototypeToken", "showPortraitArtwork"]
    );
    assert.deepEqual(
      sheet._getFrameButtons().map(({ action }) => action),
      ["native-frame-action"]
    );
  });

  it("supports ActorSheetV2 subclasses and does not duplicate an existing frame button", () => {
    const ActorSheetV2 = createActorSheetV2Class();
    class SystemActorSheet extends ActorSheetV2 {
      _getFrameButtons() {
        return [
          ...super._getFrameButtons(),
          {
            action: EASY_PROTOTYPE_TOKEN_ACTION,
            icon: "fa-solid fa-user",
            label: "Configure Prototype Token",
            ownership: "OWNER"
          }
        ];
      }
    }

    const cleanup = enableFeature(ActorSheetV2);
    const sheet = new SystemActorSheet();

    assert.equal(
      sheet._getFrameButtons().filter(({ action }) => action === EASY_PROTOTYPE_TOKEN_ACTION).length,
      1
    );

    cleanup();
  });

  it("restores inherited methods without leaving unnecessary overrides on ActorSheetV2", () => {
    class BaseApplication {
      _getFrameButtons() {
        return [];
      }
    }
    class ActorSheetV2 extends BaseApplication {
      static DEFAULT_OPTIONS = {
        window: {
          controls: [{
            action: EASY_PROTOTYPE_TOKEN_ACTION,
            icon: "fa-solid fa-user",
            label: "Configure Prototype Token"
          }]
        }
      };

      _getHeaderControls() {
        return this.options.window.controls;
      }
    }
    const hadOwnFrameMethod = Object.hasOwn(ActorSheetV2.prototype, "_getFrameButtons");
    const originalFrameMethod = ActorSheetV2.prototype._getFrameButtons;
    const cleanup = enableFeature(ActorSheetV2);

    assert.equal(Object.hasOwn(ActorSheetV2.prototype, "_getFrameButtons"), true);
    cleanup();
    assert.equal(Object.hasOwn(ActorSheetV2.prototype, "_getFrameButtons"), hadOwnFrameMethod);
    assert.equal(ActorSheetV2.prototype._getFrameButtons, originalFrameMethod);
  });
});
