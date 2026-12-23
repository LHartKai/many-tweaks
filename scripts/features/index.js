import { chatTimeTooltip } from "./tweaks/chat-time-tooltip.js";
import { clickAnywhereCloseMainMenu } from "./tweaks/click-anywhere-close-main-menu.js";

export function registerFeatures(manager) {
  manager.register(chatTimeTooltip);
  manager.register(clickAnywhereCloseMainMenu);
}
