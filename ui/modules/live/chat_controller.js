import { tauriInvoke } from "../../core/tauri.js";
import { logInfo, logError } from "../../core/logger.js";

export function createLiveChatController({ state, getHlsInstance }) {
  let chatListenersReady = false;
  const chatSyncPending = [];
  let chatSyncFlushTimer = null;

  function buildLiveChatRowDom(m) {
    const row = document.createElement("div");
    row.className = "live-chat-line";
    const authorSpan = document.createElement("span");
    authorSpan.className = "live-chat-author";
    authorSpan.style.color = m.color || "var(--accent)";
    authorSpan.textContent = m.author || "Usuario";
    row.appendChild(authorSpan);

    const segs = Array.isArray(m.segments) && m.segments.length ? m.segments : [{ kind: "text", text: m.text || "", url: "" }];
    for (const seg of segs) {
      if (seg.kind === "emote" && seg.url) {
        const img = document.createElement("img");
        img.className = "chat-emote";
        img.src = seg.url;
        img.alt = seg.text || "";
        img.title = seg.text || "";
        img.loading = "lazy";
        img.decoding = "async";
        img.onerror = () => {
          const fb = document.createElement("span");
          fb.textContent = seg.text || "";
          img.replaceWith(fb);
        };
        row.appendChild(img);
      } else {
        const tSpan = document.createElement("span");
        tSpan.textContent = seg.text || "";
        row.appendChild(tSpan);
      }
    }
    return row;
  }

  function ensureChatEventListeners() {
    if (chatListenersReady) return;
    const evApi = window.__TAURI__ && window.__TAURI__.event;
    if (!evApi || !evApi.listen) return;
    chatListenersReady = true;

    evApi.listen("live-chat-status", (ev) => {
      const d = ev && ev.payload;
      if (!d) return;
      state.liveChatStatus = d.detail || d.status || "";
      const stEl = document.getElementById("live-chat-status");
      if (stEl) stEl.textContent = state.liveChatStatus;
    });

    evApi.listen("live-chat-msg", (ev) => {
      deliverLiveChatMsg(ev && ev.payload);
    });
  }

  function flushChatSyncQueue(immediate = false) {
    if (chatSyncFlushTimer) {
      clearTimeout(chatSyncFlushTimer);
      chatSyncFlushTimer = null;
    }
    const now = Date.now();
    const list = document.getElementById("live-chat-messages");
    const wasAtBottom = list ? (list.scrollHeight - list.scrollTop - list.clientHeight < 60) : false;
    let appended = false;
    while (chatSyncPending.length > 0 && (immediate || chatSyncPending[0].showAt <= now)) {
      const entry = chatSyncPending.shift();
      const m = entry && entry.msg;
      if (!m) continue;
      if (state.liveChatOpen && list) {
        list.appendChild(buildLiveChatRowDom(m));
        appended = true;
      }
    }
    if (appended && list) {
      while (list.children.length > 120) {
        list.firstElementChild.remove();
      }
      if (wasAtBottom) list.scrollTop = list.scrollHeight;
    }
    if (chatSyncPending.length > 0) {
      const waitMs = Math.max(80, Math.min(1000, chatSyncPending[0].showAt - Date.now()));
      chatSyncFlushTimer = setTimeout(() => flushChatSyncQueue(false), waitMs);
    }
  }

  function clearChatSyncQueue() {
    if (chatSyncFlushTimer) {
      clearTimeout(chatSyncFlushTimer);
      chatSyncFlushTimer = null;
    }
    chatSyncPending.length = 0;
  }

  function getLiveChatSyncDelayMs() {
    if (!state.chatSyncEnabled) return 0;
    const hlsInstance = getHlsInstance();
    if (hlsInstance && Number.isFinite(hlsInstance.latency) && hlsInstance.latency > 0.5) {
      return Math.max(0, Math.min(15000, Math.round(hlsInstance.latency * 1000)));
    }
    return 0;
  }

  function deliverLiveChatMsg(m) {
    if (!m) return;
    if (state.activeChatKey) {
      if (state.cachedChatLog.key !== state.activeChatKey) {
        state.cachedChatLog = { key: state.activeChatKey, seenIds: new Set(), messages: [] };
      }
      const msgId = String(m.id || "");
      if (msgId && state.cachedChatLog.seenIds.has(msgId)) return;
      if (msgId) state.cachedChatLog.seenIds.add(msgId);
      state.cachedChatLog.messages.push(m);
      while (state.cachedChatLog.messages.length > 80) {
        const evicted = state.cachedChatLog.messages.shift();
        if (evicted && evicted.id) state.cachedChatLog.seenIds.delete(String(evicted.id));
      }
    }
    if (!state.liveChatOpen) return;
    const delayMs = getLiveChatSyncDelayMs();
    if (delayMs > 400) {
      chatSyncPending.push({ showAt: Date.now() + delayMs, msg: m });
      while (chatSyncPending.length > 120) chatSyncPending.shift();
      if (!chatSyncFlushTimer) {
        chatSyncFlushTimer = setTimeout(() => flushChatSyncQueue(false), Math.min(delayMs, 500));
      }
      return;
    }
    const list = document.getElementById("live-chat-messages");
    if (!list) return;
    const wasAtBottom = list.scrollHeight - list.scrollTop - list.clientHeight < 60;
    list.appendChild(buildLiveChatRowDom(m));
    while (list.children.length > 120) {
      list.firstElementChild.remove();
    }
    if (wasAtBottom) {
      list.scrollTop = list.scrollHeight;
    }
  }

  function closeActiveLiveChat() {
    clearChatSyncQueue();
    state.activeChatKey = "";
    if (state.liveChatOpen) {
      logInfo("LIVE_CHAT", "close");
      state.liveChatOpen = false;
      document.body.classList.remove("live-chat-open");
      tauriInvoke("close_live_chat").catch((err) => {
        logError("LIVE_CHAT", `close_err err=${String(err || "")}`);
      });
    }
  }

  function hydrateAndConnectLiveChat(platform, channel, chatroomId = null) {
    const plat = String(platform || "").trim().toLowerCase();
    const ch = String(channel || "").trim().replace(/^@/, "").toLowerCase();
    if (!ch || (plat !== "twitch" && plat !== "kick")) return;
    const chatKey = `${plat}:${ch}`;
    state.activeChatKey = chatKey;
    if (state.cachedChatLog.key !== chatKey) {
      state.cachedChatLog = { key: chatKey, seenIds: new Set(), messages: [] };
    }
    ensureChatEventListeners();
    const list = document.getElementById("live-chat-messages");
    if (list) {
      const frag = document.createDocumentFragment();
      for (const msg of state.cachedChatLog.messages) {
        frag.appendChild(buildLiveChatRowDom(msg));
      }
      list.replaceChildren(frag);
      list.scrollTop = list.scrollHeight;
    }
    logInfo("LIVE_CHAT", `open key=${chatKey} room=${chatroomId || ""}`);
    tauriInvoke("open_live_chat", {
      platform: plat,
      channel: ch,
      chatroomId: chatroomId || null,
    }).catch((err) => {
      logError("LIVE_CHAT", `open_err key=${chatKey} err=${String(err || "")}`);
    });
  }

  function toggleLiveChat() {
    if (!state.playerOpen || !state.playingVideo || (state.playerKind !== "twitch" && state.playerKind !== "kick")) return;
    state.liveChatOpen = !state.liveChatOpen;
    document.body.classList.toggle("live-chat-open", state.liveChatOpen);
    const layout = document.getElementById("video-live-layout");
    if (layout) layout.classList.toggle("chat-open", state.liveChatOpen);
    document.querySelectorAll('[data-action="toggle-live-chat"]').forEach((b) => {
      b.classList.toggle("active", state.liveChatOpen);
    });
    if (state.liveChatOpen) {
      hydrateAndConnectLiveChat(
        state.playerKind,
        state.playingVideo.login || state.playingVideo.id,
        state.playingVideo.chatroomId || null
      );
    } else {
      logInfo("LIVE_CHAT", "toggle_close");
      state.activeChatKey = "";
      tauriInvoke("close_live_chat").catch((err) => {
        logError("LIVE_CHAT", `close_err err=${String(err || "")}`);
      });
    }
  }

  return {
    buildLiveChatRowDom,
    ensureChatEventListeners,
    flushChatSyncQueue,
    clearChatSyncQueue,
    getLiveChatSyncDelayMs,
    deliverLiveChatMsg,
    closeActiveLiveChat,
    hydrateAndConnectLiveChat,
    toggleLiveChat,
  };
}
