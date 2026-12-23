import { chatTimeTooltip } from "./tweaks/chat-time-tooltip.js";
import { clickAnywhereCloseMainMenu } from "./tweaks/click-anywhere-close-main-menu.js";
import { disguiseUnreachableLinksFeature } from "./tweaks/disguise-unreachable-links.js";
import { batchSelect } from "./tweaks/batch-select.js";
import { oneJournalHandout } from "./tweaks/one-journal-handout.js";
import { dualMonitorSupport } from "./tweaks/dual-monitor-support.js";
import { folderClearing } from "./tweaks/folder-clearing.js";
import { addedModuleInformation } from "./tweaks/added-module-information.js";
import { betterThumbnailsDisplay } from "./core-css/better-thumbnails-display.js";
import { betterFolderStructure } from "./core-css/better-folder-structure.js";
import { customFonts } from "./text-editor/custom-fonts.js";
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
  manager.register(betterFolderStructure);
  manager.register(addedModuleInformation);
  manager.register(customFonts);
  manager.register(textEditorLayout);
}
