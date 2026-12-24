import assert from "node:assert/strict";
import { before, describe, it } from "node:test";

let saved;
let appModule;

before(async () => {
  class ApplicationV2 {}
  const HandlebarsApplicationMixin = (Base) => class extends Base {};
  globalThis.foundry = { applications: { api: { ApplicationV2, HandlebarsApplicationMixin } } };
  saved = new Map();
  globalThis.game = {
    i18n: { localize: (key) => key },
    settings: {
      async set(moduleId, key, value) {
        assert.equal(moduleId, "many-tweaks");
        saved.set(key, value);
        return value;
      }
    },
    journal: { contents: [] },
    users: []
  };
  globalThis.ui = { notifications: { info() {}, error() {} } };
  appModule = await import("../scripts/apps/one-journal-handout-settings-app.js");
});

describe("One Journal Handout Settings App", () => {
  it("keeps the settings form scrollable and exposes persistent save and close actions", () => {
    const { OneJournalHandoutSettingsApp } = appModule;
    assert.deepEqual(
      OneJournalHandoutSettingsApp.PARTS.form.scrollable,
      [".many-tweaks-one-journal-settings-body"]
    );
    assert.equal(
      typeof OneJournalHandoutSettingsApp.DEFAULT_OPTIONS.actions.closeSettings,
      "function"
    );
    let closed = false;
    OneJournalHandoutSettingsApp.DEFAULT_OPTIONS.actions.closeSettings.call({
      close() { closed = true; }
    }, {});
    assert.equal(closed, true);
    assert.equal(OneJournalHandoutSettingsApp.DEFAULT_OPTIONS.form.closeOnSubmit, true);
  });

  it("saves all Journal options and excluded users together", async () => {
    const result = await appModule.saveOneJournalHandoutSettings({
      object: {
        sourceJournal: "source",
        playersJournal: "players",
        sharingMode: "archive",
        archiveJournal: "archive",
        openForGM: true,
        excludedUsers: { "player-a": true, "player-b": false, "player-c": "on" }
      }
    });

    assert.equal(result.sourceJournal, "source");
    assert.equal(result.playersJournal, "players");
    assert.equal(result.sharingMode, "archive");
    assert.equal(result.archiveJournal, "archive");
    assert.equal(result.openForGM, true);
    assert.deepEqual(result.excludedUserIds, ["player-a", "player-c"]);
    assert.equal(saved.size, 6);
    assert.deepEqual(saved.get("one-journal-excluded-users"), ["player-a", "player-c"]);
  });

  it("rejects invalid Journal combinations before writing any setting", async () => {
    const invalidConfigurations = [
      [{ sourceJournal: "source", playersJournal: "source", sharingMode: "keep" }, "source-players-same"],
      [{ sourceJournal: "source", playersJournal: "players", sharingMode: "archive", archiveJournal: "" }, "archive-required"],
      [{ sourceJournal: "source", playersJournal: "players", sharingMode: "archive", archiveJournal: "source" }, "archive-must-differ"],
      [{ sourceJournal: "source", playersJournal: "players", sharingMode: "archive", archiveJournal: "players" }, "archive-must-differ"],
      [{ sourceJournal: "all", playersJournal: "players", sharingMode: "invalid" }, "invalid-sharing-mode"]
    ];

    for (const [configuration, code] of invalidConfigurations) {
      saved.clear();
      await assert.rejects(
        appModule.saveOneJournalHandoutSettings(configuration),
        (error) => error.code === code
      );
      assert.equal(saved.size, 0, `no settings should be written for ${code}`);
    }
  });

  it("stores an unchecked GM option as false and clears exclusions", async () => {
    const result = await appModule.saveOneJournalHandoutSettings({
      sourceJournal: "all",
      playersJournal: "players",
      sharingMode: "keep",
      archiveJournal: "",
      excludedUsers: {}
    });
    assert.equal(result.openForGM, false);
    assert.deepEqual(result.excludedUserIds, []);
    assert.equal(saved.get("one-journal-open-for-gm"), false);
  });
});
