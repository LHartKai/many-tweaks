import assert from "node:assert/strict";
import { beforeEach, describe, it } from "node:test";
import {
  APPLY_GHOST_DICE_PRIVACY_SETTING_KEY,
  HIDE_SELF_ONLY_SETTING_KEY,
  handleDiceSoNiceRollStart,
  handlePrivateMessageRender,
  shouldShowPrivateMessage
} from "../scripts/features/tweaks/private-messages.js";

const author = { id: "player-1", isGM: false };
const gm = { id: "gm-1", isGM: true };
const otherGM = { id: "gm-2", isGM: true };
const otherPlayer = { id: "player-2", isGM: false };

beforeEach(() => {
  globalThis.game = { messages: new Map() };
});

describe("Private Messages visibility", () => {
  it("activates as a world-wide feature so every user applies visibility filtering", async () => {
    const { privateMessages } = await import("../scripts/features/tweaks/private-messages.js");
    assert.equal(privateMessages.scope, "world");
  });

  it("uses the expected child setting keys", () => {
    assert.equal(HIDE_SELF_ONLY_SETTING_KEY, "hide-self-only-from-others");
    assert.equal(APPLY_GHOST_DICE_PRIVACY_SETTING_KEY, "apply-private-message-rules-to-ghost-dice");
  });

  it("keeps public messages visible to everyone", () => {
    const message = { author, whisper: [], blind: false };
    for (const user of [author, gm, otherGM, otherPlayer]) {
      assert.equal(shouldShowPrivateMessage(message, user), true);
    }
  });

  it("shows Private to Gamemasters messages only to the author and recipients", () => {
    const message = { author, whisper: [gm.id, otherGM.id], blind: false };
    assert.equal(shouldShowPrivateMessage(message, author), true);
    assert.equal(shouldShowPrivateMessage(message, gm), true);
    assert.equal(shouldShowPrivateMessage(message, otherGM), true);
    assert.equal(shouldShowPrivateMessage(message, otherPlayer), false);
  });

  it("leaves a Blind to Gamemasters vestige for the author and hides it from other players", () => {
    const message = { author, whisper: [gm.id, otherGM.id], blind: true };
    assert.equal(shouldShowPrivateMessage(message, author), true);
    assert.equal(shouldShowPrivateMessage(message, gm), true);
    assert.equal(shouldShowPrivateMessage(message, otherGM), true);
    assert.equal(shouldShowPrivateMessage(message, otherPlayer), false);
  });

  it("shows a Self Only vestige to GMs unless they opt out", () => {
    const message = { author, whisper: [author.id], blind: false };
    assert.equal(shouldShowPrivateMessage(message, author), true);
    assert.equal(shouldShowPrivateMessage(message, gm), true);
    assert.equal(shouldShowPrivateMessage(message, gm, true), false);
    assert.equal(shouldShowPrivateMessage(message, otherGM), true);
    assert.equal(shouldShowPrivateMessage(message, otherPlayer), false);
  });

  it("does not grant GMs access to private messages between non-GM users", () => {
    const message = { author, whisper: [otherPlayer.id], blind: false };
    assert.equal(shouldShowPrivateMessage(message, author), true);
    assert.equal(shouldShowPrivateMessage(message, otherPlayer), true);
    assert.equal(shouldShowPrivateMessage(message, gm), false);
  });

  it("accepts Foundry User document objects as whisper recipients", () => {
    const message = { author, whisper: [gm], blind: false };
    assert.equal(shouldShowPrivateMessage(message, gm), true);
    assert.equal(shouldShowPrivateMessage(message, otherPlayer), false);
  });
});

describe("Private Messages rendering and Dice So Nice", () => {
  it("removes the hidden chat card from the rendered DOM", () => {
    const element = {
      nodeType: 1,
      hidden: false,
      children: ["placeholder"],
      attributes: {},
      classes: new Set(),
      classList: { add(name) { element.classes.add(name); } },
      style: { setProperty(name, value) { element.display = value; } },
      setAttribute(name, value) { element.attributes[name] = value; },
      replaceChildren() { element.children = []; }
    };
    const message = { author, whisper: [gm.id], blind: false };
    assert.equal(handlePrivateMessageRender(message, element, otherPlayer), true);
    assert.equal(element.hidden, true);
    assert.deepEqual(element.children, []);
    assert.equal(element.attributes["aria-hidden"], "true");
    assert.equal(element.display, "none");
  });

  it("does not modify the rendered card for an involved user", () => {
    const element = { nodeType: 1, hidden: false };
    const message = { author, whisper: [gm.id], blind: false };
    assert.equal(handlePrivateMessageRender(message, element, gm), false);
    assert.equal(element.hidden, false);
  });

  it("hides a Dice So Nice roll from non-participants on their client", () => {
    const message = { id: "message-1", author, whisper: [gm.id], blind: false };
    globalThis.game.messages.set(message.id, message);
    const context = { blind: false };
    assert.equal(handleDiceSoNiceRollStart(message.id, context, otherPlayer), true);
    assert.equal(context.blind, true);
  });

  it("leaves the Dice So Nice roll available to its author and GM recipients", () => {
    const message = { id: "message-2", author, whisper: [gm.id], blind: false };
    globalThis.game.messages.set(message.id, message);
    const authorContext = { blind: false };
    const gmContext = { blind: false };
    assert.equal(handleDiceSoNiceRollStart(message.id, authorContext, author), false);
    assert.equal(handleDiceSoNiceRollStart(message.id, gmContext, gm), false);
    assert.equal(authorContext.blind, false);
    assert.equal(gmContext.blind, false);
  });

  it("hides Self Only ghost dice from a GM when that preference is enabled", () => {
    const message = { id: "message-3", author, whisper: [author.id], blind: false };
    globalThis.game.messages.set(message.id, message);
    const context = { blind: false };
    assert.equal(handleDiceSoNiceRollStart(message.id, context, gm, true), true);
    assert.equal(context.blind, true);
  });

  it("can disable Private Messages filtering for Ghost Dice without changing message-card filtering", () => {
    const message = { id: "message-4", author, whisper: [gm.id], blind: false };
    globalThis.game.messages.set(message.id, message);
    const context = { blind: false };
    assert.equal(handleDiceSoNiceRollStart(message.id, context, otherPlayer, false, false), false);
    assert.equal(context.blind, false);
  });

  it("keeps Ghost Dice privacy enabled by default", () => {
    const message = { id: "message-5", author, whisper: [gm.id], blind: false };
    globalThis.game.messages.set(message.id, message);
    const context = { blind: false };
    assert.equal(handleDiceSoNiceRollStart(message.id, context, otherPlayer), true);
    assert.equal(context.blind, true);
  });

  it("does not change unassociated Dice So Nice animations", () => {
    const context = { blind: false };
    assert.equal(handleDiceSoNiceRollStart(null, context, otherPlayer), false);
    assert.equal(context.blind, false);
  });
});
