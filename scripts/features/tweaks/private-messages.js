import { MODULE_ID, getFeatureSettingKey } from "../../core/constants.js";

const HIDE_OTHER_SELF_ONLY_SETTING = "private-messages-hide-other-self-only";
const PRIVATE_MESSAGES_FEATURE_SETTING = getFeatureSettingKey("private-messages");
let settingsRenderHookRegistered = false;
const messageCreatorIds = new Map();
const MAX_TRACKED_MESSAGE_CREATORS = 500;

const ACCESS = Object.freeze({
  CONTENT: "content",
  VESTIGE: "vestige",
  HIDDEN: "hidden"
});

function documentId(value) {
  if (typeof value === "string" && value.length) return value;
  if (typeof value?.id === "string" && value.id.length) return value.id;
  if (typeof value?._id === "string" && value._id.length) return value._id;
  return null;
}

function messageAuthorId(message) {
  return documentId(message?.user)
    ?? documentId(message?._source?.user)
    ?? documentId(message?.author)
    ?? documentId(message?._source?.author);
}

function isMessageAuthor(message, user) {
  // Foundry v14 exposes the authoritative ChatMessage.isAuthor accessor.
  // Use it first, then fall back to the persisted sender IDs for plain data
  // objects and system-created ChatMessage payloads.
  try {
    if (message?.isAuthor === true) return true;
  } catch {
    // A partially constructed message may not have initialized its accessors.
  }

  if (!user) return false;
  if (message?.user === user || message?._source?.user === user) return true;

  const userIds = new Set([
    documentId(user),
    documentId(user?._source),
    documentId(user?.data)
  ].filter(Boolean));

  // Foundry's createChatMessage hook supplies the authoritative creator ID
  // on every connected client. Keep it as a fallback for system/macros that
  // serialize message.user differently in the ChatLog rendering pipeline.
  const messageId = documentId(message);
  const creatorId = messageId ? messageCreatorIds.get(messageId) : null;
  if (creatorId && userIds.has(creatorId)) return true;

  const authorCandidates = [
    message?.user,
    message?._source?.user,
    message?.author,
    message?._source?.author
  ];
  return authorCandidates.some(candidate => {
    if (candidate === user) return true;
    const candidateId = documentId(candidate);
    return Boolean(candidateId && userIds.has(candidateId));
  });
}

function messageWhisperState(message) {
  if (Array.isArray(message?.whisper)) {
    return { recipients: message.whisper, malformed: false };
  }
  if (Array.isArray(message?._source?.whisper)) {
    return { recipients: message._source.whisper, malformed: false };
  }
  // ChatMessage data should always contain an array. Missing or invalid
  // recipient data must never turn an unknown private message into a public one.
  return { recipients: [], malformed: true };
}

function messageWhisperIds(recipients) {
  return [...new Set(recipients.map(documentId).filter(Boolean))];
}

/**
 * Determine what the current user should see for a ChatMessage.
 * "vestige" preserves Foundry's own hidden-content rendering.
 */
export function getPrivateMessageAccess(message, user, {
  hideOtherSelfOnly = false
} = {}) {
  if (!message || !user) return ACCESS.HIDDEN;

  const userId = documentId(user);
  const isAuthor = isMessageAuthor(message, user);
  const isGM = user.isGM === true;
  const blind = message.blind === true || message?._source?.blind === true;
  const whisperState = messageWhisperState(message);
  const whisperRecipients = whisperState.recipients;
  const whisperIds = messageWhisperIds(whisperRecipients);
  const malformedRecipients = whisperState.malformed
    || whisperIds.length !== whisperRecipients.length;

  // Blind rolls are visible to GMs. Their author keeps Foundry's native
  // hidden-content placeholder, while uninvolved players see no card.
  if (blind) {
    // The sender never sees the result of their own blind message, even when
    // the sender is a GM. Other GMs receive the full content.
    if (isAuthor) return ACCESS.VESTIGE;
    if (isGM) return ACCESS.CONTENT;
    return ACCESS.HIDDEN;
  }

  // The author always sees their own non-blind message, regardless of
  // recipient-list serialization. Blind is the sole exception: its author
  // must retain only Foundry's native hidden-content vestige.
  if (isAuthor) return ACCESS.CONTENT;

  // Foundry's Self Only mode has exactly one valid recipient: its author.
  // Other GMs receive a vestige; unrelated players receive no card.
  const selfOnly = !malformedRecipients && whisperRecipients.length === 1
    && whisperIds.length === 1
    && Boolean(messageAuthorId(message) && whisperIds[0] === messageAuthorId(message));

  if (selfOnly) {
    if (!isGM || hideOtherSelfOnly) return ACCESS.HIDDEN;
    return ACCESS.VESTIGE;
  }

  // Missing or invalid recipient data fails closed. A malformed non-empty
  // list must never be interpreted as public or as a Self Only whisper.
  if (whisperState.malformed) return ACCESS.HIDDEN;

  // Public messages remain public. For every other whisper, only explicit
  // recipients are involved; GMs do not gain implicit access.
  if (whisperRecipients.length === 0) return ACCESS.CONTENT;
  if (Boolean(userId && whisperIds.includes(userId))) return ACCESS.CONTENT;
  return ACCESS.HIDDEN;
}

function shouldHideOtherSelfOnlyMessages() {
  if (globalThis.game?.user?.isGM !== true) return false;
  try {
    return globalThis.game.settings.get("many-tweaks", HIDE_OTHER_SELF_ONLY_SETTING) === true;
  } catch {
    return false;
  }
}

function accessForCurrentUser(message) {
  return getPrivateMessageAccess(message, globalThis.game?.user, {
    hideOtherSelfOnly: shouldHideOtherSelfOnlyMessages()
  });
}

function applyMessageVestige(message, html) {
  // ChatMessage.renderHTML may contain system-specific roll cards. Do not
  // trust the native template to hide their payload for Blind/Self Only:
  // preserve only the message header and discard every content/card node.
  const header = html.querySelector?.(":scope > .message-header")
    ?? html.querySelector?.(".message-header")
    ?? null;
  const safeHeader = header?.cloneNode?.(true) ?? null;

  safeHeader?.querySelectorAll?.("button, a, [data-action], .message-control")
    .forEach(element => element.remove());

  if (typeof html.replaceChildren === "function") html.replaceChildren();
  else {
    for (const child of [...(html.children ?? [])]) child.remove?.();
    html.textContent = "";
  }

  if (safeHeader) html.appendChild?.(safeHeader);
  else {
    // Fallback for custom system cards that do not use Foundry's header.
    const placeholder = globalThis.document?.createElement?.("div");
    if (placeholder) {
      placeholder.className = "message-content many-tweaks-private-message-vestige-label";
      placeholder.textContent = message?.alias
        ? `${message.alias} — conteúdo ocultado`
        : "Conteúdo ocultado";
      html.appendChild?.(placeholder);
    }
  }

  html.classList?.add("many-tweaks-private-message-vestige");
  html.setAttribute?.("aria-label", "Conteúdo ocultado");
  html.setAttribute?.("data-private-message-vestige", "true");
}

function createSuppressedMessageElement(message) {
  const element = globalThis.document?.createElement?.("div");
  if (!element) return null;
  element.className = "message many-tweaks-private-message-suppressed";
  element.hidden = true;
  element.setAttribute("aria-hidden", "true");
  if (message?.id) element.dataset.messageId = message.id;
  return element;
}

function getChatLogClass() {
  const apiClass = globalThis.foundry?.applications?.sidebar?.tabs?.ChatLog;
  if (typeof apiClass === "function") return apiClass;
  const instanceClass = globalThis.ui?.chat?.constructor;
  return typeof instanceClass === "function" ? instanceClass : null;
}

function getChatLogInstances(ChatLog) {
  const instances = new Set();
  for (const application of ChatLog?.instances?.() ?? []) instances.add(application);
  if (globalThis.ui?.chat) instances.add(globalThis.ui.chat);
  if (globalThis.ui?.chat?.popout) instances.add(globalThis.ui.chat.popout);
  return [...instances].filter(Boolean);
}

function applicationRoot(application) {
  const element = application?.element;
  if (element?.querySelectorAll) return element;
  if (element?.[0]?.querySelectorAll) return element[0];
  if (typeof element?.get === "function" && element.get(0)?.querySelectorAll) {
    return element.get(0);
  }
  return null;
}

function removeRenderedMessage(message, ChatLog) {
  const messageId = message?.id;
  if (!messageId) return;

  for (const application of getChatLogInstances(ChatLog)) {
    const root = applicationRoot(application);
    if (!root) continue;
    for (const element of root.querySelectorAll("[data-message-id]")) {
      if (element.dataset?.messageId === messageId) element.remove();
    }
  }
}

function rerenderChatLogs(logger = null, ChatLog = getChatLogClass()) {
  for (const application of getChatLogInstances(ChatLog)) {
    if (application.rendered !== true || typeof application.render !== "function") continue;
    try {
      const result = application.render({ force: true });
      if (result && typeof result.catch === "function") {
        result.catch(error => logger?.warn?.(
          "Private Messages could not refresh a ChatLog window.",
          error
        ));
      }
    } catch (error) {
      logger?.warn?.("Private Messages could not refresh a ChatLog window.", error);
    }
  }
}

function installMethodWrapper(target, methodName, createWrapper) {
  const original = target?.[methodName];
  if (typeof original !== "function") return null;

  const hadOwnMethod = Object.hasOwn(target, methodName);
  const wrapper = createWrapper(original);
  target[methodName] = wrapper;

  return () => {
    if (target[methodName] !== wrapper) return;
    if (hadOwnMethod) target[methodName] = original;
    else delete target[methodName];
  };
}


function findSettingControl(root, key) {
  const fullKey = `${MODULE_ID}.${key}`;
  const controls = [...(root?.querySelectorAll?.("input, select, textarea") ?? [])];
  const matchesKey = (control) => {
    const candidates = [
      control?.name,
      control?.getAttribute?.("name"),
      control?.id,
      control?.dataset?.settingId,
      control?.dataset?.settingKey
    ].filter((value) => typeof value === "string" && value.length);
    return candidates.some((value) =>
      value === key
      || value === fullKey
      || value.includes(fullKey)
      || value.endsWith(`.${key}`)
    );
  };
  return controls.find((control) => control.type === "checkbox" && matchesKey(control))
    ?? controls.find(matchesKey)
    ?? null;
}

function getSettingFormGroup(control) {
  return control?.closest?.(".form-group, .form-field, [data-setting-id], [data-setting-key]") ?? null;
}

function isSettingsConfigApplication(application) {
  const SettingsConfig = globalThis.foundry?.applications?.settings?.SettingsConfig;
  return (typeof SettingsConfig === "function" && application instanceof SettingsConfig)
    || application?.constructor?.name === "SettingsConfig"
    || (application?.id ?? application?.options?.id) === "settings-config";
}

function synchronizePrivateMessagesChildSetting(parentControl, childControl, childRow) {
  const isGM = globalThis.game?.user?.isGM === true;
  const disabled = !isGM || parentControl?.checked !== true;
  childControl.disabled = disabled;
  childRow.classList?.toggle?.("is-disabled", disabled);
  childRow.setAttribute?.("aria-disabled", String(disabled));
}

function organizePrivateMessagesSettings(application, element) {
  if (!isSettingsConfigApplication(application)) return;

  const parentControl = findSettingControl(element, PRIVATE_MESSAGES_FEATURE_SETTING);
  const childControl = findSettingControl(element, HIDE_OTHER_SELF_ONLY_SETTING);
  if (!childControl) return;

  const childRow = getSettingFormGroup(childControl);
  if (!childRow) return;

  childRow.classList?.add?.("many-tweaks-private-messages-child-setting");
  synchronizePrivateMessagesChildSetting(parentControl, childControl, childRow);

  if (globalThis.game?.user?.isGM !== true) {
    childRow.hidden = true;
    return;
  }
  childRow.hidden = false;

  const parentRow = getSettingFormGroup(parentControl);
  if (parentRow && parentRow !== childRow && parentRow.parentElement === childRow.parentElement) {
    // Keep the child directly after its parent in the module's settings list.
    parentRow.after(childRow);
  }
  parentControl?.addEventListener?.("change", () => {
    synchronizePrivateMessagesChildSetting(parentControl, childControl, childRow);
  });
}

function registerPrivateMessagesSettingsLayoutHook() {
  if (settingsRenderHookRegistered || typeof globalThis.Hooks?.on !== "function") return;
  globalThis.Hooks.on("renderApplicationV2", organizePrivateMessagesSettings);
  settingsRenderHookRegistered = true;
}

function registerPrivateMessagesSettings() {
  globalThis.game.settings.register("many-tweaks", HIDE_OTHER_SELF_ONLY_SETTING, {
    name: "MANY_TWEAKS.Features.PrivateMessages.HideOtherSelfOnly.Name",
    hint: "MANY_TWEAKS.Features.PrivateMessages.HideOtherSelfOnly.Hint",
    scope: "user",
    config: true,
    type: Boolean,
    default: false,
    onChange: () => rerenderChatLogs()
  });
  registerPrivateMessagesSettingsLayoutHook();
}

export const privateMessages = Object.freeze({
  id: "private-messages",
  category: "tweaks",
  scope: "world",
  defaultEnabled: false,
  requiresReload: false,
  name: "MANY_TWEAKS.Features.PrivateMessages.Name",
  hint: "MANY_TWEAKS.Features.PrivateMessages.Hint",

  registerSettings() {
    registerPrivateMessagesSettings();
  },

  enable({ logger } = {}) {
    const ChatLog = getChatLogClass();
    const cleanups = [];

    const onRenderChatMessage = (message, html) => {
      if (!html) return;
      const access = accessForCurrentUser(message);
      if (access === ACCESS.HIDDEN) {
        html.hidden = true;
        html.setAttribute?.("aria-hidden", "true");
        if (html.style) html.style.display = "none";
        html.classList?.add("many-tweaks-private-message-hidden");
        return;
      }
      if (access === ACCESS.VESTIGE) applyMessageVestige(message, html);
    };
    const hookId = globalThis.Hooks?.on?.("renderChatMessageHTML", onRenderChatMessage);
    if (hookId !== undefined && hookId !== null) {
      cleanups.push(() => globalThis.Hooks?.off?.("renderChatMessageHTML", hookId));
    }

    const createMessageHookId = globalThis.Hooks?.on?.(
      "createChatMessage",
      (message, _options, userId) => {
        const messageId = documentId(message);
        const creatorId = documentId(userId);
        if (!messageId || !creatorId) return;

        messageCreatorIds.delete(messageId);
        messageCreatorIds.set(messageId, creatorId);
        while (messageCreatorIds.size > MAX_TRACKED_MESSAGE_CREATORS) {
          const oldestMessageId = messageCreatorIds.keys().next().value;
          messageCreatorIds.delete(oldestMessageId);
        }
      }
    );
    if (createMessageHookId !== undefined && createMessageHookId !== null) {
      cleanups.push(() => {
        globalThis.Hooks?.off?.("createChatMessage", createMessageHookId);
        messageCreatorIds.clear();
      });
    }

    const prototype = ChatLog?.prototype;
    const restorePostOne = installMethodWrapper(
      prototype,
      "postOne",
      original => function (message, options) {
        if (accessForCurrentUser(message) === ACCESS.HIDDEN) {
          removeRenderedMessage(message, ChatLog);
          return Promise.resolve();
        }
        return original.call(this, message, options);
      }
    );
    if (restorePostOne) cleanups.push(restorePostOne);

    const restoreUpdateMessage = installMethodWrapper(
      prototype,
      "updateMessage",
      original => function (message, options) {
        if (accessForCurrentUser(message) === ACCESS.HIDDEN) {
          removeRenderedMessage(message, ChatLog);
          return Promise.resolve();
        }
        return original.call(this, message, options);
      }
    );
    if (restoreUpdateMessage) cleanups.push(restoreUpdateMessage);

    const restoreNotify = installMethodWrapper(
      prototype,
      "notify",
      original => function (message, options) {
        if (accessForCurrentUser(message) === ACCESS.HIDDEN) return;
        return original.call(this, message, options);
      }
    );
    if (restoreNotify) cleanups.push(restoreNotify);

    const restoreRenderMessage = installMethodWrapper(
      ChatLog,
      "renderMessage",
      original => async function (message, options) {
        if (accessForCurrentUser(message) === ACCESS.HIDDEN) {
          return createSuppressedMessageElement(message)
            ?? original.call(this, message, options);
        }
        return original.call(this, message, options);
      }
    );
    if (restoreRenderMessage) cleanups.push(restoreRenderMessage);

    if (!ChatLog) {
      logger?.warn?.("Private Messages could not find Foundry's ChatLog class; only the render hook was installed.");
    } else if (!restorePostOne || !restoreUpdateMessage || !restoreRenderMessage) {
      logger?.warn?.("Private Messages installed only the available ChatLog safeguards. Check Foundry API compatibility.");
    }

    rerenderChatLogs(logger, ChatLog);

    return () => {
      for (const cleanup of cleanups.reverse()) {
        try {
          cleanup();
        } catch (error) {
          logger?.warn?.("Private Messages could not fully restore a ChatLog hook or wrapper.", error);
        }
      }
      rerenderChatLogs(logger, ChatLog);
    };
  }
});

export const PRIVATE_MESSAGES_HIDE_OTHER_SELF_ONLY_SETTING = HIDE_OTHER_SELF_ONLY_SETTING;
export const PRIVATE_MESSAGE_ACCESS = ACCESS;
