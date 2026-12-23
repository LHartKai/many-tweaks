/**
 * Request closure of Foundry's main menu after a primary-button click.
 *
 * The listener is attached to the document, so clicks anywhere in the game
 * viewport can dismiss the menu. It runs in the bubbling phase, allowing
 * the clicked control's own action to execute first.
 *
 * @param {MouseEvent} event
 * @param {object | null | undefined} menu The current ui.menu application.
 * @param {(error: unknown) => void} onError Error reporter.
 * @returns {boolean} Whether a close operation was requested.
 */
export function closeMainMenuOnPrimaryClick(event, menu, onError = () => {}) {
  if (event?.button !== 0) return false;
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

  enable({ logger } = {}) {
    const handleDocumentClick = (event) => {
      closeMainMenuOnPrimaryClick(event, ui.menu, (error) => {
        logger?.error?.("Could not close the main menu after a document click.", error);
      });
    };

    // Bubble phase is intentional: menu-item click handlers run before the menu closes.
    document.addEventListener("click", handleDocumentClick);

    return () => {
      document.removeEventListener("click", handleDocumentClick);
    };
  }
});
