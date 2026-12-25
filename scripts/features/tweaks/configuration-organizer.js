import { MODULE_ID } from "../../core/constants.js";
import { getApplicationElement, getOpenApplications } from "../../core/application-utils.js";
import {
  buildConfigurationOrganizerGroups,
  getOrderedConfigurationFolders,
  getActiveConfigurationModules,
  moveConfigurationModule,
  moveConfigurationFolder,
  deleteConfigurationFolder,
  clearConfigurationFolder,
  renameConfigurationFolder,
  normalizeConfigurationOrganizerLayout,
  setConfigurationFolderCollapsed,
  setConfigurationFolderSortMode,
  setConfigurationFolderOrderMode,
  setUnorganizedConfigurationModuleSortMode,
  reorderConfigurationFolder,
  isConfigurationOrganizerBatchSelectionGesture,
  getConfigurationOrganizerBatchModuleIds
} from "./configuration-organizer-state.js";

const LAYOUT_SETTING = "configuration-organizer-layout";
const HEADER_ACTION = "many-tweaks-configuration-organizer";
const HEADER_ATTRIBUTE = "data-many-tweaks-folder-header";
const COLLAPSED_CLASS = "many-tweaks-configuration-module-collapsed";
const FOLDER_MEMBER_CLASS = "many-tweaks-configuration-module-in-folder";
const FOLDER_ID_ATTRIBUTE = "data-many-tweaks-folder-id";
const { ApplicationV2, HandlebarsApplicationMixin } = foundry.applications.api;

let activeFeature = false;
let organizerWindow = null;
const navigationStates = new WeakMap();
const trackedNavigationStates = new Set();
const organizerActionApplications = new Set();

function organizerFrameAction(event) {
  event?.preventDefault?.();
  return openOrganizer(this);
}
function localize(key, fallback) {
  const value = game.i18n?.localize?.(key);
  return typeof value === "string" && value !== key ? value : fallback;
}

function getFixedCategoryIds() {
  const ids = ["core", "system"];
  const systemId = game.system?.id;
  if (typeof systemId === "string" && systemId) ids.push(systemId);
  return ids;
}

function getSettingsLayout() {
  try {
    return normalizeConfigurationOrganizerLayout(
      game.settings.get(MODULE_ID, LAYOUT_SETTING),
      getFixedCategoryIds()
    );
  } catch {
    return normalizeConfigurationOrganizerLayout({}, getFixedCategoryIds());
  }
}

function isSettingsConfigApplication(application) {
  const SettingsConfig = foundry.applications?.settings?.SettingsConfig;
  if (typeof SettingsConfig === "function" && application instanceof SettingsConfig) return true;
  return application?.constructor?.name === "SettingsConfig"
    || (application?.id ?? application?.options?.id) === "settings-config";
}

function isControlsConfigApplication(application) {
  const ControlsConfig = foundry.applications?.sidebar?.apps?.ControlsConfig;
  if (typeof ControlsConfig === "function" && application instanceof ControlsConfig) return true;
  return application?.constructor?.name === "ControlsConfig"
    || (application?.id ?? application?.options?.id) === "controls-config";
}

function isCategoryNavigationApplication(application) {
  return isSettingsConfigApplication(application) || isControlsConfigApplication(application);
}

function getRoot(application, renderedElement) {
  if (renderedElement?.nodeType === 1) return renderedElement;
  if (renderedElement?.jquery) return renderedElement[0] ?? null;
  return getApplicationElement(application);
}

function getCategoryNavigation(root) {
  const sidebar = root?.querySelector?.('aside[data-application-part="sidebar"]');
  return sidebar?.querySelector?.("nav.tabs")
    ?? root?.querySelector?.('aside nav.tabs')
    ?? root?.querySelector?.("nav.tabs")
    ?? null;
}

function getTabId(element) {
  const tab = element?.matches?.("[data-tab]") ? element : element?.querySelector?.("[data-tab]");
  const id = tab?.dataset?.tab ?? tab?.getAttribute?.("data-tab");
  return typeof id === "string" && id ? id : null;
}

function getDirectNavigationEntry(nav, tabElement) {
  let entry = tabElement;
  while (entry?.parentElement && entry.parentElement !== nav) entry = entry.parentElement;
  return entry?.parentElement === nav ? entry : null;
}

function getModuleNavigationEntries(nav) {
  const fixedIds = new Set(getFixedCategoryIds());
  const entries = new Map();

  // CategoryBrowser v14 renders one direct tab button per category.
  // Avoid matching any secondary tabs that might exist in another part.
  for (const tabElement of nav.querySelectorAll(":scope > button[data-tab]")) {
    const id = getTabId(tabElement);
    if (!id || fixedIds.has(id)) continue;
    const module = game.modules?.get?.(id);
    if (module?.active !== true || entries.has(id)) continue;

    const entry = getDirectNavigationEntry(nav, tabElement);
    if (!entry) continue;
    const title = module.title ?? module.name;
    entries.set(id, {
      id,
      name: typeof title === "string" && title.trim()
        ? title.trim()
        : String(entry.textContent ?? id).trim(),
      entry
    });
  }
  return entries;
}

function hasActiveTab(entry) {
  return Boolean(
    entry?.matches?.(".active, .is-active, [aria-selected='true'], [aria-current='page']")
    || entry?.querySelector?.(".active, .is-active, [aria-selected='true'], [aria-current='page']")
  );
}

function restoreNavigation(nav, state) {
  nav.querySelectorAll("[" + HEADER_ATTRIBUTE + "]").forEach((element) => element.remove());
  nav.querySelectorAll("." + COLLAPSED_CLASS).forEach((element) => {
    element.classList.remove(COLLAPSED_CLASS);
  });
  nav.querySelectorAll("." + FOLDER_MEMBER_CLASS).forEach((element) => {
    element.classList.remove(FOLDER_MEMBER_CLASS);
    element.removeAttribute(FOLDER_ID_ATTRIBUTE);
  });

  const known = new Set(state.originalChildren);
  for (const child of [...nav.children]) {
    if (child.hasAttribute(HEADER_ATTRIBUTE) || known.has(child)) continue;
    state.originalChildren.push(child);
    state.originalOrders.set(child, child.style.order);
    known.add(child);
  }

  // Never detach or re-append Foundry's own category buttons. CategoryBrowser
  // owns those nodes and their tab behavior; restore only the inline visual
  // order that this organizer temporarily applied.
  for (const child of state.originalChildren) {
    if (!child.isConnected || child.parentElement !== nav) continue;
    const originalOrder = state.originalOrders.get(child) ?? "";
    if (originalOrder) child.style.order = originalOrder;
    else child.style.removeProperty("order");
  }
}

function createFolderHeader(nav, folder, collapsed, isControlsConfig = false) {
  const header = nav.ownerDocument.createElement("button");
  header.type = "button";
  header.className = "many-tweaks-configuration-folder-header";
  if (isControlsConfig) header.classList.add("many-tweaks-configuration-folder-header--controls");
  header.setAttribute(HEADER_ATTRIBUTE, folder.id);
  header.setAttribute("aria-expanded", String(!collapsed));
  header.innerHTML =
    '<i class="fa-solid fa-chevron-' + (collapsed ? "right" : "down") + '" aria-hidden="true"></i>' +
    '<i class="fa-solid fa-folder' + (collapsed ? "" : "-open") + '" aria-hidden="true"></i>' +
    "<span></span>";
  header.querySelector("span").textContent = folder.name;
  return header;
}

function applyCategoryNavigationGrouping(application, renderedElement = null) {
  if (!activeFeature || !isCategoryNavigationApplication(application)) return false;
  const root = getRoot(application, renderedElement);
  const nav = getCategoryNavigation(root);
  if (!nav) return false;

  for (const record of trackedNavigationStates) {
    if (!record.nav.isConnected) {
      record.nav.removeEventListener("click", record.state.onClick);
      record.state.searchRoot?.removeEventListener("input", record.state.onSearchInput);
      record.state.onClick = null;
      record.state.onSearchInput = null;
      record.state.searchRoot = null;
      trackedNavigationStates.delete(record);
    }
  }

  let state = navigationStates.get(nav);
  if (!state) {
    state = {
      originalChildren: [...nav.children],
      originalOrders: new Map([...nav.children].map((child) => [child, child.style.order])),
      onClick: null,
      onSearchInput: null,
      searchRoot: null,
      application
    };
    navigationStates.set(nav, state);
  }
  if (![...trackedNavigationStates].some((record) => record.nav === nav)) {
    trackedNavigationStates.add({ nav, state });
  }

  restoreNavigation(nav, state);
  state.application = application;
  if (state.searchRoot !== root) {
    state.searchRoot?.removeEventListener("input", state.onSearchInput);
    state.searchRoot = root;
    state.onSearchInput = (event) => {
      if (!event.target?.matches?.('input[type="search"]')) return;
      const searchInput = root?.querySelector?.('input[type="search"]');
      const searching = Boolean(String(searchInput?.value ?? "").trim());
      if (searching) {
        nav.querySelectorAll("." + COLLAPSED_CLASS).forEach((entry) => {
          entry.classList.remove(COLLAPSED_CLASS);
        });
        nav.querySelectorAll("[" + HEADER_ATTRIBUTE + "]").forEach((header) => {
          header.setAttribute("aria-expanded", "true");
          const chevron = header.querySelector("i:first-child");
          const folderIcon = header.querySelector("i:nth-child(2)");
          if (chevron) chevron.className = "fa-solid fa-chevron-down";
          if (folderIcon) folderIcon.className = "fa-solid fa-folder-open";
        });
      } else {
        applyCategoryNavigationGrouping(application, root);
      }
    };
    root?.addEventListener("input", state.onSearchInput);
  }
  const entries = getModuleNavigationEntries(nav);
  if (entries.size === 0) return true;

  const layout = getSettingsLayout();
  const groups = buildConfigurationOrganizerGroups(
    [...entries.values()].map(({ id, name }) => ({ id, name })),
    layout,
    getFixedCategoryIds(),
    game.i18n?.lang
  );
  const navStyle = globalThis.getComputedStyle?.(nav);
  const navDisplay = navStyle?.display;
  const navDirection = navStyle?.flexDirection ?? "column";
  nav.classList.toggle("many-tweaks-configuration-nav--vertical", navDirection.startsWith("column"));
  nav.classList.toggle("many-tweaks-configuration-nav--horizontal", navDirection.startsWith("row"));
  nav.classList.toggle("many-tweaks-configuration-nav--controls", isControlsConfigApplication(application));
  if (!["flex", "inline-flex", "grid", "inline-grid"].includes(navDisplay)) {
    console.warn(
      "[Many Tweaks] Configuration Organizer skipped category grouping because the native Settings navigation is not a flex or grid container.",
      navDisplay
    );
    return false;
  }

  let visualOrder = 0;
  const moduleEntryElements = new Set([...entries.values()].map(({ entry }) => entry));

  // Keep every native child in its original DOM position. The sidebar is a
  // flex/grid navigation list, so CSS order gives us visual grouping without
  // changing CategoryBrowser's tab nodes, ancestry, or event registrations.
  for (const child of state.originalChildren) {
    if (child.parentElement !== nav || moduleEntryElements.has(child)) continue;
    child.style.order = String(visualOrder++);
  }

  for (const folder of groups.folders) {
    if (folder.modules.length === 0) continue;
    const folderEntries = folder.modules
      .map((module) => entries.get(module.id))
      .filter(Boolean);
    const collapsed = folder.collapsed;
    const header = createFolderHeader(nav, folder, collapsed, isControlsConfigApplication(application));
    header.style.order = String(visualOrder++);
    nav.appendChild(header);

    for (const item of folderEntries) {
      item.entry.style.order = String(visualOrder++);
      item.entry.classList.add(FOLDER_MEMBER_CLASS);
      item.entry.setAttribute(FOLDER_ID_ATTRIBUTE, folder.id);
      item.entry.classList.toggle(COLLAPSED_CLASS, collapsed);
    }
  }

  for (const module of groups.unorganized) {
    const item = entries.get(module.id);
    if (!item) continue;
    item.entry.style.order = String(visualOrder++);
    item.entry.classList.remove(FOLDER_MEMBER_CLASS);
    item.entry.removeAttribute(FOLDER_ID_ATTRIBUTE);
  }

  if (!state.onClick) {
    state.onClick = async (event) => {
      const header = event.target?.closest?.("[" + HEADER_ATTRIBUTE + "]");
      if (!header || !nav.contains(header)) return;

      event.preventDefault();
      event.stopPropagation();
      const folderId = header.getAttribute(HEADER_ATTRIBUTE);
      const currentLayout = getSettingsLayout();
      const folder = currentLayout.folders.find((candidate) => candidate.id === folderId);
      if (!folder) return;

      const searchInput = root?.querySelector?.('input[type="search"]');
      if (String(searchInput?.value ?? "").trim()) return;

      const nextLayout = setConfigurationFolderCollapsed(
        currentLayout,
        folderId,
        !folder.collapsed
      );
      await saveLayout(nextLayout, application, root);
    };
    nav.addEventListener("click", state.onClick);
  }

  // CategoryBrowser restores its current query when rebinding SearchFilter;
  // honor that value even when no new input event was emitted.
  const searchInput = root?.querySelector?.('input[type="search"]');
  if (String(searchInput?.value ?? "").trim()) {
    state.onSearchInput?.({ target: searchInput });
  }

  return true;
}


async function saveLayout(layout, sourceApplication = null, sourceRoot = null) {
  const normalized = normalizeConfigurationOrganizerLayout(layout, getFixedCategoryIds());
  try {
    await game.settings.set(MODULE_ID, LAYOUT_SETTING, normalized);
    if (sourceApplication && isCategoryNavigationApplication(sourceApplication)) {
      applyCategoryNavigationGrouping(sourceApplication, sourceRoot);
    }
    refreshOpenOrganizerApplications(sourceApplication);
    return true;
  } catch (error) {
    console.error("[Many Tweaks] Could not save Configuration Organizer layout.", error);
    ui.notifications?.error?.(localize(
      "MANY_TWEAKS.ConfigurationOrganizer.SaveFailed",
      "Could not save the folder organization."
    ));
    return false;
  }
}

function refreshOpenOrganizerApplications(excludedApplication = null) {
  for (const application of getOpenApplications()) {
    if (application === excludedApplication) continue;
    if (isCategoryNavigationApplication(application)) applyCategoryNavigationGrouping(application);
  }
}

function collectAvailableModules() {
  const collection = game.modules;
  const modules = Array.isArray(collection?.contents)
    ? collection.contents
    : typeof collection?.values === "function"
      ? [...collection.values()]
      : [];
  return getActiveConfigurationModules(modules);
}

function openOrganizer(application) {
  try {
    if (organizerWindow?.rendered) organizerWindow.close();
    organizerWindow = new ConfigurationOrganizerApp({
      modules: collectAvailableModules(),
      fixedCategoryIds: getFixedCategoryIds()
    });

    const rendering = organizerWindow.render({ force: true });
    if (rendering && typeof rendering.catch === "function") {
      rendering.catch((error) => {
        console.error("[Many Tweaks] Configuration Organizer failed to render.", error);
        ui.notifications?.error?.(localize(
          "MANY_TWEAKS.ConfigurationOrganizer.OpenFailed",
          "Could not open the Configuration Organizer."
        ));
      });
    }
    return rendering;
  } catch (error) {
    console.error("[Many Tweaks] Could not open Configuration Organizer.", error);
    ui.notifications?.error?.(localize(
      "MANY_TWEAKS.ConfigurationOrganizer.OpenFailed",
      "Could not open the Configuration Organizer."
    ));
    return null;
  }
}

export function registerConfigurationOrganizerSettings() {
  game.settings.register(MODULE_ID, LAYOUT_SETTING, {
    name: "MANY_TWEAKS.ConfigurationOrganizer.SettingName",
    hint: "MANY_TWEAKS.ConfigurationOrganizer.SettingHint",
    scope: "client",
    config: false,
    type: Object,
    default: {
      version: 2,
      folderOrderMode: "alphabetical",
      unorganizedSortMode: "alphabetical",
      folders: [],
      unorganized: []
    }
  });
}

class ConfigurationOrganizerApp extends HandlebarsApplicationMixin(ApplicationV2) {
  #modules = [];
  #fixedCategoryIds = [];
  #layout = normalizeConfigurationOrganizerLayout({});
  #selectedFolderId = null;
  #comparisonFolderId = null;
  #isSidebarCollapsed = false;
  #moduleSearchQuery = "";
  #folderSearchQuery = "";
  #expandedModuleIds = new Set();
  #batchSelectedModuleIds = new Set();
  #root = null;
  #contextMenu = null;
  #folderDialog = null;

  static DEFAULT_OPTIONS = {
    id: "many-tweaks-configuration-organizer",
    classes: ["many-tweaks"],
    window: {
      title: "MANY_TWEAKS.ConfigurationOrganizer.Title",
      icon: "fa-solid fa-folder-tree",
      resizable: true
    },
    position: { width: 1040, height: 840 }
  };

  static PARTS = {
    main: {
      template: "modules/many-tweaks/templates/configuration-organizer.hbs",
      root: true
    }
  };

  constructor(options = {}) {
    super(options);
    this.#modules = Array.isArray(options.modules) ? options.modules : [];
    this.#fixedCategoryIds = Array.isArray(options.fixedCategoryIds) ? options.fixedCategoryIds : [];
    this.#layout = getSettingsLayout();
  }

  async _prepareContext(options) {
    const context = await super._prepareContext(options);
    const groups = buildConfigurationOrganizerGroups(
      this.#modules,
      this.#layout,
      this.#fixedCategoryIds,
      game.i18n?.lang
    );
    const folders = groups.folders.map((folder) => ({
      ...folder,
      isManual: folder.sortMode === "manual",
      isAlphabetical: folder.sortMode === "alphabetical",
      modules: folder.modules.map((module) => ({ ...module, folderId: folder.id }))
    }));

    let selectedFolder = folders.find((folder) => folder.id === this.#selectedFolderId) ?? null;
    let isUnorganizedSelected = this.#selectedFolderId === "__unorganized__";
    if (!selectedFolder && !isUnorganizedSelected) {
      selectedFolder = folders.find((folder) => folder.modules.length > 0) ?? null;
      if (!selectedFolder && groups.unorganized.length === 0) {
        selectedFolder = folders[0] ?? null;
      }
      isUnorganizedSelected = !selectedFolder;
    }
    this.#selectedFolderId = isUnorganizedSelected ? "__unorganized__" : selectedFolder.id;

    const withDescriptionState = (modules) => modules.map((module) => ({
      ...module,
      isDescriptionExpanded: this.#expandedModuleIds.has(module.id),
      isBatchSelected: this.#batchSelectedModuleIds.has(module.id)
    }));
    const selectedModules = withDescriptionState(
      isUnorganizedSelected
        ? groups.unorganized.map((module) => ({ ...module, folderId: "" }))
        : selectedFolder.modules
    );
    const selectedFolderView = selectedFolder ? {
      ...selectedFolder,
      isManual: selectedFolder.sortMode === "manual",
      isAlphabetical: selectedFolder.sortMode === "alphabetical"
    } : null;

    const comparisonFolder = this.#comparisonFolderId && this.#comparisonFolderId !== this.#selectedFolderId
      ? folders.find((folder) => folder.id === this.#comparisonFolderId) ?? null
      : null;
    const isComparisonUnorganized = this.#comparisonFolderId === "__unorganized__"
      && this.#comparisonFolderId !== this.#selectedFolderId;
    const isSplitView = Boolean(isComparisonUnorganized || comparisonFolder);
    if (!isSplitView) this.#comparisonFolderId = null;
    const comparisonModules = withDescriptionState(
      !isSplitView
        ? []
        : isComparisonUnorganized
          ? groups.unorganized.map((module) => ({ ...module, folderId: "" }))
          : comparisonFolder.modules
    );
    const comparisonFolderView = comparisonFolder ? {
      ...comparisonFolder,
      isManual: comparisonFolder.sortMode === "manual",
      isAlphabetical: comparisonFolder.sortMode === "alphabetical"
    } : null;
    const folderSwitchOptions = [
      { id: "__unorganized__", name: localize("MANY_TWEAKS.ConfigurationOrganizer.Unorganized", "Unorganized modules") },
      ...folders.map((folder) => ({ id: folder.id, name: folder.name }))
    ].map((folder) => ({ ...folder, isSelected: folder.id === this.#selectedFolderId }));
    const comparisonFolderSwitchOptions = folderSwitchOptions.map((folder) => ({
      ...folder,
      isSelected: folder.id === this.#comparisonFolderId
    }));

    return {
      ...context,
      title: localize("MANY_TWEAKS.ConfigurationOrganizer.Title", "Configuration Organizer"),
      description: localize("MANY_TWEAKS.ConfigurationOrganizer.Description", "Create shared folders to organize modules in Foundry's Game Settings and Controls Configuration."),
      folderNamePlaceholder: localize("MANY_TWEAKS.ConfigurationOrganizer.FolderNamePlaceholder", "Folder name"),
      createFolderLabel: localize("MANY_TWEAKS.ConfigurationOrganizer.CreateFolder", "Create folder"),
      unorganizedLabel: localize("MANY_TWEAKS.ConfigurationOrganizer.Unorganized", "Unorganized modules"),
      foldersLabel: localize("MANY_TWEAKS.ConfigurationOrganizer.Folders", "Folders"),
      folderModuleCountLabel: localize("MANY_TWEAKS.ConfigurationOrganizer.FolderModuleCount", "Modules in folder"),
      folderContextMenuLabel: localize("MANY_TWEAKS.ConfigurationOrganizer.FolderContextMenu", "Folder options"),
      folderContextRenameLabel: localize("MANY_TWEAKS.ConfigurationOrganizer.FolderContextRename", "Edit name"),
      folderContextClearLabel: localize("MANY_TWEAKS.ConfigurationOrganizer.FolderContextClear", "Clear folder"),
      folderContextDeleteLabel: localize("MANY_TWEAKS.ConfigurationOrganizer.FolderContextDelete", "Delete folder"),
      collapseFoldersLabel: localize("MANY_TWEAKS.ConfigurationOrganizer.CollapseFolders", "Hide folders"),
      expandFoldersLabel: localize("MANY_TWEAKS.ConfigurationOrganizer.ExpandFolders", "Show folders"),
      comparisonPaneLabel: localize("MANY_TWEAKS.ConfigurationOrganizer.ComparisonPane", "Transfer modules"),
      moduleSearchPlaceholder: localize("MANY_TWEAKS.ConfigurationOrganizer.SearchModules", "Search modules..."),
      noModuleSearchResultsLabel: localize("MANY_TWEAKS.ConfigurationOrganizer.NoSearchResults", "No modules match your search."),
      folderSearchPlaceholder: localize("MANY_TWEAKS.ConfigurationOrganizer.SearchFolders", "Search folders or modules..."),
      noFolderSearchResultsLabel: localize("MANY_TWEAKS.ConfigurationOrganizer.NoFolderSearchResults", "No folders contain matching modules."),
      folderNameEditLabel: localize("MANY_TWEAKS.ConfigurationOrganizer.EditFolderName", "Edit folder name"),
      moduleDescriptionShowLabel: localize("MANY_TWEAKS.ConfigurationOrganizer.ModuleDescriptionShow", "Show module description"),
      moduleDescriptionHideLabel: localize("MANY_TWEAKS.ConfigurationOrganizer.ModuleDescriptionHide", "Hide module description"),
      moduleDescriptionEmptyLabel: localize("MANY_TWEAKS.ConfigurationOrganizer.ModuleDescriptionEmpty", "No description was provided for this module."),
      folderSearchQuery: this.#folderSearchQuery,
      moduleSearchQuery: this.#moduleSearchQuery,
      folderViewMode: this.#layout.folderViewMode,
      moduleViewMode: this.#layout.moduleViewMode,
      isFolderGridView: this.#layout.folderViewMode === "grid",
      isFolderListView: this.#layout.folderViewMode !== "grid",
      isModuleGridView: this.#layout.moduleViewMode === "grid",
      isModuleListView: this.#layout.moduleViewMode !== "grid",
      folderViewLabel: localize("MANY_TWEAKS.ConfigurationOrganizer.FolderView", "Folder view"),
      moduleViewLabel: localize("MANY_TWEAKS.ConfigurationOrganizer.ModuleView", "Module view"),
      listViewLabel: localize("MANY_TWEAKS.ConfigurationOrganizer.ListView", "List view"),
      gridViewLabel: localize("MANY_TWEAKS.ConfigurationOrganizer.GridView", "Grid view"),
      folderSwitchOptions,
      comparisonFolderSwitchOptions,
      unorganizedSortMode: groups.unorganizedSortMode ?? "alphabetical",
      isUnorganizedSortManual: groups.unorganizedSortMode === "manual",
      isUnorganizedSortAlphabetical: groups.unorganizedSortMode !== "manual",
      emptyFoldersLabel: localize("MANY_TWEAKS.ConfigurationOrganizer.EmptyFolder", "Drop modules here"),
      noModulesLabel: localize("MANY_TWEAKS.ConfigurationOrganizer.NoModules", "No active modules were found."),
      deleteFolderLabel: localize("MANY_TWEAKS.ConfigurationOrganizer.DeleteFolder", "Delete folder"),
      dragHint: localize("MANY_TWEAKS.ConfigurationOrganizer.DragHint", "Drag any part of a module row onto a folder on the left. In manual order, drop onto another module to insert it there."),
      sortModeLabel: localize("MANY_TWEAKS.ConfigurationOrganizer.SortMode", "Order"),
      sortManualLabel: localize("MANY_TWEAKS.ConfigurationOrganizer.SortManual", "Manual"),
      sortAlphabeticalLabel: localize("MANY_TWEAKS.ConfigurationOrganizer.SortAlphabetical", "Alphabetical"),
      folderOrderModeLabel: localize("MANY_TWEAKS.ConfigurationOrganizer.FolderOrderMode", "Folder order"),
      folderPositionLabel: localize("MANY_TWEAKS.ConfigurationOrganizer.FolderPosition", "Position"),
      foldersOrderAlphabeticalLabel: localize("MANY_TWEAKS.ConfigurationOrganizer.FolderOrderAlphabetical", "Alphabetical"),
      foldersOrderManualLabel: localize("MANY_TWEAKS.ConfigurationOrganizer.FolderOrderManual", "Manual"),
      folders: folders.map((folder) => ({
        ...folder,
        isSelected: folder.id === this.#selectedFolderId,
        isComparisonTarget: isSplitView && folder.id === this.#comparisonFolderId
      })),
      folderOrderMode: groups.folderOrderMode,
      isFolderOrderAlphabetical: groups.folderOrderMode === "alphabetical",
      isFolderOrderManual: groups.folderOrderMode === "manual",
      folderCount: folders.length,
      selectedFolder: selectedFolderView,
      selectedFolderId: this.#selectedFolderId,
      isUnorganizedSelected,
      selectedModules,
      isSplitView,
      isComparisonUnorganized,
      comparisonFolder: comparisonFolderView,
      comparisonModules,
      comparisonModuleCount: comparisonModules.length,
      comparisonFolderId: this.#comparisonFolderId,
      unorganizedIsComparisonTarget: isSplitView && isComparisonUnorganized,
      isSidebarCollapsed: this.#isSidebarCollapsed,
      unorganized: groups.unorganized,
      unorganizedIsSelected: isUnorganizedSelected,
      selectedModuleCount: selectedModules.length,
      hasModules: this.#modules.length > 0 || folders.length > 0
    };
  }

  async _onRender(context, options) {
    await super._onRender(context, options);
    this.#removeListeners();
    this.#root = this.element;
    this.#root.addEventListener("click", this.#handleClick);
    this.#root.addEventListener("submit", this.#handleFolderDialogSubmit);
    this.#root.addEventListener("input", this.#handleInput);
    this.#root.addEventListener("change", this.#handleChange);
    this.#root.addEventListener("contextmenu", this.#handleContextMenu);
    this.#root.addEventListener("keydown", this.#handleKeyDown);
    this.#root.addEventListener("dragstart", this.#handleDragStart);
    this.#root.addEventListener("dragover", this.#handleDragOver);
    this.#root.addEventListener("drop", this.#handleDrop);
    this.#root.addEventListener("dragend", this.#handleDragEnd);
    this.#applyModuleSearch();
    this.#applyFolderSearch();
  }

  _onClose(options) {
    this.#removeListeners();
    if (organizerWindow === this) organizerWindow = null;
    return super._onClose(options);
  }

  #handleClick = async (event) => {
    const dialogClose = event.target?.closest?.("[data-folder-dialog-close]");
    if (dialogClose) {
      event.preventDefault();
      this.#closeFolderDialog();
      return;
    }
    if (this.#folderDialog && event.target === this.#folderDialog) {
      this.#closeFolderDialog();
      return;
    }

    const moduleEntry = event.target?.closest?.(".many-tweaks-organizer-module[data-module-id]");
    const batchSelectionGesture = isConfigurationOrganizerBatchSelectionGesture(event);
    const moduleControl = event.target?.closest?.("button, a, input, select, textarea");
    if (moduleEntry && batchSelectionGesture && !moduleControl) {
      event.preventDefault();
      event.stopPropagation();
      this.#toggleBatchModuleSelection(moduleEntry);
      return;
    }
    if (!batchSelectionGesture && this.#batchSelectedModuleIds.size > 0) {
      this.#clearBatchModuleSelection();
    }

    const descriptionToggle = event.target?.closest?.("[data-module-description-toggle]");
    if (descriptionToggle) {
      event.preventDefault();
      event.stopPropagation();
      const moduleId = descriptionToggle.dataset.moduleDescriptionToggle;
      if (!moduleId) return;
      const expanded = !this.#expandedModuleIds.has(moduleId);
      if (expanded) this.#expandedModuleIds.add(moduleId);
      else this.#expandedModuleIds.delete(moduleId);
      for (const row of this.#root.querySelectorAll(".many-tweaks-organizer-module[data-module-id]")) {
        if (row.dataset.moduleId !== moduleId) continue;
        row.classList.toggle("is-description-expanded", expanded);
        const panel = row.querySelector("[data-module-description]");
        if (panel) panel.hidden = !expanded;
        const button = row.querySelector("[data-module-description-toggle]");
        if (button) {
          const label = expanded
            ? localize("MANY_TWEAKS.ConfigurationOrganizer.ModuleDescriptionHide", "Hide module description")
            : localize("MANY_TWEAKS.ConfigurationOrganizer.ModuleDescriptionShow", "Show module description");
          button.setAttribute("aria-expanded", String(expanded));
          button.setAttribute("aria-label", label);
          button.title = label;
        }
      }
      return;
    }

    const viewToggle = event.target?.closest?.("[data-view-mode][data-view-value]");
    if (viewToggle) {
      event.preventDefault();
      const key = viewToggle.dataset.viewMode === "folders" ? "folderViewMode" : "moduleViewMode";
      this.#layout[key] = viewToggle.dataset.viewValue === "grid" ? "grid" : "list";
      await this.#persist();
      return;
    }

    const sidebarToggle = event.target?.closest?.("[data-action='toggle-folder-sidebar']");
    if (sidebarToggle) {
      event.preventDefault();
      this.#isSidebarCollapsed = !this.#isSidebarCollapsed;
      await this.render({ force: true });
      return;
    }

    const contextAction = event.target?.closest?.("[data-folder-context-action]");
    if (contextAction) {
      event.preventDefault();
      event.stopPropagation();
      const action = contextAction.dataset.folderContextAction;
      const folderId = this.#contextMenu?.dataset.folderId;
      this.#closeContextMenu();
      await this.#handleFolderContextAction(action, folderId);
      return;
    }
    if (this.#contextMenu && !this.#contextMenu.contains(event.target)) this.#closeContextMenu();

    const folderEntry = event.target?.closest?.("[data-select-folder]");
    if (folderEntry) {
      event.preventDefault();
      const nextFolderId = folderEntry.dataset.selectFolder;
      if (!nextFolderId) return;

      if (event.ctrlKey) {
        if (nextFolderId === this.#comparisonFolderId) {
          this.#comparisonFolderId = null;
        } else if (nextFolderId !== this.#selectedFolderId) {
          this.#comparisonFolderId = nextFolderId;
        }
      } else {
        if (nextFolderId === this.#selectedFolderId && !this.#comparisonFolderId) return;
        this.#selectedFolderId = nextFolderId;
        this.#comparisonFolderId = null;
      }
      await this.render({ force: true });
      return;
    }

    const createButton = event.target?.closest?.("[data-action='create-folder']");
    if (createButton) {
      event.preventDefault();
      const input = this.#root.querySelector("[data-folder-name-input]");
      const name = String(input?.value ?? "").trim().slice(0, 48);
      if (!name) {
        input?.focus();
        return;
      }
      const randomId = globalThis.foundry?.utils?.randomID?.() ?? Math.random().toString(36).slice(2, 10);
      const folderId = "folder-" + randomId;
      this.#layout.folders.push({
        id: folderId,
        name,
        modules: [],
        collapsed: false,
        sortMode: "alphabetical"
      });
      this.#selectedFolderId = folderId;
      this.#comparisonFolderId = null;
      if (input) input.value = "";
      await this.#persist();
      return;
    }

    const deleteButton = event.target?.closest?.("[data-action='delete-folder']");
    if (deleteButton) {
      event.preventDefault();
      const folder = this.#layout.folders.find((candidate) => candidate.id === deleteButton.dataset.folderId);
      if (!folder) return;
      this.#layout = deleteConfigurationFolder(this.#layout, folder.id);
      if (this.#selectedFolderId === folder.id) this.#selectedFolderId = "__unorganized__";
      await this.#persist();
    }
  };

  #handleFolderDialogSubmit = async (event) => {
    const form = event.target?.closest?.("[data-folder-dialog-form]");
    if (!form) return;

    event.preventDefault();
    event.stopPropagation();

    const folderId = form.dataset.folderId;
    const action = form.dataset.folderDialogAction;
    const folder = this.#layout.folders.find((candidate) => candidate.id === folderId);
    const input = form.querySelector("[data-folder-dialog-input]");
    if (!folder || !input) {
      this.#closeFolderDialog();
      return;
    }

    if (action === "rename") {
      const name = String(input.value ?? "").trim().slice(0, 48);
      if (!name) {
        input.focus();
        return;
      }
      this.#layout = renameConfigurationFolder(this.#layout, folderId, name);
    } else if (action === "position") {
      const rawPosition = String(input.value ?? "").trim();
      const position = Number(rawPosition);
      const maxPosition = this.#layout.folders.length;
      if (!rawPosition || !Number.isInteger(position) || position < 1 || position > maxPosition) {
        input.focus();
        input.reportValidity?.();
        return;
      }
      this.#layout = reorderConfigurationFolder(
        this.#layout,
        folderId,
        position,
        game.i18n?.lang
      );
    } else {
      return;
    }

    this.#closeFolderDialog();
    await this.#persist();
  };

  #handleContextMenu = (event) => {
    // Ignore context-menu events outside the sidebar. In particular, a
    // right-click on a module row must never change the active panes.
    const folderEntry = event.target?.closest?.("[data-folder-context-id]");
    if (!folderEntry || !this.#root?.querySelector?.(".many-tweaks-organizer-folder-list")?.contains(folderEntry)) {
      return;
    }
    if (folderEntry.dataset.folderContextId === "__unorganized__") {
      this.#closeContextMenu();
      return;
    }

    event.preventDefault();
    event.stopPropagation();
    this.#openFolderContextMenu(event, folderEntry.dataset.folderContextId);
  };

  #handleKeyDown = (event) => {
    if (event.key === "Enter" && event.target?.matches?.("[data-comparison-folder-position]")) {
      event.preventDefault();
      event.target.blur();
      return;
    }
    if (event.key === "Enter" && event.target?.matches?.("[data-folder-name]")) {
      event.preventDefault();
      event.target.blur();
      return;
    }
    if (event.key === "Enter" && event.target?.matches?.("[data-folder-name-input]")) {
      event.preventDefault();
      this.#root?.querySelector?.("[data-action='create-folder']")?.click();
      return;
    }
    if (event.key === "Tab" && this.#folderDialog) {
      const focusable = Array.from(
        this.#folderDialog.querySelectorAll("input:not([disabled]), button:not([disabled])")
      );
      if (focusable.length) {
        const first = focusable[0];
        const last = focusable[focusable.length - 1];
        if (event.shiftKey && this.#root.ownerDocument.activeElement === first) {
          event.preventDefault();
          last.focus();
        } else if (!event.shiftKey && this.#root.ownerDocument.activeElement === last) {
          event.preventDefault();
          first.focus();
        }
      }
      return;
    }
    if (event.key === "Escape" && this.#folderDialog) {
      event.preventDefault();
      this.#closeFolderDialog();
      return;
    }
    if (event.key === "Escape" && this.#contextMenu) {
      event.preventDefault();
      this.#closeContextMenu();
    }
  };

  #openFolderContextMenu(event, folderId) {
    const folder = this.#layout.folders.find((candidate) => candidate.id === folderId);
    if (!folder || !this.#root) return;
    this.#closeContextMenu();

    const document = this.#root.ownerDocument;
    const menu = document.createElement("div");
    menu.className = "many-tweaks-organizer-context-menu";
    menu.setAttribute("role", "menu");
    menu.setAttribute("aria-label", localize(
      "MANY_TWEAKS.ConfigurationOrganizer.FolderContextMenu",
      "Folder options"
    ));
    menu.dataset.folderId = folderId;

    const actions = [
      {
        action: "rename",
        icon: "fa-pen",
        label: localize("MANY_TWEAKS.ConfigurationOrganizer.FolderContextRename", "Edit name")
      },
      {
        action: "position",
        icon: "fa-list-ol",
        label: localize("MANY_TWEAKS.ConfigurationOrganizer.FolderContextPosition", "Change position")
      },
      {
        action: "clear",
        icon: "fa-broom",
        label: localize("MANY_TWEAKS.ConfigurationOrganizer.FolderContextClear", "Clear folder")
      },
      {
        action: "delete",
        icon: "fa-trash",
        label: localize("MANY_TWEAKS.ConfigurationOrganizer.FolderContextDelete", "Delete folder"),
        destructive: true
      }
    ];

    for (const item of actions) {
      if (item.destructive) {
        const divider = document.createElement("div");
        divider.className = "many-tweaks-organizer-context-menu-divider";
        divider.setAttribute("role", "separator");
        menu.appendChild(divider);
      }
      const button = document.createElement("button");
      button.type = "button";
      button.className = "many-tweaks-organizer-context-menu-item";
      if (item.destructive) button.classList.add("is-destructive");
      button.dataset.folderContextAction = item.action;
      button.setAttribute("role", "menuitem");

      const icon = document.createElement("i");
      icon.className = "fa-solid " + item.icon;
      icon.setAttribute("aria-hidden", "true");
      const label = document.createElement("span");
      label.textContent = item.label;
      button.append(icon, label);
      menu.appendChild(button);
    }

    const container = this.#root.matches?.(".many-tweaks-configuration-organizer")
      ? this.#root
      : this.#root.querySelector?.(".many-tweaks-configuration-organizer") ?? this.#root;
    container.appendChild(menu);
    this.#contextMenu = menu;

    const rootBounds = container.getBoundingClientRect();
    const menuWidth = menu.offsetWidth || 196;
    const menuHeight = menu.offsetHeight || 124;
    const maxLeft = Math.max(6, container.clientWidth - menuWidth - 6);
    const maxTop = Math.max(6, container.clientHeight - menuHeight - 6);
    const left = Math.max(6, Math.min(event.clientX - rootBounds.left, maxLeft));
    const top = Math.max(6, Math.min(event.clientY - rootBounds.top, maxTop));
    menu.style.left = left + "px";
    menu.style.top = top + "px";
    menu.querySelector("button")?.focus();
  }

  #openFolderDialog(folderId, action) {
    const folder = this.#layout.folders.find((candidate) => candidate.id === folderId);
    if (!folder || !this.#root || !["rename", "position"].includes(action)) return;

    this.#closeContextMenu();
    this.#closeFolderDialog();

    const document = this.#root.ownerDocument;
    const isRename = action === "rename";
    const orderedFolders = getOrderedConfigurationFolders(this.#layout, game.i18n?.lang);
    const currentPosition = Math.max(
      1,
      orderedFolders.findIndex((candidate) => candidate.id === folderId) + 1
    );

    const backdrop = document.createElement("div");
    backdrop.className = "many-tweaks-organizer-dialog-backdrop";
    backdrop.dataset.folderDialogBackdrop = "true";

    const dialog = document.createElement("section");
    dialog.className = "many-tweaks-organizer-dialog";
    dialog.setAttribute("role", "dialog");
    dialog.setAttribute("aria-modal", "true");
    dialog.setAttribute("aria-labelledby", "many-tweaks-organizer-dialog-title");

    const heading = document.createElement("h3");
    heading.id = "many-tweaks-organizer-dialog-title";
    heading.textContent = isRename
      ? localize("MANY_TWEAKS.ConfigurationOrganizer.FolderDialogRenameTitle", "Rename folder")
      : localize("MANY_TWEAKS.ConfigurationOrganizer.FolderDialogPositionTitle", "Change folder position");

    const form = document.createElement("form");
    form.className = "many-tweaks-organizer-dialog-form";
    form.dataset.folderDialogForm = "true";
    form.dataset.folderId = folderId;
    form.dataset.folderDialogAction = action;

    const label = document.createElement("label");
    label.htmlFor = "many-tweaks-organizer-dialog-input";
    label.textContent = isRename
      ? localize("MANY_TWEAKS.ConfigurationOrganizer.FolderDialogNameLabel", "Folder name")
      : localize("MANY_TWEAKS.ConfigurationOrganizer.FolderPosition", "Position");

    const input = document.createElement("input");
    input.id = "many-tweaks-organizer-dialog-input";
    input.dataset.folderDialogInput = "true";
    input.name = isRename ? "folderName" : "folderPosition";
    input.required = true;
    input.autocomplete = "off";
    if (isRename) {
      input.type = "text";
      input.maxLength = 48;
      input.value = folder.name;
    } else {
      input.type = "number";
      input.inputMode = "numeric";
      input.min = "1";
      input.max = String(this.#layout.folders.length);
      input.step = "1";
      input.value = String(currentPosition);
    }

    const footer = document.createElement("footer");
    footer.className = "many-tweaks-organizer-dialog-actions";

    const cancel = document.createElement("button");
    cancel.type = "button";
    cancel.className = "many-tweaks-organizer-dialog-button";
    cancel.dataset.folderDialogClose = "true";
    cancel.textContent = localize("MANY_TWEAKS.ConfigurationOrganizer.FolderDialogCancel", "Cancel");

    const save = document.createElement("button");
    save.type = "submit";
    save.className = "many-tweaks-organizer-dialog-button is-primary";
    save.textContent = localize("MANY_TWEAKS.ConfigurationOrganizer.FolderDialogSave", "Save");

    footer.append(cancel, save);
    form.append(label, input, footer);
    dialog.append(heading, form);
    backdrop.appendChild(dialog);
    this.#root.appendChild(backdrop);
    this.#folderDialog = backdrop;

    input.focus();
    input.select?.();
  }

  #closeFolderDialog() {
    this.#folderDialog?.remove();
    this.#folderDialog = null;
  }

  #closeContextMenu() {
    this.#contextMenu?.remove();
    this.#contextMenu = null;
  }

  async #handleFolderContextAction(action, folderId) {
    const folder = this.#layout.folders.find((candidate) => candidate.id === folderId);
    if (!folder) return;

    if (action === "rename" || action === "position") {
      this.#openFolderDialog(folderId, action);
      return;
    }

    if (action === "clear") {
      this.#layout = clearConfigurationFolder(this.#layout, folderId);
      await this.#persist();
      return;
    }

    if (action === "delete") {
      this.#layout = deleteConfigurationFolder(this.#layout, folderId);
      if (this.#selectedFolderId === folderId) this.#selectedFolderId = "__unorganized__";
      if (this.#comparisonFolderId === folderId) this.#comparisonFolderId = null;
      await this.#persist();
    }
  }

  #handleInput = (event) => {
    const folderSearch = event.target?.closest?.("[data-folder-search]");
    if (folderSearch) {
      this.#folderSearchQuery = String(folderSearch.value ?? "");
      this.#applyFolderSearch();
      return;
    }
    const searchInput = event.target?.closest?.("[data-module-search]");
    if (!searchInput) return;
    this.#moduleSearchQuery = String(searchInput.value ?? "");
    this.#applyModuleSearch();
  };

  #applyFolderSearch() {
    if (!this.#root) return;
    const query = String(this.#folderSearchQuery ?? "").trim()
      .normalize("NFD").replace(/\p{M}/gu, "")
      .toLocaleLowerCase(game.i18n?.lang || undefined);
    const moduleNames = new Map(this.#modules.map((module) => [
      module.id,
      String(module.name ?? module.title ?? module.id)
        .normalize("NFD").replace(/\p{M}/gu, "")
        .toLocaleLowerCase(game.i18n?.lang || undefined)
    ]));
    const nav = this.#root.querySelector("[data-folder-order-list]");
    if (!nav) return;
    const assignedToFolders = new Set(this.#layout.folders.flatMap((folder) => folder.modules));
    let visibleCount = 0;
    for (const entry of nav.querySelectorAll("[data-folder-search-id]")) {
      const id = entry.dataset.folderSearchId;
      const folder = id === "__unorganized__"
        ? null
        : this.#layout.folders.find((candidate) => candidate.id === id);
      const ids = id === "__unorganized__"
        ? this.#modules.map((module) => module.id).filter((moduleId) => !assignedToFolders.has(moduleId))
        : (folder?.modules ?? []);
      const ownName = String(folder?.name ?? (id === "__unorganized__"
        ? localize("MANY_TWEAKS.ConfigurationOrganizer.Unorganized", "Unorganized modules")
        : ""))
        .normalize("NFD").replace(/\p{M}/gu, "")
        .toLocaleLowerCase(game.i18n?.lang || undefined);
      const moduleMatch = ids.some((moduleId) => (moduleNames.get(moduleId) ?? "").includes(query));
      const matches = !query || ownName.includes(query) || moduleMatch;
      entry.hidden = !matches;
      if (matches) visibleCount += 1;
    }
    const divider = nav.querySelector(".many-tweaks-organizer-sidebar-divider");
    if (divider) divider.hidden = Boolean(query);
    const empty = nav.querySelector("[data-folder-search-empty]");
    if (empty) empty.hidden = !query || visibleCount > 0;
  }

  #applyModuleSearch() {
    if (!this.#root) return;
    const query = String(this.#moduleSearchQuery ?? "")
      .trim()
      .normalize("NFD")
      .replace(/\p{M}/gu, "")
      .toLocaleLowerCase(game.i18n?.lang || undefined);

    for (const list of this.#root.querySelectorAll(".many-tweaks-organizer-module-list")) {
      const rows = [...list.querySelectorAll(".many-tweaks-organizer-module[data-module-id]")];
      let visibleCount = 0;
      for (const row of rows) {
        const name = String(row.dataset.moduleName ?? row.title ?? row.textContent ?? "")
          .normalize("NFD")
          .replace(/\p{M}/gu, "")
          .toLocaleLowerCase(game.i18n?.lang || undefined);
        const matches = !query || name.includes(query);
        row.hidden = !matches;
        if (matches) visibleCount += 1;
      }
      const noResults = list.querySelector("[data-module-search-empty]");
      if (noResults) noResults.hidden = !query || visibleCount > 0 || rows.length === 0;
    }
  }

  #handleChange = async (event) => {
    const folderNameInput = event.target?.closest?.("[data-folder-name]");
    if (folderNameInput) {
      const folderId = folderNameInput.dataset.folderName;
      const name = String(folderNameInput.value ?? "").trim().slice(0, 48);
      if (!name) {
        await this.render({ force: true });
        return;
      }
      this.#layout = renameConfigurationFolder(this.#layout, folderId, name);
      await this.#persist();
      return;
    }

    const paneSelect = event.target?.closest?.("[data-pane-folder-select]");
    if (paneSelect) {
      const folderId = paneSelect.value;
      if (paneSelect.dataset.paneFolderSelect === "comparison") {
        if (folderId === this.#selectedFolderId) {
          const previousPrimary = this.#selectedFolderId;
          this.#selectedFolderId = this.#comparisonFolderId;
          this.#comparisonFolderId = previousPrimary;
        } else {
          this.#comparisonFolderId = folderId;
        }
      } else {
        const previousPrimary = this.#selectedFolderId;
        this.#selectedFolderId = folderId;
        if (folderId === this.#comparisonFolderId) this.#comparisonFolderId = previousPrimary;
      }
      await this.render({ force: true });
      return;
    }

    const unorganizedSort = event.target?.closest?.("[data-unorganized-sort]");
    if (unorganizedSort) {
      this.#layout = setUnorganizedConfigurationModuleSortMode(this.#layout, unorganizedSort.value);
      await this.#persist();
      return;
    }

    const folderOrderSelect = event.target?.closest?.("[data-folder-order-mode]");
    if (folderOrderSelect) {
      this.#layout = setConfigurationFolderOrderMode(
        this.#layout,
        folderOrderSelect.value
      );
      await this.#persist();
      return;
    }

    const comparisonPositionInput = event.target?.closest?.("[data-comparison-folder-position]");
    if (comparisonPositionInput) {
      const rawPosition = String(comparisonPositionInput.value ?? "").trim();
      const position = Number(rawPosition);
      if (!rawPosition || !Number.isInteger(position) || position < 1 || position > this.#layout.folders.length) {
        comparisonPositionInput.focus();
        comparisonPositionInput.reportValidity?.();
        return;
      }
      this.#layout = reorderConfigurationFolder(
        this.#layout,
        comparisonPositionInput.dataset.comparisonFolderPosition,
        position,
        game.i18n?.lang
      );
      await this.#persist();
      return;
    }

    const folderPositionInput = event.target?.closest?.("[data-folder-position]");
    if (folderPositionInput) {
      const rawPosition = String(folderPositionInput.value ?? "").trim();
      const position = Number(rawPosition);
      if (!rawPosition || !Number.isFinite(position)) {
        await this.render({ force: true });
        return;
      }
      this.#layout = reorderConfigurationFolder(
        this.#layout,
        folderPositionInput.dataset.folderPosition,
        position,
        game.i18n?.lang
      );
      await this.#persist();
      return;
    }

    const sortSelect = event.target?.closest?.("[data-folder-sort]");
    if (sortSelect) {
      const folder = this.#layout.folders.find(
        (candidate) => candidate.id === sortSelect.dataset.folderSort
      );
      if (!folder) return;
      this.#layout = setConfigurationFolderSortMode(
        this.#layout,
        folder.id,
        sortSelect.value
      );
      await this.#persist();
      return;
    }

  };

  #handleDragStart = (event) => {
    const interactiveTarget = event.target?.closest?.("input, select, textarea, button");
    const interactiveFolderEntry = interactiveTarget?.matches?.("[data-folder-order-id], [data-folder-drag-id]");
    if (interactiveTarget && !interactiveFolderEntry) {
      event.preventDefault();
      return;
    }

    const folderEntry = event.target?.closest?.("[data-folder-order-id], [data-folder-drag-id]");
    if (folderEntry && event.dataTransfer) {
      const folderId = folderEntry.dataset.folderOrderId ?? folderEntry.dataset.folderDragId;
      if (!folderId) {
        event.preventDefault();
        return;
      }
      event.dataTransfer.effectAllowed = "move";
      event.dataTransfer.setData("application/x-many-tweaks-folder-id", folderId);
      event.dataTransfer.setData("text/plain", "folder:" + folderId);
      this.#root.dataset.draggingFolderId = folderId;
      folderEntry.classList.add("is-folder-dragging");
      return;
    }

    const moduleEntry = event.target?.closest?.(".many-tweaks-organizer-module[data-module-id]");
    if (!moduleEntry || !event.dataTransfer) {
      event.preventDefault();
      return;
    }
    const moduleId = moduleEntry.dataset.moduleId;
    if (!moduleId || this.#fixedCategoryIds.includes(moduleId) || moduleId === "core") {
      event.preventDefault();
      return;
    }

    if (!this.#batchSelectedModuleIds.has(moduleId) && this.#batchSelectedModuleIds.size > 0) {
      this.#clearBatchModuleSelection();
    }
    const moduleIds = getConfigurationOrganizerBatchModuleIds(
      moduleId,
      this.#batchSelectedModuleIds,
      this.#modules,
      this.#fixedCategoryIds
    );
    if (!moduleIds.length) {
      event.preventDefault();
      return;
    }

    event.dataTransfer.effectAllowed = "move";
    if (moduleIds.length > 1) {
      const payload = JSON.stringify(moduleIds);
      event.dataTransfer.setData("application/x-many-tweaks-configuration-modules", payload);
      event.dataTransfer.setData("text/plain", "modules:" + payload);
      this.#root.dataset.draggingModuleIds = payload;
    } else {
      event.dataTransfer.setData("application/x-many-tweaks-module-id", moduleIds[0]);
      event.dataTransfer.setData("text/plain", "module:" + moduleIds[0]);
      this.#root.dataset.draggingModuleId = moduleIds[0];
    }
    moduleEntry.classList.add("is-dragging");
  };

  #toggleBatchModuleSelection(moduleEntry) {
    const moduleId = moduleEntry?.dataset?.moduleId;
    if (!moduleId) return;
    const selected = !this.#batchSelectedModuleIds.has(moduleId);
    if (selected) this.#batchSelectedModuleIds.add(moduleId);
    else this.#batchSelectedModuleIds.delete(moduleId);

    for (const row of this.#root?.querySelectorAll?.(".many-tweaks-organizer-module[data-module-id]") ?? []) {
      if (row.dataset.moduleId !== moduleId) continue;
      row.classList.toggle("many-tweaks-batch-selected", selected);
      if (selected) row.setAttribute("data-many-tweaks-batch-selected", "true");
      else row.removeAttribute("data-many-tweaks-batch-selected");
    }
  }

  #clearBatchModuleSelection() {
    this.#batchSelectedModuleIds.clear();
    for (const row of this.#root?.querySelectorAll?.(".many-tweaks-organizer-module.many-tweaks-batch-selected") ?? []) {
      row.classList.remove("many-tweaks-batch-selected");
      row.removeAttribute("data-many-tweaks-batch-selected");
    }
  }

  #getDraggedModuleIds(event = null) {
    const transferText = String(event?.dataTransfer?.getData("text/plain") ?? "");
    const serialized = this.#root?.dataset.draggingModuleIds
      || event?.dataTransfer?.getData("application/x-many-tweaks-configuration-modules")
      || (transferText.startsWith("modules:") ? transferText.slice("modules:".length) : "");
    if (serialized) {
      try {
        const ids = JSON.parse(serialized);
        if (Array.isArray(ids)) {
          return [...new Set(ids)].filter((id) =>
            typeof id === "string"
            && this.#modules.some((module) => module.id === id)
            && !this.#fixedCategoryIds.includes(id)
            && id !== "core"
          );
        }
      } catch {
        // Fall back to a single-module transfer below.
      }
    }

    const moduleId = this.#root?.dataset.draggingModuleId
      || event?.dataTransfer?.getData("application/x-many-tweaks-module-id")
      || (transferText.startsWith("module:") ? transferText.slice("module:".length) : "");
    return moduleId && this.#modules.some((module) => module.id === moduleId)
      ? [moduleId]
      : [];
  }

  #handleDragOver = (event) => {
    if (!event.dataTransfer) return;

    const plainFolderData = String(event.dataTransfer.getData("text/plain") ?? "");
    const transferredFolderId = event.dataTransfer.getData("application/x-many-tweaks-folder-id")
      || (plainFolderData.startsWith("folder:") ? plainFolderData.slice("folder:".length) : "");
    const transferTypes = Array.from(event.dataTransfer.types ?? []);
    const hasFolderTransfer = transferTypes.includes("application/x-many-tweaks-folder-id");
    const draggingFolderId = this.#root?.dataset.draggingFolderId || transferredFolderId;
    if (draggingFolderId || hasFolderTransfer) {
      const folderTarget = event.target?.closest?.("[data-folder-order-id]");
      const folderList = event.target?.closest?.("[data-folder-order-list]");
      const secondaryDropTarget = event.target?.closest?.("[data-folder-pane-open-secondary]");
      const paneTarget = event.target?.closest?.("[data-folder-pane-drop]");
      const modulePanelTarget = event.target?.closest?.(".many-tweaks-organizer-module-panel");
      this.#root.querySelectorAll(".is-folder-drop-target, .is-folder-order-drop-target, .is-folder-pane-drop-target")
        .forEach((element) => element.classList.remove("is-folder-drop-target", "is-folder-order-drop-target", "is-folder-pane-drop-target"));

      const isUnorganizedSource = draggingFolderId === "__unorganized__";
      const isViewerTarget = Boolean(secondaryDropTarget || paneTarget || modulePanelTarget);
      if (isUnorganizedSource || !draggingFolderId) {
        if (!isViewerTarget) return;
      } else if (!folderTarget && !folderList && !isViewerTarget) {
        return;
      }

      event.preventDefault();
      event.dataTransfer.dropEffect = "move";
      if (secondaryDropTarget) {
        secondaryDropTarget.classList.add("is-folder-pane-drop-target");
      } else if (paneTarget || modulePanelTarget) {
        (paneTarget || modulePanelTarget).classList.add("is-folder-pane-drop-target");
      } else if (folderTarget && folderTarget.dataset.folderOrderId !== draggingFolderId) {
        const bounds = folderTarget.getBoundingClientRect();
        const after = event.clientY >= bounds.top + bounds.height / 2;
        folderTarget.classList.add("is-folder-drop-target");
        folderTarget.dataset.folderDropPlacement = after ? "after" : "before";
      } else if (folderList) {
        folderList.classList.add("is-folder-order-drop-target");
      }
      return;
    }

    const draggingModuleIds = this.#getDraggedModuleIds(event);
    if (!draggingModuleIds.length) return;
    const draggingModuleIdSet = new Set(draggingModuleIds);
    const moduleTarget = event.target?.closest?.(".many-tweaks-organizer-module");
    const folderTarget = event.target?.closest?.("[data-drop-folder-id]");
    const unorganizedTarget = event.target?.closest?.("[data-drop-unorganized]");

    this.#root.querySelectorAll(".is-drop-target, .is-insertion-target").forEach((element) => {
      element.classList.remove("is-drop-target", "is-insertion-target");
    });

    if (!moduleTarget && !folderTarget && !unorganizedTarget) return;
    event.preventDefault();
    event.dataTransfer.dropEffect = "move";

    if (moduleTarget && draggingModuleIdSet.has(moduleTarget.dataset.moduleId)) return;
    if (moduleTarget) {
      const targetFolderId = moduleTarget.dataset.folderId || null;
      const targetFolder = targetFolderId
        ? this.#layout.folders.find((folder) => folder.id === targetFolderId)
        : null;
      const targetUsesManualOrder = targetFolder
        ? targetFolder.sortMode === "manual"
        : this.#layout.unorganizedSortMode === "manual";
      if (targetUsesManualOrder) {
        moduleTarget.classList.add("is-insertion-target");
      } else {
        moduleTarget.closest(".many-tweaks-organizer-module-list")?.classList.add("is-drop-target");
      }
      return;
    }

    if (folderTarget) folderTarget.classList.add("is-drop-target");
    else if (unorganizedTarget) unorganizedTarget.classList.add("is-drop-target");
  };

  #handleDrop = async (event) => {
    const plainFolderData = String(event.dataTransfer?.getData("text/plain") ?? "");
    const transferredFolderId = event.dataTransfer?.getData("application/x-many-tweaks-folder-id")
      || (plainFolderData.startsWith("folder:") ? plainFolderData.slice("folder:".length) : "");
    const draggedFolderId = this.#root?.dataset.draggingFolderId || transferredFolderId;
    if (draggedFolderId) {
      const folderTarget = event.target?.closest?.("[data-folder-order-id]");
      const folderList = event.target?.closest?.("[data-folder-order-list]");
      const secondaryDropTarget = event.target?.closest?.("[data-folder-pane-open-secondary]");
      const paneTarget = event.target?.closest?.("[data-folder-pane-drop]");
      const modulePanelTarget = event.target?.closest?.(".many-tweaks-organizer-module-panel");
      const isUnorganizedSource = draggedFolderId === "__unorganized__";
      const isViewerTarget = Boolean(secondaryDropTarget || paneTarget || modulePanelTarget);
      if (isUnorganizedSource) {
        if (!isViewerTarget) return;
      } else if (!folderTarget && !folderList && !isViewerTarget) {
        return;
      }
      event.preventDefault();

      if (isViewerTarget) {
        this.#clearDragState();
        if (draggedFolderId !== this.#selectedFolderId) {
          this.#comparisonFolderId = draggedFolderId;
        } else if (this.#comparisonFolderId === draggedFolderId) {
          this.#comparisonFolderId = null;
        }
        await this.render({ force: true });
        return;
      }

      const targetFolderId = folderTarget?.dataset.folderOrderId ?? null;
      if (targetFolderId === draggedFolderId) {
        this.#clearDragState();
        return;
      }
      const placement = folderTarget?.dataset.folderDropPlacement ?? "end";
      this.#clearDragState();
      this.#layout = moveConfigurationFolder(
        this.#layout,
        draggedFolderId,
        targetFolderId,
        placement,
        game.i18n?.lang
      );
      await this.#persist();
      return;
    }

    const moduleIds = this.#getDraggedModuleIds(event);
    if (!moduleIds.length) return;
    const draggedModuleIdSet = new Set(moduleIds);

    const moduleTarget = event.target?.closest?.(".many-tweaks-organizer-module");
    if (moduleTarget && draggedModuleIdSet.has(moduleTarget.dataset.moduleId)) {
      this.#clearDragState();
      return;
    }
    const folderTarget = event.target?.closest?.("[data-drop-folder-id]");
    const unorganizedTarget = event.target?.closest?.("[data-drop-unorganized]");
    if (!moduleTarget && !folderTarget && !unorganizedTarget) return;
    event.preventDefault();

    let destinationFolderId = null;
    let beforeModuleId = null;
    if (moduleTarget && !draggedModuleIdSet.has(moduleTarget.dataset.moduleId)) {
      destinationFolderId = moduleTarget.dataset.folderId || null;
      const destinationFolder = destinationFolderId
        ? this.#layout.folders.find((folder) => folder.id === destinationFolderId)
        : null;
      const destinationUsesManualOrder = destinationFolder
        ? destinationFolder.sortMode === "manual"
        : this.#layout.unorganizedSortMode === "manual";
      if (destinationUsesManualOrder) beforeModuleId = moduleTarget.dataset.moduleId;
    } else if (folderTarget) {
      destinationFolderId = folderTarget.dataset.dropFolderId;
    } else if (!unorganizedTarget) {
      return;
    }

    this.#clearDragState();
    for (const moduleId of moduleIds) {
      this.#layout = moveConfigurationModule(
        this.#layout,
        moduleId,
        destinationFolderId,
        beforeModuleId,
        this.#fixedCategoryIds
      );
    }
    if (moduleIds.length > 1) this.#clearBatchModuleSelection();
    // Module moves change assignments only. Keep the current folder selected;
    // the user remains in the same pane while the moved item disappears/appears.
    await this.#persist();
  };

  #handleDragEnd = () => this.#clearDragState();

  #clearDragState() {
    if (!this.#root) return;
    delete this.#root.dataset.draggingModuleId;
    delete this.#root.dataset.draggingModuleIds;
    delete this.#root.dataset.draggingFolderId;
    this.#root.querySelectorAll(".is-dragging, .is-drop-target, .is-insertion-target, .is-folder-dragging, .is-folder-drop-target, .is-folder-order-drop-target, .is-folder-pane-drop-target").forEach((element) => {
      element.classList.remove("is-dragging", "is-drop-target", "is-insertion-target", "is-folder-dragging", "is-folder-drop-target", "is-folder-order-drop-target", "is-folder-pane-drop-target");
      delete element.dataset.folderDropPlacement;
    });
  }

  async #persist() {
    await saveLayout(this.#layout);
    this.#layout = getSettingsLayout();
    if (this.rendered) await this.render({ force: true });
  }

  #removeListeners() {
    if (!this.#root) return;
    this.#closeContextMenu();
    this.#closeFolderDialog();
    this.#root.removeEventListener("click", this.#handleClick);
    this.#root.removeEventListener("submit", this.#handleFolderDialogSubmit);
    this.#root.removeEventListener("input", this.#handleInput);
    this.#root.removeEventListener("change", this.#handleChange);
    this.#root.removeEventListener("contextmenu", this.#handleContextMenu);
    this.#root.removeEventListener("keydown", this.#handleKeyDown);
    this.#root.removeEventListener("dragstart", this.#handleDragStart);
    this.#root.removeEventListener("dragover", this.#handleDragOver);
    this.#root.removeEventListener("drop", this.#handleDrop);
    this.#root.removeEventListener("dragend", this.#handleDragEnd);
    this.#clearDragState();
    this.#root = null;
  }
}

function registerOrganizerFrameAction(application) {
  const actions = application?.options?.actions;
  if (!actions || typeof actions !== "object" || actions[HEADER_ACTION]) return;

  try {
    actions[HEADER_ACTION] = organizerFrameAction;
    organizerActionApplications.add(application);
  } catch (error) {
    console.warn("[Many Tweaks] Could not register the Configuration Organizer frame action.", error);
  }
}

function installOrganizerFrameButtonPatches(logger) {
  const applicationClasses = [
    foundry.applications?.settings?.SettingsConfig,
    foundry.applications?.sidebar?.apps?.ControlsConfig
  ].filter((ApplicationClass) => typeof ApplicationClass === "function");

  const cleanups = [];
  for (const ApplicationClass of new Set(applicationClasses)) {
    const prototype = ApplicationClass.prototype;
    const originalMethod = prototype?._getFrameButtons;
    if (typeof originalMethod !== "function") {
      logger?.warn?.("Configuration Organizer could not find _getFrameButtons on " + ApplicationClass.name + ".");
      continue;
    }

    const originalActionMethod = prototype?._onClickAction;
    const originalDescriptor = Object.getOwnPropertyDescriptor(prototype, "_getFrameButtons");
    const originalActionDescriptor = Object.getOwnPropertyDescriptor(prototype, "_onClickAction");
    const wrappedMethod = function (...args) {
      const buttons = originalMethod.apply(this, args);
      if (!Array.isArray(buttons) || !activeFeature || !isCategoryNavigationApplication(this)) return buttons;
      if (buttons.some((button) => button?.action === HEADER_ACTION)) return buttons;

      buttons.unshift({
        action: HEADER_ACTION,
        icon: "fa-solid fa-folder-tree",
        label: localize(
          "MANY_TWEAKS.ConfigurationOrganizer.OpenManager",
          "Organize module folders"
        )
      });
      return buttons;
    };

    const wrappedActionMethod = function (event, target) {
      const action = target?.dataset?.action ?? target?.getAttribute?.("data-action");
      if (activeFeature && isCategoryNavigationApplication(this) && action === HEADER_ACTION) {
        event?.preventDefault?.();
        return openOrganizer(this);
      }
      return originalActionMethod?.call(this, event, target);
    };

    prototype._getFrameButtons = wrappedMethod;
    if (typeof originalActionMethod === "function") prototype._onClickAction = wrappedActionMethod;

    cleanups.push(() => {
      if (prototype._getFrameButtons === wrappedMethod) {
        if (originalDescriptor) Object.defineProperty(prototype, "_getFrameButtons", originalDescriptor);
        else delete prototype._getFrameButtons;
      }
      if (prototype._onClickAction === wrappedActionMethod) {
        if (originalActionDescriptor) Object.defineProperty(prototype, "_onClickAction", originalActionDescriptor);
        else delete prototype._onClickAction;
      }
    });
  }

  return () => {
    for (const cleanup of cleanups.reverse()) cleanup();
  };
}

export const configurationOrganizer = Object.freeze({
  id: "configuration-organizer",
  category: "tweaks",
  scope: "client",
  defaultEnabled: false,
  requiresReload: false,
  name: "MANY_TWEAKS.Features.ConfigurationOrganizer.Name",
  hint: "MANY_TWEAKS.Features.ConfigurationOrganizer.Hint",
  registerSettings: registerConfigurationOrganizerSettings,

  enable({ logger } = {}) {
    activeFeature = true;

    const onRenderApplication = (application, element) => {
      if (!activeFeature || !isCategoryNavigationApplication(application)) return;
      try {
        registerOrganizerFrameAction(application);
        applyCategoryNavigationGrouping(application, element);
      } catch (error) {
        logger?.error?.("Could not organize a native Foundry category menu.", error);
      }
    };

    const removeFrameButtonPatches = installOrganizerFrameButtonPatches(logger);
    const renderHookId = Hooks.on("renderApplicationV2", onRenderApplication);

    return () => {
      activeFeature = false;
      removeFrameButtonPatches();
      Hooks.off("renderApplicationV2", renderHookId);
      organizerWindow?.close?.();
      organizerWindow = null;

      for (const application of organizerActionApplications) {
        const actions = application?.options?.actions;
        if (actions?.[HEADER_ACTION] === organizerFrameAction) {
          delete actions[HEADER_ACTION];
        }
        getApplicationElement(application)
          ?.querySelectorAll?.('[data-action="' + HEADER_ACTION + '"]')
          .forEach((button) => button.remove());
      }
      organizerActionApplications.clear();

      for (const record of trackedNavigationStates) {
        const { nav, state } = record;
        nav.removeEventListener("click", state.onClick);
        state.searchRoot?.removeEventListener("input", state.onSearchInput);
        state.onClick = null;
        state.onSearchInput = null;
        state.searchRoot = null;
        restoreNavigation(nav, state);
        nav.classList.remove(
          "many-tweaks-configuration-nav--vertical",
          "many-tweaks-configuration-nav--horizontal",
          "many-tweaks-configuration-nav--controls"
        );
      }
      trackedNavigationStates.clear();

      // Leave open native windows in place. Their Foundry-owned content, form data,
      // and window geometry remain intact; only our inserted group headers are removed.
    };
  }
});
