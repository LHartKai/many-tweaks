import assert from "node:assert/strict";
import { describe, it } from "node:test";

import {
  getPrivateMessageAccess,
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
