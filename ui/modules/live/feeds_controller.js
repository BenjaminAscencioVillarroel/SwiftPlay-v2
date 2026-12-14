import { tauriInvoke } from "../../core/tauri.js";
import { logError } from "../../core/logger.js";

export function normalizeLiveItem(raw) {
  const login = String(raw.login || raw.id || "").toLowerCase();
  return {
    id: login,
    login,
    kind: raw.platform,
    title: raw.title || `${raw.author || login} en directo`,
    author: raw.author || login,
    meta: raw.game || (raw.is_live ? "En directo" : "Desconectado"),
    gameSlug: String(raw.game_slug || raw.gameSlug || "").trim(),
    viewers: raw.viewers || 0,
    live: Boolean(raw.is_live),
    thumbUrl: raw.thumb_url || "",
    avatarUrl: raw.avatar_url || "",
    chatroomId: raw.chatroom_id || null,
    startedAtUnix: Number(raw.started_at_unix || raw.startedAtUnix || 0),
    bg: raw.platform === "twitch" ? "#241740" : "#0F2416",
  };
}

export function createLiveFeedsController({
  state,
  renderContent,
  renderAll,
  closeActiveLiveChat,
  isFullscreenTransitioning,
  setFullscreen,
}) {
  async function ensureLiveFeedFor(p, subtab, query, force = false) {
    if (p !== "twitch" && p !== "kick") return;
    const feed = state.liveFeeds[p];
    const q = (query || "").trim();
    const favSig = subtab === "Favoritos" ? Array.from(state.favorites[p]).sort().join(",") : "";
    const key = `${p}|${q}|${subtab}|${favSig}`;
    if (!force && feed.key === key && (feed.loading || feed.items.length > 0)) {
      return;
    }

    feed.key = key;
    const seq = ++feed.reqSeq;
    const shouldRenderActive = () =>
      state.platform === p && !state.playerOpen && state.subtab === subtab && (state.searchQuery || "").trim() === q;

    if (subtab === "Favoritos" && !q && state.favorites[p].size === 0) {
      feed.loading = false;
      feed.error = "";
      feed.items = [];
      if (shouldRenderActive()) renderContent(true);
      return;
    }

    feed.loading = true;
    feed.error = "";
    if (shouldRenderActive()) renderContent(false);

    try {
      if (q) {
        const res = await tauriInvoke(p === "twitch" ? "twitch_search_channels" : "kick_search_channels", { query: q });
        if (seq !== feed.reqSeq) return;
        const streams = res && Array.isArray(res.streams) ? res.streams.map(normalizeLiveItem) : [];
        const channels = res && Array.isArray(res.channels) ? res.channels.map(normalizeLiveItem) : [];
        const categories = res && Array.isArray(res.categories) ? res.categories : [];
        feed.streams = streams;
        feed.channels = channels;
        feed.categories = categories;
        feed.items = [...streams, ...channels];
      } else if (subtab === "Favoritos") {
        const list = Array.from(state.favorites[p]);
        const rawList = await tauriInvoke(
          p === "twitch" ? "twitch_get_channels_status" : "kick_get_channels_status",
          p === "twitch" ? { logins: list } : { slugs: list }
        );
        if (seq !== feed.reqSeq) return;
        feed.items = Array.isArray(rawList) ? rawList.map(normalizeLiveItem) : [];
        feed.streams = [];
        feed.channels = [];
        feed.categories = [];
      } else {
        const lang = subtab === "Español" ? "ES" : "ALL";
        const rawList = await tauriInvoke(p === "twitch" ? "twitch_get_streams" : "kick_get_streams", {
          language: lang,
          limit: 54,
        });
        if (seq !== feed.reqSeq) return;
        feed.items = Array.isArray(rawList) ? rawList.map(normalizeLiveItem) : [];
        feed.streams = [];
        feed.channels = [];
        feed.categories = [];
      }
      feed.loading = false;
      feed.error = "";
      if (shouldRenderActive()) {
        renderContent(true);
      }
    } catch (err) {
      if (seq !== feed.reqSeq) return;
      logError("LIVE", `feed_err plat=${p} subtab=${subtab} err=${String(err || "")}`);
      feed.loading = false;
      feed.error = String(err || "Error de conexión");
      if (shouldRenderActive()) {
        renderContent(false);
      }
    }
  }

  function ensureLiveFeed(force = false) {
    if (state.platform === "kick" && state.subtab === "Categorías") {
      return ensureKickCategories(state.searchQuery, force);
    }
    return ensureLiveFeedFor(state.platform, state.subtab, state.searchQuery, force);
  }

  async function ensureKickCategories(query = "", force = false) {
    const kc = state.kickCategories;
    const clean = String(query || "").trim();
    if (!force && kc.query === clean && (kc.loading || kc.items.length > 0)) return;
    const seq = ++kc.reqSeq;
    kc.query = clean;
    kc.loading = true;
    kc.error = "";
    if (state.platform === "kick" && state.subtab === "Categorías" && !state.playerOpen && !state.kickCategoryView) {
      renderContent(false);
    }
    try {
      const list = await tauriInvoke("kick_get_categories", { query: clean || null });
      if (seq !== state.kickCategories.reqSeq) return;
      kc.items = Array.isArray(list) ? list : [];
      kc.loading = false;
      kc.error = "";
    } catch (err) {
      if (seq !== state.kickCategories.reqSeq) return;
      logError("LIVE", `kick_cats_err err=${String(err || "")}`);
      kc.loading = false;
      kc.error = String(err || "No se pudieron cargar las categorías de Kick.");
    }
    if (state.platform === "kick" && state.subtab === "Categorías" && !state.playerOpen && !state.kickCategoryView) {
      renderContent(true);
    }
  }

  async function openKickCategory(slug, name, langOverride = null, preserveFromPlayer = null) {
    const cleanSlug = String(slug || "").trim().toLowerCase();
    const cleanName = String(name || "").trim();
    if (!cleanSlug && !cleanName) return;

    const cameFromKickPlayer = preserveFromPlayer !== null
      ? Boolean(preserveFromPlayer)
      : Boolean(state.playerOpen && state.playerKind === "kick");
    const cameWithKickChat = preserveFromPlayer !== null
      ? Boolean(state.kickCategoryView && state.kickCategoryView.fromPlayerChat)
      : Boolean(cameFromKickPlayer && state.liveChatOpen);

    if (state.fullscreen || isFullscreenTransitioning()) await setFullscreen(false);
    closeActiveLiveChat();
    state.autoMinimizedVideo = null;

    const initialLang = langOverride || (state.kickCategoryView && state.kickCategoryView.lang) || (state.subtab === "Global" ? "ALL" : "ES");
    const prevSeq = (state.kickCategoryView && state.kickCategoryView.reqSeq) || 0;
    const seq = prevSeq + 1;
    const prevCatMeta = (state.kickCategoryView && (state.kickCategoryView.slug === cleanSlug || state.kickCategoryView.name === cleanName))
      ? state.kickCategoryView.category
      : ((state.kickCategories.items || []).find((c) => (cleanSlug && c.slug === cleanSlug) || (cleanName && c.name.toLowerCase() === cleanName.toLowerCase())) || null);

    state.platform = "kick";
    state.alerts.delete("kick");
    state.playerOpen = false;
    state.channelView = null;
    state.kickCategoryView = {
      slug: cleanSlug,
      name: cleanName || (prevCatMeta && prevCatMeta.name) || cleanSlug,
      lang: initialLang,
      loading: true,
      error: "",
      category: prevCatMeta,
      streams: [],
      page: 0,
      fromPlayer: cameFromKickPlayer,
      fromPlayerChat: cameWithKickChat,
      reqSeq: seq,
    };
    renderAll(true);

    try {
      let activeLang = initialLang;
      let res = await tauriInvoke("kick_get_category_streams", {
        categorySlug: cleanSlug || null,
        categoryName: cleanName || null,
        language: activeLang,
        limit: 48,
      });
      if (!state.kickCategoryView || state.kickCategoryView.reqSeq !== seq) return;
      let streams = Array.isArray(res && res.streams) ? res.streams.map(normalizeLiveItem) : [];

      if (!streams.length && langOverride === null && activeLang === "ES") {
        activeLang = "ALL";
        res = await tauriInvoke("kick_get_category_streams", {
          categorySlug: (res && res.slug) || cleanSlug || null,
          categoryName: (res && res.name) || cleanName || null,
          language: "ALL",
          limit: 48,
        });
        if (!state.kickCategoryView || state.kickCategoryView.reqSeq !== seq) return;
        streams = Array.isArray(res && res.streams) ? res.streams.map(normalizeLiveItem) : [];
      }

      state.kickCategoryView = {
        ...state.kickCategoryView,
        slug: (res && res.slug) || cleanSlug,
        name: (res && res.name) || cleanName || cleanSlug,
        lang: activeLang,
        loading: false,
        error: "",
        category: (res && res.category) || state.kickCategoryView.category,
        streams,
        page: 0,
      };
    } catch (err) {
      if (!state.kickCategoryView || state.kickCategoryView.reqSeq !== seq) return;
      logError("LIVE", `kick_cat_streams_err slug=${cleanSlug} err=${String(err || "")}`);
      state.kickCategoryView = {
        ...state.kickCategoryView,
        loading: false,
        error: String(err || "No se pudieron cargar los directos de esta categoría."),
      };
    }
    if (state.platform === "kick" && !state.playerOpen) renderContent(true);
  }

  return {
    normalizeLiveItem,
    ensureLiveFeedFor,
    ensureLiveFeed,
    ensureKickCategories,
    openKickCategory,
  };
}
