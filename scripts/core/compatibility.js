import { logger } from "./logger.js";

export function checkFoundryCompatibility() {
  const version = String(game.version ?? game.release?.version ?? "");
  const majorVersion = Number.parseInt(version.split(".")[0], 10);

  if (!Number.isFinite(majorVersion)) {
    logger.warn("Could not determine the Foundry version. Continuing without a version check.");
    return true;
  }
  if (majorVersion < 14) {
    logger.error(`Many Tweaks requires Foundry VTT v14 or newer. Detected: ${version}`);
    return false;
  }
  if (majorVersion !== 14) {
    logger.warn(
      `Many Tweaks is currently verified for Foundry VTT v14. Detected: ${version}. Compatibility is not guaranteed.`
    );
  }
  return true;
}
