import { MODULE_ID } from "../../core/constants.js";

export const HIDE_SELF_ONLY_SETTING_KEY = "hide-self-only-from-others";
export const APPLY_GHOST_DICE_PRIVACY_SETTING_KEY = "apply-private-message-rules-to-ghost-dice";
const PRIVATE_MESSAGES_SETTING_KEY = "feature-private-messages";
const PRIVATE_MESSAGE_HIDDEN_CLASS = "many-tweaks-private-message-hidden";

function getDocumentId(value) {
  if (typeof value === "string" || typeof value === "number") return String(value);
  if (!value || typeof value !== "object") return null;
  const id = value.id ?? value._id ?? value.document?.id ?? value.document?._id;
  return id == null ? null : String(id);
}

function getAuthorId(message) {
  return getDocumentId(message?.author)
    ?? getDocumentId(message?.user)
    ?? getDocumentId(message?._source?.author);
}

function getWhisperRecipientIds(message) {
  if (!Array.isArray(message?.whisper)) return [];
  return message.whisper.map(getDocumentId).filter(Boolean);
}

/**
 * Decide whether the current user should receive a visible chat-card/vestige.
 * Foundry itself remains responsible for redacting content (for example, the
 * sender's view of a Blind GM roll). This feature only removes the card for
 * clients that are not part of the interaction.
 */
export function shouldShowPrivateMessage(message, user, hideSelfOnlyFromOthers = false) {
  if (!message || !user) return true;

  const whisperRecipients = getWhisperRecipientIds(message);
  const isBlind = message.blind === true;
  const isPublic = whisperRecipients.length === 0 && !isBlind;
  if (isPublic) return true;

  const userId = getDocumentId(user);
  const authorId = getAuthorId(message);
  const isAuthor = Boolean(userId && authorId && userId === authorId)
    || message.isAuthor === true;
  if (isAuthor) return true;

  if (userId && whisperRecipients.includes(userId)) return true;

  const isSelfOnly = !isBlind
    && whisperRecipients.length === 1
    && Boolean(authorId)
    && whisperRecipients[0] === authorId;

  // Self-only messages intentionally leave a vestige for GMs, unless that GM
  // opts out of seeing self-only activity created by other users.
  if (isSelfOnly && user.isGM === true) return hideSelfOnlyFromOthers !== true;

  return false;
}

function getHtmlElement(html) {
  if (html && typeof html === "object" && html.nodeType === 1) return html;
  const first = html?.[0];
  return first && typeof first === "object" && first.nodeType === 1 ? first : null;
}

export function handlePrivateMessageRender(message, html, user, hideSelfOnlyFromOthers = false) {
  if (shouldShowPrivateMessage(message, user, hideSelfOnlyFromOthers)) return false;

  const element = getHtmlElement(html);
  if (!element) return true;

  element.hidden = true;
  element.setAttribute?.("aria-hidden", "true");
  element.classList?.add?.(PRIVATE_MESSAGE_HIDDEN_CLASS);
  element.replaceChildren?.();
  if (element.style?.setProperty) element.style.setProperty("display", "none", "important");
  else if (element.style) element.style.display = "none";
  return true;
}

function getMessageById(messageId) {
  if (messageId == null) return null;
  const messages = globalThis.game?.messages;
  return messages?.get?.(String(messageId))
    ?? messages?.find?.((message) => String(message?.id ?? message?._id) === String(messageId))
    ?? null;
}

export function handleDiceSoNiceRollStart(messageId, context, user, hideSelfOnlyFromOthers = false, applyGhostDicePrivacy = true) {
  if (applyGhostDicePrivacy !== true) return false;
  const message = getMessageById(messageId);
  if (!message || !context || typeof context !== "object") return false;
  if (shouldShowPrivateMessage(message, user, hideSelfOnlyFromOthers)) return false;

  // Dice So Nice exposes this per-client hook for hiding a roll locally. Ghost
  // dice are visual vestiges too, so non-participants must not receive them.
  context.blind = true;
  return true;
}

function readHideSelfOnlySetting() {
  if (globalThis.game?.user?.isGM !== true) return false;
  try {
    return globalThis.game.settings.get(MODULE_ID, HIDE_SELF_ONLY_SETTING_KEY) === true;
  } catch {
    return false;
  }
}

function readGhostDicePrivacySetting() {
  try {
    // Default to enabled when the setting is not yet available, preserving the
    // feature behavior for worlds upgrading from an earlier Private Messages build.
    return globalThis.game.settings.get(MODULE_ID, APPLY_GHOST_DICE_PRIVACY_SETTING_KEY) !== false;
  } catch {
    return true;
  }
}

function resolveSettingsRoot(html) {
  if (html && typeof html.querySelector === "function") return html;
  if (html?.[0] && typeof html[0].querySelector === "function") return html[0];
  return null;
}

function registerChildSettingAvailabilityHook() {
  Hooks.on("renderSettingsConfig", (_application, html) => {
    const root = resolveSettingsRoot(html);
    if (!root) return;

    const parentName = [MODULE_ID, PRIVATE_MESSAGES_SETTING_KEY].join(".");
    const parentInput = root.querySelector(`[name="${parentName}"]`);
    const parentRow = root.querySelector(`[data-setting-id="${parentName}"]`)
      ?? parentInput?.closest?.(".form-group");

    const childSettings = [
      HIDE_SELF_ONLY_SETTING_KEY,
      APPLY_GHOST_DICE_PRIVACY_SETTING_KEY
    ];
    const childRows = childSettings.map((key) => {
      const name = [MODULE_ID, key].join(".");
      const input = root.querySelector(`[name="${name}"]`);
      const row = root.querySelector(`[data-setting-id="${name}"]`)
        ?? input?.closest?.(".form-group");
      return { input, row };
    }).filter(({ input, row }) => input && row);

    // Keep both child settings together, directly below Private Messages and
    // in registration order, even if another module changes the settings list.
    let insertionAnchor = parentRow;
    for (const { row } of childRows) {
      if (
        insertionAnchor
        && row.parentElement === insertionAnchor.parentElement
        && insertionAnchor !== row
      ) {
        insertionAnchor.insertAdjacentElement?.("afterend", row);
      }
      insertionAnchor = row;
      row.classList?.add?.("many-tweaks-private-messages-child-setting");
      if (row.style) {
        row.style.marginInlineStart = "1.25rem";
        row.style.paddingInlineStart = "0.75rem";
        row.style.borderInlineStart = "2px solid var(--color-border-light-2)";
      }

      if (globalThis.game?.user?.isGM !== true) {
        row.hidden = true;
        row.setAttribute?.("aria-hidden", "true");
      }
    }

    const updateAvailability = () => {
      for (const { input, row } of childRows) {
        input.disabled = parentInput?.checked !== true;
        input.setAttribute?.("aria-disabled", String(input.disabled));
        row.classList?.toggle?.("is-disabled", input.disabled);
      }
    };

    parentInput?.addEventListener?.("change", updateAvailability);
    updateAvailability();
  });
}

export const privateMessages = Object.freeze({
  id: "private-messages",
  category: "tweaks",
  // Message visibility is a world-wide behavior: every connected client must filter the same messages.
  scope: "world",
  defaultEnabled: false,
  requiresReload: false,
  settingsAfterToggle: true,
  name: "MANY_TWEAKS.Features.PrivateMessages.Name",
  hint: "MANY_TWEAKS.Features.PrivateMessages.Hint",

  registerSettings() {
    game.settings.register(MODULE_ID, HIDE_SELF_ONLY_SETTING_KEY, {
      name: "MANY_TWEAKS.Features.PrivateMessages.HideSelfOnlyFromOthers.Name",
      hint: "MANY_TWEAKS.Features.PrivateMessages.HideSelfOnlyFromOthers.Hint",
      // "Para você" is an explicitly personal visibility preference for each GM.
      scope: "client",
      config: true,
      type: Boolean,
      default: false
    });

    game.settings.register(MODULE_ID, APPLY_GHOST_DICE_PRIVACY_SETTING_KEY, {
      name: "MANY_TWEAKS.Features.PrivateMessages.ApplyGhostDicePrivacy.Name",
      hint: "MANY_TWEAKS.Features.PrivateMessages.ApplyGhostDicePrivacy.Hint",
      scope: "world",
      config: true,
      type: Boolean,
      default: true
    });

    // Keep both child settings under their parent and disable them with it.
    registerChildSettingAvailabilityHook();
  },

  enable() {
    const onRenderChatMessage = (message, html) => {
      handlePrivateMessageRender(
        message,
        html,
        globalThis.game?.user,
        readHideSelfOnlySetting()
      );
    };

    const onDiceSoNiceRollStart = (messageId, context) => {
      handleDiceSoNiceRollStart(
        messageId,
        context,
        globalThis.game?.user,
        readHideSelfOnlySetting(),
        readGhostDicePrivacySetting()
      );
    };

    const renderHookId = Hooks.on("renderChatMessageHTML", onRenderChatMessage);
    const diceHookId = Hooks.on("diceSoNiceRollStart", onDiceSoNiceRollStart);

    return () => {
      Hooks.off("renderChatMessageHTML", renderHookId);
      Hooks.off("diceSoNiceRollStart", diceHookId);
    };
  }
});
