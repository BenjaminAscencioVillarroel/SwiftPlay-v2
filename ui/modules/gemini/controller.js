import { tauriInvoke } from "../../core/tauri.js";
import { getContentAreaRect } from "../../core/overlay_manager.js";
import { logInfo, logError } from "../../core/logger.js";

export function createGeminiController({
  state,
  overlayManager,
  renderTopBar,
  renderContent,
  renderAll,
}) {
  let geminiOpenedListenerBound = false;

  function ensureGeminiOpenedListener() {
    if (geminiOpenedListenerBound) return;
    const evApi = window.__TAURI__ && window.__TAURI__.event;
    if (!evApi || !evApi.listen) return;
    geminiOpenedListenerBound = true;
    evApi.listen("gemini-opened", (ev) => {
      const p = ev && ev.payload;
      state.geminiLoading = false;
      if (p && p.ok) {
        state.geminiMounted = true;
        state.geminiError = "";
        overlayManager.invalidate("gemini");
        renderTopBar();
        logInfo("GEMINI", "opened_ok");
        requestAnimationFrame(() => overlayManager.syncAll(false));
      } else {
        logError("GEMINI", `opened_err err=${String((p && p.error) || "")}`);
        state.geminiMounted = false;
        overlayManager.invalidate("gemini");
        state.geminiError = String((p && p.error) || "No se pudo abrir Gemini");
        if (state.platform === "gemini") renderAll(false);
      }
    });
  }

  overlayManager.register("gemini", {
    shouldShow: () =>
      state.platform === "gemini" &&
      !state.playerOpen &&
      !state.modal &&
      !state.userMenuOpen &&
      !state.fullscreen &&
      !state.geminiClosed,
    isMounted: () => Boolean(state.geminiMounted),
    isLoading: () => Boolean(state.geminiLoading),
    getRect: () => getContentAreaRect(),
    onOpen: (rect) => {
      ensureGeminiOpenedListener();
      state.geminiLoading = true;
      state.geminiError = "";
      renderTopBar();
      if (state.platform === "gemini") renderContent(false);
      logInfo("GEMINI", "open_start");
      tauriInvoke("gemini_open", { ...rect, visible: true }).catch((err) => {
        logError("GEMINI", `open_err err=${String(err || "")}`);
        state.geminiLoading = false;
        state.geminiMounted = false;
        overlayManager.invalidate("gemini");
        state.geminiError = String(err || "No se pudo abrir Gemini");
        if (state.platform === "gemini") renderAll(false);
      });
    },
    onShow: (rect) => {
      ensureGeminiOpenedListener();
      tauriInvoke("gemini_set_bounds", { ...rect, visible: true })
        .catch(() => overlayManager.invalidate("gemini"));
    },
    onHide: () => {
      tauriInvoke("gemini_set_bounds", { x: 0, y: 0, width: 100, height: 100, visible: false })
        .catch(() => overlayManager.invalidate("gemini"));
    },
  });

  function syncGeminiOverlay(openIfNeeded = false, forceSync = false) {
    overlayManager.syncOne("gemini", { openIfNeeded, forceSync });
  }

  function handleGeminiAction(act) {
    if (act === "gemini-open") {
      logInfo("GEMINI", "action_open");
      state.geminiClosed = false;
      state.geminiError = "";
      if (!state.geminiMounted) {
        syncGeminiOverlay(true);
      } else {
        renderAll(false);
        requestAnimationFrame(() => syncGeminiOverlay(false));
      }
      return true;
    }
    if (act === "gemini-hibernate") {
      logInfo("GEMINI", "action_hibernate");
      tauriInvoke("gemini_hibernate").catch(() => {});
      state.geminiLoading = false;
      state.geminiMounted = false;
      state.geminiClosed = true;
      state.geminiError = "";
      overlayManager.invalidate("gemini");
      renderAll(false);
      return true;
    }
    if (act === "gemini-reload") {
      logInfo("GEMINI", `action_reload mounted=${Boolean(state.geminiMounted)}`);
      if (!state.geminiMounted) {
        state.geminiClosed = false;
        state.geminiError = "";
        syncGeminiOverlay(true);
      } else {
        tauriInvoke("gemini_reload").catch(() => {});
      }
      return true;
    }
    return false;
  }

  return {
    ensureGeminiOpenedListener,
    syncGeminiOverlay,
    handleGeminiAction,
  };
}
