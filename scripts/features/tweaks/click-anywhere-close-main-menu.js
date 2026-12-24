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
    let active = true;
    const scheduleAfterDispatch = typeof globalThis.queueMicrotask === "function"
      ? globalThis.queueMicrotask.bind(globalThis)
      : (callback) => Promise.resolve().then(callback);

    const captureMenuState = (event) => {
      if (event?.button !== 0 || ui.menu?.rendered !== true) return;

      // Schedule after the complete click dispatch. Unlike a document bubble
      // listener, this still runs when an inner control calls stopPropagation().
      // The pre-click state prevents the hotbar menu button from closing a menu
      // that it has just opened during this same click.
      scheduleAfterDispatch(() => {
        if (!active) return;
        closeMainMenuOnPrimaryClick(
          event,
          ui.menu,
          (error) => {
            logger?.error?.("Could not close the main menu after a document click.", error);
          },
          true
        );
      });
    };

    const cleanup = () => {
      active = false;
      document.removeEventListener("click", captureMenuState, true);
    };
    addCleanup?.(cleanup);
    document.addEventListener("click", captureMenuState, true);
    return cleanup;
  }
});
