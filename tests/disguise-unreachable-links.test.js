import assert from "node:assert/strict";
import { beforeEach, describe, it } from "node:test";
import {
  disguiseUnreachableLinks,
  disguiseUnreachableLinksFeature,
  restoreDisguisedLinks,
  getCompendiumPackId,
  getRenderedApplicationDocumentName,
  resolveContentLinkTarget,
  shouldDisguiseUnreachableLink
} from "../scripts/features/tweaks/disguise-unreachable-links.js";

const LIMITED = 2;

function makeLink(attributes = {}, text = "Secret Journal") {
  return {
    attributes,
    innerText: text,
    textContent: text,
    replacement: null,
    getAttribute(name) {
      return this.attributes[name] ?? null;
    },
    replaceWith(node) {
      this.replacement = node;
    }
  };
}

function makeTarget(hasPermission) {
  return {
    calls: [],
    testUserPermission(user, permission) {
      this.calls.push({ user, permission });
      return hasPermission;
    }
  };
}

let user;

beforeEach(() => {
  user = { id: "player-1", isGM: false };
});

describe("Disguise Unreachable Links — target resolution", () => {
  it("extracts a pack id from a compendium UUID", () => {
    assert.equal(
      getCompendiumPackId("Compendium.world-library.journal-pages.page123"),
      "world-library.journal-pages"
    );
    assert.equal(getCompendiumPackId("JournalEntry.journal123"), null);
    assert.equal(getCompendiumPackId("Compendium.world-library"), null);
  });

  it("prefers an explicit data-pack attribute", () => {
    const link = makeLink({
      "data-pack": "world-library.journals",
      "data-uuid": "Actor.actor123"
    });
    const pack = makeTarget(false);
    const packs = { get: (id) => id === "world-library.journals" ? pack : null };

    assert.equal(resolveContentLinkTarget(link, { packs }), pack);
  });

  it("resolves compendium UUIDs through their pack permissions", () => {
    const link = makeLink({
      "data-uuid": "Compendium.world-library.journals.journal123"
    });
    const pack = makeTarget(false);
    const packs = { get: (id) => id === "world-library.journals" ? pack : null };

    assert.equal(resolveContentLinkTarget(link, { packs }), pack);
  });

  it("resolves world document UUIDs synchronously", () => {
    const link = makeLink({ "data-uuid": "JournalEntry.journal123" });
    const document = makeTarget(true);
    const fromUuidSync = (uuid) => uuid === "JournalEntry.journal123" ? document : null;

    assert.equal(resolveContentLinkTarget(link, { fromUuidSync }), document);
  });

  it("does not guess when a link has no resolvable target", () => {
    assert.equal(resolveContentLinkTarget(makeLink()), null);
    assert.equal(
      resolveContentLinkTarget(makeLink({ "data-uuid": "Actor.missing" }), {
        fromUuidSync: () => null
      }),
      null
    );
  });
});

describe("Disguise Unreachable Links — permission decisions", () => {
  it("disguises a world document when the player lacks LIMITED permission", () => {
    const link = makeLink({ "data-uuid": "JournalEntry.hidden" });
    const target = makeTarget(false);

    assert.equal(
      shouldDisguiseUnreachableLink(link, {
        user,
        fromUuidSync: () => target,
        limitedPermission: LIMITED
      }),
      true
    );
    assert.deepEqual(target.calls, [{ user, permission: LIMITED }]);
  });

  it("keeps a link when the player has LIMITED permission or higher", () => {
    const link = makeLink({ "data-uuid": "Actor.visible" });
    const target = makeTarget(true);

    assert.equal(
      shouldDisguiseUnreachableLink(link, {
        user,
        fromUuidSync: () => target,
        limitedPermission: LIMITED
      }),
      false
    );
  });

  it("uses the compendium pack permission when a link targets a pack", () => {
    const link = makeLink({ "data-pack": "world-library.journals" });
    const pack = makeTarget(false);

    assert.equal(
      shouldDisguiseUnreachableLink(link, {
        user,
        packs: { get: () => pack },
        limitedPermission: LIMITED
      }),
      true
    );
  });

  it("fails open for unresolved links and targets without permission APIs", () => {
    const missing = makeLink({ "data-uuid": "Actor.missing" });
    const unsupported = makeLink({ "data-uuid": "Actor.external" });

    assert.equal(
      shouldDisguiseUnreachableLink(missing, {
        user,
        fromUuidSync: () => null,
        limitedPermission: LIMITED
      }),
      false
    );
    assert.equal(
      shouldDisguiseUnreachableLink(unsupported, {
        user,
        fromUuidSync: () => ({}),
        limitedPermission: LIMITED
      }),
      false
    );
  });

  it("fails open when the permission check throws", () => {
    const link = makeLink({ "data-uuid": "Actor.unavailable" });
    const target = {
      testUserPermission() {
        throw new Error("permission unavailable");
      }
    };

    assert.equal(
      shouldDisguiseUnreachableLink(link, {
        user,
        fromUuidSync: () => target,
        limitedPermission: LIMITED
      }),
      false
    );
  });
});

describe("Disguise Unreachable Links — DOM transformation", () => {
  it("replaces inaccessible links with plain text and exposes the replaced node for cleanup", () => {
    const hidden = makeLink({ "data-uuid": "JournalEntry.hidden" }, "A hidden journal");
    const visible = makeLink({ "data-uuid": "JournalEntry.visible" }, "A visible journal");
    const replacements = [];
    const root = {
      querySelectorAll: () => [hidden, visible]
    };

    const replaced = disguiseUnreachableLinks(root, {
      user,
      fromUuidSync: (uuid) => uuid.endsWith(".hidden") ? makeTarget(false) : makeTarget(true),
      limitedPermission: LIMITED,
      createTextNode: (text) => ({ nodeType: 3, textContent: text }),
      onReplace: (original, replacement, expectedText) => replacements.push({ original, replacement, expectedText })
    });

    assert.equal(replaced, 1);
    assert.deepEqual(hidden.replacement, { nodeType: 3, textContent: "A hidden journal" });
    assert.equal(replacements.length, 1);
    assert.equal(replacements[0].original, hidden);
    assert.equal(replacements[0].expectedText, "A hidden journal");
    assert.equal(visible.replacement, null);
  });

  it("restores anchors on cleanup without overwriting later DOM replacements", () => {
    const original = { restored: false };
    const replacement = {
      parentNode: {},
      replaceWith(node) {
        this.parentNode.replacedWith = node;
      }
    };
    const detachedReplacement = { parentNode: null, replaceWith() { assert.fail("Detached nodes must be ignored."); } };
    const replacements = [
      { original, replacement },
      { original: {}, replacement: detachedReplacement }
    ];

    assert.equal(restoreDisguisedLinks(replacements), 1);
    assert.equal(replacement.parentNode.replacedWith, original);
    assert.equal(replacements.length, 0);
  });

  it("does not restore a replacement whose text was edited by another module", () => {
    const original = { name: "original-anchor" };
    const replacement = {
      textContent: "Text now owned by another module",
      parentNode: {},
      replaceWith() { assert.fail("Changed text must be left alone."); }
    };
    const replacements = [{
      original,
      replacement,
      expectedText: "Original disguised label"
    }];
    assert.equal(restoreDisguisedLinks(replacements), 0);
    assert.equal(replacements.length, 0);
  });

  it("returns zero for invalid roots", () => {
    assert.equal(disguiseUnreachableLinks(null), 0);
    assert.equal(disguiseUnreachableLinks({}), 0);
  });
});

describe("Disguise Unreachable Links — rendered applications", () => {
  it("recognizes Actor, JournalEntry, and JournalEntryPage sheets", () => {
    assert.equal(
      getRenderedApplicationDocumentName({ document: { documentName: "Actor" } }),
      "Actor"
    );
    assert.equal(
      getRenderedApplicationDocumentName({ object: { documentName: "JournalEntry" } }),
      "JournalEntry"
    );
    assert.equal(
      getRenderedApplicationDocumentName({ page: { documentName: "JournalEntryPage" } }),
      "JournalEntryPage"
    );
  });

  it("ignores applications unrelated to Actors and Journals", () => {
    assert.equal(
      getRenderedApplicationDocumentName({ document: { documentName: "Item" } }),
      null
    );
    assert.equal(getRenderedApplicationDocumentName({}), null);
  });
});

describe("Disguise Unreachable Links — lifecycle", () => {
  it("registers V1 and V2 render hooks for players and removes both on cleanup", () => {
    const listeners = new Map();
    let nextId = 0;

    globalThis.Hooks = {
      on(name, callback) {
        const id = ++nextId;
        listeners.set(id, { name, callback });
        return id;
      },
      off(name, id) {
        const entry = listeners.get(id);
        if (entry?.name === name) listeners.delete(id);
      }
    };
    globalThis.game = {
      user,
      packs: new Map()
    };

    const cleanup = disguiseUnreachableLinksFeature.enable({ logger: { debug() {}, warn() {} } });

    assert.equal(listeners.size, 4);
    assert.deepEqual(
      [...listeners.values()].map((entry) => entry.name).sort(),
      ["closeApplicationV1", "closeApplicationV2", "renderApplicationV1", "renderApplicationV2"]
    );

    cleanup();
    assert.equal(listeners.size, 0);
  });

  it("does not install render hooks for the GM", () => {
    const calls = [];
    globalThis.Hooks = {
      on(name) {
        calls.push(name);
        return name;
      },
      off() {}
    };
    globalThis.game = {
      user: { id: "gm-1", isGM: true }
    };

    const cleanup = disguiseUnreachableLinksFeature.enable();

    assert.equal(cleanup, undefined);
    assert.deepEqual(calls, []);
  });
});
