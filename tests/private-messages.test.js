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

  it("keeps a GM sender at vestige-only for their own Blind message", () => {
    const chatMessage = message({
      user: gmA.id,
      whisper: [gmA.id, gmB.id],
      blind: true
    });
    assert.equal(getPrivateMessageAccess(chatMessage, gmA), ACCESS.VESTIGE);
    assert.equal(getPrivateMessageAccess(chatMessage, gmB), ACCESS.CONTENT);
    assert.equal(getPrivateMessageAccess(chatMessage, playerA), ACCESS.HIDDEN);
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

  it("trusts Foundry's native isAuthor accessor when sender metadata is not exposed", () => {
    const previousGame = globalThis.game;
    globalThis.game = { user: playerA };

    const chatMessage = {
      get isAuthor() {
        return globalThis.game?.user?.id === playerA.id;
      },
      whisper: [gmA.id],
      blind: false
    };

    try {
      assert.equal(getPrivateMessageAccess(chatMessage, playerA), ACCESS.CONTENT);
      assert.equal(getPrivateMessageAccess(chatMessage, gmA), ACCESS.CONTENT);

      globalThis.game.user = playerB;
      assert.equal(getPrivateMessageAccess(chatMessage, playerB), ACCESS.HIDDEN);
    } finally {
      if (previousGame === undefined) delete globalThis.game;
      else globalThis.game = previousGame;
    }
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

  it("fails closed when whisper recipient data is not an array", () => {
    const chatMessage = { user: playerA.id, whisper: "gm-a" };
    assert.equal(getPrivateMessageAccess(chatMessage, playerA), ACCESS.CONTENT);
    assert.equal(getPrivateMessageAccess(chatMessage, gmA), ACCESS.HIDDEN);
    assert.equal(getPrivateMessageAccess(chatMessage, playerB), ACCESS.HIDDEN);
  });

  it("does not classify a partially invalid author-only recipient list as Self Only", () => {
    const chatMessage = message({
      user: playerA.id,
      whisper: [playerA.id, null]
    });
    assert.equal(getPrivateMessageAccess(chatMessage, playerA), ACCESS.CONTENT);
    assert.equal(getPrivateMessageAccess(chatMessage, gmA), ACCESS.HIDDEN);
    assert.equal(getPrivateMessageAccess(chatMessage, playerB), ACCESS.HIDDEN);
  });
});

console.log("Private Messages tests passed.");


function createChatMessageHtmlFixture(content = "SECRET ROLL RESULT") {
  const makeNode = (className, text = "") => ({
    className,
    textContent: text,
    removed: false,
    children: [],
    classList: {
      add() {},
      remove() {}
    },
    remove() { this.removed = true; },
    cloneNode() {
      return makeNode(className, text);
    },
    querySelectorAll() { return []; }
  });
  const header = makeNode("message-header", "Player A · 12:30");
  const body = makeNode("message-content", content);
  const root = {
    children: [header, body],
    textContent: [header, body].map(child => child.textContent).join(""),
    hidden: false,
    style: {},
    attributes: {},
    classList: {
      added: [],
      add(name) { this.added.push(name); }
    },
    querySelector(selector) {
      return selector.includes("message-header") ? header : null;
    },
    replaceChildren(...children) {
      this.children = children;
      this.textContent = children.map(child => child.textContent).join("");
    },
    appendChild(child) {
      this.children.push(child);
      this.textContent += child.textContent;
      return child;
    },
    setAttribute(name, value) {
      this.attributes[name] = value;
    }
  };
  return { root, header, body };
}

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
    let createMessageHook = null;
    const removedHooks = [];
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
        if (name === "renderChatMessageHTML") {
          renderHook = callback;
          return 42;
        }
        if (name === "createChatMessage") {
          createMessageHook = callback;
          return 43;
        }
        assert.fail(`Unexpected hook registration: ${name}`);
      },
      off(name, id) {
        removedHooks.push({ name, id });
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
      assert.equal(typeof createMessageHook, "function");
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

      // The sender must still see normal content for Private to Gamemasters.
      globalThis.game.user = playerA;
      const senderChat = new ChatLog();
      const senderMessage = message({
        user: playerA.id,
        whisper: [gmA.id],
        blind: false
      });
      senderMessage.id = "sender-private-message";

      await senderChat.postOne(senderMessage);
      await senderChat.updateMessage(senderMessage);
      senderChat.notify(senderMessage);

      assert.equal(senderChat.postCalls, 1, "the sender's private message is posted normally");
      assert.equal(senderChat.updateCalls, 1, "the sender's private message updates are retained");
      assert.equal(senderChat.notifyCalls, 1, "the sender receives normal chat notifications");
      assert.deepEqual(
        await ChatLog.renderMessage(senderMessage),
        { renderedMessageId: senderMessage.id },
        "the sender receives the original rendered message instead of a hidden placeholder"
      );

      const senderHtml = {
        hidden: false,
        style: {},
        attributes: {},
        classList: { add() {} },
        setAttribute(name, value) {
          this.attributes[name] = value;
        }
      };
      renderHook(senderMessage, senderHtml);
      assert.equal(senderHtml.hidden, false, "the render hook must not hide the sender's message");

      // Blind: sender gets only the message header, never the rendered result.
      globalThis.game.user = playerA;
      const blindMessage = message({
        user: playerA.id,
        whisper: [gmA.id],
        blind: true
      });
      blindMessage.id = "blind-result";
      const blindHtml = createChatMessageHtmlFixture("ROLL TOTAL: 27");
      renderHook(blindMessage, blindHtml.root);
      assert.equal(blindHtml.root.classList.added.includes("many-tweaks-private-message-vestige"), true);
      assert.equal(blindHtml.root.children.length, 1, "only the vestige header remains");
      assert.equal(blindHtml.root.children[0].className, "message-header");
      assert.equal(blindHtml.root.textContent.includes("ROLL TOTAL: 27"), false, "the blind result is removed");

      // The same blind message remains fully visible to an uninvolved GM.
      globalThis.game.user = gmB;
      const gmBlindHtml = createChatMessageHtmlFixture("ROLL TOTAL: 27");
      renderHook(blindMessage, gmBlindHtml.root);
      assert.equal(gmBlindHtml.root.children.length, 2, "the GM keeps the full roll card");
      assert.equal(gmBlindHtml.root.textContent.includes("ROLL TOTAL: 27"), true);

      // Self Only: other GMs also receive a vestige without message content.
      const selfOnlyMessage = message({
        user: playerA.id,
        whisper: [playerA.id],
        blind: false
      });
      selfOnlyMessage.id = "self-only-result";
      const selfOnlyHtml = createChatMessageHtmlFixture("PRIVATE SELF RESULT");
      renderHook(selfOnlyMessage, selfOnlyHtml.root);
      assert.equal(selfOnlyHtml.root.children.length, 1);
      assert.equal(selfOnlyHtml.root.children[0].className, "message-header");
      assert.equal(selfOnlyHtml.root.textContent.includes("PRIVATE SELF RESULT"), false);

      // The createChatMessage hook's userId must also identify the sender
      // when a system-created message has no usable user/author field.
      globalThis.game.user = playerA;
      const systemCreatedMessage = {
        id: "system-created-private-message",
        user: null,
        isAuthor: false,
        whisper: [gmA.id],
        blind: false
      };
      createMessageHook(systemCreatedMessage, {}, playerA.id);
      assert.equal(
        getPrivateMessageAccess(systemCreatedMessage, playerA),
        ACCESS.CONTENT,
        "the creator userId captured from Foundry must preserve the sender's message"
      );
      assert.equal(
        getPrivateMessageAccess(systemCreatedMessage, playerB),
        ACCESS.HIDDEN,
        "creator metadata must not leak the private message to unrelated players"
      );
    } finally {
      cleanup?.();
      assert.deepEqual(removedHooks, [
        { name: "createChatMessage", id: 43 },
        { name: "renderChatMessageHTML", id: 42 }
      ]);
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


describe("Private Messages child setting in Foundry configuration", () => {
  it("places the GM preference beneath Private Messages and disables it until the parent is enabled", () => {
    const previousGlobals = {
      game: globalThis.game,
      Hooks: globalThis.Hooks,
      foundry: globalThis.foundry
    };
    let settingsRenderHook = null;
    let parentChangeHandler = null;
    const parentRow = {
      parentElement: {},
      classList: { add() {}, toggle() {} },
      after(element) { element.movedAfter = this; }
    };
    const childRow = {
      parentElement: parentRow.parentElement,
      classList: {
        added: [],
        states: {},
        add(name) { this.added.push(name); },
        toggle(name, enabled) { this.states[name] = enabled; }
      },
      setAttribute(name, value) { this[name] = value; }
    };
    const parentControl = {
      type: "checkbox",
      name: "many-tweaks.feature-private-messages",
      checked: false,
      closest() { return parentRow; },
      addEventListener(name, callback) {
        assert.equal(name, "change");
        parentChangeHandler = callback;
      }
    };
    const childControl = {
      type: "checkbox",
      name: "many-tweaks.private-messages-hide-other-self-only",
      disabled: false,
      closest() { return childRow; }
    };
    class SettingsConfig {}
    const root = {
      querySelectorAll() { return [parentControl, childControl]; }
    };

    globalThis.game = { user: { isGM: true }, settings: { register() {} } };
    globalThis.foundry = { applications: { settings: { SettingsConfig } } };
    globalThis.Hooks = {
      on(name, callback) {
        assert.equal(name, "renderApplicationV2");
        settingsRenderHook = callback;
        return 7;
      }
    };

    try {
      privateMessages.registerSettings();
      assert.equal(typeof settingsRenderHook, "function");
      settingsRenderHook(new SettingsConfig(), root);

      assert.equal(childRow.movedAfter, parentRow, "the child row must immediately follow the parent");
      assert.ok(childRow.classList.added.includes("many-tweaks-private-messages-child-setting"));
      assert.equal(childControl.disabled, true, "the child must be disabled when the parent is off");
      assert.equal(childRow["aria-disabled"], "true");

      parentControl.checked = true;
      parentChangeHandler();
      assert.equal(childControl.disabled, false, "the child becomes available when the parent is enabled");
      assert.equal(childRow["aria-disabled"], "false");

      globalThis.game.user.isGM = false;
      childControl.disabled = false;
      settingsRenderHook(new SettingsConfig(), root);
      assert.equal(childRow.hidden, true, "the GM-only child preference is hidden from players");
      assert.equal(childControl.disabled, true, "the hidden GM-only preference must not be submitted by player settings forms");
    } finally {
      for (const [key, value] of Object.entries(previousGlobals)) {
        if (value === undefined) delete globalThis[key];
        else globalThis[key] = value;
      }
    }
  });
});
