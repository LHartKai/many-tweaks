import { batchSelect } from "./tweaks/batch-select.js";
import { actorSheetImageAdjustment } from "./tweaks/actor-sheet-image-adjustment.js";
import { easyPrototypeToken } from "./tweaks/easy-prototype-token.js";
import { actorTypeFilteringAndSearch } from "./tweaks/actor-type-filtering-and-search.js";
import { configurationOrganizer } from "./tweaks/configuration-organizer.js";
import { privateMessages } from "./tweaks/private-messages.js";
import { betterThumbnailsDisplay } from "./core-css/better-thumbnails-display.js";

export function registerFeatures(manager) {
  manager.register(batchSelect);
  manager.register(actorSheetImageAdjustment);
  manager.register(easyPrototypeToken);
  manager.register(actorTypeFilteringAndSearch);
  manager.register(betterThumbnailsDisplay);
  manager.register(configurationOrganizer);
  manager.register(privateMessages);
}
