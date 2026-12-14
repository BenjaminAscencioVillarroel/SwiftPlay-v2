import { tauriInvoke } from "../../core/tauri.js";
import { logError } from "../../core/logger.js";

export function createYoutubeFeedController({ state, normalizeYtItem, renderContent }) {
  async function ensureYoutubeHome(force = false, clearPrevious = false) {
    const yf = state.ytFeed;
    if (!force && (yf.loading || yf.items.length > 0)) return;
    const seq = ++yf.reqSeq;
    const excludeIds = clearPrevious ? (yf.items || []).map((x) => x.id).filter(Boolean) : [];
    if (clearPrevious) {
      yf.items = [];
      yf.continuation = null;
      state.pages.youtube = 0;
    }
    yf.loading = true;
    yf.error = "";
    if (state.platform === "youtube" && !state.playerOpen && state.subtab === "Inicio" && !state.searchQuery.trim() && !state.channelView) {
      renderContent(false);
    }
    try {
      const res = await tauriInvoke("yt_get_home_feed", {
        continuation: null,
        excludeIds: excludeIds.length ? excludeIds : null,
        minItems: 28,
      });
      if (seq !== yf.reqSeq) return;
      yf.items = Array.isArray(res && res.items) ? res.items.map(normalizeYtItem) : [];
      yf.continuation = (res && res.continuation) || null;
      yf.loading = false;
      yf.error = "";
      if (state.platform === "youtube" && !state.playerOpen) renderContent(true);
    } catch (err) {
      if (seq !== yf.reqSeq) return;
      logError("YT", `home_err err=${String(err || "")}`);
      yf.loading = false;
      yf.error = String(err || "Error cargando YouTube");
      if (state.platform === "youtube" && !state.playerOpen) renderContent(false);
    }
  }

  async function loadMoreYoutubeHome(targetPage = null) {
    const yf = state.ytFeed;
    if (!yf.continuation || yf.loadingMore) return;
    yf.loadingMore = true;
    renderContent(false);
    try {
      const existingIds = yf.items.map((x) => x.id).filter(Boolean);
      const res = await tauriInvoke("yt_get_home_feed", {
        continuation: yf.continuation,
        excludeIds: existingIds,
        minItems: 24,
      });
      const seen = new Set(existingIds);
      const added = Array.isArray(res && res.items) ? res.items.map(normalizeYtItem).filter((x) => !seen.has(x.id)) : [];
      yf.items = [...yf.items, ...added];
      yf.continuation = (res && res.continuation) || null;
      yf.loadingMore = false;
      if (typeof targetPage === "number") {
        state.pages.youtube = targetPage;
        const area = document.getElementById("content-area");
        if (area) area.scrollTop = 0;
      } else if (added.length > 0) {
        state.pages.youtube = Math.max(0, Math.floor(yf.items.length / 24) - 1);
      }
      renderContent(true);
    } catch (err) {
      logError("YT", `load_more_err err=${String(err || "")}`);
      yf.loadingMore = false;
      renderContent(false);
    }
  }

  async function searchYoutube(query) {
    const q = String(query || "").trim();
    if (!q) return;
    const sr = state.ytSearch;
    const seq = ++sr.reqSeq;
    sr.query = q;
    sr.loading = true;
    sr.error = "";
    if (state.platform === "youtube" && !state.playerOpen) renderContent(false);
    try {
      const res = await tauriInvoke("yt_search", { query: q });
      if (seq !== sr.reqSeq) return;
      sr.videos = Array.isArray(res && res.videos) ? res.videos.map(normalizeYtItem) : [];
      sr.channels = Array.isArray(res && res.channels) ? res.channels : [];
      sr.loading = false;
      sr.error = "";
      if (state.platform === "youtube" && !state.playerOpen && state.searchQuery.trim() === q) renderContent(true);
    } catch (err) {
      if (seq !== sr.reqSeq) return;
      logError("YT", `search_err query=${q} err=${String(err || "")}`);
      sr.loading = false;
      sr.error = String(err || "No se pudo buscar en YouTube");
      if (state.platform === "youtube" && !state.playerOpen) renderContent(false);
    }
  }

  return {
    ensureYoutubeHome,
    loadMoreYoutubeHome,
    searchYoutube,
  };
}
