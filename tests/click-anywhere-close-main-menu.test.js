import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  clickAnywhereCloseMainMenu,
  closeMainMenuOnPrimaryClick
} from "../scripts/features/tweaks/click-anywhere-close-main-menu.js";

describe("Click Anywhere to Close Main Menu", () => {
  it("closes the menu after a primary-button click when it was open at click start", () => {
    let closeCount = 0;
    const menu = {
      rendered: true,
      close() {
        closeCount += 1;
        return Promise.resolve();
      }
    };

    const requested = closeMainMenuOnPrimaryClick({ button: 0 }, menu, () => {}, true);

    assert.equal(requested, true);
    assert.equal(closeCount, 1);
  });

  it("does not close a menu opened by the hotbar menu button during the same click", () => {
    let closeCount = 0;
    const menu = {
      rendered: false,
      close() {
        closeCount += 1;
        this.rendered = false;
      }
    };

    const requested = closeMainMenuOnPrimaryClick({ button: 0 }, menu, () => {}, false);
    menu.rendered = true; // Simulate the hotbar menu button opening the menu after capture.

    assert.equal(requested, false);
    assert.equal(closeCount, 0);
    assert.equal(menu.rendered, true);
  });

  it("does nothing when the menu was not rendered before the click", () => {
    let closeCount = 0;
    const menu = {
      rendered: true,
      close() {
        closeCount += 1;
      }
    };

    const requested = closeMainMenuOnPrimaryClick({ button: 0 }, menu, () => {}, false);

    assert.equal(requested, false);
    assert.equal(closeCount, 0);
  });

  it("does nothing when the menu is no longer rendered by the bubble phase", () => {
    let closeCount = 0;
    const menu = {
      rendered: false,
      close() {
        closeCount += 1;
      }
    };

    assert.equal(closeMainMenuOnPrimaryClick({ button: 0 }, menu, () => {}, true), false);
    assert.equal(closeCount, 0);
  });

  it("ignores non-primary clicks", () => {
    let closeCount = 0;
    const menu = {
      rendered: true,
      close() {
        closeCount += 1;
      }
    };

    assert.equal(closeMainMenuOnPrimaryClick({ button: 2 }, menu, () => {}, true), false);
    assert.equal(closeCount, 0);
  });

  it("safely ignores a missing menu or missing close method", () => {
    assert.equal(closeMainMenuOnPrimaryClick({ button: 0 }, null), false);
    assert.equal(closeMainMenuOnPrimaryClick({ button: 0 }, {}), false);
    assert.equal(
      closeMainMenuOnPrimaryClick({ button: 0 }, { rendered: true, close() {} }, () => {}, false),
      false
    );
  });

  it("reports synchronous errors thrown by the close method", () => {
    const expectedError = new Error("close failed");
    let reportedError = null;
    const menu = {
      rendered: true,
      close() {
        throw expectedError;
      }
    };

    const requested = closeMainMenuOnPrimaryClick(
      { button: 0 },
      menu,
      (error) => { reportedError = error; },
      true
    );

    assert.equal(requested, false);
    assert.equal(reportedError, expectedError);
  });

  it("reports rejected close operations without creating an unhandled rejection", async () => {
    const expectedError = new Error("async close failed");
    let reportedError = null;
    const menu = {
      rendered: true,
      close() {
        return Promise.reject(expectedError);
      }
    };

    const requested = closeMainMenuOnPrimaryClick(
      { button: 0 },
      menu,
      (error) => { reportedError = error; },
      true
    );

    await new Promise((resolve) => setImmediate(resolve));

    assert.equal(requested, true);
    assert.equal(reportedError, expectedError);
  });

  it("captures menu state before the click and removes both listeners on cleanup", () => {
    const listeners = new Map();
    let closeCount = 0;

    globalThis.document = {
      addEventListener(type, listener, capture = false) {
        listeners.set(`${type}:${capture}`, listener);
      },
      removeEventListener(type, listener, capture = false) {
        const key = `${type}:${capture}`;
        if (listeners.get(key) === listener) listeners.delete(key);
      }
    };
    globalThis.ui = {
      menu: {
        rendered: false,
        close() {
          closeCount += 1;
          this.rendered = false;
          return Promise.resolve();
        }
      }
    };

    const cleanup = clickAnywhereCloseMainMenu.enable({ logger: { error() {} } });
    const capture = listeners.get("click:true");
    const bubble = listeners.get("click:false");

    assert.equal(typeof capture, "function");
    assert.equal(typeof bubble, "function");

    const hotbarButtonClick = { button: 0 };
    capture(hotbarButtonClick);
    globalThis.ui.menu.rendered = true;
    bubble(hotbarButtonClick);

    assert.equal(closeCount, 0);
    assert.equal(globalThis.ui.menu.rendered, true);

    const outsideClick = { button: 0 };
    capture(outsideClick);
    bubble(outsideClick);

    assert.equal(closeCount, 1);
    cleanup();

    assert.equal(listeners.size, 0);
  });
});
