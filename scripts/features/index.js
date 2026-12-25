import { batchSelect } from "./tweaks/batch-select.js";
import { configurationOrganizer } from "./tweaks/configuration-organizer.js";
import { betterThumbnailsDisplay } from "./core-css/better-thumbnails-display.js";

export function registerFeatures(manager) {
  manager.register(batchSelect);
  manager.register(betterThumbnailsDisplay);
  manager.register(configurationOrganizer);
}
