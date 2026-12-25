import { getApplicationElement, getOpenApplications } from "../../core/application-utils.js";

const DIRECTORY_TAB_NAME = "actors";
const CONTROL_CLASS = "many-tweaks-actor-directory-type-filters";
const BUTTON_CLASS = "many-tweaks-actor-directory-type-button";
const HIDDEN_CLASS = "many-tweaks-actor-directory-filtered-out";
const ALL_TYPES_VALUE = "*";
const FALLBACK_TYPE_ICON = "fa-solid fa-user-tag";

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

function localizeActorType(type, typeLabels = globalThis.CONFIG?.Actor?.typeLabels ?? {}) {
  const label = typeLabels?.[type] ?? type;
  const localized = globalThis.game?.i18n?.localize?.(label);
  return typeof localized === "string" && localized && localized !== label
    ? localized
    : String(label ?? type);
}

function getActorTypeIcon(type, typeIcons = globalThis.CONFIG?.Actor?.typeIcons ?? {}) {
  const icon = typeIcons?.[type];
  return typeof icon === "string" && icon.trim() ? icon.trim() : FALLBACK_TYPE_ICON;
}

export function getActorDirectoryTypeEntries(
  actors,
  typeLabels = globalThis.CONFIG?.Actor?.typeLabels ?? {},
  typeIcons = globalThis.CONFIG?.Actor?.typeIcons ?? {}
) {
  const counts = new Map();
  for (const actor of actors ?? []) {
    if (typeof actor?.type !== "string" || !actor.type) continue;
    counts.set(actor.type, (counts.get(actor.type) ?? 0) + 1);
  }

  return [...counts.entries()]
    .map(([type, count]) => ({
      type,
      label: localizeActorType(type, typeLabels),
      icon: getActorTypeIcon(type, typeIcons),
      count
    }))
    .sort((a, b) => a.label.localeCompare(b.label, undefined, { sensitivity: "base" }));
}

function getRowDocumentId(row) {
  const data = row?.dataset;
  const values = [
    data?.documentId,
    data?.entryId,
    data?.actorId,
    data?.id,
    row?.getAttribute?.("data-document-id"),
    row?.getAttribute?.("data-entry-id"),
    row?.getAttribute?.("data-actor-id"),
    row?.getAttribute?.("data-id")
  ];

  const id = values.find((value) => typeof value === "string" && value.length > 0);
  if (id) return id;

  const uuid = data?.uuid ?? row?.getAttribute?.("data-uuid");
  if (typeof uuid === "string" && uuid.startsWith("Actor.")) return uuid.slice("Actor.".length);
  return null;
}

function getDirectoryActorRows(root) {
  const rows = [...(root?.querySelectorAll?.(".directory-item") ?? [])];
  if (root?.matches?.(".directory-item")) rows.unshift(root);
  return [...new Set(rows)].filter((row) => getRowDocumentId(row) || row?.dataset?.type);
}

function getFolderElements(root) {
  return [...(root?.querySelectorAll?.(".folder[data-folder-id], li.folder, .folder") ?? [])]
    .filter((folder) => folder?.querySelectorAll);
}

function setFilteredOut(element, filteredOut) {
  element?.classList?.toggle(HIDDEN_CLASS, filteredOut);
}

export function applyActorDirectoryTypeFilter(root, collection, selectedType = ALL_TYPES_VALUE) {
  if (!root?.querySelectorAll) return { visible: 0, total: 0 };

  const actorsById = new Map(collectionValues(collection)
    .filter((actor) => actor?.id)
    .map((actor) => [actor.id, actor]));
  const filtering = selectedType !== ALL_TYPES_VALUE;
  const rows = getDirectoryActorRows(root);
  let visible = 0;

  for (const row of rows) {
    const actor = actorsById.get(getRowDocumentId(row));
    const rowType = actor?.type ?? row?.dataset?.type ?? row?.getAttribute?.("data-type") ?? null;
    const matches = Boolean(rowType && (!filtering || rowType === selectedType));
    setFilteredOut(row, filtering && !matches);
    if (matches) visible += 1;
  }

  // Hide folders only when no Actor entry inside them matches the active type.
  // Foundry's native search remains responsible for text matching.
  const folders = getFolderElements(root);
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

function createTypeButton(document, type, label, icon, count) {
  const button = document.createElement("button");
  button.type = "button";
  button.className = BUTTON_CLASS;
  button.dataset.actorType = type;
  const tooltip = label + " (" + count + ")";
  button.setAttribute("aria-label", tooltip);
  button.setAttribute("aria-pressed", "false");
  button.setAttribute("title", tooltip);
  button.setAttribute("data-tooltip", tooltip);

  const iconElement = document.createElement("i");
  iconElement.className = icon;
  iconElement.setAttribute("aria-hidden", "true");
  button.append(iconElement);
  return button;
}

function updateActiveTypeButton(toolbar, selectedType) {
  for (const button of toolbar?.querySelectorAll?.("[data-actor-type]") ?? []) {
    const active = button.dataset.actorType === selectedType;
    button.classList.toggle("active", active);
    button.setAttribute("aria-pressed", String(active));
  }
}

function buildTypeFilterBar(root, state, entries, totalActors) {
  const document = root?.ownerDocument ?? globalThis.document;
  if (!document?.createElement) return null;

  const toolbar = document.createElement("nav");
  toolbar.className = CONTROL_CLASS;
  toolbar.setAttribute("aria-label", localize(
    "MANY_TWEAKS.Features.ActorTypeFilteringAndSearch.TypeFilterLabel",
    "Filter Actors by type"
  ));

  const allLabel = localize(
    "MANY_TWEAKS.Features.ActorTypeFilteringAndSearch.AllTypes",
    "All Actors"
  );
  toolbar.append(createTypeButton(
    document,
    ALL_TYPES_VALUE,
    allLabel,
    "fa-solid fa-filter-circle-xmark",
    totalActors
  ));

  for (const entry of entries) {
    toolbar.append(createTypeButton(
      document,
      entry.type,
      entry.label,
      entry.icon,
      entry.count
    ));
  }

  updateActiveTypeButton(toolbar, state.type);
  return toolbar;
}

function getNativeSearchRow(root) {
  const search = root?.querySelector?.(
    '.directory-header input[type="search"], .directory-header input[name="search"], ' +
    '.directory-search input[type="search"], input.directory-search, input[type="search"]'
  );
  if (!search) return null;

  return search.closest?.(".directory-header, .directory-search, form")
    ?? search.parentElement
    ?? null;
}

function removeControls(root) {
  root?.querySelectorAll?.("." + CONTROL_CLASS).forEach((control) => control.remove());
}

function clearFilteredClasses(root) {
  if (!root?.querySelectorAll) return;
  for (const element of root.querySelectorAll("." + HIDDEN_CLASS)) {
    setFilteredOut(element, false);
  }
  if (root.matches?.("." + HIDDEN_CLASS)) setFilteredOut(root, false);
}

function renderDirectoryTypeFilters(application, state, providedRoot = null) {
  const root = providedRoot ?? getRoot(application);
  const directoryPart = getDirectoryPart(root);
  if (!root || !directoryPart) return false;

  removeControls(root);
  const actors = collectionValues(getActorCollection(application));
  const entries = getActorDirectoryTypeEntries(actors);
  if (state.type !== ALL_TYPES_VALUE && !entries.some((entry) => entry.type === state.type)) {
    state.type = ALL_TYPES_VALUE;
  }

  const toolbar = buildTypeFilterBar(root, state, entries, actors.length);
  if (!toolbar) return false;

  // Match the Compendium Directory layout: preserve Foundry's native search
  // and place the icon filter row immediately beneath its toolbar.
  const searchRow = getNativeSearchRow(root);
  const list = directoryPart.querySelector(".directory-list, [data-directory-list]");
  if (searchRow?.parentElement) {
    searchRow.insertAdjacentElement("afterend", toolbar);
  } else if (list?.parentElement) {
    list.parentElement.insertBefore(toolbar, list);
  } else {
    directoryPart.insertBefore(toolbar, directoryPart.firstChild);
  }

  toolbar.addEventListener("click", (event) => {
    const button = event.target?.closest?.("[data-actor-type]");
    if (!button || !toolbar.contains(button)) return;

    state.type = button.dataset.actorType ?? ALL_TYPES_VALUE;
    updateActiveTypeButton(toolbar, state.type);
    applyActorDirectoryTypeFilter(directoryPart, getActorCollection(application), state.type);
  });

  applyActorDirectoryTypeFilter(directoryPart, getActorCollection(application), state.type);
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
      if (!states.has(application)) states.set(application, { type: ALL_TYPES_VALUE, root: null });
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

      if (!renderDirectoryTypeFilters(application, state, root)) {
        logger?.warn?.("Actor Type Filtering and Search could not find the Actor directory content.");
      }
      state.root = root;
    };

    const refreshDirectories = () => {
      for (const [application, state] of states) {
        if (application?.rendered === false) continue;
        renderDirectoryTypeFilters(application, state, state.root ?? getRoot(application));
      }
    };

    const onActorCollectionChange = () => refreshDirectories();

    // The class-specific V2 hook is the primary integration. The generic hook
    // is retained for systems which wrap or subclass ActorDirectory.
    hookIds.push([
      "renderActorDirectory",
      globalThis.Hooks?.on?.("renderActorDirectory", onRenderDirectory)
    ]);
    hookIds.push([
      "renderApplicationV2",
      globalThis.Hooks?.on?.("renderApplicationV2", onRenderDirectory)
    ]);
    for (const hookName of ["createActor", "updateActor", "deleteActor"]) {
      hookIds.push([hookName, globalThis.Hooks?.on?.(hookName, onActorCollectionChange)]);
    }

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
