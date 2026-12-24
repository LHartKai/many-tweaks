import { MODULE_ID } from "../../core/constants.js";

const SETTINGS = Object.freeze({
  SIDE: "dual-monitor-side"
});

const VALID_SIDES = new Set(["none", "left", "right"]);

function localize(key, fallback) {
  const value = game.i18n?.localize?.(key);
  return typeof value === "string" && value !== key ? value : fallback;
}

export function registerDualMonitorSupportSettings() {
  const { StringField } = foundry.data.fields;

  game.settings.register(MODULE_ID, SETTINGS.SIDE, {
    name: "MANY_TWEAKS.DualMonitorSupport.Settings.Side",
    hint: "MANY_TWEAKS.DualMonitorSupport.Settings.SideHint",
    scope: "client",
    config: true,
    default: "none",
    type: new StringField({
      blank: false,
      choices: {
        none: localize(
          "MANY_TWEAKS.DualMonitorSupport.Settings.None",
          "Normal centering"
        ),
        left: localize(
          "MANY_TWEAKS.DualMonitorSupport.Settings.Left",
          "Left"
        ),
        right: localize(
          "MANY_TWEAKS.DualMonitorSupport.Settings.Right",
          "Right"
        )
      }
    })
  });
}

/**
 * Calculate the left offset that centers an application in one half of the
 * current Foundry renderer viewport.
 *
 * Width and scale use CSS pixels, matching ApplicationPosition and
 * window.innerWidth in both browser Chromium and the desktop Electron client.
 *
 * @param {object} options
 * @param {number} options.viewportWidth
 * @param {number} options.applicationWidth Unscaled application width.
 * @param {number} [options.scale=1]
 * @param {"left"|"right"|"none"} options.side
 * @returns {number|null}
 */
export function calculateDualMonitorLeft({
  viewportWidth,
  applicationWidth,
  scale = 1,
  side
} = {}) {
  const viewport = Number(viewportWidth);
  const width = Number(applicationWidth);
  const zoom = Number(scale);

  if (!VALID_SIDES.has(side) || side === "none") return null;
  if (!Number.isFinite(viewport) || viewport <= 0) return null;
  if (!Number.isFinite(width) || width <= 0) return null;
  if (!Number.isFinite(zoom) || zoom <= 0) return null;

  const scaledWidth = width * zoom;
  const halfWidth = viewport / 2;
  const desiredLeft = side === "right"
    ? halfWidth + (halfWidth - scaledWidth) / 2
    : (halfWidth - scaledWidth) / 2;
  const maximumLeft = Math.max(viewport - scaledWidth, 0);

  return Math.min(Math.max(desiredLeft, 0), maximumLeft);
}

/**
 * Preserve explicit positioning and already-positioned applications.
 * A zero left offset is treated as the uninitialized position used by
 * Foundry's ApplicationV2 defaults, matching the reference behavior.
 */
/**
 * Detect that the current Foundry renderer is actually stretched horizontally
 * across an extended multi-screen workspace.
 *
 * Screen.isExtended alone only tells us that multiple displays are available.
 * Comparing the renderer viewport with the current screen's CSS-pixel width
 * avoids moving SettingsConfig when Foundry is still contained on one display.
 *
 * @param {object} options
 * @param {Screen|null|undefined} options.screen
 * @param {number} options.viewportWidth
 * @param {number} [options.minimumOverflow=32] Ignore small browser/UI rounding differences.
 * @returns {boolean}
 */
export function isHorizontallyExpandedAcrossScreens({
  screen,
  viewportWidth,
  minimumOverflow = 32
} = {}) {
  if (screen?.isExtended !== true) return false;

  const currentScreenWidth = Number(screen.width);
  const viewport = Number(viewportWidth);
  const tolerance = Number(minimumOverflow);

  if (!Number.isFinite(currentScreenWidth) || currentScreenWidth <= 0) return false;
  if (!Number.isFinite(viewport) || viewport <= 0) return false;
  if (!Number.isFinite(tolerance) || tolerance < 0) return false;

  return viewport > currentScreenWidth + tolerance;
}

export function shouldAutoPositionApplication({
  options,
  previousPosition,
  hasFrame,
  side,
  isSettingsConfig = false,
  isExpandedAcrossScreens = false
} = {}) {
  if (hasFrame !== true || !VALID_SIDES.has(side) || side === "none") return false;

  const hasExplicitLeft = options
    && Object.hasOwn(options, "left")
    && options.left !== undefined
    && options.left !== null;

  if (isSettingsConfig) {
    // SettingsConfig is eligible only while the actual Foundry viewport spans
    // horizontally across multiple displays. A cached native left value is
    // allowed when unchanged; a newly supplied left is an explicit position.
    if (!isExpandedAcrossScreens) return false;
    if (hasExplicitLeft && options.left !== previousPosition?.left) return false;
    return true;
  }

  if (hasExplicitLeft) return false;
  return previousPosition?.left === undefined || previousPosition?.left === null || previousPosition.left === 0;
}

function getApplicationWindow(application) {
  return application?.element?.ownerDocument?.defaultView ?? globalThis.window ?? null;
}

function getApplicationViewportWidth(application) {
  const ownerWindow = getApplicationWindow(application);
  const candidates = [
    ownerWindow?.innerWidth,
    ownerWindow?.document?.documentElement?.clientWidth
  ];

  return candidates
    .map(Number)
    .find((width) => Number.isFinite(width) && width > 0) ?? null;
}

function isSettingsConfigApplication(application) {
  const SettingsConfig = foundry.applications?.settings?.SettingsConfig;
  return (
    (typeof SettingsConfig === "function" && application instanceof SettingsConfig)
    || application?.id === "settings-config"
  );
}

function readPreferredSide() {
  try {
    const side = game.settings.get(MODULE_ID, SETTINGS.SIDE);
    return VALID_SIDES.has(side) ? side : "none";
  } catch {
    return "none";
  }
}

export const dualMonitorSupport = Object.freeze({
  id: "dual-monitor-support",
  category: "tweaks",
  scope: "client",
  defaultEnabled: false,
  requiresReload: false,
  name: "MANY_TWEAKS.Features.DualMonitorSupport.Name",
  hint: "MANY_TWEAKS.Features.DualMonitorSupport.Hint",
  registerSettings: registerDualMonitorSupportSettings,

  enable({ logger } = {}) {
    const ApplicationV2 = foundry.applications?.api?.ApplicationV2;
    const prototype = ApplicationV2?.prototype;
    const originalSetPosition = prototype?.setPosition;

    if (typeof originalSetPosition !== "function") {
      logger?.warn?.("Dual Monitor Support could not find ApplicationV2.setPosition.");
      return () => {};
    }

    let active = true;
    const explicitlyPositioned = new WeakSet();
    const automaticallyPositioned = new WeakSet();
    const automaticallyPositionedSettings = new Set();
    const wrappedSetPosition = function (...args) {
      if (!active) return originalSetPosition.apply(this, args);

      const options = args[0] ?? {};
      const previousPosition = this.position;
      const previousLeft = previousPosition?.left;
      const hasExplicitLeft = Object.hasOwn(options, "left")
        && options.left !== undefined
        && options.left !== null;
      const isSettingsConfig = isSettingsConfigApplication(this);

      // Foundry passes the cached native left value again when its SettingsConfig
      // singleton is reopened. Only a changed left indicates an explicit/manual
      // reposition; an unchanged cached value may adapt to a newly expanded view.
      if (hasExplicitLeft && (!isSettingsConfig || options.left !== previousLeft)) {
        explicitlyPositioned.add(this);
        automaticallyPositioned.delete(this);
        if (isSettingsConfig) automaticallyPositionedSettings.delete(this);
      }

      if (explicitlyPositioned.has(this)) {
        return originalSetPosition.apply(this, args);
      }

      const side = readPreferredSide();
      const viewportWidth = getApplicationViewportWidth(this);
      const ownerWindow = getApplicationWindow(this);
      const isExpandedAcrossScreens = isSettingsConfig
        && isHorizontallyExpandedAcrossScreens({
          screen: ownerWindow?.screen,
          viewportWidth
        });

      if (isSettingsConfig && (!isExpandedAcrossScreens || side === "none")) {
        // Restore native centering when the renderer returns to one display or
        // the user disables left/right placement. Do not leave the cached
        // singleton at a half-screen coordinate from the old viewport.
        if (automaticallyPositionedSettings.has(this)) {
          automaticallyPositioned.delete(this);
          automaticallyPositionedSettings.delete(this);
          if (this.element) {
            return originalSetPosition.call(this, { ...options, left: undefined });
          }
          if (this.position && typeof this.position === "object") {
            this.position.left = undefined;
          }
          return this.position;
        }
        return originalSetPosition.apply(this, args);
      }

      if (!isSettingsConfig && automaticallyPositioned.has(this)) {
        return originalSetPosition.apply(this, args);
      }

      const shouldAutoPosition = shouldAutoPositionApplication({
        options,
        previousPosition: { left: previousLeft },
        hasFrame: this.hasFrame,
        side,
        isSettingsConfig,
        isExpandedAcrossScreens
      });

      const result = originalSetPosition.apply(this, args);
      if (!shouldAutoPosition) return result;

      const position = this.position ?? result;
      const element = this.element;
      const configuredWidth = Number(position?.width);
      const requestedScale = options.scale === null
        ? 1
        : options.scale ?? position?.scale ?? 1;

      let applicationWidth = configuredWidth;
      let scale = Number(requestedScale);

      // Some ApplicationV2 implementations use width: "auto". In that case,
      // getBoundingClientRect already reports the scaled CSS-pixel width.
      if (!Number.isFinite(applicationWidth) || applicationWidth <= 0) {
        applicationWidth = Number(element?.getBoundingClientRect?.().width);
        scale = 1;
      }

      const left = calculateDualMonitorLeft({
        viewportWidth,
        applicationWidth,
        scale,
        side
      });

      if (left === null || !element?.style) return result;

      element.style.left = String(left) + "px";
      automaticallyPositioned.add(this);
      if (isSettingsConfig) automaticallyPositionedSettings.add(this);

      // ApplicationV2 exposes its current position as a mutable object. Keep
      // it in sync with the element style so later position updates retain it.
      if (this.position && typeof this.position === "object") {
        this.position.left = left;
      }
      if (result && typeof result === "object") result.left = left;

      return result;
    };

    prototype.setPosition = wrappedSetPosition;

    return () => {
      // If another module wrapped us later, leave its wrapper in place but make
      // ours a pass-through. Otherwise restore the original Foundry method.
      active = false;
      if (prototype.setPosition === wrappedSetPosition) {
        prototype.setPosition = originalSetPosition;
      }

      // SettingsConfig is cached by Foundry. Restore only instances that this
      // feature actually moved, so disabling the feature cannot leave the
      // singleton in a stale half-screen position. A manually moved instance
      // is removed from this set when its explicit position is detected.
      for (const application of automaticallyPositionedSettings) {
        try {
          automaticallyPositioned.delete(application);
          if (application.element) {
            originalSetPosition.call(application, { left: undefined });
          } else if (application.position && typeof application.position === "object") {
            application.position.left = undefined;
          }
        } catch (error) {
          logger?.warn?.("Could not restore native Game Settings positioning after disabling Dual Monitor Support.", error);
        }
      }
      automaticallyPositionedSettings.clear();
    };
  }
});
