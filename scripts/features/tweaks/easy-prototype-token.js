import { getOpenApplications } from "../../core/application-utils.js";

const PROTOTYPE_TOKEN_ACTION = "configurePrototypeToken";

function getActorSheetV2Class() {
  return globalThis.foundry?.applications?.sheets?.ActorSheetV2 ?? null;
}

function isActorSheetV2(application, ActorSheetV2) {
  if (typeof ActorSheetV2 !== "function" || !application) return false;
  try {
    return application instanceof ActorSheetV2;
  } catch {
    return false;
  }
}

function getPrototypeTokenControl(application, ActorSheetV2) {
  const controlLists = [
    application?.options?.window?.controls,
    application?.constructor?.DEFAULT_OPTIONS?.window?.controls,
    ActorSheetV2?.DEFAULT_OPTIONS?.window?.controls
  ];

  for (const controls of controlLists) {
    if (!Array.isArray(controls)) continue;
    const control = controls.find((entry) => entry?.action === PROTOTYPE_TOKEN_ACTION);
    if (control) return { ...control };
  }

  return null;
}

function rerenderOpenActorSheets(ActorSheetV2, logger) {
  for (const application of getOpenApplications()) {
    if (!isActorSheetV2(application, ActorSheetV2) || application.rendered !== true) continue;
    if (typeof application.render !== "function") continue;

    try {
      const result = application.render();
      if (result && typeof result.catch === "function") {
        result.catch((error) => {
          logger?.warn?.("Could not refresh an open Actor sheet after changing Easy Prototype Token.", error);
        });
      }
    } catch (error) {
      logger?.warn?.("Could not refresh an open Actor sheet after changing Easy Prototype Token.", error);
    }
  }
}

function installMethodWrapper(prototype, methodName, createWrapper) {
  const original = prototype?.[methodName];
  if (typeof original !== "function") return null;

  const hadOwnMethod = Object.hasOwn(prototype, methodName);
  const wrapper = createWrapper(original);
  prototype[methodName] = wrapper;

  return () => {
    // Do not overwrite a wrapper installed later by another module. Our wrapper
    // becomes a pass-through once the feature is disabled.
    if (prototype[methodName] !== wrapper) return;
    if (hadOwnMethod) prototype[methodName] = original;
    else delete prototype[methodName];
  };
}

export const easyPrototypeToken = Object.freeze({
  id: "easy-prototype-token",
  category: "tweaks",
  scope: "client",
  defaultEnabled: false,
  requiresReload: false,
  name: "MANY_TWEAKS.Features.EasyPrototypeToken.Name",
  hint: "MANY_TWEAKS.Features.EasyPrototypeToken.Hint",

  enable({ logger } = {}) {
    const ActorSheetV2 = getActorSheetV2Class();
    const prototype = ActorSheetV2?.prototype;

    if (!prototype) {
      logger?.warn?.("Easy Prototype Token could not find Foundry's ActorSheetV2 class.");
      return () => {};
    }

    let active = true;
    const cleanups = [];

    const restoreMenuControl = installMethodWrapper(
      prototype,
      "_getHeaderControls",
      (original) => function (...args) {
        const controls = original.apply(this, args);
        if (!active || !isActorSheetV2(this, ActorSheetV2) || !Array.isArray(controls)) {
          return controls;
        }

        // Return a filtered copy. ActorSheetV2 implementations may return their
        // options.window.controls array directly, which must not be mutated.
        return controls.filter((control) => control?.action !== PROTOTYPE_TOKEN_ACTION);
      }
    );
    if (restoreMenuControl) cleanups.push(restoreMenuControl);

    const addFrameButton = installMethodWrapper(
      prototype,
      "_getFrameButtons",
      (original) => function (...args) {
        const buttons = original.apply(this, args);
        if (!active || !isActorSheetV2(this, ActorSheetV2) || !Array.isArray(buttons)) {
          return buttons;
        }
        if (buttons.some((button) => button?.action === PROTOTYPE_TOKEN_ACTION)) return buttons;

        const control = getPrototypeTokenControl(this, ActorSheetV2);
        if (!control) return buttons;

        // Reuse Foundry's own action, label, icon, and ownership requirement.
        // This opens the native PrototypeTokenConfig instead of creating a
        // parallel configuration flow.
        return [...buttons, control];
      }
    );
    if (addFrameButton) cleanups.push(addFrameButton);

    if (cleanups.length !== 2) {
      active = false;
      for (const cleanup of cleanups.reverse()) cleanup();
      logger?.warn?.("Easy Prototype Token could not install the Actor sheet header integration.");
      return () => {};
    }

    rerenderOpenActorSheets(ActorSheetV2, logger);

    return () => {
      active = false;
      for (const cleanup of cleanups.reverse()) cleanup();
      rerenderOpenActorSheets(ActorSheetV2, logger);
    };
  }
});

export const EASY_PROTOTYPE_TOKEN_ACTION = PROTOTYPE_TOKEN_ACTION;
