import { chatTimeTooltip } from "./tweaks/chat-time-tooltip.js";
import { clickAnywhereCloseMainMenu } from "./tweaks/click-anywhere-close-main-menu.js";
import { disguiseUnreachableLinksFeature } from "./tweaks/disguise-unreachable-links.js";
import { batchSelect } from "./tweaks/batch-select.js";
import { oneJournalHandout } from "./tweaks/one-journal-handout.js";
import { dualMonitorSupport } from "./tweaks/dual-monitor-support.js";
import { folderClearing } from "./tweaks/folder-clearing.js";
import { addedModuleInformation } from "./tweaks/added-module-information.js";
import { configurationOrganizer } from "./tweaks/configuration-organizer.js";
import { betterThumbnailsDisplay } from "./core-css/better-thumbnails-display.js";
import { textEditorLayout } from "./text-editor/text-editor-layout.js";

export function registerFeatures(manager) {
  manager.register(chatTimeTooltip);
  manager.register(clickAnywhereCloseMainMenu);
  manager.register(disguiseUnreachableLinksFeature);
  manager.register(batchSelect);
  manager.register(oneJournalHandout);
  manager.register(dualMonitorSupport);
  manager.register(folderClearing);
  manager.register(betterThumbnailsDisplay);
  manager.register(addedModuleInformation);
  manager.register(configurationOrganizer);
  manager.register(textEditorLayout);
}
