import { MODULE_ID } from "../../core/constants.js";
import { getApplicationElement, getOpenApplications } from "../../core/application-utils.js";
import {
  buildConfigurationOrganizerGroups,
  moveConfigurationModule,
  normalizeConfigurationOrganizerLayout,
  setConfigurationFolderCollapsed,
  setConfigurationFolderSortMode,
  setConfigurationFolderOrderMode,
  reorderConfigurationFolder
} from "./configuration-organizer-state.js";

const LAYOUT_SETTING = "configuration-organizer-layout";
const HEADER_ACTION = "many-tweaks-configuration-organizer";
const HEADER_ATTRIBUTE = "data-many-tweaks-folder-header";
const COLLAPSED_CLASS = "many-tweaks-configuration-module-collapsed";
const FOLDER_MEMBER_CLASS = "many-tweaks-configuration-module-in-folder";
const FOLDER_ID_ATTRIBUTE = "data-many-tweaks-folder-id";
const MODULE_FOLDER_HEADER_ATTRIBUTE = "data-many-tweaks-module-folder-header";
const MODULE_FOLDER_MEMBER_CLASS = "many-tweaks-module-management-folder-member";
const MODULE_FOLDER_COLLAPSED_CLASS = "many-tweaks-module-management-collapsed";
const { ApplicationV2, HandlebarsApplicationMixin } = foundry.applications.api;

let activeFeature = false;
let organizerWindow = null;
const navigationStates = new WeakMap();
const trackedNavigationStates = new Set();
const moduleManagementStates = new WeakMap();
const trackedModuleManagementStates = new Set();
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

function isModuleManagementApplication(application) {
  const ModuleManagement = foundry.applications?.sidebar?.apps?.ModuleManagement;
  if (typeof ModuleManagement === "function" && application instanceof ModuleManagement) return true;
  return application?.constructor?.name === "ModuleManagement"
    || (application?.id ?? application?.options?.id) === "module-management";
}

function isCategoryNavigationApplication(application) {
  return isSettingsConfigApplication(application) || isControlsConfigApplication(application);
}

function isOrganizerApplication(application) {
  return isCategoryNavigationApplication(application) || isModuleManagementApplication(application);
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

function getSettingsFrameRoot(application, renderedRoot) {
  const applicationRoot = getApplicationElement(application);
  if (applicationRoot?.matches?.(".application")) return applicationRoot;
  if (renderedRoot?.matches?.(".application")) return renderedRoot;
  return renderedRoot?.closest?.(".application")
    ?? applicationRoot
    ?? renderedRoot;
}

function registerOrganizerFrameAction(application) {
  const actions = application?.options?.actions;
  if (!actions || typeof actions !== "object" || actions[HEADER_ACTION]) return;

  try {
    actions[HEADER_ACTION] = organizerFrameAction;
    organizerActionApplications.add(application);
  } catch (error) {
    console.warn("[Many Tweaks] Could not register the Configuration Organizer ApplicationV2 action.", error);
  }
}

function attachOrganizerFrameClick(application, root, state) {
  const frameRoot = getSettingsFrameRoot(application, root);
  if (!frameRoot) return;

  if (state.frameRoot === frameRoot && state.onFrameClick) return;

  state.frameRoot?.removeEventListener("click", state.onFrameClick, true);
  state.frameRoot = frameRoot;
  state.onFrameClick = (event) => {
    const button = event.target?.closest?.('[data-action="' + HEADER_ACTION + '"]');
    if (!button || !frameRoot.contains(button)) return;

    event.preventDefault();
    event.stopPropagation();
    event.stopImmediatePropagation();
    try {
      openOrganizer(application);
    } catch (error) {
      console.error("[Many Tweaks] Could not open Configuration Organizer.", error);
      ui.notifications?.error?.(localize(
        "MANY_TWEAKS.ConfigurationOrganizer.OpenFailed",
        "Could not open the Configuration Organizer."
      ));
    }
  };
  // Frame buttons use the ApplicationV2 data-action dispatcher. Capture this
  // one action before the generic dispatcher so it opens the manager directly.
  frameRoot.addEventListener("click", state.onFrameClick, true);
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
      record.state.frameRoot?.removeEventListener("click", record.state.onFrameClick, true);
      record.state.frameRoot = null;
      record.state.onFrameClick = null;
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
      frameRoot: null,
      onFrameClick: null,
      application
    };
    navigationStates.set(nav, state);
  }
  if (![...trackedNavigationStates].some((record) => record.nav === nav)) {
    trackedNavigationStates.add({ nav, state });
  }

  restoreNavigation(nav, state);
  state.application = application;
  registerOrganizerFrameAction(application);
  attachOrganizerFrameClick(application, root, state);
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


function getModuleManagementList(root, application) {
  const applicationRoot = getApplicationElement(application);
  for (const candidate of [root, applicationRoot]) {
    if (!candidate?.querySelector) continue;
    const list = candidate.matches?.("#module-list")
      ? candidate
      : candidate.querySelector("#module-list");
    if (list) return list;
  }
  return null;
}

function getModuleManagementEntries(list) {
  const entries = new Map();
  for (const element of list.querySelectorAll(":scope > li.package[data-module-id]")) {
    const id = element.dataset?.moduleId ?? element.getAttribute?.("data-module-id");
    if (!id || entries.has(id)) continue;
    const module = game.modules?.get?.(id);
    const title = module?.title ?? module?.name;
    const fallbackTitle = element.querySelector?.(".package-title")?.textContent?.trim();
    entries.set(id, {
      id,
      name: typeof title === "string" && title.trim()
        ? title.trim()
        : fallbackTitle || id,
      entry: element
    });
  }
  return entries;
}

function restoreModuleManagementList(list, state) {
  list.querySelectorAll("[" + MODULE_FOLDER_HEADER_ATTRIBUTE + "]").forEach((element) => element.remove());
  list.querySelectorAll("." + MODULE_FOLDER_COLLAPSED_CLASS).forEach((element) => {
    element.classList.remove(MODULE_FOLDER_COLLAPSED_CLASS);
  });
  list.querySelectorAll("." + MODULE_FOLDER_MEMBER_CLASS).forEach((element) => {
    element.classList.remove(MODULE_FOLDER_MEMBER_CLASS);
    element.removeAttribute(FOLDER_ID_ATTRIBUTE);
  });

  const known = new Set(state.originalChildren);
  for (const child of [...list.children]) {
    if (child.hasAttribute(MODULE_FOLDER_HEADER_ATTRIBUTE) || known.has(child)) continue;
    state.originalChildren.push(child);
    known.add(child);
  }

  // Preserve the native package rows and their event handlers. Restore their
  // original sibling order without cloning, rebuilding, or changing their markup.
  for (const child of state.originalChildren) {
    if (child.parentElement === list) list.appendChild(child);
  }
}

function isModuleManagementEntryVisible(element) {
  return element?.hidden !== true
    && !element?.classList?.contains("hidden")
    && element?.style?.display !== "none";
}

function updateModuleManagementFolderVisibility(state) {
  const search = state.root?.querySelector?.('nav.list-filters input[type="search"], input[type="search"]');
  const searching = Boolean(String(search?.value ?? "").trim());

  for (const record of state.folderRecords.values()) {
    const visibleRows = record.rows.filter(isModuleManagementEntryVisible);
    record.header.hidden = visibleRows.length === 0;
    const expanded = searching || !record.collapsed;
    record.header.setAttribute("aria-expanded", String(expanded));
    record.header.querySelector("i:first-child").className =
      "fa-solid fa-chevron-" + (expanded ? "down" : "right");
    record.header.querySelector("i:nth-child(2)").className =
      "fa-solid fa-folder" + (expanded ? "-open" : "");
    for (const row of record.rows) {
      row.classList.toggle(MODULE_FOLDER_COLLAPSED_CLASS, !expanded);
    }
  }
}

function createModuleManagementFolderHeader(list, folder) {
  const header = list.ownerDocument.createElement("li");
  header.className = "many-tweaks-module-management-folder-header";
  header.setAttribute(MODULE_FOLDER_HEADER_ATTRIBUTE, folder.id);
  header.setAttribute("role", "presentation");
  header.setAttribute("aria-label", folder.name);

  const button = list.ownerDocument.createElement("button");
  button.type = "button";
  button.className = "many-tweaks-module-management-folder-toggle";
  button.setAttribute("aria-expanded", String(!folder.collapsed));

  const chevron = list.ownerDocument.createElement("i");
  chevron.className = "fa-solid fa-chevron-" + (folder.collapsed ? "right" : "down");
  chevron.setAttribute("aria-hidden", "true");
  const icon = list.ownerDocument.createElement("i");
  icon.className = "fa-solid fa-folder" + (folder.collapsed ? "" : "-open");
  icon.setAttribute("aria-hidden", "true");
  const label = list.ownerDocument.createElement("span");
  label.textContent = folder.name;

  button.append(chevron, icon, label);
  header.append(button);
  return header;
}

function applyModuleManagementGrouping(application, renderedElement = null) {
  if (!activeFeature || !isModuleManagementApplication(application)) return false;
  const root = getRoot(application, renderedElement);
  const list = getModuleManagementList(root, application);
  if (!list) return false;

  for (const record of trackedModuleManagementStates) {
    if (record.list.isConnected) continue;
    record.list.removeEventListener("click", record.state.onClick);
    record.state.root?.removeEventListener("input", record.state.onFilter);
    record.state.root?.removeEventListener("change", record.state.onFilter);
    record.state.root?.removeEventListener("click", record.state.onFilter);
    record.state.frameRoot?.classList.remove("many-tweaks-module-management-organizer");
    record.state.root = null;
    record.state.frameRoot = null;
    record.state.onClick = null;
    record.state.onFilter = null;
    trackedModuleManagementStates.delete(record);
  }

  let state = moduleManagementStates.get(list);
  if (!state) {
    state = {
      originalChildren: [...list.children],
      folderRecords: new Map(),
      onClick: null,
      onFilter: null,
      root: null,
      frameRoot: null,
      application
    };
    moduleManagementStates.set(list, state);
  }
  if (![...trackedModuleManagementStates].some((record) => record.list === list)) {
    trackedModuleManagementStates.add({ list, state });
  }

  restoreModuleManagementList(list, state);
  state.application = application;
  const previousRoot = state.root;
  const previousFrameRoot = state.frameRoot;
  state.root = root;
  state.frameRoot = getSettingsFrameRoot(application, root);
  if (previousFrameRoot && previousFrameRoot !== state.frameRoot) {
    previousFrameRoot.classList.remove("many-tweaks-module-management-organizer");
  }
  state.frameRoot?.classList.add("many-tweaks-module-management-organizer");
  state.folderRecords.clear();
  registerOrganizerFrameAction(application);

  const entries = getModuleManagementEntries(list);
  if (!entries.size) return true;

  const groups = buildConfigurationOrganizerGroups(
    [...entries.values()].map(({ id, name }) => ({ id, name })),
    getSettingsLayout(),
    getFixedCategoryIds(),
    game.i18n?.lang
  );

  for (const folder of groups.folders) {
    const rows = folder.modules.map((module) => entries.get(module.id)?.entry).filter(Boolean);
    if (!rows.length) continue;

    const header = createModuleManagementFolderHeader(list, folder);
    list.appendChild(header);
    for (const row of rows) {
      row.classList.add(MODULE_FOLDER_MEMBER_CLASS);
      row.setAttribute(FOLDER_ID_ATTRIBUTE, folder.id);
      list.appendChild(row);
    }
    state.folderRecords.set(folder.id, {
      header,
      rows,
      collapsed: folder.collapsed
    });
  }

  for (const module of groups.unorganized) {
    const entry = entries.get(module.id);
    if (entry) list.appendChild(entry.entry);
  }

  if (!state.onClick) {
    state.onClick = async (event) => {
      const header = event.target?.closest?.("[" + MODULE_FOLDER_HEADER_ATTRIBUTE + "]");
      if (!header || !list.contains(header)) return;
      event.preventDefault();
      event.stopPropagation();

      const folderId = header.getAttribute(MODULE_FOLDER_HEADER_ATTRIBUTE);
      const currentLayout = getSettingsLayout();
      const folder = currentLayout.folders.find((candidate) => candidate.id === folderId);
      if (!folder) return;

      const search = root?.querySelector?.('nav.list-filters input[type="search"], input[type="search"]');
      if (String(search?.value ?? "").trim()) return;

      await saveLayout(
        setConfigurationFolderCollapsed(currentLayout, folderId, !folder.collapsed),
        application,
        root
      );
    };
    list.addEventListener("click", state.onClick);
  }

  if (previousRoot !== root || !state.onFilter) {
    state.root?.removeEventListener("input", state.onFilter);
    state.root?.removeEventListener("change", state.onFilter);
    state.root?.removeEventListener("click", state.onFilter);
    state.onFilter = () => updateModuleManagementFolderVisibility(state);
    root?.addEventListener("input", state.onFilter);
    root?.addEventListener("change", state.onFilter);
    root?.addEventListener("click", state.onFilter);
  }

  updateModuleManagementFolderVisibility(state);
  return true;
}

async function saveLayout(layout, sourceApplication = null, sourceRoot = null) {
  const normalized = normalizeConfigurationOrganizerLayout(layout, getFixedCategoryIds());
  try {
    await game.settings.set(MODULE_ID, LAYOUT_SETTING, normalized);
    if (sourceApplication) {
      if (isCategoryNavigationApplication(sourceApplication)) {
        applyCategoryNavigationGrouping(sourceApplication, sourceRoot);
      } else if (isModuleManagementApplication(sourceApplication)) {
        applyModuleManagementGrouping(sourceApplication, sourceRoot);
      }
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
    else if (isModuleManagementApplication(application)) applyModuleManagementGrouping(application);
  }
}

function collectAvailableModules() {
  const collection = game.modules;
  const modules = Array.isArray(collection?.contents)
    ? collection.contents
    : typeof collection?.values === "function"
      ? [...collection.values()]
      : [];
  return modules
    .filter((module) => typeof module?.id === "string" && module.id)
    .map((module) => ({
      id: module.id,
      name: String(module.title ?? module.name ?? module.id)
    }));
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
      folders: [],
      unorganized: []
    }
  });
}

class ConfigurationOrganizerApp extends HandlebarsApplicationMixin(ApplicationV2) {
  #modules = [];
  #fixedCategoryIds = [];
  #layout = normalizeConfigurationOrganizerLayout({});
  #root = null;

  static DEFAULT_OPTIONS = {
    id: "many-tweaks-configuration-organizer",
    classes: ["many-tweaks", "many-tweaks-configuration-organizer"],
    window: {
      title: "MANY_TWEAKS.ConfigurationOrganizer.Title",
      icon: "fa-solid fa-folder-tree",
      resizable: true
    },
    position: { width: 620, height: 680 }
  };

  static PARTS = {
    main: {
      template: "modules/many-tweaks/templates/configuration-organizer.hbs",
      root: true,
      scrollable: [".many-tweaks-configuration-organizer-content"]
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
    return {
      ...context,
      title: localize("MANY_TWEAKS.ConfigurationOrganizer.Title", "Configuration Organizer"),
      description: localize("MANY_TWEAKS.ConfigurationOrganizer.Description", "Create shared folders for installed modules across Game Settings, Controls Configuration, and Module Management."),
      folderNamePlaceholder: localize("MANY_TWEAKS.ConfigurationOrganizer.FolderNamePlaceholder", "Folder name"),
      createFolderLabel: localize("MANY_TWEAKS.ConfigurationOrganizer.CreateFolder", "Create folder"),
      unorganizedLabel: localize("MANY_TWEAKS.ConfigurationOrganizer.Unorganized", "Unorganized modules"),
      emptyFoldersLabel: localize("MANY_TWEAKS.ConfigurationOrganizer.EmptyFolder", "Drop modules here"),
      noModulesLabel: localize("MANY_TWEAKS.ConfigurationOrganizer.NoModules", "No installed modules were found."),
      deleteFolderLabel: localize("MANY_TWEAKS.ConfigurationOrganizer.DeleteFolder", "Delete folder"),
      dragHint: localize("MANY_TWEAKS.ConfigurationOrganizer.DragHint", "Drag modules by the grip handle. In manual folders, drop on a module to insert before it; drop on a folder to move to the end."),
      sortModeLabel: localize("MANY_TWEAKS.ConfigurationOrganizer.SortMode", "Order"),
      sortManualLabel: localize("MANY_TWEAKS.ConfigurationOrganizer.SortManual", "Manual"),
      sortAlphabeticalLabel: localize("MANY_TWEAKS.ConfigurationOrganizer.SortAlphabetical", "Alphabetical"),
      folderOrderModeLabel: localize("MANY_TWEAKS.ConfigurationOrganizer.FolderOrderMode", "Folder order"),
      folderPositionLabel: localize("MANY_TWEAKS.ConfigurationOrganizer.FolderPosition", "Position"),
      foldersOrderAlphabeticalLabel: localize("MANY_TWEAKS.ConfigurationOrganizer.FolderOrderAlphabetical", "Alphabetical"),
      foldersOrderManualLabel: localize("MANY_TWEAKS.ConfigurationOrganizer.FolderOrderManual", "Manual"),
      folders: groups.folders.map((folder) => ({
        ...folder,
        isManual: folder.sortMode === "manual",
        isAlphabetical: folder.sortMode === "alphabetical",
        modules: folder.modules.map((module) => ({ ...module, folderId: folder.id }))
      })),
      folderOrderMode: groups.folderOrderMode,
      isFolderOrderAlphabetical: groups.folderOrderMode === "alphabetical",
      isFolderOrderManual: groups.folderOrderMode === "manual",
      folderCount: groups.folders.length,
      unorganized: groups.unorganized,
      hasModules: this.#modules.length > 0 || groups.folders.length > 0
    };
  }

  async _onRender(context, options) {
    await super._onRender(context, options);
    this.#removeListeners();
    this.#root = this.element;
    this.#root.addEventListener("click", this.#handleClick);
    this.#root.addEventListener("change", this.#handleChange);
    this.#root.addEventListener("dragstart", this.#handleDragStart);
    this.#root.addEventListener("dragover", this.#handleDragOver);
    this.#root.addEventListener("drop", this.#handleDrop);
    this.#root.addEventListener("dragend", this.#handleDragEnd);
  }

  _onClose(options) {
    this.#removeListeners();
    if (organizerWindow === this) organizerWindow = null;
    return super._onClose(options);
  }

  #handleClick = async (event) => {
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
      this.#layout.folders.push({
        id: "folder-" + randomId,
        name,
        modules: [],
        collapsed: false,
        sortMode: "alphabetical"
      });
      if (input) input.value = "";
      await this.#persist();
      return;
    }

    const deleteButton = event.target?.closest?.("[data-action='delete-folder']");
    if (deleteButton) {
      event.preventDefault();
      const folder = this.#layout.folders.find((candidate) => candidate.id === deleteButton.dataset.folderId);
      if (!folder) return;
      this.#layout.unorganized.push(...folder.modules);
      this.#layout.folders = this.#layout.folders.filter((candidate) => candidate.id !== folder.id);
      await this.#persist();
    }
  };

  #handleChange = async (event) => {
    const folderOrderSelect = event.target?.closest?.("[data-folder-order-mode]");
    if (folderOrderSelect) {
      this.#layout = setConfigurationFolderOrderMode(
        this.#layout,
        folderOrderSelect.value,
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

    const input = event.target?.closest?.("[data-folder-name]");
    if (!input) return;
    const folder = this.#layout.folders.find((candidate) => candidate.id === input.dataset.folderName);
    const name = String(input.value ?? "").trim().slice(0, 48);
    if (!folder || !name) {
      await this.render({ force: true });
      return;
    }
    folder.name = name;
    await this.#persist();
  };

  #handleDragStart = (event) => {
    const moduleEntry = event.target?.closest?.("[data-module-id]");
    const dragHandle = event.target?.closest?.(".many-tweaks-organizer-drag-handle");
    if (!moduleEntry || !dragHandle || !event.dataTransfer) {
      event.preventDefault();
      return;
    }
    const moduleId = moduleEntry.dataset.moduleId;
    if (!moduleId || this.#fixedCategoryIds.includes(moduleId) || moduleId === "core") {
      event.preventDefault();
      return;
    }
    event.dataTransfer.effectAllowed = "move";
    event.dataTransfer.setData("application/x-many-tweaks-module-id", moduleId);
    event.dataTransfer.setData("text/plain", moduleId);
    this.#root.dataset.draggingModuleId = moduleId;
    moduleEntry.classList.add("is-dragging");
  };

  #handleDragOver = (event) => {
    if (!event.dataTransfer || !this.#root?.dataset.draggingModuleId) return;
    const moduleTarget = event.target?.closest?.(".many-tweaks-organizer-module");
    const folderTarget = event.target?.closest?.("[data-drop-folder-id]");
    const unorganizedTarget = event.target?.closest?.("[data-drop-unorganized]");

    this.#root.querySelectorAll(".is-drop-target, .is-insertion-target").forEach((element) => {
      element.classList.remove("is-drop-target", "is-insertion-target");
    });

    if (!moduleTarget && !folderTarget && !unorganizedTarget) return;
    event.preventDefault();
    event.dataTransfer.dropEffect = "move";

    const draggedId = this.#root.dataset.draggingModuleId;
    if (moduleTarget?.dataset.moduleId === draggedId) return;
    if (moduleTarget && moduleTarget.dataset.moduleId !== draggedId) {
      const containingFolder = moduleTarget.closest("[data-drop-folder-id]");
      const folderSortMode = containingFolder?.dataset.folderSort;
      if (!containingFolder || folderSortMode === "manual") {
        moduleTarget.classList.add("is-insertion-target");
      } else {
        containingFolder.classList.add("is-drop-target");
      }
      return;
    }

    if (folderTarget) folderTarget.classList.add("is-drop-target");
    else if (unorganizedTarget) unorganizedTarget.classList.add("is-drop-target");
  };

  #handleDrop = async (event) => {
    const moduleId = event.dataTransfer?.getData("application/x-many-tweaks-module-id")
      || event.dataTransfer?.getData("text/plain");
    if (!moduleId || !this.#modules.some((module) => module.id === moduleId)) return;

    const moduleTarget = event.target?.closest?.(".many-tweaks-organizer-module");
    if (moduleTarget?.dataset.moduleId === moduleId) {
      this.#clearDragState();
      return;
    }
    const folderTarget = event.target?.closest?.("[data-drop-folder-id]");
    const unorganizedTarget = event.target?.closest?.("[data-drop-unorganized]");
    if (!moduleTarget && !folderTarget && !unorganizedTarget) return;
    event.preventDefault();

    let destinationFolderId = null;
    let beforeModuleId = null;
    if (moduleTarget && moduleTarget.dataset.moduleId !== moduleId) {
      const containingFolder = moduleTarget.closest("[data-drop-folder-id]");
      if (containingFolder) {
        destinationFolderId = containingFolder.dataset.dropFolderId;
        if (containingFolder.dataset.folderSort === "manual") {
          beforeModuleId = moduleTarget.dataset.moduleId;
        }
      } else {
        beforeModuleId = moduleTarget.dataset.moduleId;
      }
    } else if (folderTarget) {
      destinationFolderId = folderTarget.dataset.dropFolderId;
    } else if (!unorganizedTarget) {
      return;
    }

    this.#clearDragState();
    this.#layout = moveConfigurationModule(
      this.#layout,
      moduleId,
      destinationFolderId,
      beforeModuleId,
      this.#fixedCategoryIds
    );
    await this.#persist();
  };

  #handleDragEnd = () => this.#clearDragState();

  #clearDragState() {
    if (!this.#root) return;
    delete this.#root.dataset.draggingModuleId;
    this.#root.querySelectorAll(".is-dragging, .is-drop-target, .is-insertion-target").forEach((element) => {
      element.classList.remove("is-dragging", "is-drop-target", "is-insertion-target");
    });
  }

  async #persist() {
    await saveLayout(this.#layout);
    this.#layout = getSettingsLayout();
    if (this.rendered) await this.render({ force: true });
  }

  #removeListeners() {
    if (!this.#root) return;
    this.#root.removeEventListener("click", this.#handleClick);
    this.#root.removeEventListener("change", this.#handleChange);
    this.#root.removeEventListener("dragstart", this.#handleDragStart);
    this.#root.removeEventListener("dragover", this.#handleDragOver);
    this.#root.removeEventListener("drop", this.#handleDrop);
    this.#root.removeEventListener("dragend", this.#handleDragEnd);
    this.#clearDragState();
    this.#root = null;
  }
}

function installOrganizerFrameButtonPatches(logger) {
  const applicationClasses = [
    foundry.applications?.settings?.SettingsConfig,
    foundry.applications?.sidebar?.apps?.ControlsConfig,
    foundry.applications?.sidebar?.apps?.ModuleManagement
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
      if (!Array.isArray(buttons) || !activeFeature || !isOrganizerApplication(this)) return buttons;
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
      if (activeFeature && isOrganizerApplication(this) && action === HEADER_ACTION) {
        event?.preventDefault?.();
        return openOrganizer(this);
      }
      return originalActionMethod?.call(this, event, target);
    };

    prototype._getFrameButtons = wrappedMethod;
    prototype._onClickAction = wrappedActionMethod;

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
      if (!activeFeature || !isOrganizerApplication(application)) return;
      try {
        registerOrganizerFrameAction(application);
        if (isCategoryNavigationApplication(application)) {
          applyCategoryNavigationGrouping(application, element);
        } else if (isModuleManagementApplication(application)) {
          applyModuleManagementGrouping(application, element);
        }
      } catch (error) {
        logger?.error?.("Could not synchronize Configuration Organizer folders with a native Foundry menu.", error);
      }
    };

    const removeFrameButtonPatch = installOrganizerFrameButtonPatches(logger);
    const renderHookId = Hooks.on("renderApplicationV2", onRenderApplication);

    // Do not re-render an already-open SettingsConfig here. ApplicationV2.render()
    // replaces the application content and can cause the native window to refit or
    // reposition. The frame button is added naturally on the next SettingsConfig render.

    return () => {
      activeFeature = false;
      removeFrameButtonPatch();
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
        state.frameRoot?.removeEventListener("click", state.onFrameClick, true);
        state.frameRoot = null;
        state.onFrameClick = null;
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

      for (const record of trackedModuleManagementStates) {
        const { list, state } = record;
        list.removeEventListener("click", state.onClick);
        state.root?.removeEventListener("input", state.onFilter);
        state.root?.removeEventListener("change", state.onFilter);
        state.root?.removeEventListener("click", state.onFilter);
        state.frameRoot?.classList.remove("many-tweaks-module-management-organizer");
        restoreModuleManagementList(list, state);
        state.root = null;
        state.frameRoot = null;
        state.onClick = null;
        state.onFilter = null;
        state.folderRecords.clear();
      }
      trackedModuleManagementStates.clear();

      // Leave open native windows in place. Their Foundry-owned content, form data,
      // and window geometry remain intact; only our inserted group headers are removed.
    };
  }
});
