import { getApplicationElement, getOpenApplications } from "../../core/application-utils.js";

const STATUS_CLASSES = Object.freeze({
  active: "success",
  inactive: "info",
  missing: "danger"
});

const STATUS_LOCALIZATION = Object.freeze({
  active: "MANY_TWEAKS.Features.AddedModuleInformation.DependencyActive",
  inactive: "MANY_TWEAKS.Features.AddedModuleInformation.DependencyInactive",
  missing: "MANY_TWEAKS.Features.AddedModuleInformation.DependencyMissing"
});

function localize(key, fallback) {
  const value = globalThis.game?.i18n?.localize?.(key);
  return typeof value === "string" && value !== key ? value : fallback;
}

function getModuleList(source) {
  if (!source) return [];
  if (Array.isArray(source)) return source;
  if (typeof source.values === "function") return [...source.values()];
  if (typeof source[Symbol.iterator] === "function") return [...source];
  return Object.values(source);
}

function getRelationshipList(source) {
  if (!source) return [];
  if (Array.isArray(source)) return source;
  if (typeof source.values === "function") return [...source.values()];
  if (typeof source[Symbol.iterator] === "function") return [...source];
  if (typeof source === "object") return Object.values(source);
  return [];
}

function getRelationshipId(relationship) {
  // Foundry treats an omitted relationship type as "module".
  // Ignore explicit system/world requirements: they are not rows in this manager.
  if (relationship && typeof relationship === "object"
    && relationship.type && relationship.type !== "module") return null;
  const id = typeof relationship === "string" ? relationship : relationship?.id;
  return typeof id === "string" && id.length > 0 ? id : null;
}

/**
 * Build a dependency index from Foundry's installed Module collection.
 * The returned maps preserve the package IDs used by the module manager.
 */
export function analyzeModuleRelationships(source) {
  const modules = getModuleList(source).filter((module) => typeof module?.id === "string");
  const modulesById = new Map(modules.map((module) => [module.id, module]));
  const requiredByModule = new Map();
  const dependentsByModule = new Map();

  for (const module of modules) {
    const manifestRequires = module.relationships?.requires
      ?? module.manifest?.relationships?.requires
      ?? module.metadata?.relationships?.requires;
    const relationships = getRelationshipList(manifestRequires);
    const dependencyIds = [...new Set(relationships.map(getRelationshipId).filter(Boolean))];
    requiredByModule.set(module.id, dependencyIds);

    for (const dependencyId of dependencyIds) {
      if (!dependentsByModule.has(dependencyId)) dependentsByModule.set(dependencyId, []);
      const dependents = dependentsByModule.get(dependencyId);
      if (!dependents.some((dependent) => dependent.id === module.id)) dependents.push(module);
    }
  }

  return { modulesById, requiredByModule, dependentsByModule };
}

export function getDependencyStatus(dependencyId, modulesById) {
  const dependency = modulesById?.get?.(dependencyId);
  if (!dependency) return "missing";
  return dependency.active === true ? "active" : "inactive";
}

function getPackageId(element) {
  return element?.dataset?.packageId
    ?? element?.dataset?.moduleId
    ?? element?.dataset?.package
    ?? element?.getAttribute?.("data-package-id")
    ?? element?.getAttribute?.("data-module-id")
    ?? element?.getAttribute?.("data-package")
    ?? null;
}

function findPackageRows(root) {
  if (!root?.querySelectorAll) return [];
  const rows = [...root.querySelectorAll("[data-package-id], [data-module-id], [data-package]")];
  if (root.matches?.("[data-package-id], [data-module-id], [data-package]")) rows.unshift(root);
  return rows.filter((row) => typeof getPackageId(row) === "string");
}

function findMetadataContainer(row, document, createdNodes) {
  const existing = row.querySelector?.(".package-metadata")
    ?? row.querySelector?.(".many-tweaks-module-metadata");
  if (existing) return existing;

  // v14 module cards expose a stable overview region even when no metadata list exists.
  const host = row.querySelector?.(".package-overview")
    ?? row.querySelector?.(".package-description")
    ?? row;
  const container = document.createElement("div");
  container.className = "many-tweaks-module-metadata";
  host.appendChild(container);
  createdNodes.push(container);
  return container;
}

function createInfoLine(container, document, kind, label, createdNodes) {
  const listContainer = ["UL", "OL"].includes(container.tagName);
  const line = document.createElement(listContainer ? "li" : "div");
  line.className = `many-tweaks-module-info-line many-tweaks-module-info-${kind}`;

  const heading = document.createElement("strong");
  heading.className = "many-tweaks-module-info-label";
  heading.textContent = `${label}:`;
  line.appendChild(heading);
  container.appendChild(line);
  createdNodes.push(line);
  return line;
}

function makeBadge(document, {
  id,
  status,
  title,
  canNavigate,
  kind,
  targetRows
}) {
  const navigable = canNavigate && targetRows.has(id);
  const badge = document.createElement(navigable ? "button" : "span");
  if (navigable) badge.type = "button";
  badge.className = [
    "tag",
    "many-tweaks-module-information-tag",
    `many-tweaks-module-status-${status}`,
    STATUS_CLASSES[status] ?? "warning"
  ].join(" ");
  badge.textContent = id;
  badge.title = title;

  if (navigable) {
    badge.setAttribute("data-many-tweaks-module-target", id);
    badge.setAttribute("aria-label", title);
  }
  return badge;
}

function decorateExistingTag(tag, {
  targetId,
  status,
  title,
  targetRows,
  tagSnapshots
}) {
  if (!tagSnapshots.has(tag)) {
    tagSnapshots.set(tag, {
      addedClasses: [],
      attributes: new Map(
        ["title", "role", "tabindex", "data-many-tweaks-module-target"].map((name) => [
          name,
          { present: tag.hasAttribute(name), value: tag.getAttribute(name) }
        ])
      )
    });
  }

  const snapshot = tagSnapshots.get(tag);
  const classes = [
    "many-tweaks-module-information-tag",
    `many-tweaks-module-status-${status}`,
    STATUS_CLASSES[status]
  ].filter(Boolean);

  for (const className of classes) {
    if (tag.classList.contains(className)) continue;
    tag.classList.add(className);
    snapshot.addedClasses.push(className);
  }

  const targetExists = targetRows.has(targetId);
  if (targetExists) {
    tag.setAttribute("data-many-tweaks-module-target", targetId);
    if (!tag.hasAttribute("role")) tag.setAttribute("role", "link");
    if (!tag.hasAttribute("tabindex")) tag.setAttribute("tabindex", "0");
  }
  tag.title = title;
}

function restoreExistingTags(tagSnapshots) {
  for (const [tag, snapshot] of tagSnapshots) {
    for (const className of snapshot.addedClasses) tag.classList.remove(className);
    for (const [name, original] of snapshot.attributes) {
      if (original.present) tag.setAttribute(name, original.value ?? "");
      else tag.removeAttribute(name);
    }
  }
  tagSnapshots.clear();
}

/**
 * Reveal a destination module before attempting to scroll to it. Module rows
 * may be hidden by the window's search field or active/inactive filter.
 */
export function revealModuleRow(root, row) {
  if (!root?.querySelectorAll || !row) return false;
  let changed = false;

  const searchFields = root.querySelectorAll(
    'input[type="search"], input[name="search"], input[data-module-search]'
  );
  for (const field of searchFields) {
    if (!String(field.value ?? "").trim()) continue;
    field.value = "";
    const EventConstructor = field.ownerDocument?.defaultView?.Event ?? globalThis.Event;
    if (typeof field.dispatchEvent === "function" && typeof EventConstructor === "function") {
      field.dispatchEvent(new EventConstructor("input", { bubbles: true }));
    }
    changed = true;
  }

  // The v14 ModuleManagement UI can expose its All/Active/Inactive views as
  // data-filter controls. Selecting All is safe even when All is already active.
  const allFilter = root.querySelector?.('[data-filter="all"], [data-filter="All"]');
  if (typeof allFilter?.click === "function") {
    allFilter.click();
    changed = true;
  }

  if (row.hidden === true) {
    row.hidden = false;
    changed = true;
  }
  if (row.hasAttribute?.("hidden")) {
    row.removeAttribute("hidden");
    changed = true;
  }
  if (row.classList?.contains?.("hidden")) {
    row.classList.remove("hidden");
    changed = true;
  }
  if (row.getAttribute?.("aria-hidden") === "true") {
    row.removeAttribute("aria-hidden");
    changed = true;
  }
  return changed;
}

/**
 * Enhance a rendered ModuleManagement element and return its DOM cleanup.
 * This helper is exported to keep the DOM behavior independently testable.
 */
export function enhanceModuleManagement(root, sourceModules) {
  if (!root?.querySelectorAll || !root?.addEventListener) return () => {};

  const document = root.ownerDocument ?? globalThis.document;
  if (!document?.createElement) return () => {};

  const {
    modulesById,
    requiredByModule,
    dependentsByModule
  } = analyzeModuleRelationships(sourceModules);
  const packageRows = new Map();

  for (const row of findPackageRows(root)) {
    const id = getPackageId(row);
    if (id && !packageRows.has(id)) packageRows.set(id, row);
  }

  const createdNodes = [];
  const tagSnapshots = new Map();

  for (const [moduleId, dependencyIds] of requiredByModule) {
    const moduleRow = packageRows.get(moduleId);
    if (!moduleRow || dependencyIds.length === 0) continue;

    const missingNativeTags = [];
    for (const dependencyId of dependencyIds) {
      const status = getDependencyStatus(dependencyId, modulesById);
      const title = localize(
        STATUS_LOCALIZATION[status],
        status === "active" ? "Installed and active"
          : status === "inactive" ? "Installed but inactive"
            : "Required module is not installed"
      );
      const nativeTags = [...(moduleRow.querySelectorAll?.(".package-metadata .tag") ?? [])]
        .filter((tag) => tag.textContent?.trim() === dependencyId);

      if (nativeTags.length) {
        for (const tag of nativeTags) {
          decorateExistingTag(tag, {
            targetId: dependencyId,
            status,
            title,
            targetRows: packageRows,
            tagSnapshots
          });
        }
      } else {
        missingNativeTags.push({ id: dependencyId, status, title });
      }
    }

    if (missingNativeTags.length) {
      const metadata = findMetadataContainer(moduleRow, document, createdNodes);
      const line = createInfoLine(
        metadata,
        document,
        "requires",
        localize("MANY_TWEAKS.Features.AddedModuleInformation.Requires", "Requires"),
        createdNodes
      );

      for (const dependency of missingNativeTags) {
        line.appendChild(makeBadge(document, {
          ...dependency,
          canNavigate: true,
          kind: "requires",
          targetRows: packageRows
        }));
      }
    }
  }

  for (const [dependencyId, dependents] of dependentsByModule) {
    const dependencyRow = packageRows.get(dependencyId);
    if (!dependencyRow) continue;

    const visibleDependents = dependents.filter((module) => packageRows.has(module.id));
    if (!visibleDependents.length) continue;

    const metadata = findMetadataContainer(dependencyRow, document, createdNodes);
    const line = createInfoLine(
      metadata,
      document,
      "supports",
      localize("MANY_TWEAKS.Features.AddedModuleInformation.Supports", "Supports"),
      createdNodes
    );

    for (const dependent of visibleDependents) {
      const title = localize(
        "MANY_TWEAKS.Features.AddedModuleInformation.JumpToDependent",
        "Jump to a module that requires this package"
      );
      line.appendChild(makeBadge(document, {
        id: dependent.id,
        status: "dependent",
        title,
        canNavigate: true,
        kind: "supports",
        targetRows: packageRows
      }));
    }
  }

  const handleNavigation = (event) => {
    const badge = event.target?.closest?.("[data-many-tweaks-module-target]");
    if (!badge || !root.contains?.(badge)) return;

    const targetId = badge.getAttribute("data-many-tweaks-module-target");
    const target = packageRows.get(targetId);
    if (!target) return;

    event.preventDefault?.();
    event.stopPropagation?.();
    revealModuleRow(root, target);
    target.scrollIntoView?.({ behavior: "smooth", block: "center" });
  };

  const handleKeyboardNavigation = (event) => {
    if (event.key !== "Enter" && event.key !== " ") return;
    const badge = event.target?.closest?.("[data-many-tweaks-module-target]");
    if (!badge || !root.contains?.(badge)) return;
    event.preventDefault?.();
    handleNavigation(event);
  };

  root.addEventListener("click", handleNavigation);
  root.addEventListener("keydown", handleKeyboardNavigation);

  return () => {
    root.removeEventListener("click", handleNavigation);
    root.removeEventListener("keydown", handleKeyboardNavigation);
    restoreExistingTags(tagSnapshots);
    for (const node of [...createdNodes].reverse()) node.remove?.();
    createdNodes.length = 0;
  };
}

function isModuleManagementApplication(application) {
  const ModuleManagement = globalThis.foundry?.applications?.sidebar?.apps?.ModuleManagement;
  if (typeof ModuleManagement === "function" && application instanceof ModuleManagement) return true;
  return application?.constructor?.name === "ModuleManagement"
    || application?.options?.id === "module-management";
}

export const addedModuleInformation = Object.freeze({
  id: "added-module-information",
  category: "tweaks",
  scope: "client",
  defaultEnabled: false,
  requiresReload: false,
  name: "MANY_TWEAKS.Features.AddedModuleInformation.Name",
  hint: "MANY_TWEAKS.Features.AddedModuleInformation.Hint",
  enable({ addCleanup } = {}) {
    const decoratedApplications = new Map();
    const hookIds = [];
    const cleanup = () => {
      for (const [hookName, hookId] of hookIds) Hooks.off(hookName, hookId);
      hookIds.length = 0;
      for (const entry of decoratedApplications.values()) entry.cleanup();
      decoratedApplications.clear();
    };
    addCleanup?.(cleanup);

    const render = (application, element) => {
      if (!isModuleManagementApplication(application)) return;
      const root = getApplicationElement({ element }) ?? getApplicationElement(application);
      if (!root) return;
      const previous = decoratedApplications.get(application);
      // ApplicationV2 may reuse its root while replacing the rendered part.
      // Always restore the previous enhancement before inspecting current DOM.
      previous?.cleanup();
      const applicationCleanup = enhanceModuleManagement(root, globalThis.game?.modules);
      decoratedApplications.set(application, { root, cleanup: applicationCleanup });
    };
    const close = (application) => {
      const entry = decoratedApplications.get(application);
      if (!entry) return;
      entry.cleanup();
      decoratedApplications.delete(application);
    };
    hookIds.push(["renderApplicationV2", Hooks.on("renderApplicationV2", render)]);
    hookIds.push(["renderModuleManagement", Hooks.on("renderModuleManagement", render)]);
    hookIds.push(["closeApplicationV1", Hooks.on("closeApplicationV1", close)]);
    hookIds.push(["closeApplicationV2", Hooks.on("closeApplicationV2", close)]);

    for (const application of getOpenApplications()) {
      const root = getApplicationElement(application);
      if (root) render(application, root);
    }
    return cleanup;
  }
});
