import assert from "node:assert/strict";
import { before, describe, it } from "node:test";
import {
  addInlineFormatButtons,
  configureTextEditorDropdowns,
  getSecondaryToolbarActions,
  createFontSizeCommand,
  organizeQuickFormatItems,
  textEditorLayout,
  updateFontSizeStyle
} from "../scripts/features/text-editor/text-editor-layout.js";

let hookCallbacks;

before(() => {
  hookCallbacks = new Map();
  globalThis.game = { i18n: { localize: (key) => key } };
  globalThis.Hooks = {
    on(name, callback) { hookCallbacks.set(name, callback); return name; },
    off(name) { hookCallbacks.delete(name); }
  };
});

describe("Text Editor Layout — heading and font-size dropdowns", () => {
  it("moves heading styles to a dedicated dropdown and orders the selectors", () => {
    const headings = [
      { action: "heading1", title: "Heading 1", node: { name: "heading" }, attrs: { level: 1 } },
      { action: "heading-2", title: "Heading 2", node: { name: "heading" }, attrs: { level: 2 } }
    ];
    const paragraph = { action: "paragraph", title: "Paragraph", node: { name: "paragraph" } };
    const menu = { schema: { marks: { span: {} } } };
    const headingGroup = { action: "headings", title: "Headings", children: headings };
    const config = {
      fonts: { title: "Font", entries: [] },
      format: { title: "Format", cssClass: "format", entries: [headingGroup, paragraph] }
    };

    const result = configureTextEditorDropdowns(menu, config);
    assert.equal(result.headingsAdded, true);
    assert.equal(result.fontSizesAdded, true);
    assert.deepEqual(config.format.entries, [paragraph]);
    assert.deepEqual(config.headings.entries, headings);
    assert.equal(config.headings.entries[0].action, "heading1");
    assert.equal(config.headings.entries[0].children, undefined);
    assert.equal(config["many-tweaks-font-size"].entries.length, 14);
    assert.equal(config["many-tweaks-font-size"].entries[0].title, "8px");
    assert.deepEqual(Object.keys(config), ["headings", "format", "fonts", "many-tweaks-font-size"]);
  });

  it("does not add duplicate heading actions or duplicate custom size dropdowns", () => {
    const existingHeading = { action: "heading-1", title: "H1" };
    const config = {
      headings: { title: "Headings", entries: [existingHeading] },
      format: { entries: [{ action: "heading-1" }, { action: "heading-2", title: "Heading 2" }] },
      "many-tweaks-font-size": { entries: [] }
    };
    const result = configureTextEditorDropdowns({ schema: { marks: { span: {} } } }, config);
    assert.equal(result.headingsAdded, true);
    assert.equal(result.fontSizesAdded, false);
    assert.deepEqual(config.headings.entries.map((entry) => entry.action), ["heading-1", "heading-2"]);
    assert.equal(config.headings.entries.length, 2);
  });

  it("skips the font-size dropdown when the editor has no span mark", () => {
    const result = configureTextEditorDropdowns({ schema: { marks: {} } }, { format: { entries: [] } });
    assert.equal(result.fontSizesAdded, false);
  });

  it("removes inline toolbar actions from the Format submenu when they become buttons", () => {
    const previousFoundry = globalThis.foundry;
    const marks = { strong: {}, em: {}, underline: {} };
    globalThis.foundry = {
      prosemirror: { commands: { toggleMark: () => () => true } }
    };
    const menu = { schema: { marks } };
    const inline = {
      action: "inline",
      children: [
        { action: "bold" },
        { action: "italic" },
        { action: "underline" },
        { action: "superscript" }
      ]
    };
    const config = { format: { entries: [inline] }, fonts: { entries: [] } };
    const result = configureTextEditorDropdowns(menu, config);
    assert.equal(result.inlineButtonsRemoved, 3);
    assert.deepEqual(inline.children.map((entry) => entry.action), ["superscript"]);
    globalThis.foundry = previousFoundry;
  });
});

describe("Text Editor Layout — font-size style handling", () => {
  it("changes only font-size and preserves other inline style declarations", () => {
    assert.equal(
      updateFontSizeStyle("color: red; font-weight: bold", 18),
      "color: red; font-weight: bold; font-size: 18px"
    );
    assert.equal(
      updateFontSizeStyle("color: red; font-size: 18px", 18),
      "color: red"
    );
  });

  it("preserves inline styles when toggling a font size back off", () => {
    assert.equal(
      updateFontSizeStyle("font-size: 16px; color: blue", 16),
      "color: blue"
    );
  });

  it("applies font size to a selection while preserving existing span attributes", () => {
    const markType = {
      create(attrs) { return { type: markType, attrs }; }
    };
    const existing = {
      type: markType,
      attrs: { _preserve: { style: "color: red; font-weight: bold" }, other: "kept" }
    };
    let addedMark;
    let removedMark = false;
    const node = { isText: true, nodeSize: 5, marks: [existing] };
    const state = {
      selection: { empty: false, from: 2, to: 5, ranges: [] },
      doc: { nodesBetween(from, to, callback) { callback(node, 0); } },
      tr: {
        removeMark(from, to, type) { removedMark = from === 2 && to === 5 && type === markType; return this; },
        addMark(from, to, mark) { addedMark = { from, to, mark }; return this; },
        scrollIntoView() { return this; }
      }
    };
    let dispatched;
    const command = createFontSizeCommand(markType, 20);
    assert.equal(command(state, (transaction) => { dispatched = transaction; }), true);
    assert.equal(dispatched, state.tr);
    assert.equal(removedMark, true);
    assert.equal(addedMark.mark.attrs._preserve.style, "color: red; font-weight: bold; font-size: 20px");
    assert.equal(addedMark.mark.attrs.other, "kept");
  });

  it("removes the selected size while preserving other styles on the same span mark", () => {
    const markType = { create(attrs) { return { type: markType, attrs }; } };
    const existing = {
      type: markType,
      attrs: { _preserve: { style: "font-size: 16px; color: blue" } }
    };
    const node = { isText: true, nodeSize: 5, marks: [existing] };
    let addedMark;
    const state = {
      selection: { empty: false, from: 0, to: 5, ranges: [] },
      doc: { nodesBetween(from, to, callback) { callback(node, 0); } },
      tr: {
        removeMark() { return this; },
        addMark(_from, _to, mark) { addedMark = mark; return this; },
        scrollIntoView() { return this; }
      }
    };
    createFontSizeCommand(markType, 16)(state, () => {});
    assert.equal(addedMark.attrs._preserve.style, "color: blue");
  });

  it("applies the size to stored marks for an empty selection", () => {
    const markType = { create(attrs) { return { type: markType, attrs }; } };
    const state = {
      storedMarks: [],
      selection: { empty: true, $from: { marks: () => [] } },
      tr: {
        removeStoredMark() { return this; },
        addStoredMark(mark) { this.added = mark; return this; }
      }
    };
    let dispatched;
    createFontSizeCommand(markType, 18)(state, (transaction) => { dispatched = transaction; });
    assert.equal(dispatched.added.attrs._preserve.style, "font-size: 18px");
  });

  it("rejects invalid sizes instead of inserting unsafe style values", () => {
    const command = createFontSizeCommand({}, 999);
    assert.equal(command({}, () => {}), false);
    assert.equal(createFontSizeCommand(null, 16)({}, () => {}), false);
  });
});

describe("Text Editor Layout — rendered toolbar grouping", () => {
  it("selects the clear, matches, source, bold, italic and underline controls in order", () => {
    const items = [
      { action: "save", title: "Save" },
      { action: "insert-table", title: "Insert Table" },
      { action: "clear-formatting", title: "Clear Formatting" },
      { action: "toggle-matches", title: "Toggle Matches" },
      { action: "edit-source", title: "Edit Source" },
      { action: "many-tweaks-inline-bold", title: "Bold" },
      { action: "many-tweaks-inline-italic", title: "Italic" },
      { action: "many-tweaks-inline-underline", title: "Underline" }
    ];
    assert.deepEqual(getSecondaryToolbarActions(items), [
      "clear-formatting",
      "toggle-matches",
      "edit-source",
      "many-tweaks-inline-bold",
      "many-tweaks-inline-italic",
      "many-tweaks-inline-underline"
    ]);
  });

  it("recognizes equivalent core action names from item title or icon", () => {
    const items = [
      { action: "clear", title: "Clear formatting", icon: '<i class="fa-eraser"></i>' },
      { action: "suggestions", title: "Toggle recommendations", icon: '<i class="fa-wand-magic"></i>' },
      { action: "editHTML", title: "Source", icon: '<i class="fa-code"></i>' }
    ];
    assert.deepEqual(getSecondaryToolbarActions(items), ["clear", "suggestions", "editHTML"]);
  });
});

describe("Text Editor Layout — toolbar organization and lifecycle", () => {
  it("orders the clear, match, source and inline controls after primary toolbar items", () => {
    const table = { action: "insert-table", title: "Table" };
    const save = { action: "save", title: "Save" };
    const clear = { action: "clear-formatting", title: "Clear" };
    const matches = { action: "toggle-matches", title: "Matches" };
    const source = { action: "source-code", title: "Source" };
    const bold = { action: "many-tweaks-inline-bold", title: "Bold", class: "existing" };
    const italic = { action: "many-tweaks-inline-italic", title: "Italic" };
    const underline = { action: "many-tweaks-inline-underline", title: "Underline" };
    const items = [table, clear, matches, save, source, italic, underline, bold];

    assert.equal(organizeQuickFormatItems(items), 6);
    assert.deepEqual(items, [table, save, clear, matches, source, bold, italic, underline]);
    assert.equal(clear.class, "many-tweaks-pm-toolbar-row-two");
    assert.equal(matches.class, "many-tweaks-pm-toolbar-row-two");
    assert.equal(source.class, "many-tweaks-pm-toolbar-row-two");
    assert.equal(bold.class, "existing many-tweaks-pm-toolbar-row-two many-tweaks-pm-quick-format");
    assert.equal(italic.class, "many-tweaks-pm-toolbar-row-two many-tweaks-pm-quick-format");
  });

  it("moves inline marks into toolbar buttons using native ProseMirror commands", () => {
    const previousFoundry = globalThis.foundry;
    const marks = {
      strong: { name: "strong" },
      em: { name: "em" },
      underline: { name: "underline" },
      strikethrough: { name: "strikethrough" },
      code: { name: "code" }
    };
    globalThis.foundry = {
      prosemirror: {
        commands: { toggleMark: (mark) => (state, dispatch) => ({ mark, state, dispatch }) }
      }
    };
    const menu = { schema: { marks } };
    const items = [{ action: "clear-formatting" }, { action: "source-code" }];
    assert.equal(addInlineFormatButtons(menu, items), 3);
    assert.deepEqual(items.slice(0, 2).map((item) => item.action), ["clear-formatting", "source-code"]);
    assert.deepEqual(items.slice(2).map((item) => item.action), [
      "many-tweaks-inline-bold",
      "many-tweaks-inline-italic",
      "many-tweaks-inline-underline"
    ]);
    assert.equal(items[2].mark, marks.strong);
    assert.equal(typeof items[2].cmd, "function");
    assert.equal(items[2].class, "many-tweaks-pm-quick-format");
    globalThis.foundry = previousFoundry;
  });

  it("registers and cleans up its ProseMirror menu hooks", () => {
    const cleanup = textEditorLayout.enable();
    assert.equal(hookCallbacks.has("getProseMirrorMenuDropDowns"), true);
    assert.equal(hookCallbacks.has("getProseMirrorMenuItems"), true);
    cleanup();
    assert.equal(hookCallbacks.has("getProseMirrorMenuDropDowns"), false);
    assert.equal(hookCallbacks.has("getProseMirrorMenuItems"), false);
  });
});
