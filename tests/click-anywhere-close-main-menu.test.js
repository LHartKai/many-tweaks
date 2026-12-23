import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { closeMainMenuOnPrimaryClick } from "../scripts/features/tweaks/click-anywhere-close-main-menu.js";

describe("Click Anywhere to Close Main Menu", () => {
  it("closes the menu after a primary-button click anywhere on the screen", () => {
    let closeCount = 0;
    const menu = {
      rendered: true,
      close() {
        closeCount += 1;
        return Promise.resolve();
      }
    };

    const requested = closeMainMenuOnPrimaryClick({ button: 0 }, menu);

    assert.equal(requested, true);
    assert.equal(closeCount, 1);
  });

  it("does nothing when the menu is not rendered", () => {
    let closeCount = 0;
    const menu = {
      rendered: false,
      close() {
        closeCount += 1;
      }
    };

    const requested = closeMainMenuOnPrimaryClick({ button: 0 }, menu);

    assert.equal(requested, false);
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

    const requested = closeMainMenuOnPrimaryClick({ button: 2 }, menu);

    assert.equal(requested, false);
    assert.equal(closeCount, 0);
  });

  it("safely ignores a missing menu or missing close method", () => {
    assert.equal(closeMainMenuOnPrimaryClick({ button: 0 }, null), false);
    assert.equal(closeMainMenuOnPrimaryClick({ button: 0 }, {}), false);
    assert.equal(
      closeMainMenuOnPrimaryClick({ button: 0 }, { rendered: true, close: null }),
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
      (error) => {
        reportedError = error;
      }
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
      (error) => {
        reportedError = error;
      }
    );

    await new Promise((resolve) => setImmediate(resolve));

    assert.equal(requested, true);
    assert.equal(reportedError, expectedError);
  });

  it("does not close the menu for synthetic keyboard activation without a primary button", () => {
    let closeCount = 0;
    const menu = {
      rendered: true,
      close() {
        closeCount += 1;
      }
    };

    const requested = closeMainMenuOnPrimaryClick({}, menu);

    assert.equal(requested, false);
    assert.equal(closeCount, 0);
  });
});
