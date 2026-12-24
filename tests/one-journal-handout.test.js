import assert from "node:assert/strict";
import { before, describe, it } from "node:test";

let featureApi;

before(async () => {
  class ApplicationV2 {}
  const HandlebarsApplicationMixin = (Base) => class extends Base {};
  class StringField {
    constructor(options = {}) { this.options = options; }
  }
  class ArrayField {
    constructor(element, options = {}) {
      this.element = element;
      this.options = options;
    }
  }

  globalThis.foundry = {
    applications: {
      api: { ApplicationV2, HandlebarsApplicationMixin },
      sheets: { journal: {} }
    },
    data: { fields: { StringField, ArrayField } },
    documents: { collections: { Journal: { show: async () => {} } } }
  };

  featureApi = await import("../scripts/features/tweaks/one-journal-handout.js");
});

describe("One Journal Handout — consolidated settings menu", () => {
  it("registers one GM-only menu and hides the individual options", () => {
    const previousGame = globalThis.game;
    const registered = new Map();
    const menus = new Map();
    globalThis.game = {
      i18n: { localize: (key) => key },
      journal: { contents: [] },
      settings: {
        register(_moduleId, key, data) { registered.set(key, data); },
        registerMenu(_moduleId, key, data) { menus.set(key, data); }
      }
    };

    featureApi.registerOneJournalHandoutSettings();

    for (const key of [
      "one-journal-source-journal",
      "one-journal-players-journal",
      "one-journal-sharing-mode",
      "one-journal-archive-journal",
      "one-journal-open-for-gm",
      "one-journal-excluded-users"
    ]) assert.equal(registered.get(key).config, false);

    assert.deepEqual([...menus.keys()], ["one-journal-handout"]);
    assert.equal(menus.get("one-journal-handout").restricted, true);
    assert.equal(menus.get("one-journal-handout").type.name, "OneJournalHandoutSettingsApp");
    globalThis.game = previousGame;
  });
});

describe("One Journal Handout — header lifecycle", () => {
  it("adds the share icon directly to the JournalEntrySheet frame and restores the method", () => {
    const originalGame = globalThis.game;
    const originalHooks = globalThis.Hooks;
    const listeners = new Map();
    globalThis.Hooks = {
      on(name, callback) { listeners.set(name, callback); return name; },
      off(name) { listeners.delete(name); }
    };
    class JournalEntrySheet {
      _getFrameButtons() { return [{ action: "close", label: "Close" }]; }
    }
    const originalMethod = JournalEntrySheet.prototype._getFrameButtons;
    globalThis.foundry.applications.sheets.journal.JournalEntrySheet = JournalEntrySheet;
    globalThis.game = {
      user: { isGM: true },
      i18n: { localize: (key) => key },
      settings: { get(_moduleId, key) {
        if (key === "one-journal-source-journal") return "all";
        return "";
      } }
    };
    const cleanup = featureApi.oneJournalHandout.enable();
    const sheet = new JournalEntrySheet();
    sheet.document = { id: "source", documentName: "JournalEntry" };
    const buttons = sheet._getFrameButtons({});
    assert.equal(buttons.length, 2);
    assert.equal(buttons[0].action, "manyTweaksShareCurrentHandout");
    assert.equal(buttons[0].icon, "fa-solid fa-share-nodes");
    assert.equal(typeof buttons[0].onClick, "function");
    assert.equal(buttons[1].action, "close");
    assert.equal(listeners.has("getHeaderControlsApplicationV2"), false);
    cleanup();
    assert.equal(JournalEntrySheet.prototype._getFrameButtons, originalMethod);
    globalThis.game = originalGame;
    globalThis.Hooks = originalHooks;
  });
});

describe("One Journal Handout — opening a copy for the GM", () => {
  it("renders the v14 JournalEntrySheet before navigating to the requested page", async () => {
    const calls = [];
    class JournalEntrySheet {}
    globalThis.foundry.applications.sheets.journal.JournalEntrySheet = JournalEntrySheet;
    const sheet = new JournalEntrySheet();
    sheet.rendered = false;
    sheet.render = async (options) => {
      calls.push(["render", options]);
      sheet.rendered = true;
    };
    sheet.goToPage = async (pageId) => calls.push(["goToPage", pageId]);
    assert.equal(await featureApi.openHandoutForGM({ sheet }, "target-page"), true);
    assert.deepEqual(calls, [
      ["render", { force: true }],
      ["goToPage", "target-page"]
    ]);
  });

  it("navigates an already-rendered v14 JournalEntrySheet without rendering again", async () => {
    class JournalEntrySheet {}
    globalThis.foundry.applications.sheets.journal.JournalEntrySheet = JournalEntrySheet;
    const calls = [];
    const sheet = new JournalEntrySheet();
    sheet.rendered = true;
    sheet.render = async () => calls.push(["render"]);
    sheet.goToPage = async (pageId) => calls.push(["goToPage", pageId]);
    assert.equal(await featureApi.openHandoutForGM({ sheet }, "target-page"), true);
    assert.deepEqual(calls, [["goToPage", "target-page"]]);
  });
});

function createPage(id, sort = 0, flags = {}) {
  return {
    id,
    _id: id,
    sort,
    name: "Page " + id,
    type: "text",
    text: { content: "<p>Handout</p>" },
    flags,
    toObject() {
      return {
        _id: this.id,
        name: this.name,
        type: this.type,
        sort: this.sort,
        text: { ...this.text },
        flags: structuredClone(this.flags)
      };
    }
  };
}

function createJournal(id, pages = []) {
  let nextId = 0;
  const journal = {
    id,
    documentName: "JournalEntry",
    pages: [...pages],
    deletedIds: [],
    async createEmbeddedDocuments(type, data) {
      assert.equal(type, "JournalEntryPage");
      const created = data.map((entry) => ({
        ...structuredClone(entry),
        id: id + "-page-" + (++nextId),
        getFlag(scope, key) {
          return this.flags?.[scope]?.[key] ?? null;
        },
        toObject() {
          const clone = structuredClone(this);
          delete clone.id;
          return clone;
        }
      }));
      this.pages.push(...created);
      return created;
    },
    async deleteEmbeddedDocuments(type, ids) {
      assert.equal(type, "JournalEntryPage");
      this.deletedIds.push(...ids);
      this.pages = this.pages.filter((page) => !ids.includes(page.id));
      return ids.map((pageId) => ({ id: pageId }));
    }
  };
  return journal;
}

describe("One Journal Handout — Journal filtering", () => {
  it("allows an eligible source Journal before the Players Journal is configured", () => {
    assert.equal(featureApi.isJournalEligibleForSharing(
      { id: "source" },
      { sourceJournalId: "all", playersJournalId: "" }
    ), true);
  });



  it("allows the configured source Journal", () => {
    assert.equal(featureApi.isJournalEligibleForSharing(
      { id: "source" },
      { sourceJournalId: "source", playersJournalId: "players" }
    ), true);
  });

  it("allows any Journal when All Journals is selected, except configured destinations", () => {
    assert.equal(featureApi.isJournalEligibleForSharing(
      { id: "random" },
      { sourceJournalId: "all", playersJournalId: "players", archiveJournalId: "archive" }
    ), true);
    assert.equal(featureApi.isJournalEligibleForSharing(
      { id: "players" },
      { sourceJournalId: "all", playersJournalId: "players" }
    ), false);
    assert.equal(featureApi.isJournalEligibleForSharing(
      { id: "archive" },
      { sourceJournalId: "all", playersJournalId: "players", archiveJournalId: "archive" }
    ), false);
  });

  it("does not add sharing controls for an unconfigured source Journal", () => {
    assert.equal(featureApi.isJournalEligibleForSharing(
      { id: "other" },
      { sourceJournalId: "source", playersJournalId: "players" }
    ), false);
  });

  it("uses the JournalEntrySheet current pageId before other visible pages", () => {
    assert.equal(featureApi.getCurrentJournalPageId({
      pagesInView: [{ dataset: { pageId: "page-in-view" } }],
      pageId: "current-page"
    }), "current-page");
    assert.equal(featureApi.getCurrentJournalPageId({ pagesInView: [], pageId: "fallback" }), "fallback");
    assert.equal(featureApi.getCurrentJournalPageId({ pagesInView: [] }), null);
  });
});

describe("One Journal Handout — source flags and copy", () => {
  it("finds a page linked to its original Journal page", async () => {
    const source = createJournal("source");
    const players = createJournal("players");
    const original = createPage("original");
    const [copy] = await players.createEmbeddedDocuments("JournalEntryPage", [{
      name: "Copied",
      flags: {
        "many-tweaks": {
          oneJournalHandout: {
            sourceJournalId: "source",
            sourcePageId: "original",
            purpose: "shared"
          }
        }
      }
    }]);

    assert.equal(
      featureApi.findLinkedHandoutPage(players, source.id, original.id, "shared"),
      copy
    );
    assert.equal(
      featureApi.findLinkedHandoutPage(players, source.id, original.id, "archive"),
      null
    );
  });

  it("copies page content without reusing its document ID and appends it after existing pages", async () => {
    const source = createJournal("source");
    const players = createJournal("players", [createPage("existing", 50)]);
    const original = createPage("source-page", 20);

    const copy = await featureApi.createHandoutPageCopy({
      sourceJournal: source,
      sourcePage: original,
      destinationJournal: players,
      purpose: "shared"
    });

    assert.notEqual(copy.id, original.id);
    assert.equal(copy.name, original.name);
    assert.equal(copy.text.content, original.text.content);
    assert.equal(copy.sort, 10_050);
    assert.equal(copy.flags["many-tweaks"].oneJournalHandout.sourceJournalId, "source");
    assert.equal(copy.flags["many-tweaks"].oneJournalHandout.sourcePageId, "source-page");
    assert.equal(copy.flags["many-tweaks"].oneJournalHandout.purpose, "shared");
  });
});

describe("One Journal Handout — sharing lifecycle", () => {
  it("keeps the original page by default and shows the copied page", async () => {
    const sourcePage = createPage("page-a");
    const source = createJournal("source", [sourcePage]);
    const players = createJournal("players");
    const events = [];

    const result = await featureApi.shareJournalPage({
      sourceJournal: source,
      sourcePage,
      playersJournal: players,
      showPage: async (page) => events.push(["show", page.id]),
      openForGM: true,
      openPageForGM: async (_journal, pageId) => events.push(["gm", pageId])
    });

    assert.equal(source.deletedIds.length, 0);
    assert.equal(players.pages.length, 1);
    assert.equal(result.alreadyShared, false);
    assert.equal(result.sourceDeleted, false);
    assert.deepEqual(events.map(([type]) => type), ["show", "gm"]);
    assert.equal(events[0][1], result.page.id);
    assert.equal(events[1][1], result.page.id);
  });

  it("serializes concurrent share requests for the same source page", async () => {
    const sourcePage = createPage("page-concurrent");
    const source = createJournal("source", [sourcePage]);
    const players = createJournal("players");
    let releaseDelivery;
    let deliveryStarted;
    const started = new Promise((resolve) => { deliveryStarted = resolve; });
    const deliveryGate = new Promise((resolve) => { releaseDelivery = resolve; });

    const firstShare = featureApi.shareJournalPage({
      sourceJournal: source,
      sourcePage,
      playersJournal: players,
      showPage: async () => {
        deliveryStarted();
        await deliveryGate;
        return true;
      }
    });
    await started;

    await assert.rejects(
      featureApi.shareJournalPage({
        sourceJournal: source,
        sourcePage,
        playersJournal: players,
        showPage: async () => true
      }),
      /already in progress/
    );

    assert.equal(players.pages.length, 1);
    releaseDelivery();
    const result = await firstShare;
    assert.equal(result.alreadyShared, false);
    assert.equal(players.pages.length, 1);
  });

  it("does not create duplicate player pages when the source page is shared again", async () => {
    const sourcePage = createPage("page-a");
    const source = createJournal("source", [sourcePage]);
    const players = createJournal("players");
    let shown = 0;

    await featureApi.shareJournalPage({
      sourceJournal: source,
      sourcePage,
      playersJournal: players,
      showPage: async () => { shown += 1; }
    });
    const second = await featureApi.shareJournalPage({
      sourceJournal: source,
      sourcePage,
      playersJournal: players,
      showPage: async () => { shown += 1; }
    });

    assert.equal(players.pages.length, 1);
    assert.equal(second.alreadyShared, true);
    assert.equal(shown, 2);
  });

  it("deletes the source only after the player copy was successfully shown", async () => {
    const sourcePage = createPage("page-a");
    const source = createJournal("source", [sourcePage]);
    const players = createJournal("players");
    const events = [];

    const result = await featureApi.shareJournalPage({
      sourceJournal: source,
      sourcePage,
      playersJournal: players,
      sharingMode: "delete",
      showPage: async () => {
        events.push("show");
        assert.equal(source.deletedIds.length, 0);
      }
    });
    events.push("deleted:" + source.deletedIds.length);

    assert.equal(result.sourceDeleted, true);
    assert.deepEqual(events, ["show", "deleted:1"]);
  });

  it("reports a delivered handout separately when source deletion fails", async () => {
    const sourcePage = createPage("page-a");
    const source = createJournal("source", [sourcePage]);
    source.deleteEmbeddedDocuments = async () => { throw new Error("delete denied"); };
    const players = createJournal("players");

    const result = await featureApi.shareJournalPage({
      sourceJournal: source,
      sourcePage,
      playersJournal: players,
      sharingMode: "delete",
      showPage: async () => true
    });

    assert.equal(result.sourceDeleted, false);
    assert.match(result.sourceCleanupError.message, /delete denied/);
    assert.equal(players.pages.length, 1);
    assert.equal(source.pages.includes(sourcePage), true);
  });

  it("does not treat a GM page-opening failure as a failed player share", async () => {
    const sourcePage = createPage("page-a");
    const source = createJournal("source", [sourcePage]);
    const players = createJournal("players");

    const result = await featureApi.shareJournalPage({
      sourceJournal: source,
      sourcePage,
      playersJournal: players,
      sharingMode: "delete",
      showPage: async () => true,
      openForGM: true,
      openPageForGM: async () => { throw new Error("GM sheet unavailable"); }
    });

    assert.equal(result.sourceDeleted, true);
    assert.match(result.gmOpenError.message, /GM sheet unavailable/);
    assert.equal(players.pages.length, 1);
    assert.deepEqual(source.deletedIds, ["page-a"]);
  });

  it("creates an archive copy and a players copy before deleting the source", async () => {
    const sourcePage = createPage("page-a");
    const source = createJournal("source", [sourcePage]);
    const players = createJournal("players");
    const archive = createJournal("archive");

    const result = await featureApi.shareJournalPage({
      sourceJournal: source,
      sourcePage,
      playersJournal: players,
      archiveJournal: archive,
      sharingMode: "archive",
      showPage: async () => {
        assert.equal(players.pages.length, 1);
        assert.equal(archive.pages.length, 1);
        assert.equal(source.deletedIds.length, 0);
      }
    });

    assert.equal(result.archived, true);
    assert.equal(result.sourceDeleted, true);
    assert.equal(players.pages.length, 1);
    assert.equal(archive.pages.length, 1);
    assert.equal(archive.pages[0].flags["many-tweaks"].oneJournalHandout.purpose, "archive");
    assert.deepEqual(source.deletedIds, ["page-a"]);
  });

  it("requires an explicit handout delivery operation", async () => {
    const sourcePage = createPage("page-a");
    const source = createJournal("source", [sourcePage]);
    const players = createJournal("players");
    await assert.rejects(
      featureApi.shareJournalPage({
        sourceJournal: source,
        sourcePage,
        playersJournal: players
      }),
      /delivery function is required/
    );
    assert.equal(source.deletedIds.length, 0);
    assert.equal(players.pages.length, 0);
  });

  it("does not archive or delete the source if no eligible player received the handout", async () => {
    for (const sharingMode of ["delete", "archive"]) {
      const sourcePage = createPage("page-a");
      const source = createJournal("source", [sourcePage]);
      const players = createJournal("players");
      const archive = createJournal("archive");

      await assert.rejects(
        featureApi.shareJournalPage({
          sourceJournal: source,
          sourcePage,
          playersJournal: players,
          archiveJournal: archive,
          sharingMode,
          showPage: async () => false
        }),
        /not delivered to any eligible players/
      );

      assert.equal(source.deletedIds.length, 0);
      assert.equal(source.pages.includes(sourcePage), true);
      assert.equal(players.pages.length, 0);
      assert.equal(archive.pages.length, 0);
    }
  });

  it("rolls back newly created copies if the player show operation fails", async () => {
    const sourcePage = createPage("page-a");
    const source = createJournal("source", [sourcePage]);
    const players = createJournal("players");
    const archive = createJournal("archive");

    await assert.rejects(
      featureApi.shareJournalPage({
        sourceJournal: source,
        sourcePage,
        playersJournal: players,
        archiveJournal: archive,
        sharingMode: "archive",
        showPage: async () => { throw new Error("permission failure"); }
      }),
      /permission failure/
    );

    assert.equal(source.deletedIds.length, 0);
    assert.equal(players.pages.length, 0);
    assert.equal(archive.pages.length, 0);
  });

  it("requires an archive Journal in archive mode and rejects destination collisions", async () => {
    const sourcePage = createPage("page-a");
    const source = createJournal("source", [sourcePage]);
    const players = createJournal("players");

    await assert.rejects(
      featureApi.shareJournalPage({
        sourceJournal: source,
        sourcePage,
        playersJournal: players,
        sharingMode: "archive"
      }),
      /archive Journal must be selected/
    );

    await assert.rejects(
      featureApi.shareJournalPage({
        sourceJournal: source,
        sourcePage,
        playersJournal: source,
        sharingMode: "keep"
      }),
      /must be different/
    );
  });
});

describe("One Journal Handout — recipients and delivery", () => {
  it("excludes GMs and blacklisted users from automatic opening", () => {
    const users = [
      { id: "gm", isGM: true },
      { id: "player-a", isGM: false },
      { id: "player-b", isGM: false },
      { id: "player-c", isGM: false }
    ];
    assert.deepEqual(
      featureApi.getEligiblePlayerIds(users, ["player-b"]),
      ["player-a", "player-c"]
    );
  });

  it("does not call Journal.show when the recipient list is empty", async () => {
    let showCalls = 0;
    const shown = await featureApi.showHandoutToPlayers(
      createPage("page-a"),
      [],
      async () => { showCalls += 1; }
    );
    assert.equal(shown, false);
    assert.equal(showCalls, 0);
  });

  it("calls Journal.show only for selected players with Observer permission", async () => {
    let args = null;
    const page = createPage("page-a");
    page.testUserPermission = (user, permission) => permission === 2 && user.id !== "player-b";
    globalThis.CONST = { DOCUMENT_OWNERSHIP_LEVELS: { OBSERVER: 2 } };
    globalThis.game = { users: { get: (id) => ({ id }) } };
    const shown = await featureApi.showHandoutToPlayers(
      page,
      ["player-a", "player-b", "player-c"],
      async (...values) => { args = values; }
    );
    assert.equal(shown, true);
    assert.equal(args[0], page);
    assert.deepEqual(args[1], { users: ["player-a", "player-c"] });
  });

  it("returns false when no selected player can observe the page", async () => {
    const page = createPage("page-a");
    page.testUserPermission = () => false;
    globalThis.CONST = { DOCUMENT_OWNERSHIP_LEVELS: { OBSERVER: 2 } };
    globalThis.game = { users: { get: (id) => ({ id }) } };
    let showCalls = 0;
    const shown = await featureApi.showHandoutToPlayers(
      page,
      ["player-a", "player-b"],
      async () => { showCalls += 1; }
    );
    assert.equal(shown, false);
    assert.equal(showCalls, 0);
  });
});
