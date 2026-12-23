import { registerSettings } from "./core/settings.js";
import { featureManager } from "./core/feature-manager.js";
import { registerFeatures } from "./features/index.js";
import { checkFoundryCompatibility } from "./core/compatibility.js";
import { logger } from "./core/logger.js";

registerFeatures(featureManager);

Hooks.once("init", () => {
  logger.info("Registering module settings.");
  registerSettings();
});

Hooks.once("setup", () => {
  if (!checkFoundryCompatibility()) return;
  logger.info("Starting enabled features.");
  featureManager.initialize();
});

Hooks.once("ready", () => {
  const active = featureManager.getActiveFeatureIds();
  const registered = featureManager.getFeatures().length;
  logger.info(`Ready. ${active.length}/${registered} feature(s) active.`);
  if (active.length > 0) logger.debug("Active features:", active);
});
