const FILTER_BAR_CLASS = "many-tweaks-actor-type-filter-bar";
const FILTER_BUTTON_CLASS = "filter-actor";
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
  "fa-solid fa-person",
  "fa-solid fa-user-tie",
  "fa-solid fa-user-astronaut",
  "fa-solid fa-shield-halved",
  "fa-solid fa-masks-theater"
];

const GENERIC_TYPE_ICON_IDENTITIES = new Set([
  "fa-user",
  "fa-user-circle",
  "fa-user-large",
  "fa-person",
  "fa-users",
  "fa-address-card"
]);

const SEMANTIC_TYPE_ICONS = [
  {
    icon: "fa-solid fa-user-secret",
    terms: [
      "npc", "non player", "nonplayer", "non playable", "nonplayable",
      "personagem nao jogador", "personagem nao jogavel",
      "personagem secundario", "non player character",
      "enemy", "enemies", "foe", "foes", "antagonist", "antagonists",
      "inimigo", "inimigos", "adversario", "adversarios", "hostil", "hostis"
    ]
  },
  {
    icon: "fa-solid fa-paw",
    terms: [
      "animal", "animals", "beast", "beasts", "creature animal",
      "bicho", "bichos", "fera", "feras", "besta", "bestas", "fauna",
      "pet", "pets", "mascote", "mascotes", "companheiro animal"
    ]
  },
  {
    icon: "fa-solid fa-dragon",
    terms: [
      "creature", "creatures", "monster", "monsters", "monstro",
      "monstros", "criatura", "criaturas", "boss", "chefe"
    ]
  },
  {
    icon: "fa-solid fa-magnifying-glass",
    terms: [
      "investigacao", "investigacoes", "investigation", "investigations",
      "inquiry", "inquiries", "case", "cases", "mystery", "mysteries",
      "investigator", "investigador", "investigadora", "investigadores"
    ]
  },
  {
    icon: "fa-solid fa-film",
    terms: [
      "cena", "cenas", "cena acao", "cenas acao", "cena de acao", "cenas de acao",
      "scene", "scenes", "action scene", "action scenes", "scene action", "scenes action",
      "encounter", "encounters", "combat scene", "combat scenes"
    ]
  },
  {
    icon: "fa-solid fa-car",
    terms: [
      "vehicle", "vehicles", "veiculo", "veiculos", "car", "cars",
      "carro", "carros", "automovel", "automoveis", "transport",
      "transporte", "transportes", "mecha", "mechas"
    ]
  },
  {
    icon: "fa-solid fa-ghost",
    terms: [
      "spirit", "spirits", "ghost", "ghosts", "specter", "spectre",
      "espectro", "espectros", "fantasma", "fantasmas", "espirito",
      "espiritos", "assombracao", "assombracoes"
    ]
  },
  {
    icon: "fa-solid fa-skull",
    terms: [
      "undead", "zombie", "zombies", "zumbi", "zumbis", "skeleton",
      "skeletons", "esqueleto", "esqueletos", "lich", "liches"
    ]
  },
  {
    icon: "fa-solid fa-robot",
    terms: [
      "robot", "robots", "robotic", "android", "androids", "machine",
      "machines", "maquina", "maquinas", "construto", "construtos",
      "construct", "constructs", "automato", "automatos"
    ]
  },
  {
    icon: "fa-solid fa-cube",
    terms: [
      "object", "objects", "item", "items", "prop", "props",
      "objeto", "objetos", "artefato", "artefatos", "artifact", "artifacts"
    ]
  },
  {
    icon: "fa-solid fa-users",
    terms: [
      "group", "groups", "party", "faction", "factions", "guild", "guilds",
      "team", "teams", "organization", "organizations",
      "grupo", "grupos", "faccao", "faccoes", "equipe", "equipes",
      "organizacao", "organizacoes", "guilda", "guildas"
    ]
  },
  {
    icon: "fa-solid fa-map-pin",
    terms: [
      "location", "locations", "place", "places", "region", "regions",
      "local", "locais", "localizacao", "localizacoes", "regiao", "regioes"
    ]
  },
  {
    icon: "fa-solid fa-user",
    terms: [
      "pc", "player character", "player characters", "player",
      "character", "characters", "personagem", "personagens",
      "personagem jogador", "personagem jogavel", "playable character",
      "jogador", "jogadora", "jogadores", "jogadoras",
      "hero", "heroes", "heroi", "herois", "protagonist", "protagonista"
    ]
  }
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
  const glyph = String(icon ?? "").split(/\s+/)
    .find((part) => /^fa-[a-z0-9-]+$/i.test(part) && !/^fa-(solid|regular|brands|light|thin|duotone)$/i.test(part));
  return glyph ?? String(icon ?? "").trim();
}

function normalizeActorTypeText(value) {
  return String(value ?? "")
    .replace(/([a-z0-9])([A-Z])/g, "$1 $2")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLocaleLowerCase()
    .replace(/[_-]+/g, " ")
    .replace(/[^a-z0-9\s]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function getSemanticActorTypeIcon(type, rawLabel, localizedLabel) {
  const text = [
    normalizeActorTypeText(type),
    normalizeActorTypeText(rawLabel),
    normalizeActorTypeText(localizedLabel)
  ].filter(Boolean);

  for (const candidate of SEMANTIC_TYPE_ICONS) {
    const matches = text.some((value) => candidate.terms.some((term) => {
      const normalizedTerm = normalizeActorTypeText(term);
      return value === normalizedTerm || (" " + value + " ").includes(" " + normalizedTerm + " ");
    }));
    if (matches) return candidate.icon;
  }

  return null;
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
    .map((type) => {
      const rawLabel = actorConfig.typeLabels?.[type] ?? type;
      const label = localizeActorType(type, actorConfig.typeLabels ?? {});
      return {
        type,
        label,
        rawLabel,
        configuredIcon: getActorTypeIcon(type, actorConfig.typeIcons ?? {}),
        semanticIcon: getSemanticActorTypeIcon(type, rawLabel, label),
        count: counts.get(type) ?? 0
      };
    })
    .sort((a, b) => a.label.localeCompare(b.label, undefined, { sensitivity: "base" }));

  // Allocate distinct, specific system icons first. Generic placeholders (such
  // as the same user glyph on every type) yield to semantic recognition.
  const usedIcons = new Set();
  const resolved = new Map();

  for (const option of options) {
    if (!option.configuredIcon) continue;
    const identity = getActorTypeIconIdentity(option.configuredIcon);
    const isGeneric = GENERIC_TYPE_ICON_IDENTITIES.has(identity);

    // Generic defaults must not be claimed before semantic matches are assigned.
    if (isGeneric || usedIcons.has(identity)) continue;

    resolved.set(option.type, option.configuredIcon);
    usedIcons.add(identity);
  }

  // Semantic matches get the next priority. This maps bilingual names to a
  // meaningful icon before unknown types are assigned neutral distinct icons.
  for (const option of options) {
    if (resolved.has(option.type) || !option.semanticIcon) continue;
    const identity = getActorTypeIconIdentity(option.semanticIcon);
    if (usedIcons.has(identity)) continue;

    resolved.set(option.type, option.semanticIcon);
    usedIcons.add(identity);
  }

  // Unknown types (or duplicate configured icons) receive distinct fallbacks.
  for (const option of options) {
    if (resolved.has(option.type)) continue;
    const icon = FALLBACK_TYPE_ICONS.find((candidate) => {
      return !usedIcons.has(getActorTypeIconIdentity(candidate));
    }) ?? FALLBACK_TYPE_ICONS.find((candidate) => {
      return !usedIcons.has(getActorTypeIconIdentity(candidate));
    });

    if (icon) {
      resolved.set(option.type, icon);
      usedIcons.add(getActorTypeIconIdentity(icon));
    }
  }

  return options.map((option) => ({
    type: option.type,
    label: option.label,
    icon: resolved.get(option.type) ?? "fa-solid fa-user",
    count: option.count
  }));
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
  const iconClasses = String(icon ?? "fa-solid fa-user").split(/\s+/).filter(Boolean);
  const button = document.createElement("button");
  button.type = "button";
  button.className = [
    "inline-control",
    "icon",
    FILTER_BUTTON_CLASS,
    "many-tweaks-actor-type-filter-button",
    ...iconClasses
  ].join(" ");
  button.dataset.tab = type;
  button.dataset.actorType = type;
  // Use Foundry's native tooltip system (same data-tooltip contract as Monk's).
  button.setAttribute("data-tooltip", label);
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

function insertFilterToolbar(root, toolbar) {
  const header = root?.querySelector?.(".directory-header");
  if (!header || !toolbar) return false;

  // Keep the filter controls in their own full-width row between the native
  // directory header/search controls and the document list. Appending inside
  // the header can make them share its layout row and overlap the first Actor.
  if (typeof header.after === "function") {
    header.after(toolbar);
    return true;
  }

  if (header.parentElement?.insertBefore) {
    header.parentElement.insertBefore(toolbar, header.nextSibling);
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

      if (!insertFilterToolbar(root, toolbar)) {
        logger?.warn?.("Actor Type Filtering and Search could not place the filter row after the native directory header.");
        return;
      }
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
          insertFilterToolbar(state.root, toolbar);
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
