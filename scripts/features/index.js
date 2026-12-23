import { chatTimeTooltip } from "./tweaks/chat-time-tooltip.js";

export function registerFeatures(manager) {
  manager.register(chatTimeTooltip);
}
