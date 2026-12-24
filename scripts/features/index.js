import { disguiseUnreachableLinksFeature } from "./tweaks/disguise-unreachable-links.js";
import { batchSelect } from "./tweaks/batch-select.js";
import { oneJournalHandout } from "./tweaks/one-journal-handout.js";
import { folderClearing } from "./tweaks/folder-clearing.js";
import { configurationOrganizer } from "./tweaks/configuration-organizer.js";
import { betterThumbnailsDisplay } from "./core-css/better-thumbnails-display.js";
import { textEditorLayout } from "./text-editor/text-editor-layout.js";

export function registerFeatures(manager) {
  manager.register(disguiseUnreachableLinksFeature);
  manager.register(batchSelect);
  manager.register(oneJournalHandout);
  manager.register(folderClearing);
  manager.register(betterThumbnailsDisplay);
  manager.register(configurationOrganizer);
  manager.register(textEditorLayout);
}
