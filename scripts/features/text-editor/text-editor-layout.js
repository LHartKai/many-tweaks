const FONT_SIZES = Object.freeze([8, 10, 12, 14, 16, 18, 20, 24, 28, 32, 36, 48, 64, 72]);
const FONT_SIZE_DROPDOWN_ID = "many-tweaks-font-size";

function localize(key, fallback) {
  const value = globalThis.game?.i18n?.localize?.(key);
  return typeof value === "string" && value !== key ? value : fallback;
}

function readStyleDeclarations(styleText = "") {
  const declarations = new Map();
  for (const part of String(styleText).split(";")) {
    const separator = part.indexOf(":");
    if (separator < 0) continue;
    const property = part.slice(0, separator).trim().toLowerCase();
    const value = part.slice(separator + 1).trim();
    if (property && value) declarations.set(property, value);
  }
  return declarations;
}

function serializeStyleDeclarations(declarations) {
  return [...declarations].map(([property, value]) => `${property}: ${value}`).join("; ");
}

export function updateFontSizeStyle(styleText, size) {
  const declarations = readStyleDeclarations(styleText);
  const nextSize = `${Number(size)}px`;
  if (declarations.get("font-size")?.toLowerCase() === nextSize.toLowerCase()) {
    declarations.delete("font-size");
  } else {
    declarations.set("font-size", nextSize);
  }
  return serializeStyleDeclarations(declarations);
}

function getPreservedStyle(mark) {
  return mark?.attrs?._preserve?.style ?? "";
}

function createSpanMark(markType, existingMark, style) {
  const priorAttrs = existingMark?.attrs ?? {};
  const priorPreserve = priorAttrs._preserve ?? {};
  const preserve = { ...priorPreserve };
  if (style) preserve.style = style;
  else delete preserve.style;

  const attrs = { ...priorAttrs };
  if (Object.keys(preserve).length) attrs._preserve = preserve;
  else delete attrs._preserve;

  return Object.keys(attrs).length ? markType.create(attrs) : null;
}

function applySizeToStoredMarks(state, dispatch, markType, size) {
  const currentMarks = state.storedMarks ?? state.selection.$from?.marks?.() ?? [];
  const existingMark = currentMarks.find((mark) => mark.type === markType) ?? null;
  const nextStyle = updateFontSizeStyle(getPreservedStyle(existingMark), size);
  const nextMark = createSpanMark(markType, existingMark, nextStyle);

  if (!dispatch) return true;
  let transaction = state.tr;
  if (existingMark) transaction = transaction.removeStoredMark(existingMark);
  if (nextMark) transaction = transaction.addStoredMark(nextMark);
  dispatch(transaction);
  return true;
}

function applySizeToSelection(state, dispatch, markType, size) {
  const selection = state.selection;
  if (selection.empty) return applySizeToStoredMarks(state, dispatch, markType, size);
  if (!dispatch) return true;

  const ranges = selection.ranges?.length
    ? selection.ranges.map(({ $from, $to }) => ({ from: $from.pos, to: $to.pos }))
    : [{ from: selection.from, to: selection.to }];
  let transaction = state.tr;
  let changed = false;

  for (const { from, to } of ranges) {
    state.doc.nodesBetween(from, to, (node, position) => {
      if (!node.isText || !node.nodeSize) return;
      const start = Math.max(from, position);
      const end = Math.min(to, position + node.nodeSize);
      if (end <= start) return;

      const existingMark = node.marks?.find((mark) => mark.type === markType) ?? null;
      const nextStyle = updateFontSizeStyle(getPreservedStyle(existingMark), size);
      const nextMark = createSpanMark(markType, existingMark, nextStyle);

      transaction = transaction.removeMark(start, end, markType);
      if (nextMark) transaction = transaction.addMark(start, end, nextMark);
      changed = true;
    });
  }

  if (changed) dispatch(transaction.scrollIntoView());
  return true;
}

export function createFontSizeCommand(markType, size) {
  return (state, dispatch) => {
    const numericSize = Number(size);
    if (!markType || !Number.isFinite(numericSize) || numericSize < 1 || numericSize > 256) return false;
    return applySizeToSelection(state, dispatch, markType, numericSize);
  };
}

function isHeadingEntry(entry) {
  const nodeName = typeof entry?.node === "string" ? entry.node : entry?.node?.name;
  const markName = typeof entry?.mark === "string" ? entry.mark : entry?.mark?.name;
  const actionText = [
    entry?.action,
    entry?.title,
    nodeName,
    markName,
    entry?.icon
  ].filter(Boolean).join(" ").toLowerCase();

  return nodeName === "heading"
    || Number.isInteger(entry?.attrs?.level)
    || /\b(?:headings?|headers?|h[1-6])(?:[-_ ]?[1-6])?\b/.test(actionText);
}

function createHeadingDropdown(config) {
  const format = config?.format;
  const formatEntries = Array.isArray(format?.entries) ? format.entries : [];
  const headings = [];
  const remainingEntries = [];

  for (const entry of formatEntries) {
    // Foundry v14 defines one "headings" parent whose children are H1–H6.
    // Move the children themselves, not the parent (which would create a nested menu).
    if (entry?.action === "headings" && Array.isArray(entry.children)) {
      headings.push(...entry.children);
      continue;
    }
    if (isHeadingEntry(entry)) headings.push(entry);
    else remainingEntries.push(entry);
  }

  if (!headings.length) return false;
  format.entries = remainingEntries;

  const dropdown = config.headings ?? {
    title: localize("MANY_TWEAKS.Features.TextEditorLayout.Headings", "Headings"),
    cssClass: "many-tweaks-pm-headings",
    entries: []
  };
  if (!Array.isArray(dropdown.entries)) dropdown.entries = [];

  const existingActions = new Set(dropdown.entries.map((entry) => entry.action).filter(Boolean));
  for (const entry of headings) {
    if (!entry.action || !existingActions.has(entry.action)) dropdown.entries.push(entry);
    if (entry.action) existingActions.add(entry.action);
  }
  config.headings = dropdown;
  if (config.format) config.format.title = localize("MANY_TWEAKS.Features.TextEditorLayout.Format", "Format");
  if (config.fonts) config.fonts.title = localize("MANY_TWEAKS.Features.TextEditorLayout.Font", "Font");
  return true;
}

const INLINE_FORMAT_BUTTONS = Object.freeze([
  { action: "bold", mark: "strong", title: "EDITOR.Bold", icon: '<i class="fa-solid fa-bold fa-fw"></i>' },
  { action: "italic", mark: "em", title: "EDITOR.Italic", icon: '<i class="fa-solid fa-italic fa-fw"></i>' },
  { action: "underline", mark: "underline", title: "EDITOR.Underline", icon: '<i class="fa-solid fa-underline fa-fw"></i>' }
]);

function getAvailableInlineFormatButtons(menu) {
  const toggleMark = globalThis.foundry?.prosemirror?.commands?.toggleMark;
  if (typeof toggleMark !== "function") return [];
  return INLINE_FORMAT_BUTTONS
    .map((button) => ({ ...button, markType: menu?.schema?.marks?.[button.mark] }))
    .filter((button) => button.markType);
}

export function addInlineFormatButtons(menu, items) {
  if (!Array.isArray(items)) return 0;
  const available = getAvailableInlineFormatButtons(menu);
  const existing = new Set(items.map((item) => item.action));
  let added = 0;

  for (const button of available) {
    const action = `many-tweaks-inline-${button.action}`;
    if (existing.has(action)) continue;
    items.push({
      action,
      title: button.title,
      icon: button.icon,
      scope: menu?.constructor?._MENU_ITEM_SCOPES?.TEXT ?? "text",
      mark: button.markType,
      class: "many-tweaks-pm-quick-format",
      cmd: globalThis.foundry.prosemirror.commands.toggleMark(button.markType)
    });
    existing.add(action);
    added += 1;
  }
  return added;
}

function removeInlineFormatDropdownEntries(menu, config) {
  const formatEntries = config?.format?.entries;
  if (!Array.isArray(formatEntries)) return 0;
  const availableActions = new Set(getAvailableInlineFormatButtons(menu).map((button) => button.action));
  if (!availableActions.size) return 0;

  const inlineEntry = formatEntries.find((entry) => entry?.action === "inline");
  if (!Array.isArray(inlineEntry?.children)) return 0;

  const before = inlineEntry.children.length;
  inlineEntry.children = inlineEntry.children.filter((entry) => !availableActions.has(entry.action));
  const removed = before - inlineEntry.children.length;
  if (inlineEntry.children.length === 0) {
    config.format.entries = formatEntries.filter((entry) => entry !== inlineEntry);
  }
  return removed;
}

function createFontSizeDropdown(menu, config) {
  if (!config || config[FONT_SIZE_DROPDOWN_ID]) return false;
  const spanMark = menu?.schema?.marks?.span;
  if (!spanMark) return false;

  config[FONT_SIZE_DROPDOWN_ID] = {
    title: localize("MANY_TWEAKS.Features.TextEditorLayout.FontSize", "Font Size"),
    cssClass: "many-tweaks-pm-font-size",
    entries: FONT_SIZES.map((size) => ({
      action: `${FONT_SIZE_DROPDOWN_ID}-${size}`,
      title: `${size}px`,
      class: "many-tweaks-pm-font-size-entry",
      priority: 1,
      cmd: createFontSizeCommand(spanMark, size)
    }))
  };
  return true;
}

function orderDropdowns(config) {
  if (!config || typeof config !== "object") return;
  const preferred = ["headings", "format", "fonts", FONT_SIZE_DROPDOWN_ID, "table"];
  const currentEntries = Object.entries(config);
  const orderedEntries = [
    ...preferred.filter((key) => Object.hasOwn(config, key)).map((key) => [key, config[key]]),
    ...currentEntries.filter(([key]) => !preferred.includes(key))
  ];

  for (const key of Object.keys(config)) delete config[key];
  for (const [key, value] of orderedEntries) config[key] = value;
}

export function configureTextEditorDropdowns(menu, config) {
  const headingsAdded = createHeadingDropdown(config);
  const inlineButtonsRemoved = removeInlineFormatDropdownEntries(menu, config);
  const fontSizesAdded = createFontSizeDropdown(menu, config);
  orderDropdowns(config);
  return { headingsAdded, inlineButtonsRemoved, fontSizesAdded };
}

const SECOND_ROW_ACTION_GROUPS = Object.freeze([
  ["clear-formatting"],
  ["toggle-matches"],
  ["source-code", "edit-source", "toggle-source"],
  ["many-tweaks-inline-bold"],
  ["many-tweaks-inline-italic"],
  ["many-tweaks-inline-underline"]
]);

function appendItemClass(item, className) {
  const classes = new Set(String(item?.class ?? "").split(/\s+/).filter(Boolean));
  classes.add(className);
  item.class = [...classes].join(" ");
}

export function organizeQuickFormatItems(items) {
  if (!Array.isArray(items)) return 0;

  const secondaryItems = [];
  const secondarySet = new Set();
  for (const actionGroup of SECOND_ROW_ACTION_GROUPS) {
    const item = items.find((candidate) =>
      actionGroup.includes(candidate?.action) && !secondarySet.has(candidate)
    );
    if (!item) continue;

    appendItemClass(item, "many-tweaks-pm-toolbar-row-two");
    if (String(item.action).startsWith("many-tweaks-inline-")) {
      appendItemClass(item, "many-tweaks-pm-quick-format");
    }
    secondaryItems.push(item);
    secondarySet.add(item);
  }

  if (!secondaryItems.length) return 0;
  const primaryItems = items.filter((item) => !secondarySet.has(item));
  items.splice(0, items.length, ...primaryItems, ...secondaryItems);
  return secondaryItems.length;
}

export const textEditorLayout = Object.freeze({
  id: "text-editor-layout",
  category: "textEditor",
  scope: "client",
  defaultEnabled: false,
  requiresReload: false,
  name: "MANY_TWEAKS.Features.TextEditorLayout.Name",
  hint: "MANY_TWEAKS.Features.TextEditorLayout.Hint",
  enable({ addCleanup } = {}) {
    const hookIds = [];
    const cleanup = () => {
      for (const [hookName, hookId] of hookIds) Hooks.off(hookName, hookId);
      hookIds.length = 0;
    };
    addCleanup?.(cleanup);
    hookIds.push(["getProseMirrorMenuDropDowns", Hooks.on("getProseMirrorMenuDropDowns", (menu, config) => {
      configureTextEditorDropdowns(menu, config);
    })]);
    hookIds.push(["getProseMirrorMenuItems", Hooks.on("getProseMirrorMenuItems", (menu, items) => {
      addInlineFormatButtons(menu, items);
      organizeQuickFormatItems(items);
    })]);
    return cleanup;
  }
});
