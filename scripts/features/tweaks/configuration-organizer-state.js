const RESERVED_CATEGORY_IDS = new Set(["core", "system"]);

function normalizeId(value) {
  return typeof value === "string" ? value.trim() : "";
}

function normalizeModuleIds(values, reservedIds, assignedIds = new Set()) {
  if (!Array.isArray(values)) return [];
  const result = [];

  for (const rawId of values) {
    const id = normalizeId(rawId);
    if (!id || reservedIds.has(id) || assignedIds.has(id)) continue;
    assignedIds.add(id);
    result.push(id);
  }

  return result;
}

function createFolderCollator(locale) {
  return new Intl.Collator(locale, { numeric: true, sensitivity: "base" });
}

/**
 * Ctrl + Shift + left-click is a local multi-selection gesture in the
 * Configuration Organizer and does not depend on the Batch Select feature.
 */
export function isConfigurationOrganizerBatchSelectionGesture(event) {
  return Boolean(event && event.button === 0 && event.ctrlKey === true && event.shiftKey === true);
}

/**
 * Resolve the modules to move when dragging an organizer card.
 * A selected card carries the full selection, while an unselected card
 * continues to behave as a single-module drag.
 */
export function getConfigurationOrganizerBatchModuleIds(
  draggedModuleId,
  selectedModuleIds,
  availableModules,
  fixedCategoryIds = []
) {
  const draggedId = normalizeId(draggedModuleId);
  if (!draggedId) return [];

  const availableIds = new Set((availableModules ?? [])
    .map((module) => normalizeId(module?.id))
    .filter(Boolean));
  const reservedIds = new Set([...RESERVED_CATEGORY_IDS, ...fixedCategoryIds]);
  if (!availableIds.has(draggedId) || reservedIds.has(draggedId)) return [];

  const selectedIds = new Set([...(selectedModuleIds ?? [])].map(normalizeId).filter(Boolean));
  const candidates = selectedIds.has(draggedId) ? [...selectedIds] : [draggedId];

  return [...new Set(candidates)].filter((id) => availableIds.has(id) && !reservedIds.has(id));
}

/**
 * Return only modules currently active in this world, as organizer entries.
 * Saved assignments for inactive modules are not discarded; they simply stay
 * hidden until the module is activated again.
 *
 * @param {unknown} modules
 * @returns {Array<{id: string, name: string}>}
 */
export function getActiveConfigurationModules(modules) {
  if (!Array.isArray(modules)) return [];
  return modules
    .filter((module) => module && module.active === true
      && typeof module.id === "string" && module.id.trim())
    .map((module) => {
      const description = typeof module.description === "string"
        ? module.description
        : typeof module.manifest?.description === "string"
          ? module.manifest.description
          : "";
      return {
        id: module.id,
        name: String(module.title ?? module.name ?? module.id),
        ...(description.trim() ? { description: description.trim() } : {})
      };
    });
}

/**
 * Normalize the client-side folder layout while preserving assignments for
 * temporarily inactive modules. Core and the active game system are reserved
 * categories and can never be placed in a user folder.
 *
 * Alphabetical order is the default for both the folder list and the modules
 * inside each folder. Manual order is opt-in.
 *
 * @param {unknown} value
 * @param {Iterable<string>} [fixedCategoryIds]
 * @returns {object}
 */
export function normalizeConfigurationOrganizerLayout(value, fixedCategoryIds = []) {
  const reservedIds = new Set(RESERVED_CATEGORY_IDS);
  for (const id of fixedCategoryIds ?? []) {
    if (typeof id === "string" && id.trim()) reservedIds.add(id.trim());
  }

  const source = value && typeof value === "object" ? value : {};
  const sourceVersion = Number(source.version) || 0;
  const migrateLegacyDefaultSort = sourceVersion === 1;
  const sourceFolders = Array.isArray(source.folders) ? source.folders : [];
  const folderIds = new Set();
  const assignedIds = new Set();
  const folders = [];

  for (const rawFolder of sourceFolders) {
    if (!rawFolder || typeof rawFolder !== "object") continue;
    const id = normalizeId(rawFolder.id);
    const name = typeof rawFolder.name === "string" ? rawFolder.name.trim().slice(0, 48) : "";
    if (!id || id.length > 128 || folderIds.has(id) || !name) continue;

    folderIds.add(id);
    const modules = normalizeModuleIds(rawFolder.modules, reservedIds, assignedIds);
    folders.push({
      id,
      name,
      modules,
      collapsed: rawFolder.collapsed === true,
      sortMode: !migrateLegacyDefaultSort && rawFolder.sortMode === "manual" ? "manual" : "alphabetical"
    });
  }

  const unorganized = normalizeModuleIds(source.unorganized, reservedIds, assignedIds);

  return {
    version: 2,
    folderOrderMode: source.folderOrderMode === "manual" ? "manual" : "alphabetical",
    folderViewMode: source.folderViewMode === "grid" ? "grid" : "list",
    moduleViewMode: source.moduleViewMode === "grid" ? "grid" : "list",
    unorganizedSortMode: source.unorganizedSortMode === "manual" ? "manual" : "alphabetical",
    folders,
    unorganized
  };
}

/**
 * Return folders in the order that should currently be displayed.
 *
 * @param {object} layout
 * @param {string} [locale]
 */
export function getOrderedConfigurationFolders(layout, locale = undefined) {
  const normalized = normalizeConfigurationOrganizerLayout(layout);
  const folders = [...normalized.folders];
  if (normalized.folderOrderMode === "alphabetical") {
    const collator = createFolderCollator(locale);
    folders.sort((a, b) => collator.compare(a.name, b.name) || a.id.localeCompare(b.id));
  }
  return folders.map((folder, index) => ({ ...folder, position: index + 1 }));
}

/**
 * Change a folder's position. The edited folder claims the requested position;
 * other folders shift to make room. Reassigning an occupied number therefore
 * makes the most recently edited folder the winner and pushes later folders
 * down the sequence.
 *
 * @param {object} layout
 * @param {string} folderId
 * @param {number} position
 * @param {string} [locale]
 */
export function reorderConfigurationFolder(layout, folderId, position, locale = undefined) {
  const next = normalizeConfigurationOrganizerLayout(layout);
  const id = normalizeId(folderId);
  const ordered = getOrderedConfigurationFolders(next, locale).map(({ position: _position, ...folder }) => folder);
  const currentIndex = ordered.findIndex((folder) => folder.id === id);
  if (currentIndex < 0) return next;

  const requestedPosition = Number(position);
  if (!Number.isFinite(requestedPosition)) return next;

  const targetIndex = Math.min(
    Math.max(Math.trunc(requestedPosition) - 1, 0),
    Math.max(ordered.length - 1, 0)
  );
  const [folder] = ordered.splice(currentIndex, 1);
  ordered.splice(targetIndex, 0, folder);

  next.folderOrderMode = "manual";
  next.folders = ordered;
  return next;
}

/**
 * Reorder folders by dropping one before/after another, or at the end.
 * A drag operation switches alphabetical ordering to manual while preserving
 * the currently visible order as its starting point.
 *
 * @param {object} layout
 * @param {string} folderId
 * @param {string|null} targetFolderId
 * @param {"before"|"after"|"end"} [placement]
 * @param {string} [locale]
 */
export function moveConfigurationFolder(
  layout,
  folderId,
  targetFolderId = null,
  placement = "before",
  locale = undefined
) {
  const next = normalizeConfigurationOrganizerLayout(layout);
  const id = normalizeId(folderId);
  const ordered = getOrderedConfigurationFolders(next, locale)
    .map(({ position: _position, ...folder }) => folder);
  const sourceIndex = ordered.findIndex((folder) => folder.id === id);
  if (sourceIndex < 0) return next;
  if (targetFolderId && normalizeId(targetFolderId) === id) return next;

  const [folder] = ordered.splice(sourceIndex, 1);
  let targetIndex = ordered.length;
  if (targetFolderId) {
    targetIndex = ordered.findIndex((candidate) => candidate.id === normalizeId(targetFolderId));
    if (targetIndex < 0) return normalizeConfigurationOrganizerLayout(layout);
    if (placement === "after") targetIndex += 1;
  }
  targetIndex = Math.min(Math.max(targetIndex, 0), ordered.length);
  ordered.splice(targetIndex, 0, folder);

  next.folderOrderMode = "manual";
  next.folders = ordered;
  return next;
}

/**
 * Delete a folder while preserving all its modules in the unorganized list.
 *
 * @param {object} layout
 * @param {string} folderId
 */
export function deleteConfigurationFolder(layout, folderId) {
  const next = normalizeConfigurationOrganizerLayout(layout);
  const index = next.folders.findIndex((folder) => folder.id === normalizeId(folderId));
  if (index < 0) return next;
  const [folder] = next.folders.splice(index, 1);
  next.unorganized.push(...folder.modules);
  return normalizeConfigurationOrganizerLayout(next);
}

/**
 * Empty a folder without removing it.
 *
 * @param {object} layout
 * @param {string} folderId
 */
export function clearConfigurationFolder(layout, folderId) {
  const next = normalizeConfigurationOrganizerLayout(layout);
  const folder = next.folders.find((candidate) => candidate.id === normalizeId(folderId));
  if (!folder) return next;
  next.unorganized.push(...folder.modules);
  folder.modules = [];
  return normalizeConfigurationOrganizerLayout(next);
}

/**
 * Rename a folder without changing its ID or module assignments.
 *
 * @param {object} layout
 * @param {string} folderId
 * @param {string} name
 */
export function renameConfigurationFolder(layout, folderId, name) {
  const next = normalizeConfigurationOrganizerLayout(layout);
  const folder = next.folders.find((candidate) => candidate.id === normalizeId(folderId));
  const normalizedName = typeof name === "string" ? name.trim().slice(0, 48) : "";
  if (folder && normalizedName) folder.name = normalizedName;
  return normalizeConfigurationOrganizerLayout(next);
}

/**
 * Switch the folder-list ordering mode. Alphabetical sorting is a display
 * projection only; the stored folder array remains the user's manual sequence,
 * which is restored when switching back to manual.
 *
 * @param {object} layout
 * @param {"manual"|"alphabetical"} mode
 */
export function setConfigurationFolderOrderMode(layout, mode) {
  const next = normalizeConfigurationOrganizerLayout(layout);
  const requestedMode = mode === "manual" ? "manual" : "alphabetical";
  // Keep next.folders in its saved manual order. Alphabetical is only a
  // display projection; switching back to manual restores this exact sequence.
  next.folderOrderMode = requestedMode;
  return next;
}

/**
 * Move a module category into a folder or back to the unorganized list.
 * Supplying beforeModuleId reorders it relative to another item in the
 * destination. Passing null/empty destinationFolderId means unorganized.
 *
 * @param {object} layout
 * @param {string} moduleId
 * @param {string|null} destinationFolderId
 * @param {string|null} [beforeModuleId]
 * @param {Iterable<string>} [fixedCategoryIds]
 */
export function moveConfigurationModule(
  layout,
  moduleId,
  destinationFolderId = null,
  beforeModuleId = null,
  fixedCategoryIds = []
) {
  const next = normalizeConfigurationOrganizerLayout(layout, fixedCategoryIds);
  const id = normalizeId(moduleId);
  const reservedIds = new Set([...RESERVED_CATEGORY_IDS, ...fixedCategoryIds]);
  if (!id || reservedIds.has(id)) return next;

  const destinationExists = destinationFolderId === null || destinationFolderId === undefined || destinationFolderId === ""
    || next.folders.some((folder) => folder.id === destinationFolderId);
  if (!destinationExists || beforeModuleId === id) return next;

  for (const folder of next.folders) {
    folder.modules = folder.modules.filter((candidate) => candidate !== id);
  }
  next.unorganized = next.unorganized.filter((candidate) => candidate !== id);

  const destination = destinationFolderId === null || destinationFolderId === undefined || destinationFolderId === ""
    ? next.unorganized
    : next.folders.find((folder) => folder.id === destinationFolderId)?.modules;
  if (!destination) return next;

  const destinationFolder = destinationFolderId
    ? next.folders.find((folder) => folder.id === destinationFolderId)
    : null;
  const canManuallyOrder = destinationFolder
    ? destinationFolder.sortMode === "manual"
    : next.unorganizedSortMode === "manual";
  const beforeIndex = canManuallyOrder && beforeModuleId && beforeModuleId !== id
    ? destination.indexOf(beforeModuleId)
    : -1;
  if (beforeIndex >= 0) destination.splice(beforeIndex, 0, id);
  else destination.push(id);

  return normalizeConfigurationOrganizerLayout(next, fixedCategoryIds);
}

/**
 * Build the visible groups from the current SettingsConfig category entries.
 * Modules no longer active remain stored in the layout but are not rendered.
 *
 * @param {Array<{id: string, name: string}>} availableModules
 * @param {object} layout
 * @param {Iterable<string>} [fixedCategoryIds]
 * @param {string} [locale]
 */
export function buildConfigurationOrganizerGroups(
  availableModules,
  layout,
  fixedCategoryIds = [],
  locale = undefined
) {
  const normalized = normalizeConfigurationOrganizerLayout(layout, fixedCategoryIds);
  const available = Array.isArray(availableModules)
    ? availableModules.filter((module) => module && typeof module.id === "string")
    : [];
  const byId = new Map(available.map((module) => [module.id, module]));
  const assigned = new Set();

  const folders = getOrderedConfigurationFolders(normalized, locale).map((folder) => {
    const modules = folder.modules
      .map((id) => byId.get(id))
      .filter(Boolean);
    if (folder.sortMode === "alphabetical") {
      const collator = createFolderCollator(locale);
      modules.sort((a, b) => {
        const byName = collator.compare(String(a.name ?? a.id), String(b.name ?? b.id));
        return byName || a.id.localeCompare(b.id);
      });
    }
    for (const module of modules) assigned.add(module.id);
    return {
      id: folder.id,
      name: folder.name,
      collapsed: folder.collapsed,
      sortMode: folder.sortMode,
      position: folder.position,
      modules
    };
  });

  const unorganized = [];
  for (const id of normalized.unorganized) {
    const module = byId.get(id);
    if (module && !assigned.has(id)) {
      unorganized.push(module);
      assigned.add(id);
    }
  }
  for (const module of available) {
    if (!assigned.has(module.id)) {
      unorganized.push(module);
      assigned.add(module.id);
    }
  }
  if (normalized.unorganizedSortMode === "alphabetical") {
    const collator = createFolderCollator(locale);
    unorganized.sort((a, b) => {
      const byName = collator.compare(String(a.name ?? a.id), String(b.name ?? b.id));
      return byName || a.id.localeCompare(b.id);
    });
  }

  return {
    folders,
    unorganized,
    folderOrderMode: normalized.folderOrderMode,
    unorganizedSortMode: normalized.unorganizedSortMode
  };
}

/**
 * Return a normalized layout with one folder's collapsed state updated.
 *
 * @param {object} layout
 * @param {string} folderId
 * @param {boolean} collapsed
 */
export function setConfigurationFolderCollapsed(layout, folderId, collapsed) {
  const next = normalizeConfigurationOrganizerLayout(layout);
  const folder = next.folders.find((candidate) => candidate.id === folderId);
  if (folder) folder.collapsed = collapsed === true;
  return next;
}

/**
 * Change the ordering mode for modules inside one folder.
 *
 * @param {object} layout
 * @param {string} folderId
 * @param {"manual"|"alphabetical"} sortMode
 */
export function setConfigurationFolderSortMode(layout, folderId, sortMode) {
  const next = normalizeConfigurationOrganizerLayout(layout);
  const folder = next.folders.find((candidate) => candidate.id === folderId);
  if (folder) folder.sortMode = sortMode === "manual" ? "manual" : "alphabetical";
  return next;
}

/**
 * Change the ordering mode for modules in the unorganized list.
 *
 * @param {object} layout
 * @param {"manual"|"alphabetical"} sortMode
 */
export function setUnorganizedConfigurationModuleSortMode(layout, sortMode) {
  const next = normalizeConfigurationOrganizerLayout(layout);
  next.unorganizedSortMode = sortMode === "manual" ? "manual" : "alphabetical";
  return next;
}
