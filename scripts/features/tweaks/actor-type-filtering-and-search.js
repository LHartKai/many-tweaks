import { getApplicationElement, getOpenApplications } from "../../core/application-utils.js";

const DIRECTORY_TAB_NAME = "actors";
const CONTROL_CLASS = "many-tweaks-actor-directory-tools";
const FILTERS_CLASS = "many-tweaks-actor-directory-type-filters";
const SEARCH_CLASS = "many-tweaks-actor-directory-search";
const HIDDEN_CLASS = "many-tweaks-actor-directory-filtered-out";
const ALL_TYPES_VALUE = "*";

function getActorDirectoryClass() {
  return globalThis.foundry?.applications?.sidebar?.tabs?.ActorDirectory ?? null;
}

function isActorDirectory(application, ActorDirectory) {
  if (!application) return false;
  if (typeof ActorDirectory === "function") {
    try {
      if (application instanceof ActorDirectory) return true;
    } catch {
      // Fall through to the stable directory identity checks.
    }
  }

  return application?.documentName === "Actor"
    && (application?.tabName === DIRECTORY_TAB_NAME
      || application?.constructor?.name === "ActorDirectory");
}

function getRoot(application, renderedElement = null) {
  if (renderedElement?.nodeType === 1 || typeof renderedElement?.querySelectorAll === "function") {
    return renderedElement;
  }
  if (renderedElement?.jquery) return renderedElement[0] ?? getApplicationElement(application);
  if (renderedElement?.[0]?.querySelectorAll) return renderedElement[0];
  return getApplicationElement(application);
}

function getDirectoryPart(root) {
  if (!root?.querySelector) return null;
  if (root.matches?.('[data-application-part="directory"]')) return root;
  return root.querySelector('[data-application-part="directory"]')
    ?? root.querySelector(".directory")
    ?? root;
}

function getActorCollection(application) {
  return application?.collection ?? globalThis.game?.actors ?? null;
}

function collectionValues(collection) {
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

function getRowDocumentId(row) {
  const data = row?.dataset;
  return data?.entryId
    || data?.documentId
    || data?.actorId
    || row?.getAttribute?.("data-entry-id")
    || row?.getAttribute?.("data-document-id")
    || null;
}

function normalizeActorSearchQuery(value) {
  return String(value ?? "")
    .trim()
    .normalize("NFD")
    .replace(/\p{Diacritic}/gu, "")
    .toLocaleLowerCase();
}

function localizeActorType(type, typeLabels = globalThis.CONFIG?.Actor?.typeLabels ?? {}) {
  const label = typeLabels?.[type] ?? type;
  const localized = globalThis.game?.i18n?.localize?.(label);
  return typeof localized === "string" && localized && localized !== label
    ? localized
    : String(label ?? type);
}

export function getActorDirectoryTypeEntries(actors, typeLabels = globalThis.CONFIG?.Actor?.typeLabels ?? {}) {
  const counts = new Map();
  for (const actor of actors ?? []) {
    if (typeof actor?.type !== "string" || !actor.type) continue;
    counts.set(actor.type, (counts.get(actor.type) ?? 0) + 1);
  }

  return [...counts.entries()]
    .map(([type, count]) => ({
      type,
      label: localizeActorType(type, typeLabels),
      count
    }))
    .sort((a, b) => a.label.localeCompare(b.label, undefined, { sensitivity: "base" }));
}

export function matchesActorDirectoryFilter(actor, {
  type = ALL_TYPES_VALUE,
  query = ""
} = {}, typeLabels = globalThis.CONFIG?.Actor?.typeLabels ?? {}) {
  if (!actor) return false;
  if (type !== ALL_TYPES_VALUE && actor.type !== type) return false;

  const normalizedQuery = normalizeActorSearchQuery(query);
  if (!normalizedQuery) return true;

  const typeLabel = localizeActorType(actor.type, typeLabels);
  const searchable = normalizeActorSearchQuery(
    String(actor.name ?? "") + " " + typeLabel + " " + String(actor.type ?? "")
  );
  return searchable.includes(normalizedQuery);
}

function getDirectoryActorRows(root) {
  const rows = [...(root?.querySelectorAll?.(".directory-item") ?? [])];
  if (root?.matches?.(".directory-item")) rows.unshift(root);
  return [...new Set(rows)].filter((row) => getRowDocumentId(row));
}

function getFolderElements(root) {
  return [...(root?.querySelectorAll?.(".folder[data-folder-id], li.folder, .folder") ?? [])]
    .filter((folder) => folder?.querySelectorAll);
}

function setFilteredOut(element, filteredOut) {
  element?.classList?.toggle(HIDDEN_CLASS, filteredOut);
}

export function applyActorDirectoryFilters(root, collection, state = {}) {
  if (!root?.querySelectorAll) return { visible: 0, total: 0 };

  const actorsById = new Map(collectionValues(collection)
    .filter((actor) => actor?.id)
    .map((actor) => [actor.id, actor]));
  const typeLabels = globalThis.CONFIG?.Actor?.typeLabels ?? {};
  const selectedType = state.type ?? ALL_TYPES_VALUE;
  const filtering = selectedType !== ALL_TYPES_VALUE || Boolean(normalizeActorSearchQuery(state.query));
  const rows = getDirectoryActorRows(root);
  let visible = 0;

  for (const row of rows) {
    const actor = actorsById.get(getRowDocumentId(row));
    const matches = Boolean(actor && matchesActorDirectoryFilter(actor, { ...state, type: selectedType }, typeLabels));
    setFilteredOut(row, filtering && !matches);
    if (matches) visible += 1;
  }

  // Hide a folder only when none of its descendant Actor entries survive the
  // active filters. This keeps the native folder tree and its collapse state.
  const folders = getFolderElements(root).sort((a, b) => {
    if (a === b) return 0;
    const relation = a.compareDocumentPosition?.(b) ?? 0;
    return relation & 4 ? 1 : relation & 2 ? -1 : 0;
  });
  for (const folder of folders) {
    if (!filtering) {
      setFilteredOut(folder, false);
      continue;
    }
    const hasVisibleActor = getDirectoryActorRows(folder).some((row) =>
      !row.classList?.contains(HIDDEN_CLASS)
    );
    setFilteredOut(folder, !hasVisibleActor);
  }

  return { visible, total: rows.length };
}

function buildControlBar(root, state, typeEntries, totalActors) {
  const document = root?.ownerDocument ?? globalThis.document;
  if (!document?.createElement) return null;

  const wrapper = document.createElement("section");
  wrapper.className = CONTROL_CLASS;
  wrapper.setAttribute("aria-label", localize(
    "MANY_TWEAKS.Features.ActorTypeFilteringAndSearch.ControlsLabel",
    "Filter and search Actors"
  ));

  const search = document.createElement("input");
  search.type = "search";
  search.className = SEARCH_CLASS;
  search.value = state.query;
  search.placeholder = localize(
    "MANY_TWEAKS.Features.ActorTypeFilteringAndSearch.SearchPlaceholder",
    "Search Actors..."
  );
  search.setAttribute("aria-label", localize(
    "MANY_TWEAKS.Features.ActorTypeFilteringAndSearch.SearchLabel",
    "Search Actors"
  ));
  search.autocomplete = "off";
  wrapper.append(search);

  const filterBar = document.createElement("div");
  filterBar.className = FILTERS_CLASS;
  filterBar.setAttribute("role", "group");
  filterBar.setAttribute("aria-label", localize(
    "MANY_TWEAKS.Features.ActorTypeFilteringAndSearch.TypeFilterLabel",
    "Filter Actors by type"
  ));

  const allLabel = localize(
    "MANY_TWEAKS.Features.ActorTypeFilteringAndSearch.AllTypes",
    "All"
  );
  const allButton = createTypeButton(document, ALL_TYPES_VALUE, allLabel + " (" + totalActors + ")");
  filterBar.append(allButton);

  for (const entry of typeEntries) {
    filterBar.append(createTypeButton(document, entry.type, entry.label + " (" + entry.count + ")"));
  }

  wrapper.append(filterBar);
  updateActiveTypeButton(wrapper, state.type);
  return wrapper;
}

function createTypeButton(document, type, label) {
  const button = document.createElement("button");
  button.type = "button";
  button.className = "many-tweaks-actor-directory-type-button";
  button.dataset.actorType = type;
  button.textContent = label;
  button.setAttribute("aria-pressed", "false");
  return button;
}

function updateActiveTypeButton(wrapper, selectedType) {
  for (const button of wrapper?.querySelectorAll?.("[data-actor-type]") ?? []) {
    const active = button.dataset.actorType === selectedType;
    button.classList.toggle("active", active);
    button.setAttribute("aria-pressed", String(active));
  }
}

function clearFilteredClasses(root) {
  if (!root?.querySelectorAll) return;
  for (const element of root.querySelectorAll("." + HIDDEN_CLASS)) {
    setFilteredOut(element, false);
  }
  if (root.matches?.("." + HIDDEN_CLASS)) setFilteredOut(root, false);
}

function removeControls(root) {
  root?.querySelectorAll?.("." + CONTROL_CLASS).forEach((control) => control.remove());
}

function renderDirectoryControls(application, state, providedRoot = null) {
  const root = providedRoot ?? getRoot(application);
  const directoryPart = getDirectoryPart(root);
  if (!root || !directoryPart) return false;

  removeControls(directoryPart);
  const rows = getDirectoryActorRows(directoryPart);
  const actorsById = new Map(collectionValues(getActorCollection(application))
    .filter((actor) => actor?.id)
    .map((actor) => [actor.id, actor]));
  const visibleActors = rows.map((row) => actorsById.get(getRowDocumentId(row))).filter(Boolean);
  const types = getActorDirectoryTypeEntries(visibleActors);
  if (state.type !== ALL_TYPES_VALUE && !types.some((entry) => entry.type === state.type)) {
    state.type = ALL_TYPES_VALUE;
  }
  const bar = buildControlBar(root, state, types, visibleActors.length);
  if (!bar) return false;

  directoryPart.insertBefore(bar, directoryPart.firstChild);

  bar.addEventListener("input", (event) => {
    if (!event.target?.matches?.("." + SEARCH_CLASS)) return;
    state.query = event.target.value ?? "";
    applyActorDirectoryFilters(directoryPart, getActorCollection(application), state);
  });

  bar.addEventListener("keydown", (event) => {
    if (event.key !== "Escape" || !event.target?.matches?.("." + SEARCH_CLASS)) return;
    event.preventDefault();
    event.target.value = "";
    state.query = "";
    applyActorDirectoryFilters(directoryPart, getActorCollection(application), state);
  });

  bar.addEventListener("click", (event) => {
    const button = event.target?.closest?.("[data-actor-type]");
    if (!button || !bar.contains(button)) return;
    state.type = button.dataset.actorType ?? ALL_TYPES_VALUE;
    updateActiveTypeButton(bar, state.type);
    applyActorDirectoryFilters(directoryPart, getActorCollection(application), state);
  });

  applyActorDirectoryFilters(directoryPart, getActorCollection(application), state);
  return true;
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
    const states = new Map();
    const hookIds = [];

    const getState = (application) => {
      if (!states.has(application)) states.set(application, {
        type: ALL_TYPES_VALUE,
        query: ""
      });
      return states.get(application);
    };

    const onRenderDirectory = (application, element) => {
      if (!isActorDirectory(application, ActorDirectory)) return;
      const root = getRoot(application, element);
      const state = getState(application);
      if (state.root && state.root !== root) {
        removeControls(state.root);
        clearFilteredClasses(state.root);
      }
      if (!renderDirectoryControls(application, state, root)) {
        logger?.warn?.("Actor Type Filtering and Search could not find the Actor directory content.");
      }
      state.root = root;
    };

    const refreshDirectories = () => {
      for (const [application, state] of states) {
        if (application?.rendered === false) continue;
        renderDirectoryControls(application, state, state.root ?? getRoot(application));
      }
    };

    const onActorCollectionChange = () => refreshDirectories();

    hookIds.push([
      "renderApplicationV2",
      globalThis.Hooks?.on?.("renderApplicationV2", onRenderDirectory)
    ]);
    for (const hookName of ["createActor", "updateActor", "deleteActor"]) {
      hookIds.push([hookName, globalThis.Hooks?.on?.(hookName, onActorCollectionChange)]);
    }

    // Apply immediately when the setting is enabled while the Actors directory
    // is already open, rather than waiting for the next sidebar render.
    for (const application of getOpenApplications()) {
      if (!isActorDirectory(application, ActorDirectory)) continue;
      onRenderDirectory(application, getApplicationElement(application));
    }

    return () => {
      for (const [hookName, hookId] of hookIds) {
        if (hookId !== undefined && hookId !== null) globalThis.Hooks?.off?.(hookName, hookId);
      }
      for (const [application, state] of states) {
        const root = state.root ?? getRoot(application);
        removeControls(root);
        clearFilteredClasses(root);
      }
      states.clear();
    };
  }
});

export const ACTOR_DIRECTORY_ALL_TYPES = ALL_TYPES_VALUE;
export const ACTOR_DIRECTORY_FILTERED_CLASS = HIDDEN_CLASS;
