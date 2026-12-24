import assert from "node:assert/strict";
import { before, describe, it } from "node:test";
import {
  decorateMessage,
  restoreExistingTooltips,
  chatTimeTooltip
} from "../scripts/features/tweaks/chat-time-tooltip.js";

function makeElement() {
  const attributes = new Map();
  return {
    nodeType: 1,
    dataset: {},
    ownerDocument: null,
    matches: (selector) => selector === ".message-timestamp",
    querySelector: () => null,
    hasAttribute: (name) => attributes.has(name),
    getAttribute: (name) => attributes.get(name) ?? null,
    setAttribute: (name, value) => attributes.set(name, String(value)),
    removeAttribute: (name) => attributes.delete(name)
  };
}

describe("Chat Time Tooltip — cross-window DOM", () => {
  before(() => {
    globalThis.game = { i18n: { lang: "en" }, messages: { get: () => null } };
  });

  it("decorates timestamp elements from another document realm without instanceof HTMLElement", () => {
    const timestamp = makeElement();
    const root = {
      nodeType: 1,
      ownerDocument: { defaultView: {} },
      matches: () => false,
      querySelector: () => timestamp
    };
    decorateMessage({ timestamp: new Date("2026-12-23T12:00:00Z") }, root);
    assert.equal(timestamp.getAttribute("data-many-tweaks-chat-time-tooltip"), "true");
    assert.ok(timestamp.getAttribute("title"));
  });

  it("restores the original title when the feature is disabled", () => {
    const timestamp = makeElement();
    const root = { ...timestamp, matches: () => true, querySelector: () => timestamp };
    const ownerDocument = { querySelectorAll: () => [timestamp] };
    timestamp.ownerDocument = ownerDocument;
    timestamp.setAttribute("title", "Original");
    decorateMessage({ timestamp: new Date("2026-12-23T12:00:00Z") }, root);
    restoreExistingTooltips(ownerDocument);
    assert.equal(timestamp.getAttribute("title"), "Original");
    assert.equal(timestamp.getAttribute("data-many-tweaks-chat-time-tooltip"), null);
  });

  it("registers and removes the hook while restoring every visited document", () => {
    const hooks = new Map();
    let nextId = 0;
    globalThis.Hooks = {
      on(name, callback) { hooks.set(++nextId, { name, callback }); return nextId; },
      off(name, id) { if (hooks.get(id)?.name === name) hooks.delete(id); }
    };
    globalThis.document = { querySelectorAll: () => [] };
    const cleanup = chatTimeTooltip.enable();
    assert.equal(hooks.size, 1);
    cleanup();
    assert.equal(hooks.size, 0);
  });
});
