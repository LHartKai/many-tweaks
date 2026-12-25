const FILTER_BAR_CLASS = "many-tweaks-actor-type-filter-bar";
const FILTER_BUTTON_CLASS = "filter-actor";
const DEFAULT_TYPE_ICON = "fa-solid fa-user";
const ALL_TYPES_VALUE = "*";
const TYPE_ACCENTS = [
  "#5b9bd5",
  "#c18a4a",
  "#9273c6",
  "#4f9e82",
  "#ca6b7c",
  "#839b48",
  "#4e9da5"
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
  return typeof icon === "string" && icon.trim() ? icon.trim() : DEFAULT_TYPE_ICON;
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

  return [...configuredTypes]
    .map((type) => ({
      type,
      label: localizeActorType(type, actorConfig.typeLabels ?? {}),
      icon: getActorTypeIcon(type, actorConfig.typeIcons ?? {}),
      count: counts.get(type) ?? 0
    }))
    .sort((a, b) => a.label.localeCompare(b.label, undefined, { sensitivity: "base" }));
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
    const isAllButton = button.dataset.tab === ALL_TYPES_VALUE;
    const active = isAllButton
      ? selectedTypes.size === 0
      : selectedTypes.has(button.dataset.tab);
    button.classList.toggle("active", active);
    button.setAttribute("aria-pressed", String(active));
  }

  const summary = toolbar?.querySelector?.(".many-tweaks-actor-type-filter-summary");
  if (summary) {
    summary.textContent = selectedTypes.size === 0
      ? localizeActorTypeFilterText("AllTypesSelected", "All types")
      : selectedTypes.size === 1
        ? localizeActorTypeFilterText("OneTypeSelected", "1 type selected")
        : selectedTypes.size + " " + localizeActorTypeFilterText("TypesSelected", "types selected");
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
  count,
  selected = false,
  accent = null
}) {
  const tooltip = label + " (" + count + ")";
  const button = document.createElement("button");
  button.type = "button";
  button.className = "inline-control " + FILTER_BUTTON_CLASS + " many-tweaks-actor-type-filter-button";
  button.dataset.tab = type;
  button.dataset.actorType = type;
  button.setAttribute("data-tooltip", tooltip);
  button.setAttribute("title", tooltip);
  button.setAttribute("aria-label", tooltip);
  button.setAttribute("aria-pressed", String(selected));

  if (accent) button.style?.setProperty?.("--actor-type-accent", accent);
  if (selected) button.classList.add("active");

  const iconWrap = document.createElement("span");
  iconWrap.className = "many-tweaks-actor-type-filter-icon";
  const iconElement = document.createElement("i");
  iconElement.className = icon;
  iconElement.setAttribute("aria-hidden", "true");
  iconWrap.append(iconElement);

  const labelElement = document.createElement("span");
  labelElement.className = "many-tweaks-actor-type-filter-name";
  labelElement.textContent = label;

  const countElement = document.createElement("span");
  countElement.className = "many-tweaks-actor-type-filter-count";
  countElement.textContent = String(count);
  countElement.setAttribute("aria-hidden", "true");

  button.append(iconWrap, labelElement, countElement);
  return button;
}

function createFilterToolbar(application, root, selectedTypes) {
  const document = root?.ownerDocument ?? globalThis.document;
  if (!document?.createElement) return null;

  const header = root.querySelector?.(".directory-header");
  if (!header) return null;

  const collection = application.collection ?? globalThis.game?.actors;
  const options = getActorTypeFilterOptions(collection);
  const totalActors = getCollectionValues(collection).length;

  const toolbar = document.createElement("section");
  toolbar.className = "many-tweaks-actor-type-filter-bar " + FILTER_BAR_CLASS;
  toolbar.setAttribute("aria-label", localizeActorTypeFilterText("TypeFilterLabel", "Filter Actors by type"));

  const toolbarHeading = document.createElement("div");
  toolbarHeading.className = "many-tweaks-actor-type-filter-heading";

  const headingTitle = document.createElement("span");
  headingTitle.className = "many-tweaks-actor-type-filter-title";
  const headingIcon = document.createElement("i");
  headingIcon.className = "fa-solid fa-filter";
  headingIcon.setAttribute("aria-hidden", "true");
  const headingText = document.createElement("span");
  headingText.textContent = localizeActorTypeFilterText("FilterByType", "Filter by type");
  headingTitle.append(headingIcon, headingText);

  const summary = document.createElement("span");
  summary.className = "many-tweaks-actor-type-filter-summary";
  summary.setAttribute("aria-live", "polite");
  toolbarHeading.append(headingTitle, summary);
  toolbar.append(toolbarHeading);

  const nav = document.createElement("nav");
  nav.className = "many-tweaks-actor-type-filter-links";
  nav.setAttribute("role", "group");
  nav.setAttribute("aria-label", localizeActorTypeFilterText("TypeFilterLabel", "Filter Actors by type"));

  nav.append(createTypeFilterButton(document, {
    type: ALL_TYPES_VALUE,
    label: localizeActorTypeFilterText("AllActors", "All Actors"),
    icon: "fa-solid fa-users",
    count: totalActors,
    selected: selectedTypes.size === 0
  }));

  options.forEach((option, index) => {
    nav.append(createTypeFilterButton(document, {
      type: option.type,
      label: option.label,
      icon: option.icon,
      count: option.count,
      selected: selectedTypes.has(option.type),
      accent: TYPE_ACCENTS[index % TYPE_ACCENTS.length]
    }));
  });

  toolbar.append(nav);
  updateFilterButtonStates(toolbar, selectedTypes);
  toolbar.addEventListener("click", (event) => {
    const button = event.target?.closest?.("." + FILTER_BUTTON_CLASS);
    if (!button || !nav.contains(button)) return;

    event.preventDefault();
    event.stopPropagation();

    const type = button.dataset.tab;
    if (!type) return;

    if (type === ALL_TYPES_VALUE) selectedTypes.clear();
    else if (selectedTypes.has(type)) selectedTypes.delete(type);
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
