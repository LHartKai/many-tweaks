const FILTER_BAR_CLASS = "many-tweaks-actor-type-filter-bar";
const FILTER_BUTTON_CLASS = "filter-actor";
const DEFAULT_TYPE_ICON = "fa-solid fa-user";
const FALLBACK_TYPE_ICONS = [
  "fa-solid fa-user",
  "fa-solid fa-dragon",
  "fa-solid fa-ghost",
  "fa-solid fa-car",
  "fa-solid fa-paw",
  "fa-solid fa-skull",
  "fa-solid fa-cube",
  "fa-solid fa-robot",
  "fa-solid fa-hat-wizard",
  "fa-solid fa-map-pin",
  "fa-solid fa-users",
  "fa-solid fa-person"
];

function getActorDirectoryClass() {
  return globalThis.foundry?.applications?.sidebar?.tabs?.ActorDirectory ?? null;
}

function isActorDirectory(application, ActorDirectory) {
  if (typeof ActorDirectory !== "function" || !application) return false;
  try {
    return application instanceof ActorDirectory
      && application.documentName === "Actor";
  } catch {
    return false;
  }
}

function getElement(element) {
  if (element?.nodeType === 1 || typeof element?.querySelectorAll === "function") return element;
  if (element?.jquery) return element[0] ?? null;
  if (element?.[0]?.querySelectorAll) return element[0];
  return null;
}

function getCollectionValues(collection) {
  if (!collection) return [];
  if (Array.isArray(collection.contents)) return collection.contents;
  if (Array.isArray(collection)) return collection;
  if (typeof collection.values === "function") {
    try {
      return [...collection.values()];
    } catch {
      return [];
    }
  }
  if (typeof collection[Symbol.iterator] === "function") {
    try {
      return [...collection];
    } catch {
      return [];
    }
  }
  return [];
}

function localizeActorType(type, labels = globalThis.CONFIG?.Actor?.typeLabels ?? {}) {
  const label = labels?.[type] ?? type;
  const localized = globalThis.game?.i18n?.localize?.(label);
  return typeof localized === "string" && localized && localized !== label
    ? localized
    : String(label ?? type);
}

function getActorTypeIcon(type, icons = globalThis.CONFIG?.Actor?.typeIcons ?? {}) {
  const icon = icons?.[type];
  return typeof icon === "string" && icon.trim() ? icon.trim() : null;
}

function getActorTypeIconIdentity(icon) {
  const glyph = String(icon ?? "").split(/\\s+/)
    .find((part) => /^fa-[a-z0-9-]+$/i.test(part) && !/^fa-(solid|regular|brands|light|thin|duotone)$/i.test(part));
  return glyph ?? String(icon ?? "").trim();
}

export function getActorTypeFilterOptions(
  collection,
  actorConfig = globalThis.CONFIG?.Actor ?? {}
) {
  const counts = new Map();
  for (const actor of getCollectionValues(collection)) {
    if (!actor?.type) continue;
    counts.set(actor.type, (counts.get(actor.type) ?? 0) + 1);
  }

  const configuredTypes = new Set([
    ...Object.keys(actorConfig.typeLabels ?? {}),
    ...Object.keys(actorConfig.typeIcons ?? {}),
    ...counts.keys()
  ]);

  const options = [...configuredTypes]
    .map((type) => ({
      type,
      label: localizeActorType(type, actorConfig.typeLabels ?? {}),
      icon: getActorTypeIcon(type, actorConfig.typeIcons ?? {}),
      count: counts.get(type) ?? 0
    }))
    .sort((a, b) => a.label.localeCompare(b.label, undefined, { sensitivity: "base" }));

  // Prefer the icons supplied by the active game system. If a type has no
  // icon, or a system reuses one icon for multiple types, assign a distinct
  // Foundry-compatible fallback so every filter remains visually identifiable.
  const reservedIcons = new Set(options.map((option) => option.icon).filter(Boolean)
    .map(getActorTypeIconIdentity));
  const usedIcons = new Set();

  return options.map((option) => {
    let icon = option.icon;
    let identity = icon ? getActorTypeIconIdentity(icon) : null;

    if (!icon || usedIcons.has(identity)) {
      icon = FALLBACK_TYPE_ICONS.find((candidate) => {
        const candidateIdentity = getActorTypeIconIdentity(candidate);
        return !usedIcons.has(candidateIdentity) && !reservedIcons.has(candidateIdentity);
      }) ?? FALLBACK_TYPE_ICONS.find((candidate) => !usedIcons.has(getActorTypeIconIdentity(candidate)));

      identity = icon ? getActorTypeIconIdentity(icon) : null;
    }

    if (identity) usedIcons.add(identity);
    return { ...option, icon: icon ?? "fa-solid fa-user" };
  });
}

function getDirectoryRows(html) {
  const root = getElement(html);
  if (!root?.querySelectorAll) return [];
  const rows = [...root.querySelectorAll(".directory-item")];
  if (root.matches?.(".directory-item")) rows.unshift(root);
  return [...new Set(rows)];
}

function getActorIdFromRow(element) {
  const data = element?.dataset ?? {};
  return data.documentId
    || data.actorId
    || data.entryId
    || data.id
    || element?.getAttribute?.("data-document-id")
    || element?.getAttribute?.("data-actor-id")
    || element?.getAttribute?.("data-entry-id")
    || null;
}

function isFolderRow(element) {
  return Boolean(element?.classList?.contains("folder"));
}

function getFolderIdFromRow(element) {
  return element?.dataset?.folderId
    || element?.getAttribute?.("data-folder-id")
    || null;
}

function resolveFolder(folder) {
  if (typeof folder === "string") return globalThis.game?.folders?.get?.(folder) ?? null;
  return folder && typeof folder === "object" ? folder : null;
}

function addMatchingFolderAndAncestors(folder, folderIds, autoExpandIds) {
  folder = resolveFolder(folder);
  if (!folder) return;

  const folderId = folder.id ?? folder._id;
  if (!folderId) return;

  const visited = folderIds.has(folderId);
  folderIds.add(folderId);
  autoExpandIds.add(folderId);

  if (!visited && folder.folder) {
    addMatchingFolderAndAncestors(folder.folder, folderIds, autoExpandIds);
  }
}

function isFolderExpandedByUser(element) {
  const uuid = element?.dataset?.uuid;
  const expanded = globalThis.game?.folders?._expanded;
  if (!uuid || !expanded) return false;
  return Object.prototype.hasOwnProperty.call(expanded, uuid) || uuid in expanded;
}

function setFolderExpanded(element, expanded) {
  element?.classList?.toggle("expanded", expanded);
}

export function applyActorTypeFiltersToDirectory(html, collection, selectedTypes) {
  const root = getElement(html);
  if (!root?.querySelectorAll || !(selectedTypes instanceof Set) || selectedTypes.size === 0) {
    return { filtered: false, visibleActors: 0, totalActors: 0 };
  }

  const actorsById = new Map(getCollectionValues(collection)
    .filter((actor) => actor?.id)
    .map((actor) => [actor.id, actor]));
  const folderIds = new Set();
  const autoExpandIds = new Set();
  const rows = getDirectoryRows(root);
  let visibleActors = 0;
  let totalActors = 0;

  // The native DocumentDirectory search runs before this method. Preserve its
  // hidden entries and apply the selected Actor types only to its remaining results.
  for (const element of rows) {
    if (element.hidden || isFolderRow(element)) continue;

    const actorId = getActorIdFromRow(element);
    if (!actorId) continue;

    const actor = actorsById.get(actorId);
    if (!actor) continue;
    totalActors += 1;

    if (!selectedTypes.has(actor.type)) {
      element.style.display = "none";
      continue;
    }

    visibleActors += 1;
    addMatchingFolderAndAncestors(actor.folder, folderIds, autoExpandIds);
  }

  // Retain folders containing matching entries, hide empty branches, and
  // expand matching paths while the filter is active.
  for (const element of rows) {
    if (element.hidden || !isFolderRow(element)) continue;

    const folderId = getFolderIdFromRow(element);
    const matches = Boolean(folderId && folderIds.has(folderId));
    if (!matches) element.style.display = "none";

    if (autoExpandIds.has(folderId)) {
      if (matches) setFolderExpanded(element, true);
    } else {
      setFolderExpanded(element, isFolderExpandedByUser(element));
    }
  }

  return { filtered: true, visibleActors, totalActors };
}

function updateFilterButtonStates(toolbar, selectedTypes) {
  for (const button of toolbar?.querySelectorAll?.("." + FILTER_BUTTON_CLASS) ?? []) {
    const active = selectedTypes.has(button.dataset.actorType ?? button.dataset.tab);
    button.classList.toggle("active", active);
    button.setAttribute("aria-pressed", String(active));
  }
}

function localizeActorTypeFilterText(key, fallback) {
  const localizationKey = "MANY_TWEAKS.Features.ActorTypeFilteringAndSearch." + key;
  const value = globalThis.game?.i18n?.localize?.(localizationKey);
  return typeof value === "string" && value !== localizationKey ? value : fallback;
}

function createTypeFilterButton(document, {
  type,
  label,
  icon,
  selected = false
}) {
  const iconClasses = String(icon ?? "fa-solid fa-user").split(/\\s+/).filter(Boolean);
  const button = document.createElement("button");
  button.type = "button";
  button.className = [
    "inline-control",
    "icon",
    "filter-actor",
    FILTER_BUTTON_CLASS,
    "many-tweaks-actor-type-filter-button",
    ...iconClasses
  ].join(" ");
  button.dataset.tab = type;
  button.dataset.actorType = type;
  button.setAttribute("data-tooltip", label);
  button.setAttribute("title", label);
  button.setAttribute("aria-label", label);
  button.setAttribute("aria-pressed", String(selected));

  if (selected) button.classList.add("active");
  return button;
}

function createFilterToolbar(application, root, selectedTypes) {
  const document = root?.ownerDocument ?? globalThis.document;
  if (!document?.createElement) return null;

  const header = root.querySelector?.(".directory-header");
  if (!header) return null;

  const collection = application.collection ?? globalThis.game?.actors;
  const options = getActorTypeFilterOptions(collection);

  // Match Monk's Little Details: use Foundry's native action-buttons layout
  // and compact inline icon controls, with no extra heading or custom labels.
  const toolbar = document.createElement("div");
  toolbar.className = "action-buttons flexrow many-tweaks-actor-type-filter-bar " + FILTER_BAR_CLASS;
  toolbar.setAttribute("role", "group");
  toolbar.setAttribute("aria-label", localizeActorTypeFilterText("TypeFilterLabel", "Filter Actors by type"));

  options.forEach((option) => {
    toolbar.append(createTypeFilterButton(document, {
      type: option.type,
      label: option.label,
      icon: option.icon,
      selected: selectedTypes.has(option.type)
    }));
  });

  updateFilterButtonStates(toolbar, selectedTypes);
  toolbar.addEventListener("click", (event) => {
    const button = event.target?.closest?.("." + FILTER_BUTTON_CLASS);
    if (!button || !toolbar.contains(button)) return;

    event.preventDefault();
    event.stopPropagation();

    const type = button.dataset.actorType ?? button.dataset.tab;
    if (!type) return;

    if (selectedTypes.has(type)) selectedTypes.delete(type);
    else selectedTypes.add(type);

    updateFilterButtonStates(toolbar, selectedTypes);
    dispatchNativeActorSearch(application, root);
  });

  return toolbar;
}

function dispatchNativeActorSearch(application, root) {
  const searchInput = root?.querySelector?.(
    '.directory-header input[name="search"], input[name="search"]'
  );
  if (searchInput?.dispatchEvent) {
    const EventClass = searchInput.ownerDocument?.defaultView?.Event ?? globalThis.Event;
    if (typeof EventClass === "function") {
      searchInput.dispatchEvent(new EventClass("input", { bubbles: true }));
      return true;
    }
  }

  if (typeof application?._onSearchFilter === "function") {
    const EventClass = root?.ownerDocument?.defaultView?.Event ?? globalThis.Event;
    const event = typeof EventClass === "function" ? new EventClass("input") : {};
    const query = searchInput?.value ?? "";
    const escapedQuery = query.replace(/[.*+?^$()|[\]\\]/g, "\\$&");
    const regex = query ? new RegExp(escapedQuery, "i") : /.*/;
    application._onSearchFilter(event, query, regex, root);
    return true;
  }

  return false;
}

function removeToolbar(root) {
  root?.querySelectorAll?.("." + FILTER_BAR_CLASS).forEach((toolbar) => toolbar.remove());
}

function clearTypeFilterStyles(root) {
  if (!root?.querySelectorAll) return;
  for (const row of getDirectoryRows(root)) {
    if (row.style?.display === "none") row.style.removeProperty?.("display");
  }
}

function installActorDirectorySearchWrapper(ActorDirectory, states, isActive) {
  const prototype = ActorDirectory?.prototype;
  const original = prototype?._onSearchFilter;
  if (typeof original !== "function") return null;

  const hadOwnMethod = Object.prototype.hasOwnProperty.call(prototype, "_onSearchFilter");
  const wrapper = function (...args) {
    const result = original.apply(this, args);
    if (!isActive()) return result;

    const state = states.get(this);
    if (!state?.selectedTypes?.size) return result;

    applyActorTypeFiltersToDirectory(
      args[3],
      this.collection ?? globalThis.game?.actors,
      state.selectedTypes
    );
    return result;
  };

  prototype._onSearchFilter = wrapper;

  return () => {
    if (prototype._onSearchFilter !== wrapper) return;
    if (hadOwnMethod) prototype._onSearchFilter = original;
    else delete prototype._onSearchFilter;
  };
}

export const actorTypeFilteringAndSearch = Object.freeze({
  id: "actor-type-filtering-and-search",
  category: "tweaks",
  scope: "client",
  defaultEnabled: false,
  requiresReload: false,
  name: "MANY_TWEAKS.Features.ActorTypeFilteringAndSearch.Name",
  hint: "MANY_TWEAKS.Features.ActorTypeFilteringAndSearch.Hint",

  enable({ logger } = {}) {
    const ActorDirectory = getActorDirectoryClass();
    if (typeof ActorDirectory !== "function") {
      logger?.warn?.("Actor Type Filtering and Search could not find Foundry's ActorDirectory class.");
      return () => {};
    }

    let active = true;
    const states = new Map();
    const hookIds = [];

    const getState = (application) => {
      let state = states.get(application);
      if (!state) {
        state = { selectedTypes: new Set(), root: null };
        states.set(application, state);
      }
      return state;
    };

    const onRenderActorDirectory = (application, element) => {
      if (!isActorDirectory(application, ActorDirectory)) return;

      const root = getElement(element) ?? getElement(application.element);
      if (!root) return;

      const state = getState(application);
      state.root = root;
      removeToolbar(root);

      const toolbar = createFilterToolbar(application, root, state.selectedTypes);
      if (!toolbar) {
        logger?.warn?.("Actor Type Filtering and Search could not find the native Actor directory header.");
        return;
      }

      root.querySelector(".directory-header").append(toolbar);
      if (state.selectedTypes.size) {
        dispatchNativeActorSearch(application, root);
      }
    };

    const refreshToolbar = () => {
      for (const [application, state] of states) {
        if (application?.rendered === false || !state.root?.isConnected) continue;
        removeToolbar(state.root);
        const toolbar = createFilterToolbar(application, state.root, state.selectedTypes);
        if (toolbar) {
          state.root.querySelector(".directory-header")?.append(toolbar);
          if (state.selectedTypes.size) dispatchNativeActorSearch(application, state.root);
        }
      }
    };

    const wrapperCleanup = installActorDirectorySearchWrapper(
      ActorDirectory,
      states,
      () => active
    );
    if (!wrapperCleanup) {
      active = false;
      logger?.warn?.("Actor Type Filtering and Search could not wrap ActorDirectory._onSearchFilter.");
      return () => {};
    }

    hookIds.push([
      "renderActorDirectory",
      globalThis.Hooks?.on?.("renderActorDirectory", onRenderActorDirectory)
    ]);

    for (const hookName of ["createActor", "updateActor", "deleteActor"]) {
      hookIds.push([hookName, globalThis.Hooks?.on?.(hookName, refreshToolbar)]);
    }

    for (const application of globalThis.foundry?.applications?.api?.ApplicationV2?.instances?.() ?? []) {
      if (!isActorDirectory(application, ActorDirectory)) continue;
      onRenderActorDirectory(application, application.element);
    }

    return () => {
      active = false;
      for (const [hookName, hookId] of hookIds) {
        if (hookId !== undefined && hookId !== null) globalThis.Hooks?.off?.(hookName, hookId);
      }

      for (const [application, state] of states) {
        state.selectedTypes.clear();
        clearTypeFilterStyles(state.root);
        removeToolbar(state.root);
        dispatchNativeActorSearch(application, state.root);
      }
      states.clear();
      wrapperCleanup();
    };
  }
});

export const ACTOR_TYPE_FILTER_BAR_CLASS = FILTER_BAR_CLASS;
export const ACTOR_TYPE_FILTER_BUTTON_CLASS = FILTER_BUTTON_CLASS;
