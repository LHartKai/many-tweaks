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
export function shouldAutoPositionApplication({
  options,
  previousPosition,
  hasFrame,
  side,
  isSettingsConfig = false
} = {}) {
  // Foundry caches game.settings.sheet as a singleton. Its native position
  // must remain controlled by CategoryBrowser/ApplicationV2, regardless of
  // the Dual Monitor preference or the Configuration Organizer state.
  if (isSettingsConfig) return false;
  if (hasFrame !== true || !VALID_SIDES.has(side) || side === "none") return false;
  if (options && Object.hasOwn(options, "left") && options.left !== undefined && options.left !== null) return false;
  return previousPosition?.left === undefined || previousPosition?.left === null || previousPosition.left === 0;
}

function getApplicationViewportWidth(application) {
  const ownerWindow = application?.element?.ownerDocument?.defaultView;
  const candidates = [
    ownerWindow?.innerWidth,
    ownerWindow?.document?.documentElement?.clientWidth,
    globalThis.window?.innerWidth
  ];

  return candidates
    .map(Number)
    .find((width) => Number.isFinite(width) && width > 0) ?? null;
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
    const wrappedSetPosition = function (...args) {
      if (!active) return originalSetPosition.apply(this, args);
      const options = args[0] ?? {};
      const hasExplicitLeft = Object.hasOwn(options, "left") && options.left !== undefined && options.left !== null;
      if (hasExplicitLeft) explicitlyPositioned.add(this);
      if (explicitlyPositioned.has(this) || automaticallyPositioned.has(this)) {
        return originalSetPosition.apply(this, args);
      }
      const previousPosition = this.position;
      const side = readPreferredSide();
      const SettingsConfig = foundry.applications?.settings?.SettingsConfig;
      const isSettingsConfig = (
        typeof SettingsConfig === "function" && this instanceof SettingsConfig
      ) || this?.id === "settings-config";

      const shouldAutoPosition = shouldAutoPositionApplication({
        options,
        previousPosition,
        hasFrame: this.hasFrame,
        side,
        isSettingsConfig
      });

      const result = originalSetPosition.apply(this, args);
      if (!shouldAutoPosition) return result;

      const position = this.position ?? result;
      const element = this.element;
      const viewportWidth = getApplicationViewportWidth(this);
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

      element.style.left = `${left}px`;
      automaticallyPositioned.add(this);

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
    };
  }
});
