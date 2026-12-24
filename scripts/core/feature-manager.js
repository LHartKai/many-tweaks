import { MODULE_ID, getFeatureSettingKey } from "./constants.js";
import { logger } from "./logger.js";

const VALID_SCOPES = new Set(["client", "world"]);
const FEATURE_ID_PATTERN = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

export class FeatureManager {
  #features = new Map();
  #active = new Map();
  #initialized = false;
  #runtimeStatus = new Map();

  register(feature) {
    if (!feature || typeof feature !== "object") {
      throw new TypeError("A feature definition must be an object.");
    }

    const { id, enable } = feature;

    if (typeof id !== "string" || !FEATURE_ID_PATTERN.test(id)) {
      throw new TypeError(`Invalid feature id: ${String(id)}`);
    }
    if (this.#features.has(id)) {
      throw new Error(`Feature "${id}" is already registered.`);
    }
    if (typeof enable !== "function") {
      throw new TypeError(`Feature "${id}" must provide an enable(context) function.`);
    }

    const scope = feature.scope ?? "client";
    if (!VALID_SCOPES.has(scope)) {
      throw new TypeError(`Feature "${id}" has an unsupported settings scope: ${scope}`);
    }

    const normalized = Object.freeze({
      ...feature,
      scope,
      settingKey: getFeatureSettingKey(id),
      defaultEnabled: feature.defaultEnabled ?? false,
      requiresReload: feature.requiresReload ?? false,
      category: feature.category ?? "tweaks"
    });

    this.#features.set(id, normalized);
    this.#runtimeStatus.set(id, { status: "not-initialized", error: null });
    return normalized;
  }

  getFeature(id) {
    return this.#features.get(id) ?? null;
  }

  getFeatures() {
    return [...this.#features.values()];
  }

  getActiveFeatureIds() {
    return [...this.#active.keys()];
  }

  isActive(id) {
    return this.#active.has(id);
  }

  /**
   * Return the runtime state independently from the saved user preference.
   * This is especially important when activation fails or a reload is pending.
   */
  getFeatureStatus(id) {
    const state = this.#runtimeStatus.get(id);
    return state ? { ...state } : { status: "unknown", error: null };
  }

  #setStatus(id, status, error = null) {
    this.#runtimeStatus.set(id, {
      status,
      error: error instanceof Error ? error.message : error == null ? null : String(error)
    });
  }

  initialize() {
    if (this.#initialized) return;
    this.#initialized = true;

    for (const feature of this.#features.values()) {
      let enabled = false;
      try {
        enabled = game.settings.get(MODULE_ID, feature.settingKey) === true;
      } catch (error) {
        logger.error(`Could not read setting for feature "${feature.id}".`, error);
        this.#setStatus(feature.id, "activation-error", error);
        continue;
      }
      if (enabled) this.#activate(feature);
      else this.#setStatus(feature.id, "disabled");
    }
  }

  onSettingChanged(id, enabled) {
    const feature = this.#features.get(id);
    if (!feature || !this.#initialized) return;

    // A reload-required feature must not be half-applied to the current session.
    // Surface the pending saved change separately from what is still running.
    if (feature.requiresReload) {
      this.#setStatus(id, enabled === true ? "pending-reload-enable" : "pending-reload-disable");
      return;
    }

    if (enabled === true) this.#activate(feature);
    else this.#deactivate(feature);
  }

  #activate(feature) {
    if (this.#active.has(feature.id)) {
      this.#setStatus(feature.id, "active");
      return true;
    }

    const rollbackCleanups = [];
    const context = Object.freeze({
      moduleId: MODULE_ID,
      featureId: feature.id,
      settingKey: feature.settingKey,
      logger,
      addCleanup: (cleanup) => {
        if (typeof cleanup !== "function") throw new TypeError("A registered activation cleanup must be a function.");
        rollbackCleanups.push(cleanup);
        return cleanup;
      }
    });

    try {
      const cleanup = feature.enable(context);

      if (cleanup && typeof cleanup.then === "function") {
        Promise.resolve(cleanup).catch((error) => {
          logger.error(`Async activation rejected for feature "${feature.id}".`, error);
        });
        throw new TypeError(
          `Feature "${feature.id}" returned a Promise. Feature activation must be synchronous.`
        );
      }
      if (cleanup !== undefined && typeof cleanup !== "function") {
        throw new TypeError(
          `Feature "${feature.id}" must return a cleanup function or undefined.`
        );
      }

      this.#active.set(feature.id, cleanup ?? null);
      this.#setStatus(feature.id, "active");
      logger.info(`Enabled: ${feature.id}`);
      return true;
    } catch (error) {
      for (const rollback of rollbackCleanups.reverse()) {
        try {
          const result = rollback();
          if (result && typeof result.then === "function") {
            Promise.resolve(result).catch((cleanupError) => {
              logger.error(`Async rollback rejected for feature "${feature.id}".`, cleanupError);
            });
            logger.error(`Rollback for feature "${feature.id}" must be synchronous.`);
          }
        } catch (cleanupError) {
          logger.error(`Could not roll back partial activation of feature "${feature.id}".`, cleanupError);
        }
      }
      this.#setStatus(feature.id, "activation-error", error);
      logger.error(`Failed to enable feature "${feature.id}".`, error);
      return false;
    }
  }

  #deactivate(feature) {
    if (!this.#active.has(feature.id)) {
      this.#setStatus(feature.id, "disabled");
      return true;
    }
    const cleanup = this.#active.get(feature.id);

    try {
      const result = typeof cleanup === "function"
        ? cleanup()
        : feature.disable?.();

      if (result && typeof result.then === "function") {
        Promise.resolve(result).catch((error) => {
          logger.error(`Async cleanup rejected for feature "${feature.id}".`, error);
        });
        throw new TypeError(
          `Feature "${feature.id}" returned a Promise during cleanup. Cleanup must be synchronous.`
        );
      }

      logger.info(`Disabled: ${feature.id}`);
      this.#active.delete(feature.id);
      this.#setStatus(feature.id, "disabled");
      return true;
    } catch (error) {
      this.#setStatus(feature.id, "cleanup-error", error);
      logger.error(`Failed to clean up feature "${feature.id}". It remains marked active.`, error);
      return false;
    }
  }
}

export const featureManager = new FeatureManager();
