import assert from "node:assert/strict";
import { describe, it } from "node:test";

import {
  getPrivateMessageAccess,
  privateMessages,
  PRIVATE_MESSAGE_ACCESS as ACCESS
} from "../scripts/features/tweaks/private-messages.js";

const gmA = { id: "gm-a", isGM: true };
const gmB = { id: "gm-b", isGM: true };
const playerA = { id: "player-a", isGM: false };
const playerB = { id: "player-b", isGM: false };
const playerC = { id: "player-c", isGM: false };

function message({ user, whisper = [], blind = false, isAuthor = false } = {}) {
  return { user, whisper, blind, isAuthor };
}

describe("Private Messages access rules", () => {
  it("keeps public messages visible to everyone", () => {
    const chatMessage = message({ user: playerA.id });
    for (const user of [gmA, gmB, playerA, playerB, playerC]) {
      assert.equal(getPrivateMessageAccess(chatMessage, user), ACCESS.CONTENT);
    }
  });

  it("shows GM whispers only to their author and GM recipients", () => {
    const chatMessage = message({
      user: playerA.id,
      whisper: [gmA.id, gmB.id]
    });
    assert.equal(getPrivateMessageAccess(chatMessage, playerA), ACCESS.CONTENT);
    assert.equal(getPrivateMessageAccess(chatMessage, gmA), ACCESS.CONTENT);
    assert.equal(getPrivateMessageAccess(chatMessage, gmB), ACCESS.CONTENT);
    assert.equal(getPrivateMessageAccess(chatMessage, playerB), ACCESS.HIDDEN);
    assert.equal(getPrivateMessageAccess(chatMessage, playerC), ACCESS.HIDDEN);
  });

  it("does not give uninvolved GMs access to a direct whisper", () => {
    const chatMessage = message({
      user: playerA.id,
      whisper: [playerB.id]
    });
    assert.equal(getPrivateMessageAccess(chatMessage, playerA), ACCESS.CONTENT);
    assert.equal(getPrivateMessageAccess(chatMessage, playerB), ACCESS.CONTENT);
    assert.equal(getPrivateMessageAccess(chatMessage, gmA), ACCESS.HIDDEN);
    assert.equal(getPrivateMessageAccess(chatMessage, playerC), ACCESS.HIDDEN);
  });

  it("shows blind messages to GMs, leaves a vestige for their author, and hides them from others", () => {
    const chatMessage = message({
      user: playerA.id,
      whisper: [gmA.id, gmB.id],
      blind: true
    });
    assert.equal(getPrivateMessageAccess(chatMessage, gmA), ACCESS.CONTENT);
    assert.equal(getPrivateMessageAccess(chatMessage, gmB), ACCESS.CONTENT);
    assert.equal(getPrivateMessageAccess(chatMessage, playerA), ACCESS.VESTIGE);
    assert.equal(getPrivateMessageAccess(chatMessage, playerB), ACCESS.HIDDEN);
  });

  it("shows Self Only content to its author and only a vestige to GMs", () => {
    const chatMessage = message({
      user: playerA.id,
      whisper: [playerA.id]
    });
    assert.equal(getPrivateMessageAccess(chatMessage, playerA), ACCESS.CONTENT);
    assert.equal(getPrivateMessageAccess(chatMessage, gmA), ACCESS.VESTIGE);
    assert.equal(getPrivateMessageAccess(chatMessage, gmB), ACCESS.VESTIGE);
    assert.equal(getPrivateMessageAccess(chatMessage, playerB), ACCESS.HIDDEN);
  });

  it("lets each GM hide Self Only vestiges authored by someone else", () => {
    const chatMessage = message({
      user: playerA.id,
      whisper: [playerA.id]
    });
    assert.equal(
      getPrivateMessageAccess(chatMessage, gmA, { hideOtherSelfOnly: true }),
      ACCESS.HIDDEN
    );
    assert.equal(
      getPrivateMessageAccess(chatMessage, gmB, { hideOtherSelfOnly: false }),
      ACCESS.VESTIGE
    );
    assert.equal(
      getPrivateMessageAccess(chatMessage, playerA, { hideOtherSelfOnly: true }),
      ACCESS.CONTENT,
      "the preference must not hide the author's own message"
    );
  });

  it("keeps GM-authored Self Only content visible to its author, not to other users", () => {
    const chatMessage = message({
      user: gmA.id,
      whisper: [gmA.id]
    });
    assert.equal(getPrivateMessageAccess(chatMessage, gmA), ACCESS.CONTENT);
    assert.equal(getPrivateMessageAccess(chatMessage, gmB), ACCESS.VESTIGE);
    assert.equal(getPrivateMessageAccess(chatMessage, playerA), ACCESS.HIDDEN);
  });

  it("prioritizes Blind over Self Only when both flags are present", () => {
    const chatMessage = message({
      user: playerA.id,
      whisper: [playerA.id],
      blind: true
    });
    assert.equal(getPrivateMessageAccess(chatMessage, gmA), ACCESS.CONTENT);
    assert.equal(getPrivateMessageAccess(chatMessage, playerA), ACCESS.VESTIGE);
    assert.equal(getPrivateMessageAccess(chatMessage, playerB), ACCESS.HIDDEN);
  });

  it("accepts User documents as whisper recipients and authors", () => {
    const chatMessage = message({
      user: { id: playerA.id },
      whisper: [{ id: gmA.id }]
    });
    assert.equal(getPrivateMessageAccess(chatMessage, gmA), ACCESS.CONTENT);
    assert.equal(getPrivateMessageAccess(chatMessage, playerA), ACCESS.CONTENT);
    assert.equal(getPrivateMessageAccess(chatMessage, playerB), ACCESS.HIDDEN);
  });

  it("hides private messages with missing or unresolvable recipients instead of leaking them", () => {
    const chatMessage = message({
      user: playerA.id,
      whisper: [null, {}]
    });
    assert.equal(getPrivateMessageAccess(chatMessage, playerA), ACCESS.CONTENT);
    assert.equal(getPrivateMessageAccess(chatMessage, playerB), ACCESS.HIDDEN);
  });
});

console.log("Private Messages tests passed.");


describe("Private Messages ChatLog integration", () => {
  it("suppresses hidden posts, updates, and notifications while preserving native render placeholders", async () => {
    const previousGlobals = {
      game: globalThis.game,
      foundry: globalThis.foundry,
      Hooks: globalThis.Hooks,
      document: globalThis.document,
      ui: globalThis.ui
    };

    let renderHook = null;
    let removedHook = null;
    class ChatLog {
      static instances() {
        return [];
      }

      static async renderMessage(message) {
        return { renderedMessageId: message.id };
      }

      async postOne() {
        this.postCalls = (this.postCalls ?? 0) + 1;
      }

      async updateMessage() {
        this.updateCalls = (this.updateCalls ?? 0) + 1;
      }

      notify() {
        this.notifyCalls = (this.notifyCalls ?? 0) + 1;
      }
    }

    const originalPostOne = ChatLog.prototype.postOne;
    const originalUpdateMessage = ChatLog.prototype.updateMessage;
    const originalNotify = ChatLog.prototype.notify;
    const originalRenderMessage = ChatLog.renderMessage;

    globalThis.game = {
      user: playerB,
      settings: {
        get() {
          return false;
        }
      }
    };
    globalThis.foundry = {
      applications: {
        sidebar: { tabs: { ChatLog } }
      }
    };
    globalThis.Hooks = {
      on(name, callback) {
        assert.equal(name, "renderChatMessageHTML");
        renderHook = callback;
        return 42;
      },
      off(name, id) {
        removedHook = { name, id };
      }
    };
    globalThis.document = {
      createElement() {
        return {
          className: "",
          hidden: false,
          dataset: {},
          style: {},
          attributes: {},
          classList: { add() {} },
          setAttribute(name, value) {
            this.attributes[name] = value;
          }
        };
      }
    };
    delete globalThis.ui;

    let cleanup;
    try {
      cleanup = privateMessages.enable({ logger: { warn() {} } });
      const chat = new ChatLog();
      const hiddenMessage = message({
        user: playerA.id,
        whisper: [gmA.id]
      });
      hiddenMessage.id = "hidden-message";
      const visibleMessage = message({
        user: playerA.id,
        whisper: [playerB.id]
      });
      visibleMessage.id = "visible-message";

      await chat.postOne(hiddenMessage);
      await chat.postOne(visibleMessage);
      await chat.updateMessage(hiddenMessage);
      chat.notify(hiddenMessage);

      assert.equal(chat.postCalls, 1, "only an involved recipient's message is posted");
      assert.equal(chat.updateCalls ?? 0, 0, "hidden message updates are not rendered");
      assert.equal(chat.notifyCalls ?? 0, 0, "hidden messages do not trigger chat notifications");

      const placeholder = await ChatLog.renderMessage(hiddenMessage);
      assert.equal(placeholder.hidden, true);
      assert.equal(placeholder.dataset.messageId, hiddenMessage.id);

      const html = {
        hidden: false,
        style: {},
        attributes: {},
        classList: { add() {} },
        setAttribute(name, value) {
          this.attributes[name] = value;
        }
      };
      renderHook(hiddenMessage, html);
      assert.equal(html.hidden, true);
      assert.equal(html.style.display, "none");
      assert.equal(html.attributes["aria-hidden"], "true");
    } finally {
      cleanup?.();
      assert.deepEqual(removedHook, { name: "renderChatMessageHTML", id: 42 });
      assert.equal(ChatLog.prototype.postOne, originalPostOne);
      assert.equal(ChatLog.prototype.updateMessage, originalUpdateMessage);
      assert.equal(ChatLog.prototype.notify, originalNotify);
      assert.equal(ChatLog.renderMessage, originalRenderMessage);

      for (const [key, value] of Object.entries(previousGlobals)) {
        if (value === undefined) delete globalThis[key];
        else globalThis[key] = value;
      }
    }
  });
});
