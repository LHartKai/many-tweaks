/**
 * Return currently open Foundry applications across both ApplicationV2 and
 * legacy ApplicationV1 windows. The list is de-duplicated because an app may
 * be discoverable through more than one registry.
 */
export function getOpenApplications() {
  const applications = [];
  const seen = new Set();
  const add = (application) => {
    if (!application || typeof application !== "object" || seen.has(application)) return;
    seen.add(application);
    applications.push(application);
  };

  const ApplicationV2 = globalThis.foundry?.applications?.api?.ApplicationV2;
  if (typeof ApplicationV2?.instances === "function") {
    try {
      for (const application of ApplicationV2.instances()) add(application);
    } catch {
      // Continue with the legacy window registry if the AppV2 registry is unavailable.
    }
  }

  const windows = globalThis.ui?.windows;
  try {
    const legacyWindows = windows instanceof Map ? windows.values() : Object.values(windows ?? {});
    for (const application of legacyWindows) add(application);
  } catch {
    // The current game may not have initialized a window registry yet.
  }

  return applications;
}

/**
 * Resolve a rendered application element without assuming the V1 jQuery or
 * V2 HTMLElement representation.
 */
export function getApplicationElement(application) {
  const element = application?.element;
  if (element?.nodeType === 1 || typeof element?.querySelectorAll === "function") return element;
  if (typeof element?.get === "function") {
    const first = element.get(0);
    if (first?.nodeType === 1 || typeof first?.querySelectorAll === "function") return first;
  }
  const first = element?.[0];
  if (first?.nodeType === 1 || typeof first?.querySelectorAll === "function") return first;
  return null;
}
