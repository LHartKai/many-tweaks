const HOOK_NAME = "renderChatMessageHTML";
const TIMESTAMP_SELECTOR = ".message-timestamp";
const MARKER_ATTRIBUTE = "data-many-tweaks-chat-time-tooltip";

function normalizeTimestamp(value) {
  if (value instanceof Date) return value;
  const numericValue = Number(value);
  if (Number.isFinite(numericValue)) {
    // Foundry stores timestamps in milliseconds. Accept seconds as a defensive fallback.
    return new Date(numericValue < 1_000_000_000_000 ? numericValue * 1000 : numericValue);
  }
  return new Date(value);
}

function formatTimestamp(value) {
  const date = normalizeTimestamp(value);
  if (Number.isNaN(date.getTime())) return null;

  try {
    return new Intl.DateTimeFormat(game.i18n.lang || undefined, {
      dateStyle: "full",
      timeStyle: "medium"
    }).format(date);
  } catch {
    return date.toLocaleString();
  }
}

export function decorateMessage(message, html) {
  // A detached ApplicationV2 window owns a different HTMLElement constructor.
  if (html?.nodeType !== 1 || typeof html.querySelector !== "function") return;
  const timestampElement = html.matches(TIMESTAMP_SELECTOR)
    ? html
    : html.querySelector(TIMESTAMP_SELECTOR);
  if (!timestampElement) return;

  const timestamp = message?.timestamp
    ?? timestampElement.getAttribute("datetime")
    ?? timestampElement.dateTime;
  if (timestamp == null) return;

  const formatted = formatTimestamp(timestamp);
  if (!formatted) return;

  if (!timestampElement.hasAttribute(MARKER_ATTRIBUTE)) {
    const originalTitle = timestampElement.getAttribute("title");
    timestampElement.dataset.manyTweaksHadTitle = String(originalTitle !== null);
    timestampElement.dataset.manyTweaksOriginalTitle = originalTitle ?? "";
  }

  timestampElement.setAttribute(MARKER_ATTRIBUTE, "true");
  timestampElement.dataset.manyTweaksAppliedTitle = formatted;
  timestampElement.setAttribute("title", formatted);
}

export function decorateExistingMessages(targetDocument = globalThis.document) {
  if (!targetDocument?.querySelectorAll) return;
  for (const messageElement of targetDocument.querySelectorAll("#chat-log .message")) {
    const messageId = messageElement.dataset.messageId;
    if (!messageId) continue;
    const message = game.messages?.get(messageId);
    if (message) decorateMessage(message, messageElement);
  }
}

export function restoreExistingTooltips(targetDocument = globalThis.document) {
  if (!targetDocument?.querySelectorAll) return;
  const elements = targetDocument.querySelectorAll(`[${MARKER_ATTRIBUTE}="true"]`);

  for (const element of elements) {
    const appliedTitle = element.dataset.manyTweaksAppliedTitle;

    // Do not overwrite a title another module changed after our enhancement.
    if (element.getAttribute("title") === appliedTitle) {
      if (element.dataset.manyTweaksHadTitle === "true") {
        element.setAttribute("title", element.dataset.manyTweaksOriginalTitle ?? "");
      } else {
        element.removeAttribute("title");
      }
    }

    element.removeAttribute(MARKER_ATTRIBUTE);
    delete element.dataset.manyTweaksHadTitle;
    delete element.dataset.manyTweaksOriginalTitle;
    delete element.dataset.manyTweaksAppliedTitle;
  }
}

export const chatTimeTooltip = Object.freeze({
  id: "chat-time-tooltip",
  category: "tweaks",
  scope: "client",
  defaultEnabled: false,
  requiresReload: false,
  name: "MANY_TWEAKS.Features.ChatTimeTooltip.Name",
  hint: "MANY_TWEAKS.Features.ChatTimeTooltip.Hint",

  enable({ addCleanup } = {}) {
    let hookId = null;
    const documents = new Set();
    const registerDocument = (targetDocument) => {
      if (targetDocument?.querySelectorAll) documents.add(targetDocument);
    };
    const handleMessageRender = (message, html) => {
      registerDocument(html?.ownerDocument);
      decorateMessage(message, html);
    };
    const cleanup = () => {
      if (hookId !== null) Hooks.off(HOOK_NAME, hookId);
      for (const targetDocument of documents) restoreExistingTooltips(targetDocument);
      documents.clear();
    };
    addCleanup?.(cleanup);
    registerDocument(globalThis.document);
    hookId = Hooks.on(HOOK_NAME, handleMessageRender);
    decorateExistingMessages(globalThis.document);
    return cleanup;
  }
});
