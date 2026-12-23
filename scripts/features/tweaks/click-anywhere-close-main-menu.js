/**
 * Request closure of Foundry's main menu only when it was already open
 * before the click began. This allows a macro or control to open the menu
 * during the same click without the document listener immediately closing it.
 *
 * @param {MouseEvent} event
 * @param {object | null | undefined} menu
 * @param {(error: unknown) => void} onError
 * @param {boolean} menuWasRenderedAtClickStart
 * @returns {boolean} Whether a close operation was requested.
 */
export function closeMainMenuOnPrimaryClick(
  event,
  menu,
  onError = () => {},
  menuWasRenderedAtClickStart = menu?.rendered === true
) {
  if (event?.button !== 0 || menuWasRenderedAtClickStart !== true) return false;
  if (menu?.rendered !== true || typeof menu.close !== "function") return false;

  try {
    const closing = menu.close();

    if (closing && typeof closing.then === "function") {
      Promise.resolve(closing).catch(onError);
    }

    return true;
  } catch (error) {
    onError(error);
    return false;
  }
}

export const clickAnywhereCloseMainMenu = Object.freeze({
  id: "click-anywhere-close-main-menu",
  category: "tweaks",
  scope: "client",
  defaultEnabled: false,
  requiresReload: false,
  name: "MANY_TWEAKS.Features.ClickAnywhereCloseMainMenu.Name",
  hint: "MANY_TWEAKS.Features.ClickAnywhereCloseMainMenu.Hint",

  enable({ logger, addCleanup } = {}) {
    const menuStateAtClickStart = new WeakMap();

    const captureMenuState = (event) => {
      menuStateAtClickStart.set(event, ui.menu?.rendered === true);
    };

    const handleDocumentClick = (event) => {
      const wasRendered = menuStateAtClickStart.get(event) === true;
      menuStateAtClickStart.delete(event);

      closeMainMenuOnPrimaryClick(
        event,
        ui.menu,
        (error) => {
          logger?.error?.("Could not close the main menu after a document click.", error);
        },
        wasRendered
      );
    };

    // Capture the pre-click state, then close in the bubble phase so the
    // clicked control's own action can run first. The hotbar menu button can safely open
    // the menu from the same click that previously left it closed.
    const cleanup = () => {
      document.removeEventListener("click", captureMenuState, true);
      document.removeEventListener("click", handleDocumentClick);
    };
    addCleanup?.(cleanup);
    document.addEventListener("click", captureMenuState, true);
    document.addEventListener("click", handleDocumentClick);
    return cleanup;
  }
});
