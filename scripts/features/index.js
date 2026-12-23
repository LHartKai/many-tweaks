import { chatTimeTooltip } from "./tweaks/chat-time-tooltip.js";
import { clickAnywhereCloseMainMenu } from "./tweaks/click-anywhere-close-main-menu.js";
import { disguiseUnreachableLinksFeature } from "./tweaks/disguise-unreachable-links.js";
import { batchSelect } from "./tweaks/batch-select.js";

export function registerFeatures(manager) {
  manager.register(chatTimeTooltip);
  manager.register(clickAnywhereCloseMainMenu);
  manager.register(disguiseUnreachableLinksFeature);
  manager.register(batchSelect);
}
