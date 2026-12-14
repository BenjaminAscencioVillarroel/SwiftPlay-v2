import { tauriInvoke, tauriListen, uiTrace } from "./core/tauri.js";
import { bus } from "./core/events.js";
import { safeCall, safeRender } from "./core/module_boundary.js";
import { createOverlayManager, getContentAreaRect } from "./core/overlay_manager.js";
import { logInfo, logWarn, logError } from "./core/logger.js";

(function () {
  const SP = window.SP;
  const sysLightMql = window.matchMedia ? window.matchMedia("(prefers-color-scheme: light)") : null;

  function esc(str) {
    return String(str == null ? "" : str)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  const DEFAULT_GLOBAL_HOTKEYS = {
    discord_mute: "Alt+1",
    discord_deafen: "Alt+2",
    music_toggle: "Alt+3",
    music_next: "Alt+Mouse5",
    music_prev: "Alt+Mouse4",
  };
  const HOTKEY_SLOTS = [
    ["discord_mute", "Mutear / desmutear micrófono en Discord"],
    ["discord_deafen", "Ensordecer / reactivar audio en Discord"],
    ["music_toggle", "Pausar / reanudar YT Music"],
    ["music_next", "Siguiente canción en YT Music"],
    ["music_prev", "Canción anterior en YT Music"],
  ];

  const state = {
    themeIdx: 0,
    followSystemTheme: false,
    useCustomTheme: false,
    customBase: "#0E1015",
    customAccent: "#38B593",
    platform: "youtube",
    subtab: "Inicio",
    pages: { youtube: 0, twitch: 0, kick: 0 },
    searchQuery: "",
    theater: false,
    fullscreen: false,
    playingVideo: null,
    playingVideoPlatform: "youtube",
    lastClosedVideo: null,
    playingMusic: null,
    musicActive: false,
    musicPaused: false,
    musicLoading: false,
    musicError: "",
    ytmAudioMeta: null,
    musicCurTime: 0,
    musicDurSec: 0,
    musicVolume: 75,
    musicMuted: false,
    activeDeck: "music",
    playerOpen: false,
    playerKind: "video",
    appBuildTag: "v0.1.0",
    appBuildBranch: "",
    playerLoading: false,
    discordTheater: false,
    discordMounted: false,
    discordLoading: false,
    discordError: "",
    discordHibernated: false,
    discordUnreadCount: 0,
    discordHasUnread: false,
    discordTitle: "",
    geminiMounted: false,
    geminiLoading: false,
    geminiError: "",
    geminiClosed: false,
    webTabs: [
      { slot: 0, url: "", title: "", input: "", mounted: false, loading: false, error: "", viewHome: true },
    ],
    activeWebTabSlot: 0,
    webBookmarks: [],
    webHistory: [],
    paused: false,
    volume: 75,
    muted: false,
    defaultQuality: "best",
    notifyFavLive: true,
    notifySoundEnabled: true,
    notifySoundVolume: 45,
    discordAutoConnect: true,
    discordNotifyMode: "all",
    discordAllowedChannels: [],
    disabledServices: new Set(),
    playerError: "",
    liveStream: null,
    liveChatOpen: false,
    liveChatStatus: "Solo lectura",
    chatSyncEnabled: false,
    liveFeeds: {
      twitch: { key: "", loading: false, error: "", items: [], streams: [], channels: [], categories: [], reqSeq: 0 },
      kick: { key: "", loading: false, error: "", items: [], streams: [], channels: [], categories: [], reqSeq: 0 },
    },
    kickCategories: { query: "", loading: false, error: "", items: [], reqSeq: 0 },
    kickCategoryView: null,
    searchSuggestCats: [],
    ytAccount: { authenticated: false, name: "", handle: "", avatar_url: "", is_premium: false },
    ytAuthBusy: false,
    userMenuOpen: false,
    ytFeed: { loading: false, loadingMore: false, error: "", items: [], continuation: null, reqSeq: 0 },
    ytSearch: { query: "", loading: false, error: "", videos: [], channels: [], reqSeq: 0 },
    ytChannelData: { loading: false, error: "", tab: "videos", data: null },
    ytChannelName: "",
    ytMedia: null,
    ytWatchMeta: null,
    ytInfoOpen: false,
    ytInfoTab: "comments",
    ytEnded: false,
    ytFavorites: [],
    ytFavFeed: { loading: false, items: [] },
    ytCurTime: 0,
    ytDurSec: 0,
    liveStartedAtUnix: 0,
    liveBehindSec: 0,
    liveAtEdge: true,
    liveSeekPct: 1000,
    ytSpeed: 1,
    ytProgressMap: {},
    videoProgress: 0,
    musicProgress: 0,
    historyVideos: [],
    myMusic: new Set(),
    musicSavedItems: [],
    historyMusic: [],
    musicQueue: [],
    ytmHome: { loading: false, error: "", shelves: [], reqSeq: 0 },
    ytmSearch: { query: "", loading: false, error: "", tracks: [], collections: [], artists: [], reqSeq: 0 },
    ytmLibrary: { loading: false, error: "", shelves: [], tracks: [], reqSeq: 0 },
    ytmHistory: { loading: false, error: "", shelves: [], tracks: [], reqSeq: 0 },
    ytmPlaylistView: null,
    ytmArtistView: null,
    ytmRightTab: "queue",
    ytmLyrics: { videoId: "", loading: false, error: "", synced: false, lines: [], plain: "", source: "", activeIdx: -1, checked: false, reqSeq: 0 },
    ytmRadioLoading: false,
    alerts: new Set(),
    favorites: { twitch: new Set(), kick: new Set() },
    channelView: null,
    channelData: { loading: false, item: null },
    searchSuggest: [],
    pipCorner: "br",
    pipWidth: 296,
    autoMinimizedVideo: null,
    autoMinimizedMusic: null,
    activeChatKey: "",
    cachedChatLog: { key: "", seenIds: new Set(), messages: [] },
    resumeMedia: null,
    lastMedia: null,
    updateReady: false,
    updateSource: "",
    updateBuilding: false,
    updateProgress: 0,
    updatePhase: "",
    updateError: "",
    musicAutoRetryCount: 0,
    ticketsLastPlat: "General",
    tickets: {
      loaded: false,
      loading: false,
      error: "",
      filePath: "SwiftPlay-v2/TICKETS.md",
      authorName: "",
      remoteSynced: false,
      remoteStatus: "Listo · pulsa Sincronizar para traer tickets del equipo",
      items: [],
      filter: "pending",
      search: "",
      editingId: "",
      copiedPrompt: false,
      draft: {
        title: "",
        description: "",
        kind: "bug",
        platform: "General",
        priority: "normal",
      },
    },
    watchparty: {
      connected: false,
      connecting: false,
      error: "",
      relayUrl: "",
      myCode: "",
      secret: "",
      displayName: "",
      nameSaved: false,
      copied: false,
      showRelaySetup: false,
      allowGuestControl: true,
      friends: [],
      friendsLive: [],
      partyHostCode: "",
      partyHostName: "",
      partyAllowGuestControl: true,
      partyMembers: [],
      partyRev: 0,
    },
    globalHotkeys: { ...DEFAULT_GLOBAL_HOTKEYS },
    recordingHotkey: null,
    modal: null,
  };

  let loadTimer = null;
  let lastSyncedSig = "";
  let lastMetrics = null;
  let saveStateTimer = null;
  let searchDebounceTimer = null;
  let hlsInstance = null;
  let hlsAudioInstance = null;
  let hlsMusicInstance = null;
  let musicAudioReqSeq = 0;
  let musicEventsBound = false;
  let lastMusicSeekPctSave = 0;
  let chatListenersReady = false;
  let discordListenersReady = false;
  let globalHkListenersReady = false;
  let liveStreamReqSeq = 0;
  let audioCtx = null;
  const knownLiveState = { twitch: new Map(), kick: new Map() };
  const liveOfflineStreak = { twitch: new Map(), kick: new Map() };
  const lastLiveNotifiedAt = new Map();
  const notifiedYtVideoIds = new Set();
  const ytLastPublishedUnix = new Map();
  let favPollSeeded = false;
  let favPollInFlight = false;

  function playSoftChime() {
    if (!state.notifySoundEnabled) return;
    try {
      const Ctx = window.AudioContext || window.webkitAudioContext;
      if (!Ctx) return;
      if (!audioCtx) audioCtx = new Ctx();
      if (audioCtx.state === "suspended") audioCtx.resume().catch(() => {});
      const now = audioCtx.currentTime;
      const master = audioCtx.createGain();
      const vol = Math.max(0.02, Math.min(1, (state.notifySoundVolume || 45) / 100)) * 0.28;
      master.gain.setValueAtTime(vol, now);
      master.connect(audioCtx.destination);

      // Gentle warm E5 -> B5 soft acoustic chime
      [
        { freq: 659.25, t: 0, dur: 0.34 },
        { freq: 987.77, t: 0.09, dur: 0.44 },
      ].forEach((n) => {
        const osc = audioCtx.createOscillator();
        const g = audioCtx.createGain();
        osc.type = "sine";
        osc.frequency.setValueAtTime(n.freq, now + n.t);
        g.gain.setValueAtTime(0.0001, now + n.t);
        g.gain.exponentialRampToValueAtTime(1.0, now + n.t + 0.025);
        g.gain.exponentialRampToValueAtTime(0.0001, now + n.t + n.dur);
        osc.connect(g);
        g.connect(master);
        osc.start(now + n.t);
        osc.stop(now + n.t + n.dur + 0.02);
      });
    } catch (_) {}
  }

  function showYtUploadToast(rawItem) {
    if (!rawItem) return;
    const item = normalizeYtItem(rawItem);
    if (state.ytFavFeed && Array.isArray(state.ytFavFeed.items) && !state.ytFavFeed.items.some((x) => x.id === item.id)) {
      state.ytFavFeed.items.unshift(item);
    }
    state.alerts.add("youtube");
    renderRail();
    const wrap = document.getElementById("sp-toast-wrap");
    if (!wrap) return;
    const el = document.createElement("div");
    el.className = "sp-toast";
    el.style.borderColor = "#FF0033";
    el.innerHTML = `<div style="flex-shrink:0">${SP.platformIconSvg("youtube", "#FF0033", 22)}</div><div style="min-width:0;flex:1"><div class="sp-toast-title"></div><div class="sp-toast-sub"></div></div>`;
    el.querySelector(".sp-toast-title").textContent = `🔴 Nuevo video de ${item.author}`;
    el.querySelector(".sp-toast-sub").textContent = item.title || "Subida reciente en YouTube";
    el.addEventListener("click", () => {
      el.remove();
      state.platform = "youtube";
      state.alerts.delete("youtube");
      openMedia(item.id, "video");
    });
    wrap.appendChild(el);
    while (wrap.children.length > 3) {
      wrap.firstElementChild.remove();
    }
    setTimeout(() => {
      if (el.parentNode) el.remove();
    }, 6500);
  }

  function showDiscordToast(payload) {
    if (payload && payload.play_chime) {
      playSoftChime();
      const onDiscordVisible = state.platform === "discord" && !state.playerOpen;
      if (!onDiscordVisible && !state.alerts.has("discord")) {
        state.alerts.add("discord");
        renderRail();
      }
    }
  }

  function showToastNotification(item) {
    if (!item) return;
    const platLabel = item.platform === "twitch" ? "Twitch" : "Kick";
    const norm = normalizeLiveItem(item);
    const feed = state.liveFeeds[item.platform];
    if (feed && !feed.items.some((x) => x.id === norm.id)) {
      feed.items.unshift(norm);
    }
    state.alerts.add(item.platform);
    renderRail();
    const wrap = document.getElementById("sp-toast-wrap");
    if (!wrap) return;
    const el = document.createElement("div");
    el.className = "sp-toast";
    el.innerHTML = `<div style="flex-shrink:0">${SP.platformIconSvg(item.platform, item.platform === "twitch" ? "#9146FF" : "#53FC18", 22)}</div><div style="min-width:0;flex:1"><div class="sp-toast-title"></div><div class="sp-toast-sub"></div></div>`;
    el.querySelector(".sp-toast-title").textContent = `🔴 ${item.author} abrió directo en ${platLabel}`;
    el.querySelector(".sp-toast-sub").textContent = item.game || item.title || "En directo";
    el.addEventListener("click", () => {
      el.remove();
      state.platform = item.platform;
      state.alerts.delete(item.platform);
      openMedia(norm.id, item.platform);
    });
    wrap.appendChild(el);
    while (wrap.children.length > 3) {
      wrap.firstElementChild.remove();
    }
    setTimeout(() => {
      if (el.parentNode) el.remove();
    }, 6500);
  }

  function trackLastMedia(kind, item, progress = 0) {
    if (!item) return;
    state.lastMedia = {
      kind: String(kind || "video"),
      id: String(item.id || item.login || ""),
      login: String(item.channelId || item.login || item.id || ""),
      title: String(item.title || ""),
      author: String(item.author || ""),
      meta: String(item.meta || ""),
      thumb_url: String(item.thumbUrl || ""),
      dur: String(item.dur || ""),
      progress: Number(progress || 0),
    };
    scheduleSaveState();
  }

  function getYtProgressEntry(videoId) {
    if (!videoId || !state.ytProgressMap) return null;
    const raw = state.ytProgressMap[videoId];
    if (!raw) return null;
    if (typeof raw === "number") {
      return { pos: 0, dur: 0, pct: raw, updated_at: 0 };
    }
    return {
      pos: Number(raw.pos ?? raw.position_sec ?? 0),
      dur: Number(raw.dur ?? raw.duration_sec ?? 0),
      pct: Number(raw.pct || 0),
      updated_at: Number(raw.updated_at || 0),
    };
  }

  function syncYtProgressToLists(videoId, pct) {
    const syncList = (arr) => {
      if (!Array.isArray(arr)) return;
      for (const it of arr) {
        if (it && it.id === videoId) it.watchedPct = pct;
      }
    };
    if (state.ytFeed) syncList(state.ytFeed.items);
    if (state.ytSearch) syncList(state.ytSearch.videos);
    if (state.ytChannelData && state.ytChannelData.data) {
      syncList(state.ytChannelData.data.videos);
      syncList(state.ytChannelData.data.streams);
    }
    syncList(state.historyVideos);
  }

  function saveYtPlaybackProgress(forceSave = false) {
    const vid = document.getElementById("sp-live-video");
    const playing = state.playingVideo;
    if (!playing || playing.live || state.playerKind === "twitch" || state.playerKind === "kick" || state.playerKind === "music") return;
    const vidId = (state.ytMedia && state.ytMedia.video_id) || playing.id;
    if (!vidId) return;
    const curT = vid && Number.isFinite(vid.currentTime) ? Number(vid.currentTime) : Number(state.ytCurTime || 0);
    const durT = vid && Number.isFinite(vid.duration) && vid.duration > 0 ? Number(vid.duration) : Number(state.ytDurSec || 0);
    if (curT < 2 && !forceSave) return;
    const pct = durT > 0 ? Math.max(curT >= 2 ? 2 : 0, Math.min(100, Math.round((curT / durT) * 100))) : 0;
    const resumePos = durT > 0 && curT >= durT - 8 ? 0 : Math.floor(curT);
    const prev = getYtProgressEntry(vidId);
    if (curT < 1 && prev && prev.pos >= 4 && !forceSave) return;
    state.ytProgressMap[vidId] = {
      pos: resumePos,
      dur: Math.floor(durT),
      pct,
      updated_at: Math.floor(Date.now() / 1000),
    };
    syncYtProgressToLists(vidId, pct);
    if (state.lastMedia && state.lastMedia.id === vidId) {
      state.lastMedia.progress = pct;
    }
    if (forceSave) scheduleSaveState(true);
  }

  function serializeYtProgressMap() {
    const out = {};
    for (const [k, raw] of Object.entries(state.ytProgressMap || {})) {
      if (!k) continue;
      const e = getYtProgressEntry(k);
      if (!e || (e.pos <= 0 && e.pct <= 0)) continue;
      out[k] = {
        position_sec: e.pos,
        duration_sec: e.dur,
        pct: Math.max(0, Math.min(100, Math.round(e.pct))),
        updated_at: e.updated_at || Math.floor(Date.now() / 1000),
      };
    }
    return out;
  }

  function scheduleSaveState(immediate = false) {
    clearTimeout(saveStateTimer);
    const run = () => {
      tauriInvoke("save_app_state", {
        state: {
          theme_idx: state.themeIdx,
          follow_system_theme: state.followSystemTheme,
          use_custom_theme: state.useCustomTheme,
          custom_base: state.customBase,
          custom_accent: state.customAccent,
          volume: state.volume,
          muted: state.muted,
          music_volume: state.musicVolume,
          music_muted: state.musicMuted,
          default_quality: state.defaultQuality,
          notify_fav_live: state.notifyFavLive,
          notify_sound_enabled: state.notifySoundEnabled,
          notify_sound_volume: state.notifySoundVolume,
          discord_auto_connect: Boolean(state.discordAutoConnect),
          discord_notify_mode: state.discordNotifyMode || "all",
          discord_allowed_channels: Array.isArray(state.discordAllowedChannels) ? state.discordAllowedChannels : [],
          disabled_services: Array.from(state.disabledServices || []),
          web_bookmarks: Array.isArray(state.webBookmarks) ? state.webBookmarks.slice(0, 40) : [],
          web_history: Array.isArray(state.webHistory) ? state.webHistory.slice(0, 15) : [],
          watchparty_relay_url: (state.watchparty && state.watchparty.relayUrl) || "",
          watchparty_code: (state.watchparty && state.watchparty.myCode) || "",
          watchparty_secret: (state.watchparty && state.watchparty.secret) || "",
          watchparty_display_name: (state.watchparty && state.watchparty.displayName) || "",
          watchparty_allow_guest_control: state.watchparty ? state.watchparty.allowGuestControl !== false : true,
          watchparty_friends: Array.isArray(state.watchparty && state.watchparty.friends)
            ? state.watchparty.friends.slice(0, 80).map((f) => ({ code: String(f.code || ""), name: String(f.name || "") }))
            : [],
          twitch_favorites: Array.from(state.favorites.twitch),
          kick_favorites: Array.from(state.favorites.kick),
          youtube_favorites: Array.isArray(state.ytFavorites) ? state.ytFavorites : [],
          music_saved: serializeSavedMusic(state.musicSavedItems),
          music_history: serializeSavedMusic(state.historyMusic),
          pip_corner: state.pipCorner || "br",
          pip_width: Math.round(state.pipWidth || 296),
          last_media: state.lastMedia || null,
          global_hotkeys: { ...DEFAULT_GLOBAL_HOTKEYS, ...(state.globalHotkeys || {}) },
          yt_progress: serializeYtProgressMap(),
          yt_history: (state.historyVideos || []).slice(0, 24).map((it) => {
            const pEntry = getYtProgressEntry(it.id);
            const prog = pEntry ? pEntry.pct : Number(it.watchedPct || 0);
            return {
              kind: "video",
              id: String(it.id || ""),
              login: String(it.channelId || it.author || ""),
              title: String(it.title || ""),
              author: String(it.author || ""),
              meta: String(it.meta || ""),
              thumb_url: String(it.thumbUrl || ""),
              dur: String(it.dur || ""),
              progress: Math.round(prog),
            };
          }),
        },
      }).catch(() => {});
    };
    if (immediate) return run();
    saveStateTimer = setTimeout(run, 240);
  }

  function normalizeYtItem(raw) {
    const metaParts = [];
    if (raw.views_text) metaParts.push(raw.views_text);
    if (raw.published_text) metaParts.push(raw.published_text);
    return {
      id: String(raw.id || ""),
      login: String(raw.channel_id || raw.author || ""),
      channelId: String(raw.channel_id || ""),
      kind: "video",
      title: raw.title || "YouTube",
      author: raw.author || "YouTube",
      meta: metaParts.join(" · "),
      dur: raw.is_live ? "EN VIVO" : (raw.duration || ""),
      durationSec: Number(raw.duration_sec || 0),
      viewsText: raw.views_text || "",
      live: Boolean(raw.is_live),
      watchedPct: Number(raw.watched_pct || 0),
      thumbUrl: raw.thumb_url || "",
      avatarUrl: raw.avatar_url || "",
      bg: "#161922",
    };
  }

  async function refreshYtAccount() {
    try {
      const prof = await tauriInvoke("yt_get_account_status");
      if (prof) state.ytAccount = prof;
    } catch (_) {}
    renderTopBar();
    if (state.platform === "youtube" && !state.playerOpen) renderContent(false);
  }

  async function startYtLogin() {
    if (state.ytAuthBusy) return;
    state.ytAuthBusy = true;
    state.userMenuOpen = false;
    renderTopBar();
    try {
      const prof = await tauriInvoke("yt_login_browser");
      state.ytAuthBusy = false;
      state.ytAccount = prof || { authenticated: false };
      renderTopBar();
      await ensureYoutubeHome(true, true);
      state.ytmLibrary = { loading: false, error: "", shelves: [], tracks: [], reqSeq: state.ytmLibrary.reqSeq };
      state.ytmHistory = { loading: false, error: "", shelves: [], tracks: [], reqSeq: state.ytmHistory.reqSeq };
      ensureYtmHome(true);
      if (state.platform === "ytmusic" && state.subtab === "Mi música") ensureYtmLibrary(true);
      if (state.platform === "ytmusic" && state.subtab === "Historial") ensureYtmHistory(true);
      const wrap = document.getElementById("sp-toast-wrap");
      if (wrap && state.ytAccount.authenticated) {
        const el = document.createElement("div");
        el.className = "sp-toast";
        el.innerHTML = `<div style="flex-shrink:0">${SP.platformIconSvg("youtube", "#FF0033", 22)}</div><div style="min-width:0;flex:1"><div class="sp-toast-title">Sesión de YouTube conectada</div><div class="sp-toast-sub">${esc(state.ytAccount.name || "Google")}${state.ytAccount.is_premium ? " · Premium activo" : ""}</div></div>`;
        wrap.appendChild(el);
        setTimeout(() => { if (el.parentNode) el.remove(); }, 5000);
      }
    } catch (err) {
      state.ytAuthBusy = false;
      renderTopBar();
      const wrap = document.getElementById("sp-toast-wrap");
      if (wrap) {
        const el = document.createElement("div");
        el.className = "sp-toast";
        el.innerHTML = `<div style="flex-shrink:0">${SP.platformIconSvg("youtube", "#FF0033", 22)}</div><div style="min-width:0;flex:1"><div class="sp-toast-title">No se completó el inicio de sesión</div><div class="sp-toast-sub">${esc(String(err || ""))}</div></div>`;
        wrap.appendChild(el);
        setTimeout(() => { if (el.parentNode) el.remove(); }, 5000);
      }
    }
  }

  async function logoutYtAccount() {
    try { await tauriInvoke("yt_logout"); } catch (_) {}
    state.ytAccount = { authenticated: false, name: "", handle: "", avatar_url: "", is_premium: false };
    state.userMenuOpen = false;
    state.ytmLibrary = { loading: false, error: "", shelves: [], tracks: [], reqSeq: state.ytmLibrary.reqSeq };
    state.ytmHistory = { loading: false, error: "", shelves: [], tracks: [], reqSeq: state.ytmHistory.reqSeq };
    renderTopBar();
    await ensureYoutubeHome(true);
    ensureYtmHome(true);
  }

  function musicColorFromId(id) {
    const palette = ["#241A36", "#1A2936", "#361A26", "#1C2E26", "#2B2418", "#1F2233"];
    const s = String(id || "m");
    let h = 0;
    for (let i = 0; i < s.length; i += 1) {
      h = (h * 31 + s.charCodeAt(i)) >>> 0;
    }
    return palette[h % palette.length];
  }

  function fmtMusicTime(sec) {
    const s = Math.max(0, Math.floor(Number(sec || 0)));
    if (!Number.isFinite(s) || s <= 0) return "0:00";
    const h = Math.floor(s / 3600);
    const m = Math.floor((s % 3600) / 60);
    const r = s % 60;
    if (h > 0) return `${h}:${String(m).padStart(2, "0")}:${String(r).padStart(2, "0")}`;
    return `${m}:${String(r).padStart(2, "0")}`;
  }

  function normalizeYtmItem(raw) {
    if (!raw) return null;
    const vid = String(raw.video_id || raw.videoId || raw.id || "").trim();
    const bid = raw.browse_id || raw.browseId || null;
    const pid = raw.playlist_id || raw.playlistId || null;
    const aid = raw.artist_id || raw.artistId || (raw.kind === "artist" && bid ? bid : null);
    const kind = raw.kind === "artist" ? "artist" : (vid ? (raw.kind || "song") : "playlist");
    return {
      id: vid,
      videoId: vid,
      kind,
      title: String(raw.title || "YouTube Music"),
      author: String(raw.artist || raw.author || "YouTube Music"),
      album: String(raw.album || ""),
      dur: String(raw.duration || raw.dur || ""),
      durationSec: Number(raw.duration_sec || raw.durationSec || 0),
      thumbUrl: String(raw.artwork || raw.thumbUrl || raw.thumb_url || ""),
      playlistId: pid ? String(pid) : null,
      browseId: bid ? String(bid) : null,
      artistId: aid ? String(aid) : null,
      bg: raw.bg || musicColorFromId(vid || bid || pid || raw.title),
    };
  }

  function serializeSavedMusic(arr) {
    return (Array.isArray(arr) ? arr : [])
      .filter((t) => t && t.id)
      .slice(0, 80)
      .map((t) => ({
        video_id: String(t.id),
        title: String(t.title || ""),
        artist: String(t.author || ""),
        album: String(t.album || ""),
        duration: String(t.dur || ""),
        duration_sec: Math.max(0, Math.floor(Number(t.durationSec || 0))),
        artwork: String(t.thumbUrl || ""),
        playlist_id: t.playlistId || null,
        browse_id: t.browseId || null,
        artist_id: t.artistId || null,
      }));
  }

  function hydrateSavedMusic(rawArr) {
    return (Array.isArray(rawArr) ? rawArr : [])
      .map(normalizeYtmItem)
      .filter((t) => t && t.id);
  }

  let musicSuppressPauseEv = false;
  let musicSuppressPauseEvTimer = null;
  let musicStallTimer = null;

  function destroyMusicAudio(resetMeta = false) {
    clearTimeout(musicStallTimer);
    clearTimeout(musicSuppressPauseEvTimer);
    musicSuppressPauseEv = true;
    musicSuppressPauseEvTimer = setTimeout(() => { musicSuppressPauseEv = false; }, 160);
    if (hlsMusicInstance) {
      try { hlsMusicInstance.destroy(); } catch (_) {}
      hlsMusicInstance = null;
    }
    const aud = document.getElementById("sp-music-audio");
    if (aud) {
      try { aud.pause(); } catch (_) {}
      try {
        aud.removeAttribute("src");
        aud.load();
      } catch (_) {}
    }
    if (resetMeta) {
      state.ytmAudioMeta = null;
    }
  }

  function updateMusicProgressDom() {
    const curEl = document.getElementById("bar-music-cur");
    const durEl = document.getElementById("bar-music-dur");
    const seekEl = document.querySelector('#bar-slim [data-seek="music"]');
    const cur = Number(state.musicCurTime || 0);
    const dur = Number(state.musicDurSec || 0);
    const val = dur > 0 ? Math.max(0, Math.min(1000, Math.round((cur / dur) * 1000))) : 0;
    state.musicProgress = val;
    if (curEl) curEl.textContent = fmtMusicTime(cur);
    if (durEl && dur > 0) durEl.textContent = fmtMusicTime(dur);
    if (seekEl && !seekEl.matches(":active")) {
      seekEl.value = val;
      seekEl.style.setProperty("--range-pct", `${(val / 10).toFixed(1)}%`);
    }
  }

  let wpApplyingRemoteSyncCount = 0;
  let wpPendingStartPos = 0;
  let wpPendingPaused = false;
  let wpPrefetchedTrackId = "";
  let wpPresenceTimer = null;
  let wpSeekSyncTimer = null;
  function scheduleWpSeekSync() {
    clearTimeout(wpSeekSyncTimer);
    wpSeekSyncTimer = setTimeout(() => {
      pushWpPartyAction("seek");
    }, 180);
  }

  function isWpPanelVisible() {
    return Boolean(
      (state.platform === "ytmusic" && state.subtab === "Escuchar juntos") ||
      (state.playerOpen && state.playerKind === "music" && state.ytmRightTab === "watchparty")
    );
  }

  function isWpApplyingRemoteSync() {
    return wpApplyingRemoteSyncCount > 0;
  }

  function isWpGuestReadOnly() {
    const wp = state.watchparty;
    return Boolean(wp && wp.partyHostCode && wp.partyHostCode !== wp.myCode && !wp.partyAllowGuestControl);
  }

  function rerenderMusicWpSafe() {
    const active = document.activeElement;
    const isWpInput = Boolean(
      active &&
      active.tagName === "INPUT" &&
      active.closest &&
      active.closest(".wp-music-panel")
    );
    if (!isWpInput) {
      renderContent(false);
      return;
    }
    const sel = active.id
      ? `#${active.id}`
      : (active.dataset && active.dataset.wpNameField ? 'input[data-wp-name-field="1"]' : "");
    const curVal = active.value;
    const selStart = active.selectionStart;
    const selEnd = active.selectionEnd;
    renderContent(false);
    if (sel) {
      const next = document.querySelector(`.wp-music-panel ${sel}`);
      if (next) {
        next.value = curVal;
        next.focus();
        if (typeof selStart === "number" && typeof selEnd === "number") {
          try { next.setSelectionRange(selStart, selEnd); } catch (_) {}
        }
      }
    }
  }

  function showWpToast(msg) {
    if (!msg) return;
    if (typeof showToast === "function") {
      showToast(msg);
      return;
    }
    const wrap = document.getElementById("sp-toast-wrap");
    if (!wrap) return;
    const el = document.createElement("div");
    el.className = "sp-toast";
    el.textContent = msg;
    wrap.appendChild(el);
    setTimeout(() => { el.remove(); }, 3200);
  }

  function buildWpMusicDeckPayload() {
    const t = state.playingMusic;
    if (!state.musicActive || !t || !t.id) return null;
    const aud = document.getElementById("sp-music-audio");
    const pos = aud && Number.isFinite(aud.currentTime) ? Number(aud.currentTime) : Number(state.musicCurTime || 0);
    const dur = aud && Number.isFinite(aud.duration) && aud.duration > 0 ? Number(aud.duration) : Number(state.musicDurSec || t.durationSec || 0);
    const queue = (Array.isArray(state.musicQueue) ? state.musicQueue : []).slice(0, 25);
    const qIdx = Math.max(0, queue.findIndex((q) => q && q.id === t.id));
    return {
      video_id: String(t.id),
      title: String(t.title || ""),
      author: String(t.author || "YouTube Music"),
      channel_id: String(t.artistId || ""),
      thumb_url: String(t.thumbUrl || ""),
      kind: "music",
      paused: Boolean(state.musicPaused),
      pos: Math.max(0, Math.round(pos * 100) / 100),
      duration_sec: Math.max(0, Math.round(dur)),
      speed: 1.0,
      updated_at: Date.now() / 1000,
      queue: queue.map((q) => ({
        video_id: String(q.id || ""),
        title: String(q.title || ""),
        author: String(q.author || ""),
        channel_id: String(q.artistId || ""),
        duration: String(q.dur || ""),
        duration_sec: Math.max(0, Math.round(Number(q.durationSec || 0))),
        thumb_url: String(q.thumbUrl || ""),
      })),
      queue_index: qIdx,
    };
  }

  function getWpLocalDisplayName() {
    const wp = state.watchparty || {};
    if (wp.displayName && wp.displayName.trim()) return wp.displayName.trim();
    if (state.ytAccount && state.ytAccount.authenticated && state.ytAccount.name) return state.ytAccount.name;
    return wp.myCode || "SwiftPlay";
  }

  function pushWpPresence(immediate = false) {
    const wp = state.watchparty;
    if (!wp || !wp.connected) return;
    clearTimeout(wpPresenceTimer);
    const send = () => {
      if (!state.watchparty.connected) return;
      tauriInvoke("wp_update_presence", {
        name: getWpLocalDisplayName(),
        allowGuestControl: Boolean(state.watchparty.allowGuestControl),
        music: buildWpMusicDeckPayload(),
      }).catch(() => {});
    };
    if (immediate) send();
    else wpPresenceTimer = setTimeout(send, 400);
  }

  function pushWpPartyAction(action = "sync") {
    const wp = state.watchparty;
    if (!wp || !wp.connected || isWpApplyingRemoteSync()) return;
    if (!wp.partyHostCode) {
      pushWpPresence(true);
      return;
    }
    if (wp.partyHostCode !== wp.myCode && !wp.partyAllowGuestControl) return;
    const deck = buildWpMusicDeckPayload();
    if (!deck) return;
    tauriInvoke("wp_party_sync", {
      hostCode: wp.partyHostCode,
      action,
      music: deck,
    }).catch(() => {});
  }

  let wpStatusPollTimer = null;

  function stopWpStatusPoll() {
    if (wpStatusPollTimer) {
      clearInterval(wpStatusPollTimer);
      wpStatusPollTimer = null;
    }
  }

  function startWpStatusPoll() {
    stopWpStatusPoll();
    let tries = 0;
    wpStatusPollTimer = setInterval(() => {
      tries += 1;
      if (tries > 20) {
        stopWpStatusPoll();
        return;
      }
      tauriInvoke("wp_get_status").then((st) => {
        if (!st || typeof st !== "object") return;
        const nextConn = Boolean(st.connected);
        const nextIng = Boolean(st.connecting);
        const nextErr = String(st.error || "");
        const changed =
          state.watchparty.connected !== nextConn ||
          state.watchparty.connecting !== nextIng ||
          state.watchparty.error !== nextErr;
        state.watchparty.connected = nextConn;
        state.watchparty.connecting = nextIng;
        state.watchparty.error = nextErr;
        if (st.code) state.watchparty.myCode = String(st.code);
        if (changed && isWpPanelVisible()) rerenderMusicWpSafe();
        if (nextConn || (!nextIng && tries >= 2)) stopWpStatusPoll();
      }).catch(() => {});
    }, 600);
  }

  function connectWatchParty(silent = false) {
    const wp = state.watchparty;
    if (!wp || !wp.relayUrl || !wp.relayUrl.trim()) {
      if (!silent) {
        wp.showRelaySetup = true;
        if (state.platform === "ytmusic" || (state.playerOpen && state.playerKind === "music")) renderContent(false);
      }
      return;
    }
    wp.error = "";
    wp.connecting = true;
    startWpStatusPoll();
    const friendCodes = (wp.friends || []).map((f) => f.code).filter(Boolean);
    logInfo("WATCHPARTY", `connect_start code=${wp.myCode || ""} friends=${friendCodes.length}`);
    tauriInvoke("wp_connect", {
      relayUrl: wp.relayUrl.trim(),
      code: wp.myCode,
      secret: wp.secret,
      name: getWpLocalDisplayName(),
      avatarUrl: (state.ytAccount && state.ytAccount.avatar_url) || null,
      friends: friendCodes,
      allowGuestControl: Boolean(wp.allowGuestControl),
      music: buildWpMusicDeckPayload(),
    }).catch((err) => {
      logError("WATCHPARTY", `connect_err err=${String(err || "")}`);
      wp.connecting = false;
      wp.connected = false;
      wp.error = String(err || "No se pudo conectar con WatchParty");
      if (state.platform === "ytmusic" || (state.playerOpen && state.playerKind === "music")) renderContent(false);
    });
  }

  function applyRemotePartyState(payload) {
    if (!payload || payload.deck !== "music") return;
    const wp = state.watchparty;
    if (!wp) return;

    const rev = Number(payload.rev || 0);
    const isJoin = payload.reason === "join" || payload.action === "join";
    const incomingHost = String(payload.host_code || "").trim().toUpperCase();
    if (incomingHost && wp.partyHostCode && incomingHost !== wp.partyHostCode) {
      wp.partyRev = 0;
    }
    if (!isJoin && rev > 0 && rev <= (wp.partyRev || 0)) return;
    if (rev > 0) wp.partyRev = rev;

    wp.partyHostCode = incomingHost || wp.partyHostCode || "";
    wp.partyHostName = payload.host_name || wp.partyHostName || wp.partyHostCode;
    wp.partyAllowGuestControl = payload.allow_guest_control !== false;
    if (Array.isArray(payload.members)) {
      wp.partyMembers = payload.members;
    }

    if (!isJoin && payload.updated_by && payload.updated_by === wp.myCode) {
      if (isWpPanelVisible()) {
        rerenderMusicWpSafe();
      }
      return;
    }

    const st = payload.state;
    if (!st || !st.video_id) {
      renderBottomBar();
      if (isWpPanelVisible()) {
        rerenderMusicWpSafe();
      }
      return;
    }

    wpApplyingRemoteSyncCount += 1;
    let released = false;
    const releaseSync = (delayMs = 200) => {
      if (released) return;
      released = true;
      setTimeout(() => {
        wpApplyingRemoteSyncCount = Math.max(0, wpApplyingRemoteSyncCount - 1);
      }, delayMs);
    };
    try {
      if (Array.isArray(st.queue) && st.queue.length) {
        const mappedQueue = st.queue
          .filter((q) => q && q.video_id)
          .map((q) => ({
            id: String(q.video_id),
            kind: "music",
            title: String(q.title || "Canción"),
            author: String(q.author || "YouTube Music"),
            artistId: String(q.channel_id || ""),
            dur: String(q.duration || ""),
            durationSec: Number(q.duration_sec || 0),
            thumbUrl: String(q.thumb_url || ""),
            bg: "#1E222E",
          }));
        if (mappedQueue.length) {
          state.musicQueue = mappedQueue;
        }
      }

      const nowSec = Date.now() / 1000;
      const rawElapsed = st.paused ? 0 : Math.max(0, nowSec - Number(st.updated_at || nowSec));
      const maxElapsed = isJoin ? Math.max(0, Number(st.duration_sec || 600)) : 8;
      const elapsed = Math.min(maxElapsed, rawElapsed);
      const dur = Number(st.duration_sec || 0);
      let expectedPos = Math.max(0, Number(st.pos || 0) + elapsed);
      if (dur > 0) expectedPos = Math.min(dur, expectedPos);

      const curId = state.playingMusic && state.playingMusic.id;
      if (curId !== st.video_id || !state.musicActive) {
        const targetTrack = (state.musicQueue || []).find((x) => x.id === st.video_id) || {
          id: String(st.video_id),
          kind: "music",
          title: String(st.title || "Canción"),
          author: String(st.author || "YouTube Music"),
          artistId: String(st.channel_id || ""),
          dur: String(st.duration || ""),
          durationSec: dur,
          thumbUrl: String(st.thumb_url || ""),
          bg: "#1E222E",
        };
        wpPendingStartPos = expectedPos;
        wpPendingPaused = Boolean(st.paused);
        const p = resolveAndPlayMusic(targetTrack, {
          fromQueue: true,
          preserveView: true,
          fromWpSync: true,
          targetPos: expectedPos,
          targetPaused: Boolean(st.paused),
        });
        if (p && typeof p.finally === "function") {
          p.finally(() => releaseSync(250));
        } else {
          releaseSync(450);
        }
      } else {
        const prevPaused = state.musicPaused;
        state.musicPaused = Boolean(st.paused);
        syncMusicElementState({ fromWpSync: true });
        const aud = document.getElementById("sp-music-audio");
        if (aud && (aud.src || hlsMusicInstance)) {
          const curT = Number(aud.currentTime || 0);
          const tol = payload.action === "seek" ? 1.0 : 2.8;
          if (Math.abs(curT - expectedPos) > tol) {
            try { aud.currentTime = expectedPos; } catch (_) {}
            state.musicCurTime = expectedPos;
            updateMusicProgressDom();
          }
        }
        if (prevPaused !== state.musicPaused) {
          renderBottomBar();
        }
        if (isWpPanelVisible()) {
          rerenderMusicWpSafe();
        }
        releaseSync(250);
      }
    } catch (_) {
      releaseSync(200);
    }
  }

  function syncMusicElementState(opts = {}) {
    const aud = document.getElementById("sp-music-audio");
    if (aud) {
      const vol = Math.max(0, Math.min(1, Number(state.musicVolume ?? 75) / 100));
      aud.volume = vol;
      aud.muted = Boolean(state.musicMuted);
      if (state.musicActive && (aud.src || hlsMusicInstance)) {
        if (state.musicPaused) {
          if (!aud.paused) aud.pause();
        } else if (aud.paused && !state.musicLoading) {
          aud.play().catch(() => {});
        }
      }
    }
    const barPlay = document.querySelector('#bar-slim [data-action="toggle-music-play"]');
    if (barPlay) barPlay.textContent = state.musicPaused ? "▶" : "⏸";
    const bigPlay = document.querySelector('.player-shell button[data-action="toggle-music-play"]');
    if (bigPlay) bigPlay.textContent = state.musicPaused ? "▶ Reanudar" : "⏸ Pausar";
    const shownVol = state.musicMuted ? 0 : state.musicVolume;
    const mBtn = document.querySelector('#bar-slim [data-action="toggle-music-mute"]');
    if (mBtn) mBtn.textContent = shownVol === 0 ? "🔇" : "🔊";
    const bPct = document.getElementById("bar-vol-pct");
    if (bPct) bPct.textContent = `${shownVol}%`;
    document.querySelectorAll('[data-vol="music"]').forEach((el) => {
      el.value = shownVol;
      el.style.setProperty("--range-pct", `${shownVol}%`);
    });
    document.querySelectorAll(".eq-overlay").forEach((el) => {
      el.classList.toggle("paused", Boolean(state.musicPaused));
    });
    document.querySelectorAll(".music-big-cover").forEach((el) => {
      el.classList.toggle("is-paused", Boolean(state.musicPaused));
    });
    if (!opts || !opts.fromWpSync) {
      pushWpPartyAction(state.musicPaused ? "pause" : "play");
    }
  }

  async function tryRecoverMusicStream() {
    if (!state.musicActive || !state.playingMusic || state.musicLoading) return;
    if (state.musicAutoRetryCount >= 2) {
      state.musicError = "No se pudo reproducir el audio.";
      if (state.playerOpen && state.playerKind === "music") renderContent(false);
      return;
    }
    state.musicAutoRetryCount += 1;
    const resumeSec = Math.max(0, Number(state.musicCurTime || 0));
    const trackId = state.playingMusic.id;
    try {
      const fresh = await invokeYtmResolveAudio(trackId, true);
      if (!state.musicActive || !state.playingMusic || state.playingMusic.id !== trackId) return;
      state.ytmAudioMeta = fresh;
      state.musicError = "";
      attachMusicAudio(fresh, resumeSec);
    } catch (_) {
      state.musicError = "Error de red al recuperar la pista.";
      if (state.playerOpen && state.playerKind === "music") renderContent(false);
    }
  }

  function ensureMusicAudioEvents() {
    if (musicEventsBound) return;
    const aud = document.getElementById("sp-music-audio");
    if (!aud) return;
    musicEventsBound = true;

    const armMusicStallWatchdog = () => {
      clearTimeout(musicStallTimer);
      if (!state.musicActive || state.musicPaused || state.musicLoading) return;
      musicStallTimer = setTimeout(() => {
        if (!state.musicActive || state.musicPaused || state.musicLoading || aud.ended) return;
        if (aud.paused || aud.readyState < 3) {
          if (hlsMusicInstance) {
            try { hlsMusicInstance.startLoad(); } catch (_) {}
          }
          aud.play().catch(() => {});
        }
      }, 2200);
    };

    aud.addEventListener("loadedmetadata", () => {
      if (Number.isFinite(aud.duration) && aud.duration > 0) {
        state.musicDurSec = aud.duration;
        updateMusicProgressDom();
      }
      if (wpPendingStartPos > 1.2) {
        try { aud.currentTime = wpPendingStartPos; } catch (_) {}
        state.musicCurTime = wpPendingStartPos;
        wpPendingStartPos = 0;
        updateMusicProgressDom();
      }
      if (wpPendingPaused) {
        wpPendingPaused = false;
        state.musicPaused = true;
        try { aud.pause(); } catch (_) {}
        syncMusicElementState({ fromWpSync: true });
      }
    });

    aud.addEventListener("canplay", () => {
      clearTimeout(musicStallTimer);
      if (wpPendingStartPos > 1.2) {
        try { aud.currentTime = wpPendingStartPos; } catch (_) {}
        state.musicCurTime = wpPendingStartPos;
        wpPendingStartPos = 0;
        updateMusicProgressDom();
      }
      if (wpPendingPaused) {
        wpPendingPaused = false;
        state.musicPaused = true;
        try { aud.pause(); } catch (_) {}
        syncMusicElementState({ fromWpSync: true });
        return;
      }
      if (state.musicActive && !state.musicPaused && aud.paused) {
        aud.play().catch(() => {});
      }
    });

    aud.addEventListener("playing", () => {
      clearTimeout(musicStallTimer);
      state.musicAutoRetryCount = 0;
      if (state.musicError) {
        state.musicError = "";
        if (state.playerOpen && state.playerKind === "music") renderContent(false);
      }
    });

    aud.addEventListener("waiting", armMusicStallWatchdog);
    aud.addEventListener("stalled", armMusicStallWatchdog);

    aud.addEventListener("pause", () => {
      if (musicSuppressPauseEv || !state.musicActive || state.musicLoading || aud.ended || aud.seeking) return;
      if (!aud.src && !hlsMusicInstance) return;
      if (!state.musicPaused) {
        if (aud.readyState < 3) {
          armMusicStallWatchdog();
          return;
        }
        setTimeout(() => {
          if (musicSuppressPauseEv || !state.musicActive || state.musicLoading || aud.ended || !aud.paused || state.musicPaused) return;
          if (!aud.src && !hlsMusicInstance) return;
          if (aud.readyState < 3) {
            if (hlsMusicInstance) try { hlsMusicInstance.startLoad(); } catch (_) {}
            aud.play().catch(() => {});
          } else {
            state.musicPaused = true;
            syncMusicElementState();
          }
        }, 200);
      }
    });

    aud.addEventListener("timeupdate", () => {
      if (!state.musicActive || !state.playingMusic || state.musicLoading) return;
      if (Number.isFinite(aud.currentTime)) state.musicCurTime = aud.currentTime;
      if (Number.isFinite(aud.duration) && aud.duration > 0) state.musicDurSec = aud.duration;
      updateMusicProgressDom();
      syncActiveLyricDom();
      if (!state.musicPaused && state.musicDurSec > 20 && state.musicDurSec - state.musicCurTime <= 10) {
        const q = Array.isArray(state.musicQueue) ? state.musicQueue : [];
        const curIdx = q.findIndex((x) => x && x.id === state.playingMusic.id);
        const nextItem = curIdx >= 0 && curIdx + 1 < q.length ? q[curIdx + 1] : null;
        if (nextItem && nextItem.id && wpPrefetchedTrackId !== nextItem.id) {
          wpPrefetchedTrackId = nextItem.id;
          invokeYtmResolveAudio(nextItem.id, false).catch(() => {});
        }
      }
      const now = Date.now();
      if (now - lastMusicSeekPctSave > 10000 && state.lastMedia && state.lastMedia.kind === "music") {
        lastMusicSeekPctSave = now;
        state.lastMedia.progress = state.musicProgress;
        scheduleSaveState();
      }
    });

    aud.addEventListener("seeked", () => {
      if (!state.musicActive || !state.playingMusic) return;
      if (Number.isFinite(aud.currentTime)) state.musicCurTime = aud.currentTime;
      syncActiveLyricDom(true);
    });

    aud.addEventListener("ended", () => {
      clearTimeout(musicStallTimer);
      if (!state.musicActive) return;
      const wp = state.watchparty;
      if (wp && wp.partyHostCode && wp.partyHostCode !== wp.myCode) {
        state.musicPaused = true;
        syncMusicElementState({ fromWpSync: true });
        return;
      }
      stepMusic(1);
    });

    aud.addEventListener("error", () => {
      if (!state.musicActive || state.musicLoading || hlsMusicInstance) return;
      tryRecoverMusicStream();
    });
  }

  function attachMusicAudio(stream, startAtSec = 0) {
    ensureMusicAudioEvents();
    destroyMusicAudio(false);
    const aud = document.getElementById("sp-music-audio");
    if (!aud || !stream || !stream.stream_url) return;

    aud.volume = Math.max(0, Math.min(1, Number(state.musicVolume ?? 75) / 100));
    aud.muted = Boolean(state.musicMuted);

    const tryPlay = () => {
      if (!state.musicPaused && state.musicActive) {
        aud.play().catch(() => {});
      }
    };

    if (stream.is_hls && window.Hls && window.Hls.isSupported()) {
      const hls = new window.Hls({
        enableWorker: false,
        lowLatencyMode: false,
        startPosition: startAtSec > 1 ? startAtSec : -1,
        backBufferLength: 15,
        maxBufferLength: 20,
        maxMaxBufferLength: 40,
        maxBufferHole: 0.8,
        startLevel: -1,
      });
      hlsMusicInstance = hls;
      let netRetries = 0;
      let mediaRetries = 0;
      hls.on(window.Hls.Events.MANIFEST_PARSED, tryPlay);
      hls.on(window.Hls.Events.ERROR, (_ev, data) => {
        if (!data) return;
        if (data.fatal) dcUiTrace(`HLS_ERR fatal=1 type=${data.type} det=${data.details} code=${data.response && data.response.code}`);
        if (!data.fatal) {
          if (
            (data.details === "bufferStalledError" || data.details === "bufferSeekOverHole") &&
            state.musicActive &&
            !state.musicPaused
          ) {
            try { hls.startLoad(); } catch (_) {}
            aud.play().catch(() => {});
          }
          return;
        }
        if (data.type === window.Hls.ErrorTypes.NETWORK_ERROR && netRetries < 2) {
          netRetries += 1;
          hls.startLoad();
        } else if (data.type === window.Hls.ErrorTypes.MEDIA_ERROR && mediaRetries < 2) {
          mediaRetries += 1;
          hls.recoverMediaError();
        } else {
          tryRecoverMusicStream();
        }
      });
      hls.loadSource(stream.stream_url);
      hls.attachMedia(aud);
      aud.addEventListener("canplay", tryPlay, { once: true });
    } else {
      aud.src = stream.stream_url;
      if (startAtSec > 1) {
        aud.addEventListener(
          "loadedmetadata",
          () => {
            try { aud.currentTime = startAtSec; } catch (_) {}
            tryPlay();
          },
          { once: true }
        );
      }
      aud.addEventListener("canplay", tryPlay, { once: true });
      tryPlay();
    }
  }

  function collectAllKnownMusicTracks() {
    const out = [];
    const seen = new Set();
    const pushAll = (arr) => {
      if (!Array.isArray(arr)) return;
      for (const t of arr) {
        if (t && t.id && !seen.has(t.id)) {
          seen.add(t.id);
          out.push(t);
        }
      }
    };
    if (state.playingMusic && state.playingMusic.id) pushAll([state.playingMusic]);
    pushAll(state.musicQueue);
    if (state.ytmSearch) pushAll(state.ytmSearch.tracks);
    if (state.ytmPlaylistView && state.ytmPlaylistView.data) pushAll(state.ytmPlaylistView.data.tracks);
    if (state.ytmArtistView && state.ytmArtistView.data) pushAll(state.ytmArtistView.data.tracks);
    for (const s of (state.ytmHome && state.ytmHome.shelves) || []) pushAll(s.items);
    for (const s of (state.ytmLibrary && state.ytmLibrary.shelves) || []) pushAll(s.items);
    for (const s of (state.ytmHistory && state.ytmHistory.shelves) || []) pushAll(s.items);
    pushAll(state.musicSavedItems);
    pushAll(state.historyMusic);
    return out;
  }

  async function ensureYtmHome(force = false) {
    const h = state.ytmHome;
    if (!force && (h.loading || h.shelves.length)) return;
    const seq = ++h.reqSeq;
    h.loading = true;
    h.error = "";
    if (state.platform === "ytmusic" && state.subtab === "Inicio" && !state.playerOpen && !state.searchQuery.trim() && !state.ytmPlaylistView) {
      renderContent(false);
    }
    try {
      const res = await tauriInvoke("ytm_get_home", { force });
      if (seq !== state.ytmHome.reqSeq) return;
      const rawShelves = (res && Array.isArray(res.shelves)) ? res.shelves : [];
      h.shelves = rawShelves.map((s) => ({
        title: s.title || "YouTube Music",
        subtitle: s.subtitle || "",
        items: (Array.isArray(s.items) ? s.items : []).map(normalizeYtmItem).filter(Boolean),
      }));
      h.loading = false;
      h.error = "";
    } catch (err) {
      if (seq !== state.ytmHome.reqSeq) return;
      h.loading = false;
      h.error = String(err || "No se pudo cargar YouTube Music.");
    }
    if (state.platform === "ytmusic" && state.subtab === "Inicio" && !state.playerOpen && !state.searchQuery.trim() && !state.ytmPlaylistView) {
      renderContent(true);
    }
  }

  async function ensureYtmLibrary(force = false) {
    const lib = state.ytmLibrary;
    if (!state.ytAccount || !state.ytAccount.authenticated) {
      lib.loading = false;
      lib.shelves = [];
      return;
    }
    if (!force && (lib.loading || lib.shelves.length)) return;
    const seq = ++lib.reqSeq;
    lib.loading = true;
    if (state.platform === "ytmusic" && state.subtab === "Mi música" && !state.playerOpen) renderContent(false);
    try {
      const res = await tauriInvoke("ytm_get_library", { force });
      if (seq !== state.ytmLibrary.reqSeq) return;
      lib.shelves = ((res && res.shelves) || []).map((s) => ({
        title: s.title || "Biblioteca",
        subtitle: s.subtitle || "",
        items: (Array.isArray(s.items) ? s.items : []).map(normalizeYtmItem).filter(Boolean),
      }));
      lib.loading = false;
    } catch (_) {
      if (seq !== state.ytmLibrary.reqSeq) return;
      lib.loading = false;
    }
    if (state.platform === "ytmusic" && state.subtab === "Mi música" && !state.playerOpen) renderContent(true);
  }

  async function ensureYtmHistory(force = false) {
    const hist = state.ytmHistory;
    if (!state.ytAccount || !state.ytAccount.authenticated) {
      hist.loading = false;
      hist.shelves = [];
      return;
    }
    if (!force && (hist.loading || hist.shelves.length)) return;
    const seq = ++hist.reqSeq;
    hist.loading = true;
    if (state.platform === "ytmusic" && state.subtab === "Historial" && !state.playerOpen) renderContent(false);
    try {
      const res = await tauriInvoke("ytm_get_history", { force });
      if (seq !== state.ytmHistory.reqSeq) return;
      hist.shelves = ((res && res.shelves) || []).map((s) => ({
        title: s.title || "Historial de YouTube Music",
        subtitle: s.subtitle || "",
        items: (Array.isArray(s.items) ? s.items : []).map(normalizeYtmItem).filter(Boolean),
      }));
      hist.loading = false;
    } catch (_) {
      if (seq !== state.ytmHistory.reqSeq) return;
      hist.loading = false;
    }
    if (state.platform === "ytmusic" && state.subtab === "Historial" && !state.playerOpen) renderContent(true);
  }

  function computeActiveLyricIndex(lines, curSec) {
    if (!Array.isArray(lines) || !lines.length) return -1;
    const ms = Math.max(0, Math.round(Number(curSec || 0) * 1000)) + 160;
    let lo = 0;
    let hi = lines.length - 1;
    let ans = -1;
    while (lo <= hi) {
      const mid = (lo + hi) >> 1;
      if (Number(lines[mid].start_ms || 0) <= ms) {
        ans = mid;
        lo = mid + 1;
      } else {
        hi = mid - 1;
      }
    }
    return ans;
  }

  function syncActiveLyricDom(forceScroll = false) {
    const lyr = state.ytmLyrics;
    if (!lyr || !lyr.synced || !Array.isArray(lyr.lines) || !lyr.lines.length) return;
    if (!state.playingMusic || lyr.videoId !== state.playingMusic.id) return;
    const nextIdx = computeActiveLyricIndex(lyr.lines, state.musicCurTime);
    if (nextIdx === lyr.activeIdx && !forceScroll) return;
    lyr.activeIdx = nextIdx;
    if (!state.playerOpen || state.playerKind !== "music" || state.ytmRightTab !== "lyrics") return;
    const wrap = document.getElementById("ytm-lyrics-scroll");
    if (!wrap) return;
    const nodes = wrap.querySelectorAll(".ytm-lyric-line[data-lyric-idx]");
    let activeNode = null;
    nodes.forEach((node) => {
      const idx = Number(node.dataset.lyricIdx);
      const isAct = idx === nextIdx;
      const isPast = nextIdx > idx;
      node.classList.toggle("active", isAct);
      node.classList.toggle("past", isPast);
      if (isAct) activeNode = node;
    });
    if (activeNode) {
      activeNode.scrollIntoView({ behavior: "smooth", block: "center" });
    }
  }

  async function ensureYtmLyrics(track, force = false) {
    const t = track || state.playingMusic;
    if (!t || !t.id) return;
    const lyr = state.ytmLyrics;
    if (!force && lyr.videoId === t.id && (lyr.loading || lyr.checked)) {
      if (lyr.synced) requestAnimationFrame(() => syncActiveLyricDom(true));
      return;
    }
    const seq = ++lyr.reqSeq;
    lyr.videoId = t.id;
    lyr.loading = true;
    lyr.error = "";
    lyr.synced = false;
    lyr.lines = [];
    lyr.plain = "";
    lyr.source = "";
    lyr.activeIdx = -1;
    lyr.checked = false;
    if (state.playerOpen && state.playerKind === "music" && state.ytmRightTab === "lyrics") {
      renderContent(false);
    }
    try {
      const res = await tauriInvoke("ytm_get_lyrics", {
        videoId: t.id,
        title: t.title || null,
        artist: t.author || null,
        durationSec: Math.max(0, Math.round(Number(t.durationSec || state.musicDurSec || 0))) || null,
      });
      if (seq !== state.ytmLyrics.reqSeq) return;
      lyr.loading = false;
      lyr.checked = true;
      lyr.synced = Boolean(res && res.synced);
      lyr.lines = Array.isArray(res && res.lines) ? res.lines : [];
      lyr.plain = String((res && res.plain) || "");
      lyr.source = String((res && res.source) || "");
      lyr.activeIdx = lyr.synced ? computeActiveLyricIndex(lyr.lines, state.musicCurTime) : -1;
    } catch (err) {
      if (seq !== state.ytmLyrics.reqSeq) return;
      lyr.loading = false;
      lyr.checked = true;
      lyr.error = String(err || "No se pudo obtener la letra.");
    }
    if (state.playerOpen && state.playerKind === "music" && state.ytmRightTab === "lyrics") {
      renderContent(false);
      if (lyr.synced && lyr.activeIdx >= 0) {
        requestAnimationFrame(() => syncActiveLyricDom(true));
      }
    }
  }

  async function openYtmArtist(browseId, artistName, videoId) {
    const bid = String(browseId || "").trim();
    const aName = String(artistName || "").trim();
    const vid = String(videoId || "").trim();
    if (!bid && !aName && !vid) return;
    if (state.fullscreen || fsTransitioning) await setFullscreen(false);
    const cameFromPlayer = Boolean(state.playerOpen && state.playerKind === "music");
    const prevSeq = (state.ytmArtistView && state.ytmArtistView.reqSeq) || 0;
    const seq = prevSeq + 1;

    state.platform = "ytmusic";
    state.autoMinimizedMusic = null;
    state.playerOpen = false;
    state.ytmPlaylistView = null;
    state.ytmArtistView = {
      loading: true,
      error: "",
      browseId: bid,
      hintName: aName,
      videoId: vid,
      fromPlayer: cameFromPlayer,
      reqSeq: seq,
      data: null,
    };
    renderAll(true);

    try {
      const res = await tauriInvoke("ytm_get_artist", {
        browseId: bid || null,
        artistName: aName || null,
        videoId: vid || null,
      });
      if (!state.ytmArtistView || state.ytmArtistView.reqSeq !== seq) return;
      const tracks = ((res && res.tracks) || []).map(normalizeYtmItem).filter((x) => x && x.id);
      const albums = ((res && res.albums) || []).map(normalizeYtmItem).filter(Boolean);
      const singles = ((res && res.singles) || []).map(normalizeYtmItem).filter(Boolean);
      const resolvedId = String((res && res.id) || bid || "");
      if (resolvedId.startsWith("UC") && state.playingMusic && (!state.playingMusic.artistId) && (state.playingMusic.id === vid || state.playingMusic.author === aName)) {
        state.playingMusic.artistId = resolvedId;
      }
      state.ytmArtistView = {
        ...state.ytmArtistView,
        loading: false,
        error: "",
        browseId: resolvedId || bid,
        data: {
          id: resolvedId,
          name: (res && res.name) || aName || "Artista",
          subtitle: (res && res.subtitle) || "",
          description: (res && res.description) || "",
          avatar: (res && res.avatar) || "",
          banner: (res && res.banner) || "",
          tracks,
          albums,
          singles,
        },
      };
    } catch (err) {
      if (!state.ytmArtistView || state.ytmArtistView.reqSeq !== seq) return;
      state.ytmArtistView = {
        ...state.ytmArtistView,
        loading: false,
        error: String(err || "No se pudo cargar el perfil del artista."),
      };
    }
    if (state.platform === "ytmusic" && !state.playerOpen) renderContent(true);
  }

  async function searchYtm(query) {
    const clean = String(query || "").trim();
    const sr = state.ytmSearch;
    if (state.platform === "ytmusic" && state.playerOpen && state.playerKind === "music") {
      state.autoMinimizedMusic = null;
      state.playerOpen = false;
    }
    state.ytmArtistView = null;
    if (!clean) {
      sr.query = "";
      sr.loading = false;
      sr.error = "";
      sr.tracks = [];
      sr.collections = [];
      sr.artists = [];
      if (state.platform === "ytmusic" && !state.playerOpen) renderContent(false);
      return;
    }
    const seq = ++sr.reqSeq;
    sr.query = clean;
    sr.loading = true;
    sr.error = "";
    state.ytmPlaylistView = null;
    if (state.platform === "ytmusic" && !state.playerOpen) renderContent(false);
    try {
      const res = await tauriInvoke("ytm_search", { query: clean, filter: "all" });
      if (seq !== state.ytmSearch.reqSeq) return;
      sr.tracks = ((res && res.tracks) || []).map(normalizeYtmItem).filter(Boolean);
      sr.collections = ((res && res.collections) || []).map(normalizeYtmItem).filter(Boolean);
      sr.artists = ((res && res.artists) || []).map(normalizeYtmItem).filter(Boolean);
      sr.loading = false;
    } catch (err) {
      if (seq !== state.ytmSearch.reqSeq) return;
      sr.loading = false;
      sr.error = String(err || "No se pudo buscar en YT Music.");
    }
    if (state.platform === "ytmusic" && !state.playerOpen) renderContent(true);
  }

  async function openYtmPlaylist(browseId, playlistId) {
    state.autoMinimizedMusic = null;
    if (state.playerOpen && state.playerKind === "music") {
      state.playerOpen = false;
    }
    state.ytmPlaylistView = { loading: true, error: "", data: null };
    renderContent(false);
    try {
      const res = await tauriInvoke("ytm_get_playlist", {
        browseId: browseId || null,
        playlistId: playlistId || null,
      });
      if (!state.ytmPlaylistView) return;
      const tracks = ((res && res.tracks) || []).map(normalizeYtmItem).filter((t) => t && t.id);
      state.ytmPlaylistView = {
        loading: false,
        error: "",
        data: {
          id: (res && res.id) || browseId || playlistId || "",
          title: (res && res.title) || "Colección",
          subtitle: (res && res.subtitle) || "",
          artwork: (res && res.artwork) || "",
          tracks,
        },
      };
    } catch (err) {
      if (!state.ytmPlaylistView) return;
      state.ytmPlaylistView = {
        loading: false,
        error: String(err || "No se pudo abrir esta playlist."),
        data: null,
      };
    }
    if (state.platform === "ytmusic" && !state.playerOpen) renderContent(true);
  }

  async function resolveAndPlayMusic(track, opts = {}) {
    if (!track || !track.id) return;
    const seq = ++musicAudioReqSeq;
    const viewingMusicPlayer = Boolean(state.playerOpen && state.playerKind === "music");
    const shouldOpenPlayer = !(opts && opts.preserveView) || viewingMusicPlayer;
    const enteringPlayer = shouldOpenPlayer && !viewingMusicPlayer;
    const fromQueue = Boolean(opts && opts.fromQueue);
    const existingIdx = state.musicQueue.findIndex((x) => x.id === track.id);
    const keepCurrentQueue = (fromQueue && existingIdx >= 0) || (existingIdx >= 0 && state.musicQueue.length > 1);
    const isAtQueueEnd = !keepCurrentQueue || existingIdx >= state.musicQueue.length - 1;

    const isRetrySameErr = Boolean(state.musicError && state.playingMusic && state.playingMusic.id === track.id);
    const shouldForceRefresh = Boolean((opts && opts.forceRefresh) || isRetrySameErr);

    state.playingMusic = track;
    state.musicActive = true;
    state.musicPaused = Boolean(opts && opts.targetPaused);
    state.musicLoading = true;
    state.musicError = "";
    state.musicAutoRetryCount = 0;
    state.ytmAudioMeta = null;
    state.musicCurTime = Number((opts && opts.targetPos) || 0);
    state.musicDurSec = Number(track.durationSec || 0);
    state.musicProgress = 0;
    wpPrefetchedTrackId = "";
    destroyMusicAudio(false);
    if (shouldOpenPlayer) {
      state.autoMinimizedMusic = null;
      state.activeDeck = "music";
      state.playerKind = "music";
      state.playerOpen = true;
    }
    state.resumeMedia = null;
    state.historyMusic = [track, ...state.historyMusic.filter((x) => x.id !== track.id)].slice(0, 36);
    if (!keepCurrentQueue) {
      state.musicQueue = [track];
    }
    state.musicCoverAnimateOnce = true;
    trackLastMedia("music", track, 0);
    if (state.ytmRightTab === "lyrics") {
      ensureYtmLyrics(track, false);
    }
    if (shouldOpenPlayer) {
      renderAll(enteringPlayer);
      if (keepCurrentQueue) {
        requestAnimationFrame(() => {
          const activeRow = document.querySelector(".music-queue-scroll .queue-row.playing");
          if (activeRow) activeRow.scrollIntoView({ block: "nearest" });
        });
      }
    } else {
      renderBottomBar();
      if (state.platform === "ytmusic" && !state.playerOpen) {
        renderContent(false);
      }
    }

    if (isAtQueueEnd) {
      state.ytmRadioLoading = true;
      tauriInvoke("ytm_get_radio", {
        videoId: track.id,
        playlistId: track.playlistId || null,
      })
        .then((radioRaw) => {
          state.ytmRadioLoading = false;
          if (seq !== musicAudioReqSeq) return;
          const radioList = (Array.isArray(radioRaw) ? radioRaw : []).map(normalizeYtmItem).filter((x) => x && x.id);
          if (radioList.length) {
            if (keepCurrentQueue && state.musicQueue.length > 0) {
              const seenIds = new Set(state.musicQueue.map((x) => x.id));
              const appended = radioList.filter((x) => !seenIds.has(x.id));
              if (appended.length) {
                state.musicQueue = [...state.musicQueue, ...appended];
              }
            } else {
              state.musicQueue = [track, ...radioList.filter((x) => x.id !== track.id)];
              state.musicQueueAnimateOnce = true;
            }
          }
          if (state.playerOpen && state.playerKind === "music") renderContent(false);
        })
        .catch(() => {
          state.ytmRadioLoading = false;
          if (state.playerOpen && state.playerKind === "music") renderContent(false);
        });
    } else {
      state.ytmRadioLoading = false;
    }

    const ytmReqT0 = Date.now();
    logInfo("YTM", `resolve_start id=${track.id} force=${Boolean(shouldForceRefresh)}`);
    try {
      const resolvePromise = invokeYtmResolveAudio(track.id, shouldForceRefresh);
      const stream = await resolvePromise;
      logInfo("YTM", `resolve_ok id=${track.id} ms=${Date.now() - ytmReqT0} ok=${Boolean(stream)}`);
      if (seq !== musicAudioReqSeq) return;
      state.ytmAudioMeta = stream;
      let filledThumb = false;
      if (stream.title && state.playingMusic && state.playingMusic.id === track.id) {
        if (!state.playingMusic.thumbUrl && stream.artwork) {
          state.playingMusic.thumbUrl = stream.artwork;
          filledThumb = true;
        }
        if (!state.playingMusic.dur && stream.duration_sec > 0) {
          state.playingMusic.dur = fmtMusicTime(stream.duration_sec);
          state.playingMusic.durationSec = stream.duration_sec;
        }
      }
      if (stream.duration_sec > 0) state.musicDurSec = stream.duration_sec;
      const startPos = Number((opts && opts.targetPos) || 0);
      attachMusicAudio(stream, startPos);
      state.musicLoading = false;
      if (opts && opts.targetPaused) {
        state.musicPaused = true;
        syncMusicElementState({ fromWpSync: true });
      } else {
        syncMusicElementState({ fromWpSync: true });
      }
      renderBottomBar();
      if (!(opts && opts.fromWpSync)) {
        pushWpPartyAction("track");
      } else {
        pushWpPresence(false);
      }
      if (state.playerOpen && state.playerKind === "music") {
        if (filledThumb) {
          renderContent(false);
        } else {
          const pill = document.getElementById("music-status-pill");
          if (pill) pill.textContent = `${stream.bitrate || 128} kbps · Radio infinita`;
        }
      }
    } catch (err) {
      logError("YTM", `resolve_err id=${track.id} ms=${Date.now() - ytmReqT0} err=${String(err || "")}`);
      dcUiTrace(`YTM_RESOLVE_ERR id=${track.id} ms=${Date.now() - ytmReqT0} err=${String(err || "")}`);
      if (seq !== musicAudioReqSeq) return;
      state.musicLoading = false;
      state.musicError = String(err || "No se pudo cargar el audio.");
      renderBottomBar();
      if (state.playerOpen && state.playerKind === "music") renderContent(false);
    }
  }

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
    } catch (_) {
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
      sr.loading = false;
      sr.error = String(err || "No se pudo buscar en YouTube");
      if (state.platform === "youtube" && !state.playerOpen) renderContent(false);
    }
  }

  function normalizeLiveItem(raw) {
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

  function pipWidthLimits() {
    const maxW = Math.max(360, Math.min(1080, Math.round(window.innerWidth * 0.84)));
    return { min: 240, max: maxW };
  }

  function clampPipWidth(val) {
    const { min, max } = pipWidthLimits();
    return Math.max(min, Math.min(max, Math.round(Number(val) || 296)));
  }

  function pipCornerCoords(corner) {
    const pip = document.getElementById("sp-mini-pip");
    const w = clampPipWidth(state.pipWidth || (pip && pip.offsetWidth) || 296);
    const h = Math.round((w * 9) / 16);
    const rail = document.getElementById("rail");
    const topBar = document.getElementById("top-bar");
    const bottomBar = document.getElementById("bar-slim");
    const leftPad = (rail ? rail.offsetWidth : 60) + 14;
    const rightMax = window.innerWidth - w - 14;
    const topPad = (topBar && !topBar.classList.contains("hidden") ? topBar.offsetHeight : 0) + 14;
    const bottomMax = window.innerHeight - h - (bottomBar && !bottomBar.classList.contains("hidden") ? bottomBar.offsetHeight : 0) - 14;
    const map = {
      tl: { left: leftPad, top: topPad },
      tr: { left: Math.max(leftPad, rightMax), top: topPad },
      bl: { left: leftPad, top: Math.max(topPad, bottomMax) },
      br: { left: Math.max(leftPad, rightMax), top: Math.max(topPad, bottomMax) },
    };
    return map[corner] || map.br;
  }

  function applyPipSizeClasses(pip, w) {
    if (!pip) return;
    pip.classList.toggle("compact", w < 290);
    pip.classList.toggle("large", w >= 460);
    pip.classList.toggle("xlarge", w >= 720);
  }

  function positionMiniPipCorner(animate = false) {
    const pip = document.getElementById("sp-mini-pip");
    if (!pip) return;
    if (!animate) pip.classList.add("no-anim");
    const w = clampPipWidth(state.pipWidth || 296);
    const h = Math.round((w * 9) / 16);
    pip.style.width = `${w}px`;
    pip.style.height = `${h}px`;
    applyPipSizeClasses(pip, w);
    const pt = pipCornerCoords(state.pipCorner || "br");
    pip.style.left = `${pt.left}px`;
    pip.style.top = `${pt.top}px`;
    pip.dataset.corner = state.pipCorner || "br";
    if (!animate) {
      void pip.offsetWidth;
      pip.classList.remove("no-anim");
    }
  }

  function updatePipPeekVisibility() {
    const peek = document.getElementById("sp-pip-peek");
    const bar = document.getElementById("bar-slim");
    if (!peek) return;
    const barVisible = bar && !bar.classList.contains("hidden");
    const inVideoPlayer = state.playerOpen && state.playerKind !== "music";
    const show = Boolean(state.lastClosedVideo && !state.playingVideo && !inVideoPlayer && !state.fullscreen && !barVisible);
    peek.classList.toggle("hidden", !show);
    const lbl = document.getElementById("pip-peek-label");
    if (lbl && state.lastClosedVideo) {
      lbl.textContent = state.lastClosedVideo.author || state.lastClosedVideo.login || state.lastClosedVideo.title || "Reabrir";
    }
  }

  function updateMiniPipVisibility() {
    const pip = document.getElementById("sp-mini-pip");
    const pipStage = document.getElementById("sp-mini-pip-stage");
    const vid = pipStage && pipStage.querySelector("#sp-live-video");
    if (!pip) return;
    const inVideoPlayer = state.playerOpen && state.playerKind !== "music";
    const show = Boolean(!inVideoPlayer && !state.fullscreen && vid && state.playingVideo);
    pip.classList.toggle("hidden", !show);
    if (!show) {
      pip.classList.remove("pip-controls-visible");
      const volWrap = document.getElementById("pip-vol-wrap");
      if (volWrap) volWrap.classList.remove("open");
    }
    if (state.playingVideo) {
      pip.classList.remove("twitch", "kick", "video", "youtube");
      pip.classList.add(state.playingVideo.kind || "video");
      const titleEl = document.getElementById("mini-pip-title");
      if (titleEl) {
        titleEl.textContent = state.playingVideo.author || state.playingVideo.login || "Directo";
      }
      const dotEl = document.getElementById("mini-pip-dot");
      if (dotEl) {
        dotEl.className = `mini-pip-dot ${state.playingVideo.kind || ""}`;
      }
      const liveDot = document.getElementById("pip-live-dot");
      if (liveDot) {
        liveDot.className = `mini-pip-dot live-pulse ${state.playingVideo.kind || ""}`;
      }
    }
    if (show) {
      positionMiniPipCorner(false);
      syncVideoElementState();
      updateYtTimeDom();
    }
    updatePipPeekVisibility();
  }

  function destroyLiveVideo(stopBackend = true) {
    if (hlsInstance) {
      try { hlsInstance.detachMedia(); } catch (_) {}
      try { hlsInstance.destroy(); } catch (_) {}
      hlsInstance = null;
    }
    if (hlsAudioInstance) {
      try { hlsAudioInstance.detachMedia(); } catch (_) {}
      try { hlsAudioInstance.destroy(); } catch (_) {}
      hlsAudioInstance = null;
    }
    document.querySelectorAll("#sp-live-video").forEach((vid) => {
      try {
        vid.pause();
        vid.removeAttribute("src");
        vid.load();
        vid.remove();
      } catch (_) {}
    });
    const aud = document.getElementById("sp-yt-audio");
    if (aud) {
      try {
        aud.pause();
        aud.removeAttribute("src");
        aud.load();
      } catch (_) {}
    }
    state.ytMedia = null;
    state.ytWatchMeta = null;
    state.ytCurTime = 0;
    state.ytDurSec = 0;
    const pip = document.getElementById("sp-mini-pip");
    if (pip) pip.classList.add("hidden");
    const pipStage = document.getElementById("sp-mini-pip-stage");
    if (pipStage) pipStage.innerHTML = "";
    if (stopBackend) {
      state.activeChatKey = "";
      tauriInvoke("hls_proxy_stop").catch(() => {});
      tauriInvoke("close_live_chat").catch(() => {});
    }
  }

  function formatPlayerSec(sec) {
    const s = Math.max(0, Math.floor(Number(sec || 0)));
    const h = Math.floor(s / 3600);
    const m = Math.floor((s % 3600) / 60);
    const rem = s % 60;
    const pad = (x) => String(x).padStart(2, "0");
    return h > 0 ? `${h}:${pad(m)}:${pad(rem)}` : `${m}:${pad(rem)}`;
  }

  function isCurrentVideoLive() {
    if (!state.playingVideo) return false;
    return Boolean(
      state.playingVideo.live ||
      state.playerKind === "twitch" ||
      state.playerKind === "kick" ||
      (state.ytMedia && state.ytMedia.is_live)
    );
  }

  function getLiveSeekWindow(vid) {
    let start = 0;
    let end = 0;
    if (vid && vid.seekable && vid.seekable.length > 0) {
      start = Number(vid.seekable.start(0) || 0);
      end = Number(vid.seekable.end(vid.seekable.length - 1) || 0);
    } else if (vid && vid.buffered && vid.buffered.length > 0) {
      start = Number(vid.buffered.start(0) || 0);
      end = Number(vid.buffered.end(vid.buffered.length - 1) || 0);
    }
    const syncEdge = (hlsInstance && Number.isFinite(hlsInstance.liveSyncPosition) && hlsInstance.liveSyncPosition > 0)
      ? Math.min(end || hlsInstance.liveSyncPosition, hlsInstance.liveSyncPosition)
      : end;
    const span = Math.max(0, end - start);
    const cur = (vid && Number.isFinite(vid.currentTime)) ? vid.currentTime : syncEdge;
    const behindSec = Math.max(0, end - cur);
    const atEdge = !state.paused && (behindSec <= 10 || span < 4);
    const pct = span > 2
      ? (atEdge ? 1000 : Math.max(0, Math.min(1000, Math.round(((cur - start) / span) * 1000))))
      : 1000;
    return { start, end, syncEdge, span, cur, behindSec, atEdge, pct };
  }

  function updateYtTimeDom() {
    if (isCurrentVideoLive()) {
      const vid = document.getElementById("sp-live-video");
      const win = getLiveSeekWindow(vid);
      state.ytCurTime = win.cur;
      state.liveBehindSec = win.behindSec;
      state.liveAtEdge = win.atEdge;
      state.liveSeekPct = win.pct;

      const nowUnix = Date.now() / 1000;
      const elapsedSec = state.liveStartedAtUnix > 0
        ? Math.max(0, Math.floor(nowUnix - state.liveStartedAtUnix - (win.atEdge ? 0 : win.behindSec)))
        : Math.max(0, Math.floor(win.cur));
      const curStr = formatPlayerSec(elapsedSec);
      const behindStr = formatPlayerSec(win.behindSec);
      const rightStr = win.atEdge ? "EN VIVO" : `-${behindStr}`;

      const curEl = document.getElementById("yt-cur-time");
      if (curEl) curEl.textContent = curStr;
      const durEl = document.getElementById("yt-dur-time");
      if (durEl) {
        durEl.textContent = rightStr;
        durEl.classList.toggle("at-edge", win.atEdge);
        durEl.classList.toggle("is-behind", !win.atEdge);
      }
      const fsEl = document.getElementById("yt-fs-time");
      if (fsEl) {
        fsEl.textContent = win.atEdge ? `● EN VIVO · ${curStr}` : `● -${behindStr} · ${curStr}`;
      }
      const edgePill = document.getElementById("live-edge-pill-btn");
      if (edgePill) edgePill.classList.toggle("is-behind", !win.atEdge);
      const edgeTxt = document.getElementById("live-edge-pill-txt");
      if (edgeTxt) {
        edgeTxt.textContent = win.atEdge ? "EN VIVO · ⟲" : `Ir a EN VIVO (-${behindStr})`;
      }
      const pipLive = document.getElementById("pip-live-badge");
      if (pipLive) {
        const dotKind = (state.playingVideo && state.playingVideo.kind) || "";
        pipLive.innerHTML = `<span class="mini-pip-dot live-pulse ${dotKind}" id="pip-live-dot"></span> ${win.atEdge ? `EN VIVO · ${curStr}` : `-${behindStr} · ⟲`}`;
      }
      document.querySelectorAll('[data-seek="video"]').forEach((sl) => {
        if (!sl.matches(":active") && document.activeElement !== sl) sl.value = win.pct;
        sl.style.setProperty("--range-pct", `${(win.pct / 10).toFixed(1)}%`);
      });
      return;
    }

    const curStr = formatPlayerSec(state.ytCurTime);
    const durStr = formatPlayerSec(state.ytDurSec);
    const pct = state.ytDurSec > 0 ? Math.min(1000, Math.round((state.ytCurTime / state.ytDurSec) * 1000)) : 0;
    const curEl = document.getElementById("yt-cur-time");
    if (curEl) curEl.textContent = curStr;
    const durEl = document.getElementById("yt-dur-time");
    if (durEl && state.ytDurSec > 0) durEl.textContent = durStr;
    const fsEl = document.getElementById("yt-fs-time");
    if (fsEl && state.playingVideo && !state.playingVideo.live) {
      fsEl.textContent = `${curStr} / ${durStr}`;
    }
    const pipTimeEl = document.getElementById("pip-cur-time");
    if (pipTimeEl) pipTimeEl.textContent = curStr;
    const pipEdgeFill = document.getElementById("pip-edge-prog-fill");
    if (pipEdgeFill) pipEdgeFill.style.width = `${(pct / 10).toFixed(1)}%`;
    document.querySelectorAll('[data-seek="video"]').forEach((sl) => {
      if (document.activeElement !== sl) sl.value = pct;
      sl.style.setProperty("--range-pct", `${(pct / 10).toFixed(1)}%`);
    });
  }

  function showVideoHud(text) {
    const hud = document.getElementById("video-vol-hud");
    if (!hud) return;
    hud.textContent = text;
    hud.classList.add("show");
    clearTimeout(volHudTimer);
    volHudTimer = setTimeout(() => {
      const h = document.getElementById("video-vol-hud");
      if (h) h.classList.remove("show");
    }, 950);
  }

  function seekVideoBy(deltaSec) {
    if (!state.playingVideo || state.playerKind === "music") return;
    const vid = document.getElementById("sp-live-video");
    const aud = document.getElementById("sp-yt-audio");
    if (!vid) return;
    if (isCurrentVideoLive()) {
      const win = getLiveSeekWindow(vid);
      if (win.span < 2) return;
      const maxEdge = Math.max(win.start, win.end - 1.5);
      const nextT = Math.max(win.start, Math.min(maxEdge, win.cur + deltaSec));
      try { vid.currentTime = nextT; } catch (_) {}
      if (aud && (aud.src || hlsAudioInstance)) try { aud.currentTime = nextT; } catch (_) {}
      updateYtTimeDom();
      const sign = deltaSec > 0 ? `⏩ +${deltaSec}s` : `⏪ ${deltaSec}s`;
      const behindAfter = Math.max(0, win.end - nextT);
      showVideoHud(`${sign} · ${behindAfter <= 8 ? "EN VIVO" : `-${formatPlayerSec(behindAfter)}`}`);
      return;
    }
    const dur = Number.isFinite(vid.duration) && vid.duration > 0 ? vid.duration : Number(state.ytDurSec || 0);
    const cur = Number.isFinite(vid.currentTime) ? vid.currentTime : Number(state.ytCurTime || 0);
    const nextT = dur > 0 ? Math.max(0, Math.min(dur - 0.5, cur + deltaSec)) : Math.max(0, cur + deltaSec);
    state.ytCurTime = nextT;
    try { vid.currentTime = nextT; } catch (_) {}
    if (aud && aud.src) try { aud.currentTime = nextT; } catch (_) {}
    updateYtTimeDom();
    saveYtPlaybackProgress(true);
    const sign = deltaSec > 0 ? `⏩ +${deltaSec}s` : `⏪ ${deltaSec}s`;
    showVideoHud(`${sign} · ${formatPlayerSec(nextT)}`);
  }

  function syncVideoElementState() {
    const vid = document.getElementById("sp-live-video");
    const aud = document.getElementById("sp-yt-audio");
    const targetVol = Math.max(0, Math.min(1, state.volume / 100));
    const targetMute = Boolean(state.muted || state.volume === 0);
    if (vid) {
      vid.volume = targetVol;
      vid.muted = targetMute;
      if (state.ytMedia && !state.ytMedia.is_live) {
        vid.playbackRate = Number(state.ytSpeed || 1);
      }
      if (state.paused && !vid.paused) {
        vid.pause();
      } else if (!state.paused && vid.paused && (vid.src || hlsInstance)) {
        vid.play().catch(() => {});
      }
    }
    if (aud && (aud.src || hlsAudioInstance)) {
      aud.volume = targetVol;
      aud.muted = targetMute;
      aud.playbackRate = Number(state.ytSpeed || 1);
      if (state.paused && !aud.paused) {
        aud.pause();
      } else if (!state.paused && aud.paused && vid && !vid.paused) {
        if (!hlsAudioInstance && Math.abs((aud.currentTime || 0) - (vid.currentTime || 0)) > 0.25) {
          aud.currentTime = vid.currentTime || 0;
        }
        aud.play().catch(() => {});
      }
    }
    const mutedOrZero = targetMute;
    const shownVol = state.muted ? 0 : state.volume;
    const pBtn = document.getElementById("video-play-btn");
    if (pBtn && SP.playPauseSvg) pBtn.innerHTML = SP.playPauseSvg(state.paused);
    const mBtn = document.getElementById("video-mute-btn");
    if (mBtn) mBtn.textContent = mutedOrZero ? "🔇" : "🔊";
    const vPct = document.getElementById("video-vol-pct");
    if (vPct) vPct.textContent = `${shownVol}%`;

    const pipPlay = document.getElementById("pip-play-btn");
    if (pipPlay) pipPlay.textContent = state.paused ? "▶" : "⏸";
    const pipMute = document.getElementById("pip-mute-btn");
    if (pipMute) pipMute.textContent = mutedOrZero ? "🔇" : "🔊";
    const pipVolToggle = document.getElementById("pip-vol-toggle");
    if (pipVolToggle) pipVolToggle.textContent = mutedOrZero ? "🔇" : "🔊";
    const pipVolPct = document.getElementById("pip-vol-pct");
    if (pipVolPct) pipVolPct.textContent = `${shownVol}%`;
    const pipLive = document.getElementById("pip-live-badge");
    const pipSeekWrap = document.getElementById("pip-seek-wrap");
    const pipEdgeProg = document.getElementById("pip-edge-prog");
    if (state.playingVideo) {
      const isLive = Boolean(state.playingVideo.live || state.playingVideo.kind === "twitch" || state.playingVideo.kind === "kick");
      if (pipLive) pipLive.style.display = isLive ? "inline-flex" : "none";
      if (pipSeekWrap) pipSeekWrap.style.display = isLive ? "none" : "flex";
      if (pipEdgeProg) pipEdgeProg.style.display = isLive ? "none" : "block";
    }
    document.querySelectorAll('[data-vol="video"]').forEach((el) => {
      el.value = shownVol;
      el.style.setProperty("--range-pct", `${Math.max(0, Math.min(100, shownVol))}%`);
    });
  }

  function bindVideoAudioSync(vid, aud) {
    if (!vid || vid.dataset.spVodBound) return;
    vid.dataset.spVodBound = "1";
    let lastProgSavedTs = 0;
    let lastTimeUiTs = 0;
    vid.addEventListener("timeupdate", () => {
      const nowTs = performance.now();
      if (isCurrentVideoLive()) {
        if (nowTs - lastTimeUiTs >= 450) {
          lastTimeUiTs = nowTs;
          updateYtTimeDom();
        }
      } else if (state.ytMedia && !state.ytMedia.is_live) {
        if (nowTs - lastTimeUiTs >= 450) {
          lastTimeUiTs = nowTs;
          state.ytCurTime = Number(vid.currentTime || 0);
          if (Number.isFinite(vid.duration) && vid.duration > 0) {
            state.ytDurSec = vid.duration;
            saveYtPlaybackProgress(false);
            if (nowTs - lastProgSavedTs > 4000) {
              lastProgSavedTs = nowTs;
              scheduleSaveState();
            }
          }
          updateYtTimeDom();
        }
      }
      if (aud && (aud.src || hlsAudioInstance) && !aud.seeking && !aud.paused && !vid.paused) {
        const drift = Math.abs(aud.currentTime - vid.currentTime);
        if (drift > 0.35) aud.currentTime = vid.currentTime;
      }
    });
    vid.addEventListener("pause", () => {
      if (aud && (aud.src || hlsAudioInstance) && !aud.paused) aud.pause();
      saveYtPlaybackProgress(true);
    });
    vid.addEventListener("seeked", () => {
      if (aud && (aud.src || hlsAudioInstance)) {
        aud.currentTime = vid.currentTime || 0;
        if (!state.paused && !vid.paused) aud.play().catch(() => {});
      }
      saveYtPlaybackProgress(true);
    });
    vid.addEventListener("waiting", () => {
      if (aud && (aud.src || hlsAudioInstance) && !aud.paused) aud.pause();
    });
    vid.addEventListener("playing", () => {
      if (state.ytEnded) {
        state.ytEnded = false;
        const ov = document.querySelector(".yt-end-overlay");
        if (ov) ov.remove();
      }
      if (aud && (aud.src || hlsAudioInstance) && !state.paused) {
        if (Math.abs(aud.currentTime - vid.currentTime) > 0.3) aud.currentTime = vid.currentTime;
        aud.play().catch(() => {});
      }
    });
    vid.addEventListener("ended", () => {
      state.paused = true;
      if (aud && (aud.src || hlsAudioInstance)) aud.pause();
      saveYtPlaybackProgress(true);
      if (state.playingVideo && !state.playingVideo.live && state.playerOpen && state.playerKind !== "twitch" && state.playerKind !== "kick") {
        state.ytEnded = true;
        renderContent(false);
        return;
      }
      syncVideoElementState();
    });
    vid.addEventListener("error", () => {
      if (hlsInstance || !state.playingVideo || state.playingVideo.live || !vid.getAttribute("src")) return;
      state.playerLoading = false;
      state.playerError = "El video tardó o falló al cargar este formato. Reintenta o elige 720p/480p.";
      renderContent(false);
    });
  }

  function attachYtVodToVideo(videoUrl, audioUrl, startAt = 0) {
    const vid = document.getElementById("sp-live-video");
    const aud = document.getElementById("sp-yt-audio");
    if (!vid || !videoUrl) return;
    if (hlsInstance) {
      try { hlsInstance.destroy(); } catch (_) {}
      hlsInstance = null;
    }
    if (hlsAudioInstance) {
      try { hlsAudioInstance.destroy(); } catch (_) {}
      hlsAudioInstance = null;
    }

    bindVideoAudioSync(vid, aud);

    vid.preload = "auto";
    vid.src = videoUrl;
    vid.playbackRate = Number(state.ytSpeed || 1);
    if (audioUrl && aud) {
      aud.preload = "auto";
      aud.src = audioUrl;
      aud.playbackRate = Number(state.ytSpeed || 1);
      aud.load();
    } else if (aud) {
      aud.pause();
      aud.removeAttribute("src");
      aud.load();
    }

    let appliedStart = false;
    const applyStartSeek = () => {
      if (Number.isFinite(vid.duration) && vid.duration > 0) {
        state.ytDurSec = vid.duration;
      }
      if (!appliedStart && startAt > 1.5) {
        appliedStart = true;
        state.ytCurTime = startAt;
        try { vid.currentTime = startAt; } catch (_) {}
        if (aud && aud.src) {
          try { aud.currentTime = startAt; } catch (_) {}
        }
      }
      updateYtTimeDom();
      syncVideoElementState();
      if (!state.paused) {
        vid.play().catch(() => {});
      }
    };
    vid.addEventListener("loadedmetadata", applyStartSeek, { once: true });
    vid.addEventListener("canplay", applyStartSeek, { once: true });
    vid.load();
    syncVideoElementState();
  }

  function attachHlsToVideo(proxyUrl, audioHlsUrl = null, startAt = 0) {
    const vid = document.getElementById("sp-live-video");
    const aud = document.getElementById("sp-yt-audio");
    if (!vid || !proxyUrl) return;
    if (hlsInstance) {
      try { hlsInstance.destroy(); } catch (_) {}
      hlsInstance = null;
    }
    if (hlsAudioInstance) {
      try { hlsAudioInstance.destroy(); } catch (_) {}
      hlsAudioInstance = null;
    }
    bindVideoAudioSync(vid, aud);
    vid.volume = Math.max(0, Math.min(1, state.volume / 100));
    vid.muted = Boolean(state.muted || state.volume === 0);
    vid.playbackRate = Number(state.ytSpeed || 1);

    const tryPlay = () => {
      if (!state.paused) {
        vid.play().catch(() => {});
        if (aud && hlsAudioInstance) {
          aud.playbackRate = Number(state.ytSpeed || 1);
          aud.play().catch(() => {});
        }
      }
    };

    if (window.Hls && window.Hls.isSupported()) {
      const startPos = startAt > 1.5 ? startAt : -1;
      const isLiveMode = isCurrentVideoLive();
      const hlsCfg = {
        enableWorker: true,
        lowLatencyMode: false,
        startPosition: startPos,
        maxBufferLength: isLiveMode ? 10 : 12,
        maxMaxBufferLength: isLiveMode ? 18 : 20,
        backBufferLength: isLiveMode ? 45 : 8,
        liveSyncDurationCount: isLiveMode ? 2 : 3,
        ...(isLiveMode ? {
          liveMaxLatencyDurationCount: 5,
          maxLiveSyncPlaybackRate: 1.05,
        } : {}),
      };
      const hls = new window.Hls(hlsCfg);
      hlsInstance = hls;
      let netRetries = 0;
      let mediaRetries = 0;

      hls.on(window.Hls.Events.MANIFEST_PARSED, tryPlay);
      hls.on(window.Hls.Events.ERROR, (_ev, data) => {
        if (!data || !data.fatal) return;
        if (data.type === window.Hls.ErrorTypes.NETWORK_ERROR && netRetries < 3) {
          netRetries += 1;
          hls.startLoad();
        } else if (data.type === window.Hls.ErrorTypes.MEDIA_ERROR && mediaRetries < 2) {
          mediaRetries += 1;
          hls.recoverMediaError();
        } else {
          try { hls.detachMedia(); } catch (_) {}
          try { hls.destroy(); } catch (_) {}
          if (hlsInstance === hls) hlsInstance = null;
          if (
            data.type === window.Hls.ErrorTypes.NETWORK_ERROR &&
            !state.ytFatalRetried &&
            state.playingVideo &&
            state.playerKind !== "twitch" &&
            state.playerKind !== "kick"
          ) {
            state.ytFatalRetried = true;
            resolveAndPlayYoutube(state.playingVideo.id);
            return;
          }
          state.playerError = "No se pudo cargar este video o directo.";
          renderContent(false);
        }
      });
      hls.loadSource(proxyUrl);
      hls.attachMedia(vid);
      vid.addEventListener("canplay", tryPlay, { once: true });

      if (audioHlsUrl && aud) {
        aud.volume = vid.volume;
        aud.muted = vid.muted;
        aud.playbackRate = Number(state.ytSpeed || 1);
        const hAud = new window.Hls(hlsCfg);
        hlsAudioInstance = hAud;
        hAud.on(window.Hls.Events.MANIFEST_PARSED, tryPlay);
        hAud.loadSource(audioHlsUrl);
        hAud.attachMedia(aud);
      }
    } else if (vid.canPlayType("application/vnd.apple.mpegurl")) {
      vid.src = proxyUrl;
      vid.addEventListener("canplay", tryPlay, { once: true });
      tryPlay();
    }
  }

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

  const chatSyncPending = [];
  let chatSyncFlushTimer = null;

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
      state.liveChatOpen = false;
      document.body.classList.remove("live-chat-open");
      tauriInvoke("close_live_chat").catch(() => {});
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
    tauriInvoke("open_live_chat", {
      platform: plat,
      channel: ch,
      chatroomId: chatroomId || null,
    }).catch(() => {});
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
      state.activeChatKey = "";
      tauriInvoke("close_live_chat").catch(() => {});
    }
  }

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

    if (state.fullscreen || fsTransitioning) await setFullscreen(false);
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

      // If user clicked a category without forcing ES and there are 0 Spanish streams right now, fallback to Global automatically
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
      state.kickCategoryView = {
        ...state.kickCategoryView,
        loading: false,
        error: String(err || "No se pudieron cargar los directos de esta categoría."),
      };
    }
    if (state.platform === "kick" && !state.playerOpen) renderContent(true);
  }

  function activeThemeColors() {
    if (state.followSystemTheme) {
      const sysLight = Boolean(sysLightMql && sysLightMql.matches);
      const t = sysLight ? SP.THEMES[3] : SP.THEMES[1];
      return { base: t.base, surface1: t.surface1, surface2: t.surface2, hoverBg: t.surface2, activeBg: t.activeBg, border: t.border, text: t.text, muted: t.text2, accent: t.accent, isLight: sysLight };
    }
    if (state.useCustomTheme) {
      const hex = state.customBase;
      const num = parseInt(hex.slice(1), 16);
      const R = Math.min(255, ((num >> 16) & 255) + 12);
      const G = Math.min(255, ((num >> 8) & 255) + 14);
      const B = Math.min(255, (num & 255) + 18);
      const R2 = Math.min(255, R + 10);
      const G2 = Math.min(255, G + 10);
      const B2 = Math.min(255, B + 12);
      const luma = 0.299 * ((num >> 16) & 255) + 0.587 * ((num >> 8) & 255) + 0.114 * (num & 255);
      const isLight = luma > 155;
      return {
        base: state.customBase,
        surface1: isLight ? "#EAE5DB" : `rgb(${R},${G},${B})`,
        surface2: isLight ? "#DFD9CE" : `rgb(${R2},${G2},${B2})`,
        hoverBg: isLight ? "#D2CBBF" : `rgb(${Math.min(255, R2 + 12)},${Math.min(255, G2 + 12)},${Math.min(255, B2 + 14)})`,
        activeBg: isLight ? "#D6E2FA" : `color-mix(in srgb, ${state.customAccent} 18%, ${state.customBase})`,
        border: isLight ? "#C9C2B5" : `rgb(${Math.min(255, R2 + 10)},${Math.min(255, G2 + 10)},${Math.min(255, B2 + 12)})`,
        text: isLight ? "#111827" : "#F1F3F6",
        muted: isLight ? "#4B5563" : "#98A3B3",
        accent: state.customAccent,
        isLight,
      };
    }
    const t = SP.THEMES[state.themeIdx] || SP.THEMES[0];
    return {
      base: t.base,
      surface1: t.surface1,
      surface2: t.surface2,
      hoverBg: t.surface2,
      activeBg: t.activeBg,
      border: t.border,
      text: t.text,
      muted: t.text2,
      accent: t.accent,
      isLight: t.id === "paper_cobalt",
    };
  }

  async function renderBrandCanvasFrame(accentColor, baseColor, size, circular) {
    const svg = SP.brandLogoSvg(accentColor, baseColor, size, circular);
    const blob = new Blob([svg], { type: "image/svg+xml;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    try {
      const img = new Image();
      await new Promise((resolve, reject) => {
        img.onload = resolve;
        img.onerror = reject;
        img.src = url;
      });
      const canvas = document.createElement("canvas");
      canvas.width = size;
      canvas.height = size;
      const ctx = canvas.getContext("2d");
      ctx.drawImage(img, 0, 0, size, size);
      return canvas;
    } finally {
      URL.revokeObjectURL(url);
    }
  }

  async function buildIcoFromSvg(accentColor, baseColor, circular) {
    const sizes = [16, 24, 32, 48, 64, 128, 256];
    const pngFrames = [];
    for (const sz of sizes) {
      const canvas = await renderBrandCanvasFrame(accentColor, baseColor, sz, circular);
      const blob = await new Promise((res) => canvas.toBlob(res, "image/png"));
      const buf = new Uint8Array(await blob.arrayBuffer());
      pngFrames.push({ sz, buf });
    }
    const count = pngFrames.length;
    const totalLen = 6 + 16 * count + pngFrames.reduce((a, f) => a + f.buf.length, 0);
    const out = new Uint8Array(totalLen);
    const view = new DataView(out.buffer);
    view.setUint16(0, 0, true);
    view.setUint16(2, 1, true);
    view.setUint16(4, count, true);
    let entryOff = 6;
    let dataOff = 6 + 16 * count;
    for (const f of pngFrames) {
      const dim = f.sz >= 256 ? 0 : f.sz;
      out[entryOff] = dim;
      out[entryOff + 1] = dim;
      out[entryOff + 2] = 0;
      out[entryOff + 3] = 0;
      view.setUint16(entryOff + 4, 1, true);
      view.setUint16(entryOff + 6, 32, true);
      view.setUint32(entryOff + 8, f.buf.length, true);
      view.setUint32(entryOff + 12, dataOff, true);
      out.set(f.buf, dataOff);
      entryOff += 16;
      dataOff += f.buf.length;
    }
    return Array.from(out);
  }

  async function syncBrandIconsToWindows(colors) {
    const sig = `${colors.base}_${colors.accent}_${colors.isLight ? "L" : "D"}_v3`.replace(/#/g, "");
    if (sig === lastSyncedSig) return;
    lastSyncedSig = sig;
    try {
      const api = window.__TAURI__ && window.__TAURI__.core;
      if (!api || !api.invoke) return;
      const canvas64 = await renderBrandCanvasFrame(colors.accent, colors.base, 64, false);
      const rgba = Array.from(canvas64.getContext("2d").getImageData(0, 0, 64, 64).data);
      const icoDesktop = await buildIcoFromSvg(colors.accent, colors.base, true);
      const icoTaskbar = await buildIcoFromSvg(colors.accent, colors.base, false);
      await api.invoke("sync_brand_icons", {
        rgba,
        size: 64,
        icoDesktop,
        icoTaskbar,
        sig,
        isLight: colors.isLight,
      });
    } catch (_) {}
  }

  function applyTheme() {
    const r = document.documentElement.style;
    const c = activeThemeColors();
    r.setProperty("--base", c.base);
    r.setProperty("--surface1", c.surface1);
    r.setProperty("--surface2", c.surface2);
    r.setProperty("--hover-bg", c.hoverBg);
    r.setProperty("--active-bg", c.activeBg);
    r.setProperty("--border", c.border);
    r.setProperty("--text", c.text);
    r.setProperty("--muted", c.muted);
    r.setProperty("--accent", c.accent);
    syncBrandIconsToWindows(c);
  }

  function defaultSubtabFor(p) {
    if (p === "youtube" || p === "ytmusic") return "Inicio";
    if (p === "twitch" || p === "kick") return "Español";
    return "";
  }

  function subtabsFor(p) {
    if (p === "youtube") return ["Inicio", "Favoritos", "Historial"];
    if (p === "ytmusic") return ["Inicio", "Mi música", "Historial", "Escuchar juntos"];
    if (p === "kick") return ["Español", "Global", "Categorías", "Favoritos"];
    if (p === "twitch") return ["Español", "Global", "Favoritos"];
    return [];
  }

  async function ensureYoutubeFavs(force = false) {
    const chs = Array.isArray(state.ytFavorites) ? state.ytFavorites : [];
    if (!chs.length) {
      state.ytFavFeed = { loading: false, items: [] };
      if (state.platform === "youtube" && state.subtab === "Favoritos" && !state.playerOpen) renderContent(false);
      return;
    }
    if (!force && state.ytFavFeed && state.ytFavFeed.items && state.ytFavFeed.items.length) return;
    state.ytFavFeed = { loading: true, items: (state.ytFavFeed && state.ytFavFeed.items) || [] };
    if (state.platform === "youtube" && state.subtab === "Favoritos" && !state.playerOpen) renderContent(false);
    try {
      const list = await tauriInvoke("yt_check_favorites_uploads", { channelIds: chs.map((c) => c.id) });
      const norm = Array.isArray(list) ? list.map(normalizeYtItem) : [];
      norm.sort((a, b) => String(b.meta || "").localeCompare(String(a.meta || "")));
      for (const it of norm) {
        const fav = state.ytFavorites.find((f) => f.id === it.channelId);
        if (fav && !fav.last_video_id) fav.last_video_id = it.id;
      }
      state.ytFavFeed = { loading: false, items: norm };
    } catch (_) {
      state.ytFavFeed = { loading: false, items: (state.ytFavFeed && state.ytFavFeed.items) || [] };
    }
    if (state.platform === "youtube" && state.subtab === "Favoritos" && !state.playerOpen) renderContent(true);
  }

  function isServiceEnabled(id) {
    if (id === "tickets") return true;
    return !state.disabledServices || !state.disabledServices.has(id);
  }

  function platIdToTicketArea(id) {
    const map = {
      youtube: "YouTube",
      ytmusic: "YT Music",
      kick: "Kick",
      twitch: "Twitch",
      discord: "Discord",
      gemini: "Gemini",
      web: "Web",
      watchparty: "WatchParty",
    };
    return map[id] || "General";
  }

  async function ensureTicketsLoaded(force = false, syncRemote = false) {
    if (state.tickets.loading || (state.tickets.loaded && !force && !syncRemote)) return;
    state.tickets.loading = true;
    state.tickets.error = "";
    if (state.platform === "tickets" && !state.playerOpen) {
      renderContent(false);
    }
    try {
      const res = await tauriInvoke(syncRemote ? "tickets_sync" : "tickets_list");
      if (res) {
        if (res.file_path) state.tickets.filePath = res.file_path;
        if (res.author_name) state.tickets.authorName = res.author_name;
        if (typeof res.remote_synced === "boolean") state.tickets.remoteSynced = res.remote_synced;
        if (res.remote_status) state.tickets.remoteStatus = res.remote_status;
        if (Array.isArray(res.items)) state.tickets.items = res.items;
      }
      state.tickets.loaded = true;
    } catch (err) {
      state.tickets.error = String(err || "No se pudieron cargar los tickets.");
    } finally {
      state.tickets.loading = false;
      renderRail();
      if (state.platform === "tickets" && !state.playerOpen) {
        renderTopBar();
        renderContent(false);
      }
    }
  }

  async function persistTicketsList(nextItems, deletedIds = []) {
    state.tickets.error = "";
    state.tickets.items = nextItems;
    state.tickets.loading = true;
    renderRail();
    if (state.platform === "tickets" && !state.playerOpen) {
      renderTopBar();
      renderContent(false);
    }
    try {
      const res = await tauriInvoke("tickets_save", {
        items: nextItems,
        deletedIds: Array.isArray(deletedIds) && deletedIds.length ? deletedIds : null,
      });
      if (res) {
        if (res.file_path) state.tickets.filePath = res.file_path;
        if (res.author_name) state.tickets.authorName = res.author_name;
        if (typeof res.remote_synced === "boolean") state.tickets.remoteSynced = res.remote_synced;
        if (res.remote_status) state.tickets.remoteStatus = res.remote_status;
        state.tickets.items = Array.isArray(res.items) ? res.items : nextItems;
      }
      state.tickets.loaded = true;
    } catch (err) {
      state.tickets.error = String(err || "No se pudo guardar TICKETS.md.");
    } finally {
      state.tickets.loading = false;
      renderRail();
      if (state.platform === "tickets" && !state.playerOpen) {
        renderTopBar();
        renderContent(false);
      }
    }
  }

  function formatNowTicketStamp() {
    const d = new Date();
    const pad = (n) => String(n).padStart(2, "0");
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
  }

  function nextTicketId(items) {
    const rawAuthor = String((state.tickets && state.tickets.authorName) || "SP").trim();
    const parts = rawAuthor.split(/\s+/).filter(Boolean);
    const initials = (parts.length >= 2
      ? `${parts[0][0]}${parts[1][0]}`
      : rawAuthor.slice(0, 2)
    ).toUpperCase().replace(/[^A-Z0-9]/g, "") || "SP";
    const stamp = Math.floor(Date.now() / 1000).toString(36).toUpperCase().slice(-4);
    const rand = Math.floor(Math.random() * 1296).toString(36).toUpperCase().padStart(2, "0");
    let candidate = `T-${initials}-${stamp}${rand}`;
    const used = new Set((items || []).map((t) => String(t.id || "").trim()));
    while (used.has(candidate)) {
      const r2 = Math.floor(Math.random() * 1296).toString(36).toUpperCase().padStart(2, "0");
      candidate = `T-${initials}-${stamp}${r2}`;
    }
    return candidate;
  }

  function getEnabledRotationPlatforms() {
    return SP.PLATFORMS.filter((p) => p.inRotation && isServiceEnabled(p.id)).map((p) => p.id);
  }

  function firstEnabledPlatform() {
    const found = SP.PLATFORMS.find((p) => isServiceEnabled(p.id));
    return found ? found.id : "youtube";
  }

  function toggleServiceEnabled(id) {
    if (!id || !SP.PLATFORMS.some((p) => p.id === id)) return;
    if (isServiceEnabled(id)) {
      const enabledCount = SP.PLATFORMS.filter((p) => isServiceEnabled(p.id)).length;
      if (enabledCount <= 1) return;
      state.disabledServices.add(id);
      state.alerts.delete(id);
      if (id === "discord") {
        tauriInvoke("discord_hibernate").catch(() => {});
        state.discordLoading = false;
        state.discordMounted = false;
        state.discordHibernated = true;
        state.discordUnreadCount = 0;
        state.discordHasUnread = false;
      } else if (id === "gemini") {
        tauriInvoke("gemini_hibernate").catch(() => {});
        state.geminiLoading = false;
        state.geminiMounted = false;
        state.geminiClosed = true;
      } else if (id === "web") {
        tauriInvoke("web_hibernate").catch(() => {});
        state.webTabs = [createWebTab(0)];
        state.activeWebTabSlot = 0;
      } else if (id === "ytmusic") {
        const aud = document.getElementById("sp-music-audio") || document.getElementById("ytm-audio");
        if (aud) {
          try {
            aud.pause();
            aud.src = "";
          } catch (_) {}
        }
        if (state.playerOpen && state.playerKind === "music") {
          state.playerOpen = false;
        }
        state.autoMinimizedMusic = null;
        state.musicActive = false;
        state.playingMusic = null;
      } else if (id === "youtube" || id === "twitch" || id === "kick") {
        if (state.autoMinimizedVideo && state.autoMinimizedVideo.platform === id) {
          state.autoMinimizedVideo = null;
        }
        const playingPlat = state.playingVideo ? platformForPlayerKind(state.playingVideo.kind) : "";
        const matchesVideo = id === "youtube" && state.playerKind === "video";
        if (playingPlat === id || (state.playerOpen && (matchesVideo || state.playerKind === id))) {
          destroyLiveVideo(true);
          state.playingVideo = null;
          state.liveStream = null;
          closeActiveLiveChat();
          if (state.playerOpen && (matchesVideo || state.playerKind === id)) {
            state.playerOpen = false;
          }
        }
      }
      scheduleSaveState();
      if (state.platform === id) {
        return switchPlatform(firstEnabledPlatform(), false);
      }
      renderAll(false);
      return;
    }

    state.disabledServices.delete(id);
    if (id === "discord" && state.discordAutoConnect) {
      state.discordHibernated = false;
      setTimeout(autoConnectDiscordBackground, 150);
    }
    scheduleSaveState();
    renderAll(false);
  }

  function platformForPlayerKind(kind) {
    if (kind === "music") return "ytmusic";
    if (kind === "twitch") return "twitch";
    if (kind === "kick") return "kick";
    return "youtube";
  }

  function activePlayingVideoKey(v = state.playingVideo) {
    if (!v) return "";
    const plat = platformForPlayerKind(v.kind);
    const raw = (plat === "twitch" || plat === "kick") ? (v.login || v.id || "") : (v.id || v.login || "");
    return (plat === "twitch" || plat === "kick")
      ? String(raw).trim().toLowerCase()
      : String(raw).trim();
  }

  function snapshotOpenPlayerForAutoRestore() {
    if (!state.playerOpen) return;
    if (state.playerKind === "music") {
      if (state.musicActive && state.playingMusic) {
        state.autoMinimizedMusic = {
          platform: "ytmusic",
          id: String(state.playingMusic.id || ""),
          ytmRightTab: state.ytmRightTab || "queue",
        };
      }
      return;
    }
    if (state.playingVideo) {
      const vPlat = platformForPlayerKind(state.playingVideo.kind || state.playerKind);
      state.autoMinimizedVideo = {
        platform: vPlat,
        playerKind: state.playingVideo.kind || state.playerKind,
        key: activePlayingVideoKey(state.playingVideo),
        liveChatOpen: Boolean(state.liveChatOpen),
        ytInfoOpen: Boolean(state.ytInfoOpen),
        ytInfoTab: state.ytInfoTab || "comments",
      };
    }
  }

  function switchPlatform(p, animate = true) {
    if (!isServiceEnabled(p)) return;
    const prevPlat = state.platform;
    const openPlat = state.playerOpen ? platformForPlayerKind(state.playerKind) : null;

    if (prevPlat === p && state.playerOpen) {
      if (state.playerKind === "music") {
        state.autoMinimizedMusic = null;
      } else {
        state.autoMinimizedVideo = null;
        saveYtPlaybackProgress(true);
      }
      closeActiveLiveChat();
      state.playerOpen = false;
      state.theater = false;
      document.body.classList.remove("theater");
      if (state.fullscreen || fsTransitioning) setFullscreen(false);
      renderAll(animate);
      if (p === "twitch" || p === "kick") ensureLiveFeed(false);
      else if (p === "youtube") ensureYoutubeHome(false);
      else if (p === "ytmusic") ensureYtmHome(false);
      return;
    }

    if (prevPlat !== p && state.playerOpen) {
      if (openPlat === p) {
        if (p === "ytmusic") state.autoMinimizedMusic = null;
        else state.autoMinimizedVideo = null;
        state.platform = p;
        state.alerts.delete(p);
        state.discordTheater = false;
        document.body.classList.remove("dc-theater");
        if (state.fullscreen || fsTransitioning) setFullscreen(false);
        if ((p !== "discord" && state.discordMounted) || (p !== "gemini" && state.geminiMounted) || (p !== "web" && anyWebMounted())) {
          syncAllOverlays(false);
        }
        renderAll(animate);
        return;
      }
      snapshotOpenPlayerForAutoRestore();
    }

    closeActiveLiveChat();
    state.platform = p;
    logInfo("NAV", `switchPlatform -> ${p}`);
    state.alerts.delete(p);
    if (p === "discord") {
      state.discordUnreadCount = 0;
      state.discordHasUnread = false;
    }
    state.playerOpen = false;
    state.theater = false;
    state.discordTheater = false;
    document.body.classList.remove("theater", "dc-theater");
    if (state.fullscreen || fsTransitioning) setFullscreen(false);
    state.channelView = null;
    state.kickCategoryView = null;
    state.ytmArtistView = null;
    state.ytmPlaylistView = null;
    state.searchQuery = "";
    state.searchSuggest = [];
    state.searchSuggestCats = [];
    state.subtab = defaultSubtabFor(p);

    if (prevPlat !== "tickets" && p === "tickets") {
      const activeContextPlat = state.playerOpen
        ? platformForPlayerKind(state.playerKind)
        : prevPlat;
      state.ticketsLastPlat = platIdToTicketArea(activeContextPlat);
      if (!state.tickets.editingId && (!state.tickets.draft.title || !state.tickets.draft.title.trim())) {
        state.tickets.draft.platform = state.ticketsLastPlat;
      }
    }
    if (p !== "discord" && state.discordMounted) {
      syncAllOverlays(false);
    } else if (p !== "gemini" && state.geminiMounted) {
      syncAllOverlays(false);
    } else if (p !== "web" && anyWebMounted()) {
      syncAllOverlays(false);
    }

    let restoredLiveChat = false;
    let restoredMusicLyrics = false;
    if (
      (p === "kick" || p === "twitch" || p === "youtube") &&
      state.playingVideo &&
      platformForPlayerKind(state.playingVideo.kind) === p &&
      state.autoMinimizedVideo &&
      state.autoMinimizedVideo.platform === p &&
      state.autoMinimizedVideo.key === activePlayingVideoKey(state.playingVideo)
    ) {
      const snap = state.autoMinimizedVideo;
      state.autoMinimizedVideo = null;
      state.activeDeck = "video";
      state.playerKind = state.playingVideo.kind;
      state.playerOpen = true;
      if (p === "kick" || p === "twitch") {
        state.liveChatOpen = Boolean(snap.liveChatOpen);
        document.body.classList.toggle("live-chat-open", state.liveChatOpen);
        restoredLiveChat = state.liveChatOpen;
      } else if (p === "youtube") {
        state.ytInfoOpen = Boolean(snap.ytInfoOpen);
        state.ytInfoTab = snap.ytInfoTab || "comments";
      }
    } else if (
      p === "ytmusic" &&
      state.musicActive &&
      state.playingMusic &&
      state.autoMinimizedMusic &&
      state.autoMinimizedMusic.platform === "ytmusic"
    ) {
      const snap = state.autoMinimizedMusic;
      state.autoMinimizedMusic = null;
      state.activeDeck = "music";
      state.playerKind = "music";
      state.playerOpen = true;
      state.ytmRightTab = snap.ytmRightTab || state.ytmRightTab || "queue";
      restoredMusicLyrics = state.ytmRightTab === "lyrics";
    }

    renderAll(animate);

    if (restoredLiveChat && state.playingVideo) {
      hydrateAndConnectLiveChat(
        state.playerKind,
        state.playingVideo.login || state.playingVideo.id,
        state.playingVideo.chatroomId || null
      );
      return;
    }
    if (restoredMusicLyrics && state.playingMusic) {
      ensureYtmLyrics(state.playingMusic, false);
      requestAnimationFrame(() => syncActiveLyricDom(true));
    }

    if (p === "twitch" || p === "kick") {
      ensureLiveFeed(false);
    } else if (p === "youtube") {
      ensureYoutubeHome(false);
    } else if (p === "ytmusic") {
      ensureYtmHome(false);
    } else if (p === "discord") {
      overlayManager.invalidate("discord");
      requestAnimationFrame(() => syncDiscordOverlay(!state.discordHibernated, true));
    } else if (p === "gemini") {
      state.geminiClosed = false;
      overlayManager.invalidate("gemini");
      requestAnimationFrame(() => syncGeminiOverlay(true, true));
    } else if (p === "web") {
      requestAnimationFrame(() => syncWebOverlay(false));
    } else if (p === "tickets") {
      ensureTicketsLoaded(true, true);
    }
  }

  async function resolveAndPlayYoutube(videoId) {
    const seq = ++liveStreamReqSeq;
    const ytReqT0 = Date.now();
    logInfo("YT", `resolve_start id=${videoId} quality=${state.defaultQuality || ""}`);
    state.playerLoading = true;
    state.playerError = "";
    renderContent(false);

    tauriInvoke("yt_get_watch_meta", { videoId })
      .then((meta) => {
        if (seq === liveStreamReqSeq && state.playingVideo && state.playingVideo.id === videoId) {
          state.ytWatchMeta = meta;
          if (state.ytInfoOpen) renderContent(false);
        }
      })
      .catch(() => {});

    try {
      const resolvePromise = tauriInvoke("yt_resolve_stream", {
        videoId,
        quality: state.defaultQuality,
      });
      const timeoutPromise = new Promise((_, rej) =>
        setTimeout(() => rej(new Error("Tiempo de espera agotado al preparar YouTube.")), 30000)
      );
      const res = await Promise.race([resolvePromise, timeoutPromise]);
      if (seq !== liveStreamReqSeq || !state.playingVideo) return;
      logInfo("YT", `resolve_ok id=${videoId} ms=${Date.now() - ytReqT0} live=${Boolean(res && res.is_live)}`);
      state.ytMedia = res;
      state.playerLoading = false;
      state.playerError = "";
      state.ytDurSec = Number(res.duration_sec || state.ytDurSec || 0);
      if (res.is_live) {
        state.liveStartedAtUnix = Number(res.started_at_unix || 0);
        state.liveBehindSec = 0;
        state.liveAtEdge = true;
        state.liveSeekPct = 1000;
      } else {
        state.liveStartedAtUnix = 0;
      }
      if (state.playingVideo) {
        state.playingVideo = {
          ...state.playingVideo,
          title: res.title || state.playingVideo.title,
          author: res.author || state.playingVideo.author,
          channelId: res.channel_id || state.playingVideo.channelId || "",
          live: Boolean(res.is_live),
        };
      }
      if (state.playerOpen && state.playerKind !== "music") {
        renderContent(false);
      } else {
        updateMiniPipVisibility();
      }
      renderBottomBar();
      const chosen = (res.variants || []).find((x) => x.label === res.selected_label) || (res.variants || [])[0];
      const saved = getYtProgressEntry(videoId);
      const dur = Number(res.duration_sec || state.ytDurSec || 0);
      const resumeAt = !res.is_live && saved && saved.pos >= 4 && (dur <= 0 || saved.pos < dur - 8) ? saved.pos : 0;
      if (resumeAt > 0) state.ytCurTime = resumeAt;
      if (res.hls_proxy_url || (chosen && chosen.is_hls)) {
        const hlsUrl = res.hls_proxy_url || chosen.proxy_url;
        const audHls = chosen && chosen.has_audio ? null : (res.audio_proxy_url || null);
        attachHlsToVideo(hlsUrl, audHls, resumeAt);
      } else if (chosen) {
        attachYtVodToVideo(chosen.proxy_url, chosen.has_audio ? "" : res.audio_proxy_url, resumeAt);
      } else {
        state.playerError = "No se encontró ningún formato reproducible.";
        renderContent(false);
      }
    } catch (err) {
      logError("YT", `resolve_err id=${videoId} ms=${Date.now() - ytReqT0} err=${String(err || "")}`);
      if (seq !== liveStreamReqSeq) return;
      state.playerLoading = false;
      state.playerError = String(err || "No se pudo reproducir el video.");
      renderContent(false);
    }
  }

  async function resolveAndPlayLive(kind, login, audioOnly) {
    const seq = ++liveStreamReqSeq;
    const liveReqT0 = Date.now();
    logInfo("LIVE", `resolve_start kind=${kind} login=${login} audioOnly=${Boolean(audioOnly)}`);
    state.playerLoading = true;
    state.playerError = "";
    renderContent(false);
    try {
      const cmd = kind === "twitch" ? "twitch_resolve_stream" : "kick_resolve_stream";
      const args = kind === "twitch"
        ? { login, quality: state.defaultQuality, audioOnly }
        : { slug: login, quality: state.defaultQuality, audioOnly };
      const res = await tauriInvoke(cmd, args);
      if (seq !== liveStreamReqSeq || !state.playingVideo) return;
      logInfo("LIVE", `resolve_ok kind=${kind} login=${login} ms=${Date.now() - liveReqT0}`);
      state.liveStream = res;
      state.playerLoading = false;
      state.playerError = "";
      state.liveStartedAtUnix = Number(res.started_at_unix || state.liveStartedAtUnix || 0);
      state.liveBehindSec = 0;
      state.liveAtEdge = true;
      state.liveSeekPct = 1000;
      state.playingVideo = {
        ...state.playingVideo,
        id: res.login,
        login: res.login,
        kind,
        title: res.title || state.playingVideo.title,
        author: res.author || state.playingVideo.author,
        meta: res.game || state.playingVideo.meta,
        gameSlug: res.game_slug || state.playingVideo.gameSlug || "",
        viewers: res.viewers || state.playingVideo.viewers,
        live: true,
        chatroomId: res.chatroom_id || null,
      };
      if (state.playerOpen && state.playerKind !== "music") {
        renderContent(false);
      } else {
        updateMiniPipVisibility();
      }
      renderBottomBar();
      attachHlsToVideo(res.proxy_url);
      if (state.playerOpen && state.liveChatOpen) {
        hydrateAndConnectLiveChat(kind, res.login, res.chatroom_id || null);
      }
    } catch (err) {
      logError("LIVE", `resolve_err kind=${kind} login=${login} ms=${Date.now() - liveReqT0} err=${String(err || "")}`);
      if (seq !== liveStreamReqSeq) return;
      state.playerLoading = false;
      state.playerError = String(err || "No se pudo iniciar el directo.");
      renderContent(false);
    }
  }

  function openMedia(id, kind, opts = {}) {
    if (kind === "music") {
      if (!(opts && opts.fromWpSync) && isWpGuestReadOnly()) {
        showWpToast("Modo Solo escuchar activo · sal de la sala para elegir otra canción.");
        return;
      }
      const shouldKeepView = Boolean(opts && opts.preserveView) && !(state.playerOpen && state.playerKind === "music");
      if (!shouldKeepView) {
        if (state.playerOpen && state.playerKind !== "music") {
          snapshotOpenPlayerForAutoRestore();
        }
        closeActiveLiveChat();
      }
      const found = collectAllKnownMusicTracks().find((x) => x.id === id);
      if (!found) return;
      resolveAndPlayMusic(found, opts);
      return;
    }

    if (state.playerOpen && state.playerKind === "music") {
      snapshotOpenPlayerForAutoRestore();
    }
    state.autoMinimizedVideo = null;
    closeActiveLiveChat();

    if (kind === "twitch" || kind === "kick") {
      destroyLiveVideo(false);
      const pool = [
        ...((state.liveFeeds[kind] && state.liveFeeds[kind].items) || []),
        ...(kind === "kick" && state.kickCategoryView && Array.isArray(state.kickCategoryView.streams) ? state.kickCategoryView.streams : []),
        ...(state.searchSuggest || []),
        ...(state.channelData && state.channelData.item ? [state.channelData.item] : []),
      ];
      const found = pool.find((x) => x.id === id || x.login === id) || {
        id,
        login: id,
        kind,
        title: `${id} en directo`,
        author: id,
        live: true,
        meta: kind === "twitch" ? "Twitch" : "Kick",
      };
      state.playingVideo = found;
      state.lastClosedVideo = null;
      state.playingVideoPlatform = kind;
      state.activeDeck = "video";
      state.playerKind = kind;
      state.playerOpen = true;
      state.paused = false;
      state.liveStream = null;
      state.liveStartedAtUnix = Number(found.startedAtUnix || 0);
      state.liveBehindSec = 0;
      state.liveAtEdge = true;
      state.liveSeekPct = 1000;
      state.liveChatOpen = false;
      state.resumeMedia = null;
      trackLastMedia(kind, found, 0);
      document.body.classList.remove("live-chat-open");
      state.liveChatStatus = "Solo lectura";
      renderAll(false);
      resolveAndPlayLive(kind, found.login || found.id, false);
      return;
    }

    saveYtPlaybackProgress(true);
    destroyLiveVideo(false);
    state.ytFatalRetried = false;
    state.liveChatOpen = false;
    state.ytInfoOpen = false;
    state.ytInfoTab = "comments";
    state.ytEnded = false;
    document.body.classList.remove("live-chat-open");
    const pool = [
      ...((state.ytFeed && state.ytFeed.items) || []),
      ...((state.ytFavFeed && state.ytFavFeed.items) || []),
      ...((state.ytSearch && state.ytSearch.videos) || []),
      ...((state.ytChannelData && state.ytChannelData.data && [...state.ytChannelData.data.videos, ...state.ytChannelData.data.streams]) || []),
      ...((state.ytWatchMeta && Array.isArray(state.ytWatchMeta.related) ? state.ytWatchMeta.related.map(normalizeYtItem) : [])),
      ...(state.historyVideos || []),
    ];
    const found = pool.find((x) => x.id === id) || {
      id,
      login: id,
      channelId: "",
      kind: "video",
      title: "YouTube",
      author: "YouTube",
      dur: "",
      durationSec: 0,
      live: false,
    };
    state.playingVideo = found;
    state.lastClosedVideo = null;
    state.playingVideoPlatform = "youtube";
    state.activeDeck = "video";
    state.playerKind = "video";
    state.playerOpen = true;
    state.paused = false;
    state.playerError = "";
    state.playerLoading = true;
    state.ytCurTime = 0;
    state.ytDurSec = Number(found.durationSec || 0);
    state.resumeMedia = null;
    state.historyVideos = [found, ...state.historyVideos.filter((x) => x.id !== found.id)].slice(0, 24);
    trackLastMedia("video", found, 0);
    renderAll(false);
    resolveAndPlayYoutube(found.id);
  }

  let stageClickTimer = null;
  let musicCoverClickTimer = null;

  function expandMiniPipToPlayer() {
    if (!state.playingVideo) return;
    if (state.playerOpen && state.playerKind === "music") {
      snapshotOpenPlayerForAutoRestore();
    }
    const vPlat = platformForPlayerKind(state.playingVideo.kind);
    if (isServiceEnabled(vPlat)) {
      state.platform = vPlat;
      state.alerts.delete(vPlat);
    }
    let restoreChat = false;
    if (
      state.autoMinimizedVideo &&
      state.autoMinimizedVideo.platform === vPlat &&
      state.autoMinimizedVideo.key === activePlayingVideoKey(state.playingVideo)
    ) {
      if (vPlat === "kick" || vPlat === "twitch") {
        state.liveChatOpen = Boolean(state.autoMinimizedVideo.liveChatOpen);
        restoreChat = state.liveChatOpen;
      } else if (vPlat === "youtube") {
        state.ytInfoOpen = Boolean(state.autoMinimizedVideo.ytInfoOpen);
        state.ytInfoTab = state.autoMinimizedVideo.ytInfoTab || "comments";
      }
    }
    state.autoMinimizedVideo = null;
    state.activeDeck = "video";
    state.playerKind = state.playingVideo.kind;
    state.playerOpen = true;
    state.theater = false;
    document.body.classList.remove("theater");
    document.body.classList.toggle("live-chat-open", Boolean(state.liveChatOpen));
    renderAll(false);
    if (restoreChat && state.playingVideo) {
      hydrateAndConnectLiveChat(
        state.playerKind,
        state.playingVideo.login || state.playingVideo.id,
        state.playingVideo.chatroomId || null
      );
    }
  }

  async function toggleTheater() {
    clearTimeout(stageClickTimer);
    stageClickTimer = null;
    if (state.fullscreen || fsTransitioning) await setFullscreen(false);
    if (state.playerOpen && state.playerKind !== "music") {
      saveYtPlaybackProgress(true);
      state.autoMinimizedVideo = null;
      closeActiveLiveChat();
      state.playerOpen = false;
      state.theater = false;
      document.body.classList.remove("theater");
      return renderAll(false);
    }
    if (state.playingVideo) {
      return expandMiniPipToPlayer();
    }
  }

  async function toggleMusicPlayer() {
    if (!state.musicActive || !state.playingMusic) return;
    if (state.fullscreen || fsTransitioning) await setFullscreen(false);
    if (state.playerOpen && state.playerKind === "music") {
      state.autoMinimizedMusic = null;
      state.playerOpen = false;
      state.theater = false;
      document.body.classList.remove("theater");
      return renderAll(false);
    }
    if (state.playerOpen && state.playerKind !== "music") {
      snapshotOpenPlayerForAutoRestore();
      closeActiveLiveChat();
    }
    state.autoMinimizedMusic = null;
    if (isServiceEnabled("ytmusic")) {
      state.platform = "ytmusic";
      state.alerts.delete("ytmusic");
    }
    state.activeDeck = "music";
    state.playerKind = "music";
    state.playerOpen = true;
    state.theater = false;
    document.body.classList.remove("theater");
    renderAll(true);
    syncAllOverlays(false);
    if (state.ytmRightTab === "lyrics" && state.playingMusic) {
      ensureYtmLyrics(state.playingMusic, false);
      requestAnimationFrame(() => syncActiveLyricDom(true));
    }
  }

  let fsHideTimer = null;
  let fsAnimSeq = 0;
  let fsTransitioning = false;

  function pingFullscreenControls() {
    document.body.classList.remove("fs-controls-hidden");
    clearTimeout(fsHideTimer);
    if (!state.fullscreen) return;
    fsHideTimer = setTimeout(() => {
      if (state.fullscreen && !document.querySelector(".video-controls-bar:hover")) {
        document.body.classList.add("fs-controls-hidden");
      }
    }, 950);
  }

  function runFlipMorph(el, fromRect, toRect, duration = 270) {
    if (!el || !fromRect || !toRect || !fromRect.width || !toRect.width) return;
    const dx = fromRect.left - toRect.left;
    const dy = fromRect.top - toRect.top;
    const sx = fromRect.width / toRect.width;
    const sy = fromRect.height / toRect.height;
    if (Math.abs(dx) < 2 && Math.abs(dy) < 2 && Math.abs(sx - 1) < 0.02 && Math.abs(sy - 1) < 0.02) return;
    el.style.transition = "none";
    el.style.transformOrigin = "top left";
    el.style.transform = `translate3d(${dx}px, ${dy}px, 0) scale(${sx}, ${sy})`;
    void el.offsetWidth;
    el.style.transition = `transform ${duration}ms cubic-bezier(0.22, 1, 0.36, 1)`;
    el.style.transform = "translate3d(0px, 0px, 0) scale(1, 1)";
    setTimeout(() => {
      if (el) {
        el.style.transition = "";
        el.style.transformOrigin = "";
        el.style.transform = "";
      }
    }, duration + 40);
  }

  async function setFullscreen(want) {
    const mySeq = ++fsAnimSeq;
    const wantFs = Boolean(want);
    const waitMs = (ms) => new Promise((r) => setTimeout(r, ms));
    clearTimeout(fsHideTimer);

    if (wantFs && !state.playerOpen && state.platform !== "discord") {
      return;
    }

    if (wantFs && !state.fullscreen) {
      fsTransitioning = true;
      // 1. Fade out bottom bar smoothly first
      document.body.classList.add("fs-entering-bars");
      await waitMs(130);
      if (mySeq !== fsAnimSeq || (!state.playerOpen && state.platform !== "discord")) {
        fsTransitioning = false;
        document.body.classList.remove("fs-entering-bars", "fs-entering-rail", "fs-controls-hidden");
        return;
      }
      // 2. Slide left rail cleanly out
      document.body.classList.add("fs-entering-rail");
      await waitMs(170);
      if (mySeq !== fsAnimSeq || (!state.playerOpen && state.platform !== "discord")) {
        fsTransitioning = false;
        document.body.classList.remove("fs-entering-bars", "fs-entering-rail", "fs-controls-hidden");
        return;
      }
      document.body.classList.add("fs-controls-hidden");
    }

    fsTransitioning = false;
    state.fullscreen = wantFs;
    document.body.classList.remove("fs-entering-bars", "fs-entering-rail");
    document.body.classList.toggle("fullscreen", state.fullscreen);

    try {
      const api = window.__TAURI__ && window.__TAURI__.window;
      if (api && api.getCurrentWindow) {
        await api.getCurrentWindow().setFullscreen(state.fullscreen);
      }
    } catch (_) {}
    if (mySeq !== fsAnimSeq) return;

    if (state.fullscreen) {
      requestAnimationFrame(() => {
        requestAnimationFrame(() => {
          if (mySeq === fsAnimSeq && state.fullscreen) pingFullscreenControls();
        });
      });
    } else {
      document.body.classList.remove("fs-controls-hidden");
    }

    const fsBtn = document.getElementById("fs-toggle-btn");
    if (fsBtn) {
      fsBtn.classList.toggle("active", state.fullscreen);
      fsBtn.title = state.fullscreen ? "Salir de pantalla completa [F / Esc]" : "Pantalla completa [F]";
      fsBtn.innerHTML = state.fullscreen
        ? `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M8 3v3a2 2 0 0 1-2 2H3m18 0h-3a2 2 0 0 1-2-2V3m0 18v-3a2 2 0 0 1 2-2h3M3 16h3a2 2 0 0 1 2 2v3"/></svg>`
        : `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M8 3H5a2 2 0 0 0-2 2v3m18 0V5a2 2 0 0 0-2-2h-3m0 18h3a2 2 0 0 0 2-2v-3M3 16v3a2 2 0 0 0 2 2h3"/></svg>`;
    }

    updateMiniPipVisibility();
    if (state.playerOpen && (state.playerKind === "twitch" || state.playerKind === "kick")) {
      renderBottomBar();
      return;
    }
    renderBottomBar();
    renderContent(false);
  }

  function renderRail() {
    const rail = document.getElementById("rail");
    const c = activeThemeColors();
    const primary = SP.PLATFORMS.filter((p) => p.inRotation);
    const social = SP.PLATFORMS.filter((p) => !p.inRotation);

    const btnHtml = (p) => {
      const enabled = isServiceEnabled(p.id);
      const active = enabled && state.platform === p.id;
      const iconColor = enabled ? (p.color || "var(--muted)") : "var(--muted)";
      const platCss = p.id === "ytmusic" ? "#FF2E54" : p.color || "var(--accent)";
      const alertCss = platCss;
      const hasAlert = enabled && state.alerts.has(p.id);
      const cls = [
        "rail-btn",
        active ? "active" : "",
        hasAlert ? "has-alert" : "",
        enabled ? "" : "is-disabled",
      ]
        .filter(Boolean)
        .join(" ");
      const title = enabled ? p.label : `${p.label} apagado · actívalo en la barra superior`;
      return `<button class="${cls}" style="--plat-color:${platCss};--alert-color:${alertCss}" data-rail="${p.id}" aria-label="${esc(title)}" aria-disabled="${enabled ? "false" : "true"}" title="${esc(title)}">
        ${SP.platformIconSvg(p.id, iconColor, 20)}
      </button>`;
    };

    rail.innerHTML = `
      <div data-tauri-drag-region style="margin-bottom:6px;width:36px;height:36px;display:flex;align-items:center;justify-content:center">
        ${SP.brandLogoSvg(c.accent, c.base, 28, false)}
      </div>
      ${primary.map(btnHtml).join("")}
      <div class="rail-sep"></div>
      ${social.map(btnHtml).join("")}
      ${(() => {
        const tkActive = state.platform === "tickets";
        const pendingCnt = ((state.tickets && state.tickets.items) || []).filter((x) => x.status !== "resolved").length;
        return `<button class="rail-btn ${tkActive ? "active" : ""}" style="--plat-color:#F59E0B;--alert-color:#F59E0B" data-rail="tickets" aria-label="Tickets y notas para Antigravity" title="Tickets y notas para Antigravity${pendingCnt ? ` (${pendingCnt} pendientes)` : ""}">
          ${SP.platformIconSvg("tickets", "#F59E0B", 20)}
          ${pendingCnt > 0 ? `<span class="rail-badge-count">${pendingCnt > 99 ? "99+" : pendingCnt}</span>` : ""}
        </button>`;
      })()}
      <div class="rail-spacer" data-tauri-drag-region></div>
      <button class="rail-btn" data-open-modal="shortcuts" aria-label="Atajos">
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="9"/><path d="M9.5 9a2.5 2.5 0 0 1 5 .5c0 1.5-2.5 2-2.5 3.5"/><circle cx="12" cy="17" r=".8" fill="currentColor"/></svg>
      </button>
      <button class="rail-btn" data-open-modal="settings" aria-label="Ajustes">
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 0 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06A1.65 1.65 0 0 0 9 4.6a1.65 1.65 0 0 0 1-1.51V3a2 2 0 0 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9c.26.6.78 1 1.51 1H21a2 2 0 0 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z"/></svg>
      </button>
      <div class="rail-update-wrap">
        <button class="rail-btn ${state.updateBuilding ? "is-building" : state.updateReady ? "update-ready" : ""}" data-action="update-restart" aria-label="Actualizar y reiniciar" title="${state.updateBuilding ? esc(`${state.updatePhase || "Compilando..."} (${state.updateProgress || 0}%)`) : state.updateReady ? (state.updateSource === "git" ? "Nuevos cambios en GitHub · Haz clic para actualizar en 2do plano" : "Actualización lista · Haz clic para reiniciar") : "Compilar actualización en segundo plano"}">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="23 4 23 10 17 10"/><path d="M20.49 15a9 9 0 1 1-2.12-9.36L23 10"/></svg>
        </button>
        ${state.updateBuilding ? `
          <div class="rail-build-track" title="${esc(`${state.updatePhase || "Compilando..."} (${state.updateProgress || 0}%)`)}">
            <span class="rail-build-fill" style="width:${Math.max(4, Math.min(100, Number(state.updateProgress || 0)))}%"></span>
          </div>
          <span class="rail-build-pct">${Number(state.updateProgress || 0)}%</span>
        ` : ""}
        ${state.updateReady && !state.updateBuilding ? `
          <button type="button" class="rail-update-pill" data-action="update-restart">
            <span class="rail-update-dot"></span>
            <span>${state.updateSource === "local" ? "Actualización lista · Clic para reiniciar" : "Actualización disponible · Clic para compilar"}</span>
          </button>
        ` : ""}
      </div>
      <div class="rail-metrics" id="rail-metrics" title="Cargando consumo de SwiftPlay v2...">
        <div class="rail-m-row"><span>CPU</span><span class="rail-m-val" id="rm-cpu">--%</span></div>
        <div class="rail-m-row"><span>GPU</span><span class="rail-m-val" id="rm-gpu">--%</span></div>
        <div class="rail-m-row"><span>RAM</span><span class="rail-m-val" id="rm-ws">--</span></div>
        <div class="rail-m-row"><span>ASG</span><span class="rail-m-val" id="rm-priv">--</span></div>
      </div>
    `;
    renderMetricsDom();
  }

  async function openChannelPage(login, platOverride, displayName = "") {
    const rawPlat = platOverride || (state.playerOpen && state.playerKind !== "music" ? state.playerKind : state.platform);
    const p = rawPlat === "video" ? "youtube" : rawPlat;
    const rawKey = String(login || "").trim();
    const clean = rawKey.replace(/^@/, "").toLowerCase();
    if (!clean) return;
    if (p === "youtube") {
      if (state.fullscreen || fsTransitioning) await setFullscreen(false);
      state.autoMinimizedVideo = null;
      state.playerOpen = false;
      state.platform = "youtube";
      state.channelView = rawKey;
      state.ytChannelName = displayName || rawKey;
      state.ytChannelData = { loading: true, error: "", tab: "videos", data: null };
      renderAll(true);
      try {
        const res = await tauriInvoke("yt_get_channel_page", { channelId: rawKey });
        if (state.platform !== "youtube" || state.channelView !== rawKey) return;
        state.ytChannelData = {
          loading: false,
          error: "",
          tab: "videos",
          data: {
            ...res,
            videos: Array.isArray(res && res.videos) ? res.videos.map(normalizeYtItem) : [],
            streams: Array.isArray(res && res.streams) ? res.streams.map(normalizeYtItem) : [],
          },
        };
        renderContent(true);
      } catch (err) {
        if (state.platform === "youtube" && state.channelView === rawKey) {
          state.ytChannelData = { loading: false, error: String(err || "No se pudo cargar el canal"), tab: "videos", data: null };
          renderContent(false);
        }
      }
      return;
    }
    if (p !== "twitch" && p !== "kick") return;

    closeActiveLiveChat();
    state.autoMinimizedVideo = null;
    if (state.fullscreen) setFullscreen(false);
    state.playerOpen = false;
    state.platform = p;
    state.alerts.delete(p);

    const cachedPool = [
      ...((state.liveFeeds[p] && state.liveFeeds[p].items) || []),
      ...(p === "kick" && state.kickCategoryView && Array.isArray(state.kickCategoryView.streams) ? state.kickCategoryView.streams : []),
      ...(state.searchSuggest || []),
    ];
    const quickHit = cachedPool.find((x) => (x.login || "").toLowerCase() === clean || (x.author || "").toLowerCase() === clean) || null;
    state.kickCategoryView = null;
    state.channelView = clean;
    state.channelData = { loading: !quickHit, item: quickHit };
    renderAll(true);

    try {
      const res = await tauriInvoke(
        p === "twitch" ? "twitch_get_channels_status" : "kick_get_channels_status",
        p === "twitch" ? { logins: [clean] } : { slugs: [clean] }
      );
      if (state.platform !== p || state.channelView !== clean) return;
      const item = Array.isArray(res) && res.length ? normalizeLiveItem(res[0]) : quickHit;
      state.channelData = { loading: false, item };
      renderContent(false);
    } catch (_) {
      if (state.platform === p && state.channelView === clean) {
        state.channelData = { loading: false, item: quickHit };
        renderContent(false);
      }
    }
  }

  function renderSearchSuggestions(items) {
    const pop = document.getElementById("search-suggest-pop");
    if (!pop) return;
    const p = state.platform;
    if ((p !== "twitch" && p !== "kick") || (p === "kick" && state.subtab === "Categorías") || !(state.searchQuery || "").trim()) {
      pop.classList.remove("open");
      pop.innerHTML = "";
      return;
    }
    pop.innerHTML = "";

    const topCats = p === "kick" ? (state.searchSuggestCats || []).slice(0, 3) : [];
    if (topCats.length) {
      const catHead = document.createElement("div");
      catHead.className = "suggest-head";
      catHead.textContent = "Categorías";
      pop.appendChild(catHead);
      for (const cat of topCats) {
        const btn = document.createElement("button");
        btn.className = "suggest-row";
        btn.type = "button";
        btn.dataset.kickCat = cat.slug || "";
        btn.dataset.kickCatName = cat.name || "";

        const av = document.createElement("div");
        av.className = "suggest-avatar";
        av.style.borderRadius = "6px";
        av.textContent = (cat.name || "K").charAt(0).toUpperCase();
        if (cat.banner_url) {
          const img = document.createElement("img");
          img.className = "avatar-img";
          img.src = cat.banner_url;
          img.alt = "";
          img.onerror = () => img.remove();
          av.appendChild(img);
        }
        const name = document.createElement("span");
        name.style.flex = "1";
        name.style.overflow = "hidden";
        name.style.textOverflow = "ellipsis";
        name.style.whiteSpace = "nowrap";
        name.textContent = cat.name;
        btn.appendChild(av);
        btn.appendChild(name);
        if (cat.viewers > 0) {
          const vBadge = document.createElement("span");
          vBadge.style.fontSize = "11px";
          vBadge.style.color = "#53FC18";
          vBadge.style.fontWeight = "700";
          vBadge.textContent = cat.viewers >= 1000 ? `${(cat.viewers / 1000).toFixed(1).replace(/\.0$/, "")}K` : String(cat.viewers);
          btn.appendChild(vBadge);
        }
        pop.appendChild(btn);
      }
    }

    const head = document.createElement("div");
    head.className = "suggest-head";
    head.textContent = "Canales";
    pop.appendChild(head);

    const top = (items || []).slice(0, 6);
    if (!top.length) {
      const empty = document.createElement("div");
      empty.className = "suggest-head";
      empty.style.fontWeight = "500";
      empty.textContent = "Buscando canales...";
      pop.appendChild(empty);
    } else {
      for (const ch of top) {
        const btn = document.createElement("button");
        btn.className = "suggest-row";
        btn.type = "button";
        btn.dataset.suggestChannel = ch.login || ch.author;

        const av = document.createElement("div");
        av.className = "suggest-avatar";
        av.textContent = (ch.author || "?").charAt(0).toUpperCase();
        if (ch.avatarUrl) {
          const img = document.createElement("img");
          img.className = "avatar-img";
          img.src = ch.avatarUrl;
          img.alt = "";
          img.onerror = () => img.remove();
          av.appendChild(img);
        }
        const name = document.createElement("span");
        name.textContent = ch.author || ch.login;
        btn.appendChild(av);
        btn.appendChild(name);
        if (ch.live) {
          const dot = document.createElement("span");
          dot.className = `suggest-live-dot ${p}`;
          dot.title = "En vivo";
          btn.appendChild(dot);
        }
        pop.appendChild(btn);
      }
    }

    const allBtn = document.createElement("button");
    allBtn.className = "suggest-all-btn";
    allBtn.type = "button";
    allBtn.dataset.action = "submit-live-search";
    allBtn.textContent = "🔍 Mostrar todos los resultados →";
    pop.appendChild(allBtn);
    pop.classList.add("open");
  }

  function renderTopBar() {
    const bar = document.getElementById("top-bar");
    const hideTop = (state.playerOpen && state.playerKind !== "music") || state.fullscreen;
    bar.classList.toggle("hidden", hideTop);
    if (hideTop) return;

    const pObj = state.platform === "tickets"
      ? { id: "tickets", label: "Tickets", color: "#F59E0B" }
      : (SP.PLATFORMS.find((x) => x.id === state.platform) || SP.PLATFORMS[0]);
    const tabs = subtabsFor(state.platform);
    const showSearch = state.platform !== "tickets" && state.platform !== "discord" && state.platform !== "gemini" && state.platform !== "web";
    const isDiscord = state.platform === "discord";
    const isGemini = state.platform === "gemini";
    const isWeb = state.platform === "web";

    let leftControls = "";
    if (tabs.length) {
      leftControls = `<div class="tab-group">${tabs.map((t) => `<button class="subtab-pill ${state.subtab === t ? "active" : ""}" data-subtab="${t}">${t}</button>`).join("")}</div>`;
    } else if (isDiscord) {
      const dcStatus = state.discordLoading
        ? "Conectando..."
        : !state.discordMounted
          ? (state.discordHibernated ? "Hibernado · 0 MB" : "Inactivo · 0 MB")
          : state.discordUnreadCount > 0
            ? `Activo · ${state.discordUnreadCount} sin leer`
            : state.discordHasUnread
              ? "Activo · Mensajes nuevos"
              : "Activo · En línea";
      leftControls = `
        <div class="dc-top-actions">
          <span class="dc-status-pill" id="dc-top-status-pill">${dcStatus}</span>
          ${state.discordMounted
            ? `<button class="subtab-pill" data-action="discord-reload" title="Recargar Discord Web">↻ Recargar</button>
               <button class="subtab-pill" data-action="discord-hibernate" title="Cerrar WebView de Discord para volver a 0 MB sin perder tu sesión">💤 Hibernar (0 MB)</button>`
            : `<button class="subtab-pill active" data-action="discord-open">▶ Abrir Discord</button>`}
        </div>`;
    } else if (isGemini) {
      const gmStatus = state.geminiLoading
        ? "Cargando..."
        : state.geminiMounted
          ? "Activo · En línea"
          : "Apagado · 0 MB";
      leftControls = `
        <div class="dc-top-actions">
          <span class="dc-status-pill">${gmStatus}</span>
          ${state.geminiMounted
            ? `<button class="subtab-pill" data-action="gemini-reload" title="Recargar Gemini Web">↻ Recargar</button>
               <button class="subtab-pill" data-action="gemini-hibernate" title="Cerrar Gemini Web para liberar toda su RAM (0 MB) sin perder tu sesión">✕ Cerrar (0 MB)</button>`
            : `<button class="subtab-pill active" data-action="gemini-open">▶ Abrir Gemini</button>`}
        </div>`;
    } else if (isWeb) {
      const tab = activeWebTab();
      const anyMounted = anyWebMounted();
      const isBookmarked = Boolean(
        tab && tab.url && (state.webBookmarks || []).some((b) => b.url === tab.url)
      );
      leftControls = `
        <div class="web-top-bar">
          <button class="web-nav-btn" type="button" data-action="web-back" title="Atrás" ${tab && tab.mounted ? "" : "disabled"}>←</button>
          <button class="web-nav-btn" type="button" data-action="web-forward" title="Adelante" ${tab && tab.mounted ? "" : "disabled"}>→</button>
          <button class="web-nav-btn ${tab && tab.loading ? "spinning" : ""}" type="button" data-action="web-reload" title="Recargar" ${tab && tab.mounted ? "" : "disabled"}>↻</button>
          <button class="web-nav-btn ${!tab || tab.viewHome ? "active" : ""}" type="button" data-action="web-home" title="Inicio (Favoritos)">⌂</button>
          ${tab && !tab.viewHome
            ? `<form class="web-omni-form" id="web-top-form">
                <input
                  id="web-top-input"
                  class="web-omni-input"
                  type="text"
                  value="${esc(tab.input || "")}"
                  placeholder="Buscar en Google o escribir URL..."
                  autocomplete="off"
                />
              </form>`
            : ""}
          ${tab && tab.mounted && tab.url
            ? `<button class="web-nav-btn ${isBookmarked ? "fav-on" : ""}" type="button" data-action="web-toggle-bookmark" title="${isBookmarked ? "Quitar de favoritos" : "Guardar en favoritos de SwiftPlay"}">${isBookmarked ? "★" : "☆"}</button>`
            : ""}
          <button class="web-nav-btn" type="button" data-open-modal="web-history" title="Historial web (últimas 15)">🕒</button>
          ${anyMounted
            ? `<button class="subtab-pill web-close-pill" type="button" data-action="web-hibernate" title="Cerrar todas las pestañas Web para liberar su RAM (0 MB) manteniendo tus sesiones">✕ 0 MB</button>`
            : ""}
        </div>`;
    } else if (state.platform === "tickets") {
      const tkItems = (state.tickets && state.tickets.items) || [];
      const pend = tkItems.filter((x) => x.status !== "resolved").length;
      const resv = tkItems.filter((x) => x.status === "resolved").length;
      leftControls = `<span class="dc-status-pill">${pend} pendientes · ${resv} resueltos</span>`;
    }

    const acc = state.ytAccount || {};
    const accLabel = acc.authenticated ? (acc.name || "Google") : (state.ytAuthBusy ? "Conectando..." : "Iniciar sesión");
    const accAvatar = acc.authenticated && acc.avatar_url
      ? `<img class="avatar-img" src="${esc(acc.avatar_url)}" alt="" onerror="this.remove()" />`
      : esc((accLabel || "G").charAt(0).toUpperCase());
    const accountChipHtml = acc.authenticated
      ? `<div class="user-chip-wrap">
           <button class="user-chip yt-logged" type="button" data-action="toggle-user-menu" title="${esc(acc.handle || acc.name)}">
             <div class="user-avatar">${accAvatar}</div>
             <span>${esc(accLabel)}</span>
             ${acc.is_premium ? `<span class="yt-prem-badge">Premium</span>` : ""}
           </button>
           <div class="user-menu-pop ${state.userMenuOpen ? "open" : ""}" id="user-menu-pop">
             <div class="user-menu-head">
               <div style="font-size:12.5px;font-weight:700;color:var(--text)">${esc(acc.name || "Google")}</div>
               <div style="font-size:11px;color:var(--muted)">${esc(acc.handle || (acc.is_premium ? "YouTube Premium" : "Sesión protegida DPAPI"))}</div>
             </div>
             <button class="user-menu-btn" type="button" data-action="yt-refresh-account">↻ Sincronizar cuenta y feed</button>
             <button class="user-menu-btn danger" type="button" data-action="yt-logout">Cerrar sesión de Google</button>
           </div>
         </div>`
      : `<div class="user-chip-wrap">
           <button class="user-chip" type="button" data-action="yt-login" title="Iniciar sesión con Google (DPAPI cifrado local)">
             <div class="user-avatar" style="background:#FF0033;color:#FFF">G</div>
             <span>${esc(accLabel)}</span>
           </button>
         </div>`;

    bar.innerHTML = `
      <div class="brand-chip" data-tauri-drag-region>
        ${SP.platformIconSvg(pObj.id, pObj.color || "var(--accent)", 20)}
        <span>${pObj.label}</span>
      </div>
      ${leftControls}
      ${
        showSearch
          ? `<div class="drag-spacer" data-tauri-drag-region></div>
             <div class="search-wrap">
               <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="11" cy="11" r="7"/><path d="M21 21l-4.35-4.35"/></svg>
               <input id="top-search-input" placeholder="Buscar en ${pObj.label}... [Ctrl+L]" value="${state.searchQuery.replace(/"/g, "&quot;")}" autocomplete="off" />
               <button class="search-clear-btn" data-action="clear-search" title="Limpiar" style="display:${state.searchQuery ? "flex" : "none"}">✕</button>
               <div class="search-suggest-pop" id="search-suggest-pop"></div>
             </div>
             <div class="drag-spacer" data-tauri-drag-region></div>`
          : `<div class="drag-spacer" data-tauri-drag-region></div>`
      }
      <div class="top-tools" data-tauri-drag-region>
        <div class="svc-toggle-bar" title="Activar o apagar servicios">
          ${SP.PLATFORMS.map((p) => {
            const on = isServiceEnabled(p.id);
            const clr = p.color || "var(--accent)";
            const ttl = `${p.label}: ${on ? "Activado (clic para apagar)" : "Apagado (clic para activar)"}`;
            return `<button type="button" class="svc-tog ${on ? "on" : "off"}" style="--svc-color:${clr}" data-toggle-svc="${p.id}" title="${esc(ttl)}" aria-label="${esc(ttl)}">${SP.platformIconSvg(p.id, on ? clr : "var(--muted)", 14)}</button>`;
          }).join("")}
        </div>
        <span class="build-ver-pill" id="build-ver-pill" title="Compilación: ${esc(state.appBuildTag || "v0.1.0")}${state.appBuildBranch ? ` (${esc(state.appBuildBranch)})` : ""}">version: ${esc(state.appBuildTag || "v0.1.0")}</span>
        ${accountChipHtml}
        ${SP.views.winControlsHtml()}
      </div>
    `;

    const input = document.getElementById("top-search-input");
    if (input) {
      input.addEventListener("input", (e) => {
        state.searchQuery = e.target.value;
        const clrBtn = input.parentElement && input.parentElement.querySelector(".search-clear-btn");
        if (clrBtn) clrBtn.style.display = state.searchQuery.trim() ? "flex" : "none";
        if (state.platform === "twitch" || state.platform === "kick") {
          const pNow = state.platform;
          const qNow = state.searchQuery.trim();
          state.kickCategoryView = null;
          if (pNow === "kick" && state.subtab === "Categorías") {
            renderSearchSuggestions([]);
            clearTimeout(searchDebounceTimer);
            if (!qNow) {
              ensureKickCategories("", true);
              return;
            }
            searchDebounceTimer = setTimeout(() => ensureKickCategories(qNow, true), 260);
            return;
          }
          if (!qNow) {
            state.searchSuggest = [];
            state.searchSuggestCats = [];
            renderSearchSuggestions([]);
            clearTimeout(searchDebounceTimer);
            ensureLiveFeed(true);
            return;
          }
          renderSearchSuggestions(state.searchSuggest);
          clearTimeout(searchDebounceTimer);
          searchDebounceTimer = setTimeout(async () => {
            try {
              const raw = await tauriInvoke(pNow === "twitch" ? "twitch_search_channels" : "kick_search_channels", { query: qNow });
              if (state.platform !== pNow || state.searchQuery.trim() !== qNow) return;
              const streams = raw && Array.isArray(raw.streams) ? raw.streams.map(normalizeLiveItem) : [];
              const channels = raw && Array.isArray(raw.channels) ? raw.channels.map(normalizeLiveItem) : [];
              state.searchSuggestCats = pNow === "kick" && raw && Array.isArray(raw.categories) ? raw.categories : [];
              const merged = [];
              const seenL = new Set();
              for (const x of [...channels, ...streams]) {
                if (!seenL.has(x.login)) {
                  seenL.add(x.login);
                  merged.push(x);
                }
              }
              state.searchSuggest = merged;
              renderSearchSuggestions(state.searchSuggest);
            } catch (_) {}
          }, 260);
          return;
        }
        if (state.platform === "youtube" && state.subtab !== "Historial") {
          const qNow = state.searchQuery.trim();
          state.channelView = null;
          clearTimeout(searchDebounceTimer);
          if (!qNow) {
            state.ytSearch = { query: "", loading: false, error: "", videos: [], channels: [], reqSeq: state.ytSearch.reqSeq };
            renderContent(true);
            return;
          }
          searchDebounceTimer = setTimeout(() => searchYoutube(qNow), 420);
          return;
        }
        if (state.platform === "ytmusic") {
          const qNow = state.searchQuery.trim();
          if (state.playerOpen && state.playerKind === "music") {
            state.autoMinimizedMusic = null;
            state.playerOpen = false;
          }
          state.ytmPlaylistView = null;
          state.ytmArtistView = null;
          clearTimeout(searchDebounceTimer);
          if (!qNow) {
            state.ytmSearch = { query: "", loading: false, error: "", tracks: [], collections: [], artists: [], reqSeq: state.ytmSearch.reqSeq };
            renderBottomBar();
            renderContent(true);
            return;
          }
          renderBottomBar();
          searchDebounceTimer = setTimeout(() => searchYtm(qNow), 360);
          return;
        }
        renderContent(true);
      });

      input.addEventListener("keydown", (e) => {
        if (e.key === "Enter" && (state.platform === "twitch" || state.platform === "kick")) {
          e.preventDefault();
          const pop = document.getElementById("search-suggest-pop");
          if (pop) pop.classList.remove("open");
          state.channelView = null;
          state.kickCategoryView = null;
          state.pages[state.platform] = 0;
          ensureLiveFeed(true);
        } else if (e.key === "Enter" && state.platform === "youtube") {
          e.preventDefault();
          clearTimeout(searchDebounceTimer);
          state.channelView = null;
          state.subtab = "Inicio";
          const qNow = state.searchQuery.trim();
          if (qNow) searchYoutube(qNow);
          else renderContent(true);
        } else if (e.key === "Enter" && state.platform === "ytmusic") {
          e.preventDefault();
          clearTimeout(searchDebounceTimer);
          if (state.playerOpen && state.playerKind === "music") {
            state.autoMinimizedMusic = null;
            state.playerOpen = false;
            renderBottomBar();
          }
          state.ytmPlaylistView = null;
          state.ytmArtistView = null;
          const qNow = state.searchQuery.trim();
          searchYtm(qNow);
        }
      });
    }
  }

  function renderContent(animate) {
    const area = document.getElementById("content-area");
    const pip = document.getElementById("sp-mini-pip");
    const pipStage = document.getElementById("sp-mini-pip-stage");
    const curVid = area.querySelector("#sp-live-video");
    const inVideoPlayer = state.playerOpen && state.playerKind !== "music";
    let minimizeFromRect = null;
    let expandFromRect = null;

    if (curVid && pipStage && !inVideoPlayer) {
      const stageFrom = document.getElementById("video-stage");
      if (stageFrom) minimizeFromRect = stageFrom.getBoundingClientRect();
      pipStage.appendChild(curVid);
    } else if (inVideoPlayer && pip && !pip.classList.contains("hidden")) {
      expandFromRect = pip.getBoundingClientRect();
    } else if (curVid && pipStage) {
      pipStage.appendChild(curVid);
    }

    const fullBleed = state.playerOpen || state.platform === "discord" || state.platform === "web";
    const isYtm = state.playerOpen ? state.playerKind === "music" : state.platform === "ytmusic";
    area.classList.toggle("no-pad", fullBleed);
    area.classList.toggle("is-ytmusic", isYtm);

    if (state.playerOpen) {
      area.innerHTML = safeRender(
        state.playerKind === "music" ? "Reproductor YT Music" : "Reproductor de video",
        () => SP.views.renderPlayerView(state, animate)
      );
      state.musicCoverAnimateOnce = false;
      state.musicQueueAnimateOnce = false;
      const stage = document.getElementById("video-stage");
      if (pipStage && state.playerKind !== "music") {
        const parked = pipStage.querySelector("#sp-live-video");
        if (parked && stage) {
          const ph = stage.querySelector("#sp-live-video");
          if (ph) ph.replaceWith(parked);
          else stage.appendChild(parked);
          syncVideoElementState();
        }
      }
      updateMiniPipVisibility();
      if (expandFromRect && stage) {
        runFlipMorph(stage, expandFromRect, stage.getBoundingClientRect(), 280);
      } else if (minimizeFromRect && pip && !pip.classList.contains("hidden")) {
        runFlipMorph(pip, minimizeFromRect, pip.getBoundingClientRect(), 270);
      }
      syncAllOverlays(false);
      return;
    }

    updateMiniPipVisibility();
    if (minimizeFromRect && pip && !pip.classList.contains("hidden")) {
      runFlipMorph(pip, minimizeFromRect, pip.getBoundingClientRect(), 270);
    }

    if (state.platform === "ytmusic") {
      area.innerHTML = safeRender("YT Music", () => SP.views.renderMusic(state, animate), "reload-ytm");
    } else if (state.platform === "discord") {
      area.innerHTML = safeRender("Discord", () => SP.views.renderDiscord(state), "discord-reload");
    } else if (state.platform === "gemini") {
      area.innerHTML = safeRender("Gemini", () => SP.views.renderGemini(state), "gemini-reload");
    } else if (state.platform === "web") {
      area.innerHTML = safeRender("Web", () => SP.views.renderWeb(state), "web-home");
    } else if (state.platform === "tickets") {
      area.innerHTML = safeRender("Tickets", () => SP.views.renderTickets(state), "tickets-reload");
    } else {
      area.innerHTML = safeRender(state.platform || "Video", () => SP.views.renderVideoOrLive(state, animate));
    }
    requestAnimationFrame(() => syncAllOverlays(false));
  }

  function ensureDiscordEventListeners() {
    if (discordListenersReady) return;
    const evApi = window.__TAURI__ && window.__TAURI__.event;
    if (!evApi || !evApi.listen) return;
    discordListenersReady = true;
    evApi.listen("discord-status", (ev) => {
      const d = ev && ev.payload;
      if (!d) return;
      state.discordTitle = String(d.title || "");
      state.discordUnreadCount = Number(d.unread_count || 0);
      state.discordHasUnread = Boolean(d.has_unread);
      const onDiscordVisible = state.platform === "discord" && !state.playerOpen && !state.discordHibernated;
      if (state.discordUnreadCount > 0 || state.discordHasUnread) {
        if (!onDiscordVisible) {
          state.alerts.add("discord");
          renderRail();
        }
      } else if (state.alerts.has("discord")) {
        state.alerts.delete("discord");
        renderRail();
      }
      const pill = document.getElementById("dc-top-status-pill");
      if (pill && state.discordMounted) {
        pill.textContent = state.discordUnreadCount > 0
          ? `Activo · ${state.discordUnreadCount} sin leer`
          : state.discordHasUnread
            ? "Activo · Mensajes nuevos"
            : "Activo · En línea";
      }
    });
  }

  function getDiscordRect() {
    return getContentAreaRect();
  }

  const overlayManager = createOverlayManager();

  function syncAllOverlays(forceSync = false) {
    overlayManager.syncAll(forceSync);
  }

  let ytmAudioBgSeq = 0;
  let ytmAudioBgListenerBound = false;
  const ytmAudioBgPending = new Map();

  function invokeYtmResolveAudio(videoId, forceRefresh = false) {
    const evApi = window.__TAURI__ && window.__TAURI__.event;
    if (!evApi || !evApi.listen) {
      return tauriInvoke("ytm_resolve_audio", { videoId, forceRefresh: Boolean(forceRefresh) });
    }
    if (!ytmAudioBgListenerBound) {
      ytmAudioBgListenerBound = true;
      evApi.listen("ytm-audio-resolved", (ev) => {
        const p = ev && ev.payload;
        if (!p || !p.req_id) return;
        const entry = ytmAudioBgPending.get(p.req_id);
        if (!entry) return;
        ytmAudioBgPending.delete(p.req_id);
        clearTimeout(entry.timer);
        if (p.ok && p.stream) entry.resolve(p.stream);
        else entry.reject(new Error(String(p.error || "No se pudo cargar el audio.")));
      });
    }
    return new Promise((resolve, reject) => {
      const reqId = ++ytmAudioBgSeq;
      const timer = setTimeout(() => {
        if (!ytmAudioBgPending.has(reqId)) return;
        ytmAudioBgPending.delete(reqId);
        reject(new Error("Tiempo de espera agotado al preparar YouTube Music."));
      }, 22000);
      ytmAudioBgPending.set(reqId, { resolve, reject, timer });
      tauriInvoke("ytm_resolve_audio_bg", {
        reqId,
        videoId,
        forceRefresh: Boolean(forceRefresh),
      }).catch((err) => {
        const entry = ytmAudioBgPending.get(reqId);
        if (!entry) return;
        ytmAudioBgPending.delete(reqId);
        clearTimeout(entry.timer);
        entry.reject(err);
      });
    });
  }

  const dcUiTrace = uiTrace;

  window.addEventListener("error", (ev) => {
    dcUiTrace(`JS_ERR: ${ev && ev.message} @ ${ev && ev.lineno}:${ev && ev.colno}`);
  });
  window.addEventListener("unhandledrejection", (ev) => {
    const r = ev && ev.reason;
    dcUiTrace(`PROMISE_ERR: ${r && r.message ? r.message : String(r || "")}`);
  });

  overlayManager.register("discord", {
    shouldShow: () =>
      state.platform === "discord" &&
      !state.playerOpen &&
      !state.modal &&
      !state.userMenuOpen &&
      !state.fullscreen &&
      !state.discordHibernated,
    isMounted: () => Boolean(state.discordMounted),
    isLoading: () => Boolean(state.discordLoading),
    getRect: () => getContentAreaRect(),
    onOpen: (rect) => {
      ensureDiscordEventListeners();
      state.discordLoading = true;
      state.discordError = "";
      renderTopBar();
      if (state.platform === "discord") renderContent(false);
      tauriInvoke("discord_open", { ...rect, visible: true })
        .then(() => {
          state.discordLoading = false;
          state.discordMounted = true;
          overlayManager.invalidate("discord");
          renderTopBar();
          requestAnimationFrame(() => overlayManager.syncAll(true));
        })
        .catch((err) => {
          state.discordLoading = false;
          state.discordMounted = false;
          overlayManager.invalidate("discord");
          state.discordError = String(err || "No se pudo abrir Discord");
          if (state.platform === "discord") renderAll(false);
        });
    },
    onShow: (rect) => {
      ensureDiscordEventListeners();
      tauriInvoke("discord_set_bounds", { ...rect, visible: true })
        .then((ok) => {
          if (ok === false) {
            state.discordMounted = false;
            state.discordLoading = false;
            overlayManager.invalidate("discord");
            overlayManager.open("discord");
          }
        })
        .catch(() => overlayManager.invalidate("discord"));
    },
    onHide: () => {
      tauriInvoke("discord_set_bounds", { x: 0, y: 0, width: 100, height: 100, visible: false })
        .catch(() => overlayManager.invalidate("discord"));
    },
  });

  function syncDiscordOverlay(openIfNeeded = false, forceSync = false) {
    overlayManager.syncOne("discord", { openIfNeeded, forceSync });
  }

  function createWebTab(slot) {
    return {
      slot,
      url: "",
      title: "",
      input: "",
      mounted: false,
      loading: false,
      error: "",
      viewHome: true,
    };
  }

  function activeWebTab() {
    return (
      state.webTabs.find((t) => t.slot === state.activeWebTabSlot) ||
      state.webTabs[0] ||
      null
    );
  }

  function getWebTab(slot) {
    const n = Number(slot);
    return state.webTabs.find((t) => t.slot === n) || null;
  }

  function anyWebMounted() {
    return state.webTabs.some((t) => t.mounted);
  }

  function nextFreeWebSlot() {
    return [0, 1, 2].find((s) => !state.webTabs.some((t) => t.slot === s));
  }

  function getWebRect() {
    const slotEl = document.getElementById("web-host-slot");
    if (slotEl) {
      const r = slotEl.getBoundingClientRect();
      if (r.width >= 50 && r.height >= 50) {
        return {
          x: Math.max(0, Math.round(r.left)),
          y: Math.max(0, Math.round(r.top)),
          width: Math.max(0, Math.round(r.width)),
          height: Math.max(0, Math.round(r.height)),
        };
      }
    }
    const base = getDiscordRect();
    return {
      x: base.x,
      y: base.y + 30,
      width: base.width,
      height: Math.max(0, base.height - 30),
    };
  }

  function webTabDisplayLabel(tab) {
    if (!tab) return "Nueva pestaña";
    const t = (tab.title || "").trim();
    if (t) return t;
    if (tab.url) {
      try {
        return new URL(tab.url).hostname.replace(/^www\./i, "");
      } catch (_) {
        return tab.url;
      }
    }
    return "Nueva pestaña";
  }

  function updateWebLoadingUi() {
    if (state.platform !== "web") return;
    const active = activeWebTab();
    const reloadBtn = document.querySelector('[data-action="web-reload"]');
    if (reloadBtn) reloadBtn.classList.toggle("spinning", Boolean(active && active.loading));
    const loadBar = document.getElementById("web-load-bar");
    if (loadBar) {
      loadBar.classList.toggle("active", Boolean(active && active.loading && !active.viewHome));
    }
    document.querySelectorAll(".web-tab[data-slot]").forEach((el) => {
      const t = getWebTab(el.dataset.slot);
      const ind = el.querySelector(".web-tab-ind");
      if (ind && t) {
        ind.className = `web-tab-ind ${t.loading ? "is-loading" : t.mounted ? "is-live" : ""}`;
      }
    });
  }

  function updateWebTabTitleDom(tab) {
    if (state.platform !== "web" || !tab) return;
    const labelEl = document.querySelector(`.web-tab[data-slot="${tab.slot}"] .web-tab-title`);
    if (labelEl) labelEl.textContent = webTabDisplayLabel(tab);
  }

  function resolveWebTarget(raw) {
    const q = String(raw || "").trim();
    if (!q) return "";
    if (/^https?:\/\//i.test(q)) return q;
    if (!/\s/.test(q) && (/^localhost(:\d+)?(\/|$)/i.test(q) || /^(\d{1,3}\.){3}\d{1,3}/.test(q) || /\.[a-z]{2,}(\/|$)/i.test(q))) {
      return `https://${q}`;
    }
    return `https://www.google.com/search?q=${encodeURIComponent(q)}`;
  }

  function normalizeWebHistoryKey(rawUrl) {
    try {
      const u = new URL(rawUrl);
      if (u.hostname.includes("google.") && u.pathname === "/search") return "";
      if (u.hostname.startsWith("accounts.google.")) return "";
      return `${u.origin}${u.pathname}`.replace(/\/+$/, "");
    } catch {
      return "";
    }
  }

  function recordWebHistory(url, title) {
    if (!url || !/^https?:\/\//i.test(url)) return;
    const key = normalizeWebHistoryKey(url);
    if (!key) return;
    let fallbackHost = url;
    try {
      fallbackHost = new URL(url).hostname.replace(/^www\./i, "");
    } catch (_) {}
    const cleanTitle = (title || "").trim() || fallbackHost;
    const list = Array.isArray(state.webHistory) ? state.webHistory.slice() : [];
    const filtered = list.filter((item) => normalizeWebHistoryKey(item.url) !== key);
    filtered.unshift({ title: cleanTitle, url, visited_at: Math.floor(Date.now() / 1000) });
    state.webHistory = filtered.slice(0, 15);
    scheduleSaveState();
  }

  function openWebUrl(raw) {
    const target = resolveWebTarget(raw);
    if (!target) return;
    let tab = activeWebTab();
    if (!tab) {
      tab = createWebTab(0);
      state.webTabs = [tab];
      state.activeWebTabSlot = 0;
    }
    tab.error = "";
    tab.url = target;
    tab.input = target;
    tab.viewHome = false;
    if (!tab.mounted) {
      syncWebOverlay(true, target);
    } else {
      tab.loading = true;
      renderTopBar();
      renderContent(false);
      updateWebLoadingUi();
      requestAnimationFrame(() => syncWebOverlay(false));
      tauriInvoke("web_navigate", { tabId: tab.slot, url: target }).catch((err) => {
        tab.loading = false;
        tab.error = String(err || "No se pudo navegar");
        tab.viewHome = true;
        if (state.platform === "web") renderAll(false);
      });
    }
  }

  overlayManager.register("web", {
    shouldShow: () => {
      const tab = activeWebTab();
      return (
        state.platform === "web" &&
        !state.playerOpen &&
        !state.modal &&
        !state.userMenuOpen &&
        !state.fullscreen &&
        Boolean(tab) &&
        !tab.viewHome
      );
    },
    isMounted: () => anyWebMounted(),
    isActiveMounted: () => {
      const tab = activeWebTab();
      return Boolean(tab && tab.mounted);
    },
    isLoading: () => {
      const tab = activeWebTab();
      return Boolean(tab && tab.loading);
    },
    getRect: () => getWebRect(),
    getSigExtra: () => {
      const tab = activeWebTab();
      return tab ? String(tab.slot) : "";
    },
    onOpen: (rect, opts) => {
      const tab = activeWebTab();
      if (!tab) return;
      const initialUrl = (opts && opts.initialUrl) || "";
      tab.loading = true;
      tab.error = "";
      renderTopBar();
      if (state.platform === "web") renderContent(false);
      const openingSlot = tab.slot;
      tauriInvoke("web_open", {
        tabId: openingSlot,
        url: initialUrl || tab.url || null,
        ...rect,
        visible: true,
      })
        .then(() => {
          const cur = getWebTab(openingSlot);
          if (!cur) return;
          cur.mounted = true;
          cur.loading = false;
          overlayManager.invalidate("web");
          renderTopBar();
          if (state.platform === "web") {
            renderContent(false);
            updateWebLoadingUi();
            requestAnimationFrame(() => overlayManager.syncAll(true));
          }
        })
        .catch((err) => {
          const cur = getWebTab(openingSlot);
          if (!cur) return;
          cur.loading = false;
          cur.mounted = false;
          cur.viewHome = true;
          overlayManager.invalidate("web");
          cur.error = String(err || "No se pudo abrir la web");
          if (state.platform === "web") renderAll(false);
        });
    },
    onShow: (rect) => {
      const tab = activeWebTab();
      if (!tab || !tab.mounted) return;
      tauriInvoke("web_set_bounds", { tabId: tab.slot, ...rect, visible: true })
        .catch(() => overlayManager.invalidate("web"));
    },
    onHide: () => {
      if (!anyWebMounted()) return;
      tauriInvoke("web_hide_all").catch(() => overlayManager.invalidate("web"));
    },
  });

  function syncWebOverlay(openIfNeeded = false, initialUrl = "", forceSync = false) {
    overlayManager.syncOne("web", { openIfNeeded, initialUrl, forceSync });
  }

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
        requestAnimationFrame(() => overlayManager.syncAll(true));
      } else {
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
      tauriInvoke("gemini_open", { ...rect, visible: true }).catch((err) => {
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

  function autoConnectDiscordBackground() {
    if (!isServiceEnabled("discord") || !state.discordAutoConnect || state.discordMounted || state.discordLoading || state.discordHibernated) {
      return;
    }
    ensureDiscordEventListeners();
    const shouldShowNow =
      state.platform === "discord" &&
      !state.playerOpen &&
      !state.modal &&
      !state.userMenuOpen &&
      !state.fullscreen;
    const rect = shouldShowNow ? getDiscordRect() : { x: 0, y: 0, width: 800, height: 600 };
    state.discordLoading = true;
    state.discordError = "";
    if (state.platform === "discord") renderTopBar();
    tauriInvoke("discord_open", { ...rect, visible: shouldShowNow })
      .then(() => {
        state.discordLoading = false;
        state.discordMounted = true;
        overlayManager.invalidate("discord");
        renderTopBar();
        requestAnimationFrame(() => syncAllOverlays(true));
      })
      .catch(() => {
        state.discordLoading = false;
      });
  }

  function renderBottomBar() {
    const bar = document.getElementById("bar-slim");
    const show = state.musicActive && Boolean(state.playingMusic) && (!state.playerOpen || state.playerKind === "music") && !state.fullscreen;
    const wasHidden = bar.classList.contains("hidden");
    const visibilityChanged = wasHidden !== !show;
    bar.classList.toggle("hidden", !show);
    if (!show) {
      updatePipPeekVisibility();
      if (visibilityChanged) requestAnimationFrame(() => syncAllOverlays(false));
      return;
    }

    const item = state.playingMusic;
    const shownVol = state.musicMuted ? 0 : state.musicVolume;
    const reopenItem = !state.playingVideo ? state.lastClosedVideo : null;
    const seekPct = state.musicDurSec > 0
      ? Math.max(0, Math.min(1000, Math.round((state.musicCurTime / state.musicDurSec) * 1000)))
      : 0;
    const barImg = item.thumbUrl
      ? `<img class="music-art-img" src="${esc(item.thumbUrl)}" alt="" onerror="this.remove()" />`
      : "";

    const wpRo = isWpGuestReadOnly();
    bar.innerHTML = `
      <div class="bar-deck" data-action="reopen-music-deck" title="Abrir/minimizar YT Music [R]">
        <div class="bar-art" style="background:${esc(item.bg || "var(--surface2)")}">${barImg}${SP.platformIconSvg("ytmusic", "rgba(255,255,255,0.45)", 18)}</div>
        <div class="bar-meta">
          <div class="bar-title">${esc(item.title)}</div>
          <div class="bar-sub">YT Music · ${item.author && item.author.toLowerCase() !== "youtube music" ? `<span class="ytm-inline-artist" data-open-ytm-artist="${esc(item.artistId || "")}" data-ytm-artist-name="${esc(item.author)}" data-ytm-artist-vid="${esc(item.id)}" title="Ver perfil de ${esc(item.author)}">${esc(item.author)}</span>` : esc(item.author)}</div>
        </div>
      </div>
      <div class="bar-controls">
        <button class="subtab-pill" data-action="prev-music" title="${wpRo ? "Solo escuchar" : "Anterior"}" ${wpRo ? "disabled" : ""}>⏮</button>
        <button class="bar-play-btn" data-action="toggle-music-play" title="${wpRo ? "Solo escuchar" : "Pausar / Reanudar"}" ${wpRo ? "disabled" : ""}>${state.musicPaused ? "▶" : "⏸"}</button>
        <button class="subtab-pill" data-action="next-music" title="${wpRo ? "Solo escuchar" : "Siguiente"}" ${wpRo ? "disabled" : ""}>⏭</button>
        <span id="bar-music-cur" style="font-size:11px;color:var(--muted);min-width:34px;font-variant-numeric:tabular-nums">${fmtMusicTime(state.musicCurTime)}</span>
        <input class="seek-slider" type="range" min="0" max="1000" value="${seekPct}" data-seek="music" style="--range-pct:${(seekPct / 10).toFixed(1)}%" ${wpRo ? "disabled" : ""} />
        <span id="bar-music-dur" style="font-size:11px;color:var(--muted);font-variant-numeric:tabular-nums">${esc(state.musicDurSec > 0 ? fmtMusicTime(state.musicDurSec) : (item.dur || "0:00"))}</span>
      </div>
      <div class="bar-right">
        <div class="vol-wrap" title="Rueda del ratón: 1% → 3% → 5% dinámico">
          <button class="dc-icon-btn" data-action="toggle-music-mute">${shownVol === 0 ? "🔇" : "🔊"}</button>
          <input class="vol-slider" type="range" min="0" max="100" value="${shownVol}" data-vol="music" style="--range-pct:${shownVol}%" />
          <span class="vol-pct" id="bar-vol-pct">${shownVol}%</span>
        </div>
        ${reopenItem ? `
          <div class="bar-pip-reopen" title="Volver a abrir ${esc(reopenItem.author || reopenItem.title)}">
            <button class="bar-pip-reopen-main" data-action="reopen-closed-pip">↺ ${esc(reopenItem.author || reopenItem.login || "Directo")}</button>
            <button class="bar-pip-reopen-x" data-action="dismiss-closed-pip" title="Descartar">✕</button>
          </div>` : ""}
      </div>
    `;
    updatePipPeekVisibility();
    if (visibilityChanged) requestAnimationFrame(() => syncAllOverlays(false));
  }

  function ensureGlobalEventListeners() {
    if (globalHkListenersReady) return;
    const evApi = window.__TAURI__ && window.__TAURI__.event;
    if (!evApi || !evApi.listen) return;
    globalHkListenersReady = true;

    evApi.listen("global-hotkey", (ev) => {
      const act = ev && ev.payload && ev.payload.action;
      if (!act) return;
      if (act === "music_toggle") {
        if (isWpGuestReadOnly()) return showWpToast("Modo Solo escuchar activo.");
        if (state.playingMusic) {
          state.musicPaused = !state.musicPaused;
          syncMusicElementState();
        } else {
          const homeTracks = ((state.ytmHome && state.ytmHome.shelves) || [])
            .flatMap((s) => s.items || [])
            .filter((x) => x && x.id);
          if (homeTracks.length) resolveAndPlayMusic(homeTracks[0]);
        }
      } else if (act === "music_next") {
        stepMusic(1);
      } else if (act === "music_prev") {
        stepMusic(-1);
      }
    });

    evApi.listen("update-build-progress", (ev) => {
      const p = ev && ev.payload;
      if (!p) return;
      state.updateBuilding = Boolean(p.building);
      state.updateProgress = Number(p.pct || 0);
      state.updatePhase = String(p.phase || "");
      state.updateError = String(p.error || "");
      if (p.ready) {
        state.updateReady = true;
        state.updateSource = "local";
        playSoftChime();
        tauriInvoke("send_native_notification", {
          title: "Actualización lista",
          body: "La compilación terminó. Haz clic en ↺ en la barra izquierda para reiniciar.",
        }).catch(() => {});
      } else if (p.error) {
        showWpToast(`Error al compilar: ${p.error}`);
      }
      renderRail();
    });

    evApi.listen("wp-status", (ev) => {
      const p = ev && ev.payload;
      if (!p) return;
      state.watchparty.connected = Boolean(p.connected);
      state.watchparty.connecting = Boolean(p.connecting);
      state.watchparty.error = String(p.error || "");
      if (p.code) state.watchparty.myCode = String(p.code);
      if (state.watchparty.connected || !state.watchparty.connecting) stopWpStatusPoll();
      if (isWpPanelVisible()) {
        rerenderMusicWpSafe();
      }
    });

    evApi.listen("wp-friends", (ev) => {
      const p = ev && ev.payload;
      if (!p || !Array.isArray(p.friends)) return;
      state.watchparty.friendsLive = p.friends;
      let changedNames = false;
      p.friends.forEach((lf) => {
        const local = (state.watchparty.friends || []).find((x) => x.code === lf.code);
        if (local && lf.name && lf.name !== local.name && lf.name !== lf.code) {
          local.name = lf.name;
          changedNames = true;
        }
      });
      if (changedNames) scheduleSaveState();
      if ((state.platform === "ytmusic" && state.subtab === "Escuchar juntos") || (state.playerOpen && state.playerKind === "music" && state.ytmRightTab === "watchparty")) {
        rerenderMusicWpSafe();
      }
    });

    evApi.listen("wp-friend-update", (ev) => {
      const f = ev && ev.payload && ev.payload.friend;
      if (!f || !f.code) return;
      const list = Array.isArray(state.watchparty.friendsLive) ? state.watchparty.friendsLive.slice() : [];
      const idx = list.findIndex((x) => x.code === f.code);
      if (idx >= 0) list[idx] = f;
      else list.push(f);
      state.watchparty.friendsLive = list;
      const local = (state.watchparty.friends || []).find((x) => x.code === f.code);
      if (local && f.name && f.name !== local.name && f.name !== f.code) {
        local.name = f.name;
        scheduleSaveState();
      }
      if ((state.platform === "ytmusic" && state.subtab === "Escuchar juntos") || (state.playerOpen && state.playerKind === "music" && state.ytmRightTab === "watchparty")) {
        rerenderMusicWpSafe();
      }
    });

    evApi.listen("wp-party-state", (ev) => {
      if (ev && ev.payload) applyRemotePartyState(ev.payload);
    });

    evApi.listen("wp-party-members", (ev) => {
      const p = ev && ev.payload;
      if (!p || p.deck !== "music") return;
      const wp = state.watchparty;
      const hostCode = String(p.host_code || "").trim().toUpperCase();
      const members = Array.isArray(p.members) ? p.members : [];
      if (hostCode && hostCode === wp.myCode) {
        const prevRo = isWpGuestReadOnly();
        if (members.length > 1) {
          wp.partyHostCode = wp.myCode;
          wp.partyHostName = getWpLocalDisplayName();
          wp.partyAllowGuestControl = p.allow_guest_control !== false;
          wp.partyMembers = members;
        } else if (wp.partyHostCode === wp.myCode) {
          wp.partyHostCode = "";
          wp.partyHostName = "";
          wp.partyMembers = [];
          wp.partyRev = 0;
        }
        if (prevRo !== isWpGuestReadOnly()) renderBottomBar();
        if (isWpPanelVisible()) rerenderMusicWpSafe();
        return;
      }
      if (wp.partyHostCode && hostCode === wp.partyHostCode) {
        const prevRo = isWpGuestReadOnly();
        wp.partyAllowGuestControl = p.allow_guest_control !== false;
        wp.partyMembers = members;
        if (prevRo !== isWpGuestReadOnly()) renderBottomBar();
        if (isWpPanelVisible()) rerenderMusicWpSafe();
      }
    });

    evApi.listen("wp-notice", (ev) => {
      const msg = ev && ev.payload && ev.payload.message;
      if (msg) showWpToast(msg);
    });

    evApi.listen("wp-lookup-result", (ev) => {
      const p = ev && ev.payload;
      if (!p || !p.code) return;
      const code = String(p.code).trim().toUpperCase();
      if (p.found) {
        const list = Array.isArray(state.watchparty.friendsLive) ? state.watchparty.friendsLive.slice() : [];
        const idx = list.findIndex((x) => x && String(x.code || "").trim().toUpperCase() === code);
        const prev = idx >= 0 ? list[idx] : {};
        const nextEntry = {
          ...prev,
          code,
          name: p.name ? String(p.name) : (prev.name || code),
          avatar_url: p.avatar_url !== undefined ? String(p.avatar_url || "") : (prev.avatar_url || ""),
          status: p.status ? String(p.status) : (prev.status || "active"),
        };
        if (idx >= 0) list[idx] = nextEntry;
        else list.push(nextEntry);
        state.watchparty.friendsLive = list;

        const local = (state.watchparty.friends || []).find((x) => String(x.code || "").trim().toUpperCase() === code);
        if (local && p.name && p.name !== local.name) {
          local.name = String(p.name);
          scheduleSaveState();
        }
        if (isWpPanelVisible()) {
          rerenderMusicWpSafe();
        }
      } else {
        showWpToast(`No se encontró ningún usuario con el código ${code}.`);
      }
    });

    evApi.listen("web-loading", (ev) => {
      const p = ev && ev.payload;
      if (!p) return;
      const tab = getWebTab(p.tabId);
      if (!tab) return;
      const loading = Boolean(p.loading);
      if (tab.loading === loading) return;
      tab.loading = loading;
      if (state.platform === "web") {
        updateWebLoadingUi();
      }
    });

    evApi.listen("web-nav", (ev) => {
      const p = ev && ev.payload;
      const url = p && p.url;
      if (!url || !/^https?:\/\//i.test(url)) return;
      const tab = getWebTab(p.tabId);
      if (!tab) return;
      tab.url = url;
      tab.input = url;
      updateWebTabTitleDom(tab);
      if (state.platform === "web" && tab.slot === state.activeWebTabSlot) {
        const inp = document.getElementById("web-top-input");
        if (inp && document.activeElement !== inp) inp.value = url;
      }
    });

    evApi.listen("web-meta", (ev) => {
      const p = ev && ev.payload;
      if (!p || !p.url || !/^https?:\/\//i.test(p.url)) return;
      const tab = getWebTab(p.tabId);
      if (!tab) return;
      tab.url = p.url;
      tab.title = p.title || "";
      tab.input = p.url;
      tab.loading = false;
      recordWebHistory(p.url, p.title || "");
      updateWebTabTitleDom(tab);
      if (state.platform === "web") {
        updateWebLoadingUi();
        if (tab.slot === state.activeWebTabSlot) {
          const inp = document.getElementById("web-top-input");
          if (inp && document.activeElement !== inp) inp.value = p.url;
          const favBtn = document.querySelector('[data-action="web-toggle-bookmark"]');
          if (favBtn) {
            const on = (state.webBookmarks || []).some((b) => b.url === p.url);
            favBtn.classList.toggle("fav-on", on);
            favBtn.textContent = on ? "★" : "☆";
          }
        }
      }
    });

    evApi.listen("discord-key", (ev) => {
      const key = ev && ev.payload && ev.payload.key;
      if (!key) return;
      if (state.modal || state.fullscreen || state.playerOpen || (state.platform !== "discord" && state.platform !== "gemini" && state.platform !== "web")) return;
      if (key === "tab" || key === "shift_tab") {
        const rot = getEnabledRotationPlatforms();
        if (rot.length <= 1) return;
        const idx = Math.max(0, rot.indexOf(state.platform));
        const next = rot[(idx + (key === "shift_tab" ? -1 : 1) + rot.length) % rot.length];
        switchPlatform(next, true);
        try { window.focus(); } catch (_) {}
      } else if (key === "t" && state.platform === "discord") {
        toggleTheater();
        try { window.focus(); } catch (_) {}
      } else if (key === "r") {
        toggleMusicPlayer();
        try { window.focus(); } catch (_) {}
      } else if (key === "escape" && state.discordTheater && state.platform === "discord") {
        state.discordTheater = false;
        document.body.classList.remove("dc-theater");
        requestAnimationFrame(() => syncDiscordOverlay(false));
      }
    });

    evApi.listen("discord-notify", (ev) => {
      if (ev && ev.payload) showDiscordToast(ev.payload);
    });
  }

  function applyGlobalHotkeysToBackend() {
    tauriInvoke("update_global_hotkeys", { cfg: state.globalHotkeys }).catch(() => {});
  }

  function buildModifierPrefix(e) {
    const parts = [];
    if (e.ctrlKey) parts.push("Ctrl");
    if (e.altKey) parts.push("Alt");
    if (e.shiftKey) parts.push("Shift");
    if (e.metaKey) parts.push("Win");
    return parts;
  }

  function formatCapturedKey(e) {
    const k = e.key;
    const modOnly = ["Control", "Shift", "Alt", "Meta", "AltGraph"].includes(k);
    if (modOnly) return "";
    const parts = buildModifierPrefix(e);
    let mainKey = "";
    const code = e.code || "";
    if (code.startsWith("Numpad") && /^Numpad[0-9]$/.test(code)) {
      mainKey = code;
    } else if (/^F([1-9]|1[0-9]|2[0-4])$/i.test(k)) {
      mainKey = k.toUpperCase();
    } else if (/^[a-z0-9]$/i.test(k)) {
      mainKey = k.toUpperCase();
    } else if (k === " ") {
      mainKey = "Space";
    } else if (["Insert", "Delete", "Home", "End", "PageUp", "PageDown", "Pause", "Tab"].includes(k)) {
      mainKey = k;
    } else if (["ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight"].includes(k)) {
      mainKey = k.replace("Arrow", "");
    } else if (k === "MediaPlayPause") {
      mainKey = "MediaPlayPause";
    } else if (k === "MediaTrackNext") {
      mainKey = "MediaNext";
    } else if (k === "MediaTrackPrevious") {
      mainKey = "MediaPrev";
    }
    if (!mainKey) return "";
    return [...parts, mainKey].join("+");
  }

  function formatCapturedMouse(e) {
    const btnMap = { 1: "Mouse3", 3: "Mouse4", 4: "Mouse5" };
    const mb = btnMap[e.button];
    if (!mb) return "";
    return [...buildModifierPrefix(e), mb].join("+");
  }

  function renderModal() {
    const backdrop = document.getElementById("modal-backdrop");
    const box = document.getElementById("modal-box");
    backdrop.classList.toggle("open", Boolean(state.modal));
    syncDiscordOverlay(false);
    if (!state.modal) {
      state.recordingHotkey = null;
      return;
    }

    if (state.modal === "web-history") {
      const hist = Array.isArray(state.webHistory) ? state.webHistory.slice(0, 15) : [];
      const hostOf = (rawUrl) => {
        try { return new URL(rawUrl).hostname.replace(/^www\./i, ""); } catch { return rawUrl || ""; }
      };
      box.innerHTML = `
        <div class="modal-head">
          <span>Historial web (${hist.length}/15)</span>
          <div style="display:flex;gap:8px;align-items:center">
            ${hist.length ? `<button class="subtab-pill" type="button" data-action="web-clear-history" style="color:#FF6B81">🗑 Borrar todo</button>` : ""}
            <button class="subtab-pill" data-close-modal="1">Cerrar</button>
          </div>
        </div>
        ${hist.length
          ? `<div class="web-hist-modal-list">
              ${hist.map((h, idx) => {
                const host = hostOf(h.url);
                const letter = (h.title || host || "W").trim().charAt(0).toUpperCase();
                return `
                  <div class="web-hist-row" data-action="web-open-from-history" data-url="${esc(h.url)}" title="${esc(h.url)}">
                    <div class="web-card-badge web-card-badge-hist">${esc(letter)}</div>
                    <div class="web-card-info">
                      <div class="web-card-title">${esc(h.title || host)}</div>
                      <div class="web-card-host">${esc(h.url)}</div>
                    </div>
                    <button class="web-hist-del" type="button" data-action="web-remove-history" data-index="${idx}" title="Eliminar del historial">✕</button>
                  </div>`;
              }).join("")}
            </div>`
          : `<div class="web-empty" style="text-align:center">Tu historial web está vacío.</div>`}
      `;
      return;
    }

    if (state.modal === "shortcuts") {
      const hk = state.globalHotkeys || DEFAULT_GLOBAL_HOTKEYS;
      const keys = [
        ["Pausar / reanudar video", "Espacio / K / Clic en video"],
        ["Retroceder / avanzar 5s (VOD)", "← / →  (J / L ±10s)"],
        ["Silenciar / activar audio", "M"],
        ["Comentarios o Chat en vivo", "C"],
        ["Mini-reproductor PiP (Video/Directos)", "T / I / Doble clic en video"],
        ["Pantalla completa (en reproductor)", "F / Esc"],
        ["Reproductor de YT Music", "R"],
        ["Cambiar plataforma en rotación", "Tab / Shift + Tab"],
        ["Enfocar buscador superior", "Ctrl + L"],
        ["Abrir esta ayuda", "?"],
        ...HOTKEY_SLOTS.map(([slot, label]) => [`[Global] ${label}`, hk[slot] || "Sin asignar"]),
      ];
      box.innerHTML = `
        <div class="modal-head"><span>Atajos de teclado</span><button class="subtab-pill" data-close-modal="1">Cerrar</button></div>
        <div>${keys.map(([k, v]) => `<div class="shortcut-row"><span>${k}</span><span class="kbd">${esc(v)}</span></div>`).join("")}</div>
      `;
      return;
    }

    const wp = state.watchparty;
    box.innerHTML = `
      <div class="modal-head"><span>Ajustes generales</span><button class="subtab-pill" data-close-modal="1">Cerrar</button></div>
      <label class="color-pick-row" style="cursor:pointer">
        <span style="font-size:13px;font-weight:600">Seguir tema claro/oscuro de Windows automáticamente</span>
        <input type="checkbox" id="chk-follow-sys" ${state.followSystemTheme ? "checked" : ""} style="accent-color:var(--accent);width:17px;height:17px" />
      </label>
      <div style="font-size:12px;color:var(--muted);font-weight:700">TEMAS SÓLIDOS</div>
      <div class="theme-grid">
        ${SP.THEMES.map(
          (t, i) => `
          <button class="theme-card ${!state.followSystemTheme && !state.useCustomTheme && state.themeIdx === i ? "active" : ""}" data-pick-theme="${i}">
            <span style="font-size:13px;font-weight:600">${t.name}</span>
            <span class="swatches"><span class="swatch" style="background:${t.base}"></span><span class="swatch" style="background:${t.accent}"></span></span>
          </button>`
        ).join("")}
      </div>
      <div style="font-size:12px;color:var(--muted);font-weight:700">TEMA PERSONALIZADO</div>
      <div class="color-pick-row">
        <span style="font-size:13px">Color de fondo base</span>
        <input type="color" id="pick-custom-base" value="${state.customBase}" />
      </div>
      <div class="color-pick-row">
        <span style="font-size:13px">Color de acento principal</span>
        <input type="color" id="pick-custom-accent" value="${state.customAccent}" />
      </div>
      <div style="font-size:12px;color:var(--muted);font-weight:700;margin-top:4px">REPRODUCCIÓN Y NOTIFICACIONES</div>
      <div class="color-pick-row">
        <span style="font-size:13px">Calidad por defecto en directos</span>
        <select class="wp-select" id="sel-default-quality">
          <option value="best" ${state.defaultQuality === "best" ? "selected" : ""}>Máxima disponible (Fuente)</option>
          <option value="1080" ${state.defaultQuality === "1080" ? "selected" : ""}>1080p</option>
          <option value="720" ${state.defaultQuality === "720" ? "selected" : ""}>720p</option>
          <option value="480" ${state.defaultQuality === "480" ? "selected" : ""}>480p</option>
          <option value="360" ${state.defaultQuality === "360" ? "selected" : ""}>360p (Ahorro)</option>
        </select>
      </div>
      <label class="color-pick-row" style="cursor:pointer">
        <span style="font-size:13px">Avisar cuando un canal favorito inicie directo</span>
        <input type="checkbox" id="chk-notify-live" ${state.notifyFavLive ? "checked" : ""} style="accent-color:var(--accent);width:17px;height:17px" />
      </label>
      <label class="color-pick-row" style="cursor:pointer">
        <span style="font-size:13px">Sonido suave de notificación</span>
        <input type="checkbox" id="chk-notify-sound" ${state.notifySoundEnabled ? "checked" : ""} style="accent-color:var(--accent);width:17px;height:17px" />
      </label>
      <div class="color-pick-row">
        <span style="font-size:13px">Volumen del aviso (${state.notifySoundVolume}%)</span>
        <div style="display:flex;align-items:center;gap:8px">
          <input type="range" id="rng-notify-vol" min="5" max="100" value="${state.notifySoundVolume}" style="width:120px;accent-color:var(--accent)" />
          <button class="subtab-pill" data-action="test-notify-sound">Probar</button>
        </div>
      </div>
      <label class="color-pick-row" style="cursor:pointer">
        <span style="font-size:13px">Conectar Discord automáticamente al iniciar</span>
        <input type="checkbox" id="chk-discord-auto-connect" ${state.discordAutoConnect ? "checked" : ""} style="accent-color:var(--accent);width:17px;height:17px" />
      </label>
      <div class="color-pick-row">
        <span style="font-size:13px">Notificaciones globales de Discord</span>
        <select class="wp-select" id="sel-discord-notify-mode">
          <option value="all" ${state.discordNotifyMode === "all" ? "selected" : ""}>Todo (MDs y canales activos)</option>
          <option value="dms" ${state.discordNotifyMode === "dms" ? "selected" : ""}>Solo MDs</option>
          <option value="dms_and_channels" ${state.discordNotifyMode === "dms_and_channels" ? "selected" : ""}>MDs + canales/servidores permitidos</option>
          <option value="off" ${state.discordNotifyMode === "off" ? "selected" : ""}>Desactivadas</option>
        </select>
      </div>
      ${state.discordNotifyMode === "dms_and_channels" ? `
        <div style="display:flex;flex-direction:column;gap:8px;padding:10px 12px;border-radius:10px;background:var(--surface2);border:1px solid var(--border)">
          <div style="font-size:12px;color:var(--muted)">Escribe el nombre de un canal (ej: <b>#canal-1</b>) o servidor (ej: <b>Servidor 1</b>) para recibir también sus avisos junto con tus MDs:</div>
          <div style="display:flex;gap:8px">
            <input type="text" id="inp-dc-allow-ch" class="modal-input" placeholder="Ej: #general o Servidor 1..." style="flex:1;padding:6px 10px;border-radius:8px;border:1px solid var(--border);background:var(--surface1);color:var(--text);font-size:12.5px" />
            <button type="button" class="subtab-pill" id="btn-dc-allow-add">Agregar</button>
          </div>
          <div style="display:flex;flex-wrap:wrap;gap:6px">
            ${(state.discordAllowedChannels || []).length
              ? state.discordAllowedChannels.map((ch, i) => `
                  <span style="display:inline-flex;align-items:center;gap:6px;padding:3px 9px;border-radius:999px;background:var(--surface1);border:1px solid var(--border);font-size:12px;color:var(--text)">
                    <span>${esc(ch)}</span>
                    <button type="button" data-dc-del-ch="${i}" style="background:none;border:none;color:var(--muted);cursor:pointer;font-size:12px;padding:0;line-height:1">✕</button>
                  </span>
                `).join("")
              : `<span style="font-size:11.5px;color:var(--muted)">Sin canales extras agregados (actualmente solo MDs).</span>`}
          </div>
        </div>` : ""}
      <div style="font-size:12px;color:var(--muted);font-weight:700;margin-top:4px">WATCHPARTY EN YT MUSIC (ESCUCHAR JUNTOS)</div>
      <form class="wp-add-row" data-wp-name-form="1" style="margin:2px 0">
        <input
          class="wp-add-input"
          data-wp-name-field="1"
          type="text"
          maxlength="32"
          value="${esc(wp.displayName || "")}"
          placeholder="Tu nombre visible (actual: ${esc(getWpLocalDisplayName())})"
          autocomplete="off"
        />
        <button class="subtab-pill ${wp.nameSaved ? "active" : ""}" type="submit">${wp.nameSaved ? "Guardado ✓" : "Guardar"}</button>
      </form>
      <label class="color-pick-row" style="cursor:pointer">
        <span style="font-size:13px">Permitir que invitados controlen mi sala (si lo quitas: Solo escuchar)</span>
        <input type="checkbox" ${wp.allowGuestControl ? "checked" : ""} data-wp-chk="ctrl" style="accent-color:var(--accent);width:17px;height:17px" />
      </label>
      <div class="color-pick-row">
        <span style="font-size:13px">Conexión WatchParty (${esc(wp.myCode || "—")})</span>
        <button class="subtab-pill" data-wp-act="toggle-power">${wp.connected || wp.connecting ? "Desconectar" : "Conectar"}</button>
      </div>
      <div style="font-size:11.5px;color:var(--muted);margin-top:-4px">Administra tu servidor, amigos y sala desde <strong>YT Music → Escuchar juntos</strong>.</div>
      <div style="display:flex;align-items:center;justify-content:space-between;margin-top:6px">
        <span style="font-size:12px;color:var(--muted);font-weight:700">ATAJOS GLOBALES (JUEGOS Y SEGUNDO PLANO)</span>
        <button class="subtab-pill" type="button" data-action="reset-global-hotkeys" style="padding:3px 10px;font-size:11.5px">Restaurar</button>
      </div>
      <div style="font-size:11.5px;color:var(--muted);margin-top:-6px">Haz clic en un botón y presiona teclas o botones laterales del mouse (ej: Alt+Mouse4 / Alt+Mouse5).</div>
      ${HOTKEY_SLOTS.map(([slot, label]) => {
        const isRec = state.recordingHotkey === slot;
        const val = (state.globalHotkeys && state.globalHotkeys[slot]) || "";
        return `
          <div class="hk-row">
            <span style="font-size:13px">${label}</span>
            <div class="hk-actions">
              <button type="button" class="hk-bind-btn ${isRec ? "recording" : ""}" data-hk-record="${slot}">
                ${isRec ? "Presiona tecla / botón..." : (esc(val) || "Sin asignar")}
              </button>
              <button type="button" class="hk-clear-btn" data-hk-clear="${slot}" title="Quitar atajo">✕</button>
            </div>
          </div>`;
      }).join("")}
    `;

    document.getElementById("chk-follow-sys").addEventListener("change", (e) => {
      state.followSystemTheme = e.target.checked;
      scheduleSaveState();
      renderAll(false);
    });
    document.getElementById("pick-custom-base").addEventListener("input", (e) => {
      state.followSystemTheme = false;
      state.useCustomTheme = true;
      state.customBase = e.target.value;
      scheduleSaveState();
      applyTheme();
      renderRail();
      renderModal();
    });
    document.getElementById("pick-custom-accent").addEventListener("input", (e) => {
      state.followSystemTheme = false;
      state.useCustomTheme = true;
      state.customAccent = e.target.value;
      scheduleSaveState();
      applyTheme();
      renderRail();
      renderModal();
    });
    const qualSel = document.getElementById("sel-default-quality");
    if (qualSel) {
      qualSel.addEventListener("change", (e) => {
        state.defaultQuality = e.target.value;
        scheduleSaveState();
      });
    }
    const chkNotif = document.getElementById("chk-notify-live");
    if (chkNotif) {
      chkNotif.addEventListener("change", (e) => {
        state.notifyFavLive = e.target.checked;
        scheduleSaveState();
      });
    }
    const chkSound = document.getElementById("chk-notify-sound");
    if (chkSound) {
      chkSound.addEventListener("change", (e) => {
        state.notifySoundEnabled = e.target.checked;
        scheduleSaveState();
      });
    }
    const rngSound = document.getElementById("rng-notify-vol");
    if (rngSound) {
      rngSound.addEventListener("input", (e) => {
        state.notifySoundVolume = Number(e.target.value);
        scheduleSaveState();
        renderModal();
      });
    }
    const chkDcAuto = document.getElementById("chk-discord-auto-connect");
    if (chkDcAuto) {
      chkDcAuto.addEventListener("change", (e) => {
        state.discordAutoConnect = e.target.checked;
        scheduleSaveState();
        if (state.discordAutoConnect && !state.discordMounted && !state.discordLoading && !state.discordHibernated) {
          autoConnectDiscordBackground();
        }
      });
    }
    const selDcMode = document.getElementById("sel-discord-notify-mode");
    if (selDcMode) {
      selDcMode.addEventListener("change", (e) => {
        state.discordNotifyMode = String(e.target.value || "all");
        scheduleSaveState();
        syncDiscordNotifyCfgToBackend();
        renderModal();
      });
    }
    const addDcChannel = () => {
      const inp = document.getElementById("inp-dc-allow-ch");
      if (!inp) return;
      const val = String(inp.value || "").trim();
      if (!val) return;
      const list = Array.isArray(state.discordAllowedChannels) ? state.discordAllowedChannels.slice() : [];
      if (!list.some((x) => x.toLowerCase() === val.toLowerCase())) {
        list.push(val);
        state.discordAllowedChannels = list;
        scheduleSaveState();
        syncDiscordNotifyCfgToBackend();
      }
      renderModal();
    };
    const btnDcAdd = document.getElementById("btn-dc-allow-add");
    if (btnDcAdd) btnDcAdd.addEventListener("click", addDcChannel);
    const inpDcCh = document.getElementById("inp-dc-allow-ch");
    if (inpDcCh) {
      inpDcCh.addEventListener("keydown", (e) => {
        if (e.key === "Enter") {
          e.preventDefault();
          addDcChannel();
        }
      });
    }
    box.querySelectorAll("[data-dc-del-ch]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const idx = Number(btn.dataset.dcDelCh);
        if (!Number.isInteger(idx)) return;
        const list = (state.discordAllowedChannels || []).slice();
        list.splice(idx, 1);
        state.discordAllowedChannels = list;
        scheduleSaveState();
        syncDiscordNotifyCfgToBackend();
        renderModal();
      });
    });
  }

  function syncDiscordNotifyCfgToBackend() {
    tauriInvoke("update_discord_notify_config", {
      mode: state.discordNotifyMode || "all",
      allowedChannels: Array.isArray(state.discordAllowedChannels) ? state.discordAllowedChannels : [],
    }).catch(() => {});
  }

  let lastOverlaySyncKey = "";

  function renderAll(animate = false) {
    applyTheme();
    renderRail();
    renderTopBar();
    renderBottomBar();
    renderContent(animate);
    renderModal();
    const ovKey = `${state.platform}|${state.playerOpen ? 1 : 0}|${state.modal ? 1 : 0}|${state.userMenuOpen ? 1 : 0}|${state.fullscreen ? 1 : 0}|${state.discordHibernated ? 1 : 0}`;
    if (ovKey !== lastOverlaySyncKey) {
      lastOverlaySyncKey = ovKey;
      syncAllOverlays(false);
    }
  }

  function stepMusic(dir) {
    if (isWpGuestReadOnly()) {
      showWpToast("Modo Solo escuchar activo · sal de la sala para cambiar de canción.");
      return;
    }
    const queue = (state.musicQueue && state.musicQueue.length)
      ? state.musicQueue
      : ((state.ytmHome && state.ytmHome.shelves) || []).flatMap((s) => s.items).filter((x) => x.id);
    if (!queue.length) return;
    const idx = queue.findIndex((x) => state.playingMusic && x.id === state.playingMusic.id);
    const nextIdx = idx < 0 ? 0 : (idx + dir + queue.length) % queue.length;
    openMedia(queue[nextIdx].id, "music", { fromQueue: true, preserveView: true });
  }

  if (sysLightMql && sysLightMql.addEventListener) {
    sysLightMql.addEventListener("change", () => {
      if (state.followSystemTheme) renderAll(false);
    });
  }

  document.addEventListener("mousemove", () => {
    if (state.fullscreen) pingFullscreenControls();
  });

  document.addEventListener("mousedown", (e) => {
    if (state.recordingHotkey) {
      const mouseCombo = formatCapturedMouse(e);
      if (mouseCombo) {
        e.preventDefault();
        e.stopPropagation();
        const slot = state.recordingHotkey;
        state.recordingHotkey = null;
        state.globalHotkeys[slot] = mouseCombo;
        scheduleSaveState();
        applyGlobalHotkeysToBackend();
        renderModal();
        return;
      }
      if (!e.target.closest("[data-hk-record]")) {
        state.recordingHotkey = null;
        renderModal();
      }
    }
    if (state.fullscreen) pingFullscreenControls();
    if (e.button !== 0) return;
    if (!e.target.closest("[data-tauri-drag-region]")) return;
    if (e.target.closest("button, input, select, a, .search-wrap, .user-chip, .subtab-pill, .tool-btn, .win-controls")) return;
    const api = window.__TAURI__ && window.__TAURI__.window;
    if (api && api.getCurrentWindow) api.getCurrentWindow().startDragging().catch(() => {});
  });

  document.addEventListener("dblclick", (e) => {
    if (!e.target.closest("[data-tauri-drag-region]")) return;
    if (e.target.closest("button, input, select, a, .search-wrap, .user-chip, .subtab-pill, .tool-btn, .win-controls")) return;
    const api = window.__TAURI__ && window.__TAURI__.window;
    if (api && api.getCurrentWindow) api.getCurrentWindow().toggleMaximize().catch(() => {});
  });

  document.addEventListener("click", (e) => {
    if (!e.target.closest("#pip-vol-wrap")) {
      const vw = document.getElementById("pip-vol-wrap");
      if (vw) vw.classList.remove("open");
    }
    const extLink = e.target.closest('a[href^="http"]');
    if (extLink) {
      e.preventDefault();
      e.stopPropagation();
      tauriInvoke("open_external_url", { url: extLink.href }).catch(() => {});
      return;
    }

    const winBtn = e.target.closest("[data-win]");
    if (winBtn) {
      const w = window.__TAURI__ && window.__TAURI__.window && window.__TAURI__.window.getCurrentWindow();
      if (!w) return;
      if (winBtn.dataset.win === "min") w.minimize();
      if (winBtn.dataset.win === "max") w.toggleMaximize();
      if (winBtn.dataset.win === "close") {
        const api = window.__TAURI__ && window.__TAURI__.core;
        if (api && api.invoke) {
          api.invoke("quit_app").catch(() => w.close());
        } else {
          w.close();
        }
      }
      return;
    }

    const togSvc = e.target.closest("[data-toggle-svc]");
    if (togSvc) return toggleServiceEnabled(togSvc.dataset.toggleSvc);

    const rail = e.target.closest("[data-rail]");
    if (rail) {
      if (!isServiceEnabled(rail.dataset.rail)) return;
      return switchPlatform(rail.dataset.rail, true);
    }

    const sub = e.target.closest("[data-subtab]");
    if (sub) {
      if (state.playerOpen && state.playerKind === "music") {
        state.autoMinimizedMusic = null;
        state.playerOpen = false;
      }
      state.subtab = sub.dataset.subtab;
      state.channelView = null;
      state.kickCategoryView = null;
      state.searchQuery = "";
      state.searchSuggest = [];
      state.searchSuggestCats = [];
      state.ytmPlaylistView = null;
      state.ytmArtistView = null;
      state.pages[state.platform] = 0;
      renderAll(true);
      if (state.platform === "youtube" && state.subtab === "Favoritos") {
        ensureYoutubeFavs(false);
      } else if (state.platform === "ytmusic") {
        if (state.subtab === "Mi música") ensureYtmLibrary(false);
        else if (state.subtab === "Historial") ensureYtmHistory(false);
        else ensureYtmHome(false);
      } else if (state.platform === "twitch" || state.platform === "kick") {
        ensureLiveFeed(false);
      }
      return;
    }

    const pageBtn = e.target.closest("[data-set-page]");
    if (pageBtn) {
      const targetP = Number(pageBtn.dataset.setPage);
      state.pages[state.platform] = targetP;
      document.getElementById("content-area").scrollTop = 0;
      if (state.platform === "youtube" && state.ytFeed && state.ytFeed.continuation && state.ytFeed.items.length < (targetP + 1) * 24) {
        return loadMoreYoutubeHome(targetP);
      }
      return renderContent(true);
    }

    const tkFilterBtn = e.target.closest("[data-ticket-filter]");
    if (tkFilterBtn) {
      state.tickets.filter = tkFilterBtn.dataset.ticketFilter || "pending";
      return renderContent(false);
    }

    const tkToggleBtn = e.target.closest("[data-ticket-toggle]");
    if (tkToggleBtn) {
      const tid = tkToggleBtn.dataset.ticketToggle;
      const stamp = formatNowTicketStamp();
      const nowMs = Date.now();
      const nextList = (state.tickets.items || []).map((item) => {
        if (item.id !== tid) return item;
        const willResolve = item.status !== "resolved";
        return {
          ...item,
          status: willResolve ? "resolved" : "pending",
          resolved_at: willResolve ? stamp : "",
          updated_at_ms: nowMs,
        };
      });
      return persistTicketsList(nextList);
    }

    const tkEditBtn = e.target.closest("[data-ticket-edit]");
    if (tkEditBtn) {
      const tid = tkEditBtn.dataset.ticketEdit;
      const found = (state.tickets.items || []).find((x) => x.id === tid);
      if (found) {
        state.tickets.editingId = found.id;
        state.tickets.draft = {
          title: found.title || "",
          description: found.description || "",
          kind: found.kind || "bug",
          platform: found.platform || "General",
          priority: found.priority || "normal",
        };
        renderContent(false);
        const inp = document.getElementById("tk-title-input");
        if (inp) inp.focus();
      }
      return;
    }

    const tkDelBtn = e.target.closest("[data-ticket-delete]");
    if (tkDelBtn) {
      const tid = tkDelBtn.dataset.ticketDelete;
      if (state.tickets.editingId === tid) {
        state.tickets.editingId = "";
      }
      const nextList = (state.tickets.items || []).filter((x) => x.id !== tid);
      return persistTicketsList(nextList, [tid]);
    }

    const ytFavBtn = e.target.closest("[data-yt-fav-id]");
    if (ytFavBtn) {
      e.stopPropagation();
      const cid = String(ytFavBtn.dataset.ytFavId || "").trim();
      if (!cid) return;
      const cname = String(ytFavBtn.dataset.ytFavName || "Canal").trim();
      const cav = String(ytFavBtn.dataset.ytFavAv || "").trim();
      const existingIdx = state.ytFavorites.findIndex((x) => x.id === cid);
      let added = false;
      if (existingIdx >= 0) {
        state.ytFavorites.splice(existingIdx, 1);
      } else {
        added = true;
        state.ytFavorites.push({ id: cid, name: cname, avatar_url: cav, last_video_id: "" });
        tauriInvoke("yt_check_favorites_uploads", { channelIds: [cid] })
          .then((res) => {
            if (Array.isArray(res) && res[0]) {
              const target = state.ytFavorites.find((x) => x.id === cid);
              if (target && !target.last_video_id) {
                target.last_video_id = res[0].id;
                scheduleSaveState();
              }
            }
          })
          .catch(() => {});
      }
      scheduleSaveState();
      if (state.playerOpen && state.playerKind !== "music") {
        ytFavBtn.classList.toggle("fav", added);
        ytFavBtn.textContent = added ? "★" : "☆";
        return;
      }
      if (state.platform === "youtube" && state.subtab === "Favoritos") {
        ensureYoutubeFavs(true);
      } else {
        renderContent(false);
      }
      return;
    }

    const favBtn = e.target.closest("[data-fav-id]");
    if (favBtn) {
      e.stopPropagation();
      const k = favBtn.dataset.favKind;
      const id = String(favBtn.dataset.favId).toLowerCase();
      if (state.favorites[k].has(id)) state.favorites[k].delete(id);
      else state.favorites[k].add(id);
      scheduleSaveState();
      if (state.playerOpen && (state.playerKind === "twitch" || state.playerKind === "kick")) {
        const nowFav = state.favorites[k].has(id);
        favBtn.classList.toggle("fav", nowFav);
        favBtn.textContent = nowFav ? "★" : "☆";
        return;
      }
      if (state.subtab === "Favoritos") {
        ensureLiveFeed(true);
      } else {
        renderContent(false);
      }
      return;
    }

    const saveMusicBtn = e.target.closest("[data-save-music]");
    if (saveMusicBtn) {
      e.stopPropagation();
      const id = saveMusicBtn.dataset.saveMusic;
      if (state.myMusic.has(id)) {
        state.myMusic.delete(id);
        state.musicSavedItems = state.musicSavedItems.filter((x) => x.id !== id);
      } else {
        state.myMusic.add(id);
        const fullTrack = collectAllKnownMusicTracks().find((x) => x.id === id);
        if (fullTrack && !state.musicSavedItems.some((x) => x.id === id)) {
          state.musicSavedItems.unshift(fullTrack);
        }
      }
      scheduleSaveState();
      return renderContent(false);
    }

    const remQueueBtn = e.target.closest("[data-remove-queue]");
    if (remQueueBtn) {
      e.stopPropagation();
      if (isWpGuestReadOnly()) return showWpToast("Modo Solo escuchar activo.");
      const qid = remQueueBtn.dataset.removeQueue;
      state.musicQueue = state.musicQueue.filter((x) => x.id !== qid);
      pushWpPartyAction("queue");
      return renderContent(false);
    }

    const kickCatTarget = e.target.closest("[data-kick-cat]");
    if (kickCatTarget) {
      e.stopPropagation();
      const pop = document.getElementById("search-suggest-pop");
      if (pop) pop.classList.remove("open");
      return openKickCategory(kickCatTarget.dataset.kickCat || "", kickCatTarget.dataset.kickCatName || "");
    }

    const kickCatLangBtn = e.target.closest("[data-kick-cat-lang]");
    if (kickCatLangBtn && state.kickCategoryView) {
      e.stopPropagation();
      const nextLang = kickCatLangBtn.dataset.kickCatLang === "ALL" ? "ALL" : "ES";
      return openKickCategory(
        state.kickCategoryView.slug,
        state.kickCategoryView.name,
        nextLang,
        state.kickCategoryView.fromPlayer
      );
    }

    const kickCatPageBtn = e.target.closest("[data-kick-cat-page]");
    if (kickCatPageBtn && state.kickCategoryView) {
      e.stopPropagation();
      state.kickCategoryView.page = Number(kickCatPageBtn.dataset.kickCatPage) || 0;
      const area = document.getElementById("content-area");
      if (area) area.scrollTop = 0;
      return renderContent(true);
    }

    const suggestItem = e.target.closest("[data-suggest-channel]");
    if (suggestItem) {
      e.stopPropagation();
      const pop = document.getElementById("search-suggest-pop");
      if (pop) pop.classList.remove("open");
      return openChannelPage(suggestItem.dataset.suggestChannel, state.platform);
    }

    const playerChBtn = e.target.closest("[data-open-channel-login]");
    if (playerChBtn) {
      e.stopPropagation();
      return openChannelPage(playerChBtn.dataset.openChannelLogin, state.playerKind, playerChBtn.dataset.channelName || "");
    }

    const ytInfoTabBtn = e.target.closest("[data-yt-infotab]");
    if (ytInfoTabBtn) {
      state.ytInfoTab = ytInfoTabBtn.dataset.ytInfotab || "comments";
      return renderContent(false);
    }

    const ytTabBtn = e.target.closest("[data-yt-chtab]");
    if (ytTabBtn && state.ytChannelData) {
      state.ytChannelData.tab = ytTabBtn.dataset.ytChtab;
      return renderContent(true);
    }

    if (!e.target.closest(".user-chip-wrap") && state.userMenuOpen) {
      state.userMenuOpen = false;
      const ump = document.getElementById("user-menu-pop");
      if (ump) ump.classList.remove("open");
      syncDiscordOverlay(false);
    }

    if (!e.target.closest(".search-wrap")) {
      const pop = document.getElementById("search-suggest-pop");
      if (pop) pop.classList.remove("open");
    }

    const chTarget = e.target.closest("[data-channel]");
    if (chTarget) {
      e.stopPropagation();
      return openChannelPage(chTarget.dataset.channel, state.platform, chTarget.dataset.channelName || "");
    }

    const ytmArtistBtn = e.target.closest("[data-open-ytm-artist]");
    if (ytmArtistBtn) {
      e.stopPropagation();
      return openYtmArtist(
        ytmArtistBtn.dataset.openYtmArtist || "",
        ytmArtistBtn.dataset.ytmArtistName || "",
        ytmArtistBtn.dataset.ytmArtistVid || ""
      );
    }

    const ytmRtabBtn = e.target.closest("[data-ytm-rtab]");
    if (ytmRtabBtn) {
      e.stopPropagation();
      const rawTab = ytmRtabBtn.dataset.ytmRtab;
      const nextTab = rawTab === "lyrics" ? "lyrics" : rawTab === "watchparty" ? "watchparty" : "queue";
      state.ytmRightTab = nextTab;
      if (nextTab === "lyrics" && state.playingMusic) {
        ensureYtmLyrics(state.playingMusic, false);
      }
      renderContent(false);
      if (nextTab === "lyrics") requestAnimationFrame(() => syncActiveLyricDom(true));
      return;
    }

    const lyricLineBtn = e.target.closest("[data-lyric-ms]");
    if (lyricLineBtn) {
      e.stopPropagation();
      if (isWpGuestReadOnly()) return showWpToast("Modo Solo escuchar activo.");
      const ms = Number(lyricLineBtn.dataset.lyricMs);
      if (Number.isFinite(ms) && ms >= 0) {
        const targetSec = ms / 1000;
        state.musicCurTime = targetSec;
        const aud = document.getElementById("sp-music-audio");
        if (aud && aud.src) {
          try { aud.currentTime = targetSec; } catch (_) {}
          if (state.musicPaused) {
            state.musicPaused = false;
            syncMusicElementState({ fromWpSync: true });
          }
        }
        updateMusicProgressDom();
        syncActiveLyricDom(true);
        pushWpPartyAction("seek");
      }
      return;
    }

    const plTarget = e.target.closest('[data-open-kind="ytm-playlist"]');
    if (plTarget) {
      e.stopPropagation();
      return openYtmPlaylist(plTarget.dataset.ytmBrowse || "", plTarget.dataset.ytmPlaylist || "");
    }

    const openTarget = e.target.closest("[data-open-id]");
    if (openTarget) {
      if (openTarget.dataset.openKind === "music") {
        const src = openTarget.dataset.openFrom || "";
        if (src === "playlist" && state.ytmPlaylistView && state.ytmPlaylistView.data && Array.isArray(state.ytmPlaylistView.data.tracks) && state.ytmPlaylistView.data.tracks.length) {
          state.musicQueue = state.ytmPlaylistView.data.tracks.slice();
          return openMedia(openTarget.dataset.openId, "music", { fromQueue: true });
        }
        if (src === "artist" && state.ytmArtistView && state.ytmArtistView.data && Array.isArray(state.ytmArtistView.data.tracks) && state.ytmArtistView.data.tracks.length) {
          state.musicQueue = state.ytmArtistView.data.tracks.slice();
          return openMedia(openTarget.dataset.openId, "music", { fromQueue: true });
        }
        if (src === "queue") {
          return openMedia(openTarget.dataset.openId, "music", { fromQueue: true });
        }
      }
      return openMedia(openTarget.dataset.openId, openTarget.dataset.openKind);
    }

    const shelfBtn = e.target.closest("[data-shelf-scroll]");
    if (shelfBtn) {
      const row = document.getElementById(`shelf-row-${shelfBtn.dataset.shelfScroll}`);
      if (row) row.scrollBy({ left: Number(shelfBtn.dataset.dir) * 520, behavior: "smooth" });
      return;
    }

    const hkRecordBtn = e.target.closest("[data-hk-record]");
    if (hkRecordBtn) {
      const slot = hkRecordBtn.dataset.hkRecord;
      state.recordingHotkey = state.recordingHotkey === slot ? null : slot;
      return renderModal();
    }
    const hkClearBtn = e.target.closest("[data-hk-clear]");
    if (hkClearBtn) {
      const slot = hkClearBtn.dataset.hkClear;
      state.recordingHotkey = null;
      state.globalHotkeys[slot] = "";
      scheduleSaveState();
      applyGlobalHotkeysToBackend();
      return renderModal();
    }

    const modalTrigger = e.target.closest("[data-open-modal]");
    if (modalTrigger) {
      state.modal = modalTrigger.dataset.openModal;
      return renderModal();
    }
    if (e.target.closest("[data-close-modal]") || e.target.id === "modal-backdrop") {
      state.modal = null;
      return renderModal();
    }

    const pickTheme = e.target.closest("[data-pick-theme]");
    if (pickTheme) {
      state.followSystemTheme = false;
      state.useCustomTheme = false;
      state.themeIdx = Number(pickTheme.dataset.pickTheme);
      scheduleSaveState();
      return renderAll(false);
    }

    const wpRem = e.target.closest("[data-wp-remove]");
    if (wpRem) {
      e.stopPropagation();
      const code = wpRem.dataset.wpRemove;
      state.watchparty.friends = (state.watchparty.friends || []).filter((f) => f.code !== code);
      scheduleSaveState(true);
      if (state.watchparty.connected) {
        tauriInvoke("wp_set_friends", { friends: state.watchparty.friends.map((f) => f.code) }).catch(() => {});
      }
      return renderContent(false);
    }
    const wpJoin = e.target.closest("[data-wp-join]");
    if (wpJoin) {
      const hostCode = String(wpJoin.dataset.wpJoin || "").trim().toUpperCase();
      if (!hostCode || !state.watchparty.connected) return;
      if (state.watchparty.partyHostCode === hostCode) {
        tauriInvoke("wp_leave_music_party").catch(() => {});
        state.watchparty.partyHostCode = "";
        state.watchparty.partyHostName = "";
        state.watchparty.partyMembers = [];
        state.watchparty.partyRev = 0;
        renderBottomBar();
        return renderContent(false);
      }
      state.watchparty.partyRev = 0;
      tauriInvoke("wp_join_music_party", { hostCode }).catch((err) => showWpToast(String(err)));
      return;
    }
    const wpAct = e.target.closest("[data-wp-act]");
    if (wpAct) {
      const a = wpAct.dataset.wpAct;
      if (a === "toggle-power") {
        stopWpStatusPoll();
        if (state.watchparty.connected || state.watchparty.connecting) {
          tauriInvoke("wp_disconnect").catch(() => {});
          state.watchparty.connected = false;
          state.watchparty.connecting = false;
          state.watchparty.partyHostCode = "";
          state.watchparty.partyHostName = "";
          state.watchparty.partyMembers = [];
        } else {
          connectWatchParty(false);
        }
        if (state.modal) renderModal();
        else renderContent(false);
        return;
      }
      if (a === "toggle-relay-setup") {
        state.watchparty.showRelaySetup = !state.watchparty.showRelaySetup;
        return renderContent(false);
      }
      if (a === "leave-party") {
        tauriInvoke("wp_leave_music_party").catch(() => {});
        state.watchparty.partyHostCode = "";
        state.watchparty.partyHostName = "";
        state.watchparty.partyMembers = [];
        state.watchparty.partyRev = 0;
        renderBottomBar();
        return renderContent(false);
      }
      if (a === "copy-code") {
        if (navigator.clipboard) navigator.clipboard.writeText(state.watchparty.myCode).catch(() => {});
        state.watchparty.copied = true;
        renderContent(false);
        setTimeout(() => {
          state.watchparty.copied = false;
          if ((state.platform === "ytmusic" && state.subtab === "Escuchar juntos") || (state.playerOpen && state.playerKind === "music" && state.ytmRightTab === "watchparty")) {
            renderContent(false);
          }
        }, 1200);
      }
      return;
    }

    const actionEl = e.target.closest("[data-action]");
    if (actionEl) {
      const act = actionEl.dataset.action;
      if (act === "discord-open") {
        state.discordHibernated = false;
        state.discordError = "";
        overlayManager.invalidate("discord");
        if (!state.discordMounted) {
          syncDiscordOverlay(true);
        } else {
          renderAll(false);
          requestAnimationFrame(() => syncDiscordOverlay(false, true));
        }
        return;
      }
      if (act === "discord-hibernate") {
        tauriInvoke("discord_hibernate").catch(() => {});
        state.discordLoading = false;
        state.discordMounted = false;
        state.discordHibernated = true;
        state.discordError = "";
        overlayManager.invalidate("discord");
        state.discordUnreadCount = 0;
        state.discordHasUnread = false;
        state.alerts.delete("discord");
        renderAll(false);
        return;
      }
      if (act === "discord-reload") {
        if (!state.discordMounted) {
          state.discordHibernated = false;
          state.discordError = "";
          overlayManager.invalidate("discord");
          syncDiscordOverlay(true);
        } else {
          tauriInvoke("discord_reload")
            .then((ok) => {
              if (ok === false) {
                state.discordMounted = false;
                state.discordHibernated = false;
                overlayManager.invalidate("discord");
                syncDiscordOverlay(true);
              }
            })
            .catch(() => {});
        }
        return;
      }
      if (act === "gemini-open") {
        state.geminiClosed = false;
        state.geminiError = "";
        if (!state.geminiMounted) {
          syncGeminiOverlay(true);
        } else {
          renderAll(false);
          requestAnimationFrame(() => syncGeminiOverlay(false));
        }
        return;
      }
      if (act === "gemini-hibernate") {
        tauriInvoke("gemini_hibernate").catch(() => {});
        state.geminiLoading = false;
        state.geminiMounted = false;
        state.geminiClosed = true;
        state.geminiError = "";
        renderAll(false);
        return;
      }
      if (act === "gemini-reload") {
        if (!state.geminiMounted) {
          state.geminiClosed = false;
          state.geminiError = "";
          syncGeminiOverlay(true);
        } else {
          tauriInvoke("gemini_reload").catch(() => {});
        }
        return;
      }
      if (act === "web-open-url") {
        const url = actionEl.dataset.url || "";
        if (url) openWebUrl(url);
        return;
      }
      if (act === "web-open-from-history") {
        const url = actionEl.dataset.url || "";
        state.modal = null;
        renderModal();
        if (url) openWebUrl(url);
        return;
      }
      if (act === "web-remove-history") {
        e.stopPropagation();
        const idx = Number(actionEl.dataset.index);
        if (Number.isInteger(idx) && idx >= 0 && Array.isArray(state.webHistory)) {
          state.webHistory.splice(idx, 1);
          scheduleSaveState();
          renderModal();
        }
        return;
      }
      if (act === "web-clear-history") {
        state.webHistory = [];
        scheduleSaveState();
        renderModal();
        return;
      }
      if (act === "web-tab-select") {
        const slot = Number(actionEl.dataset.slot);
        const tab = getWebTab(slot);
        if (!tab) return;
        state.activeWebTabSlot = tab.slot;
        renderTopBar();
        renderContent(false);
        updateWebLoadingUi();
        requestAnimationFrame(() => syncWebOverlay(false));
        return;
      }
      if (act === "web-tab-new") {
        if (state.webTabs.length >= 3) return;
        const reqSlot = actionEl.dataset.slot !== undefined ? Number(actionEl.dataset.slot) : undefined;
        const slot = (reqSlot !== undefined && [0, 1, 2].includes(reqSlot) && !getWebTab(reqSlot))
          ? reqSlot
          : nextFreeWebSlot();
        if (slot === undefined) return;
        state.webTabs.push(createWebTab(slot));
        state.webTabs.sort((a, b) => a.slot - b.slot);
        state.activeWebTabSlot = slot;
        syncWebOverlay(false);
        renderTopBar();
        renderContent(false);
        return;
      }
      if (act === "web-tab-close") {
        e.stopPropagation();
        const slot = Number(actionEl.dataset.slot);
        const idx = state.webTabs.findIndex((t) => t.slot === slot);
        if (idx < 0) return;
        const tab = state.webTabs[idx];
        if (tab.mounted) {
          tauriInvoke("web_close_tab", { tabId: slot }).catch(() => {});
        }
        if (state.webTabs.length === 1) {
          state.webTabs[0] = createWebTab(slot);
          state.activeWebTabSlot = slot;
        } else {
          state.webTabs.splice(idx, 1);
          if (state.activeWebTabSlot === slot) {
            const next = state.webTabs[Math.min(idx, state.webTabs.length - 1)];
            state.activeWebTabSlot = next.slot;
          }
        }
        renderTopBar();
        renderContent(false);
        updateWebLoadingUi();
        requestAnimationFrame(() => syncWebOverlay(false));
        return;
      }
      if (act === "web-back") {
        const tab = activeWebTab();
        if (tab && tab.mounted) tauriInvoke("web_back", { tabId: tab.slot }).catch(() => {});
        return;
      }
      if (act === "web-forward") {
        const tab = activeWebTab();
        if (tab && tab.mounted) tauriInvoke("web_forward", { tabId: tab.slot }).catch(() => {});
        return;
      }
      if (act === "web-reload") {
        const tab = activeWebTab();
        if (tab && tab.mounted) {
          tab.loading = true;
          updateWebLoadingUi();
          tauriInvoke("web_reload", { tabId: tab.slot }).catch(() => {});
        }
        return;
      }
      if (act === "web-home") {
        const tab = activeWebTab();
        if (tab) {
          tab.viewHome = true;
          syncWebOverlay(false);
          renderTopBar();
          renderContent(false);
        }
        return;
      }
      if (act === "web-resume") {
        const targetSlot = actionEl.dataset.slot !== undefined
          ? Number(actionEl.dataset.slot)
          : state.activeWebTabSlot;
        const tab = getWebTab(targetSlot);
        if (tab && tab.mounted) {
          state.activeWebTabSlot = tab.slot;
          tab.viewHome = false;
          renderTopBar();
          renderContent(false);
          updateWebLoadingUi();
          requestAnimationFrame(() => syncWebOverlay(false));
        }
        return;
      }
      if (act === "web-hibernate") {
        tauriInvoke("web_hibernate").catch(() => {});
        state.webTabs = [createWebTab(0)];
        state.activeWebTabSlot = 0;
        renderTopBar();
        renderContent(false);
        return;
      }
      if (act === "web-toggle-bookmark") {
        const tab = activeWebTab();
        if (!tab || !tab.url) return;
        const list = Array.isArray(state.webBookmarks) ? state.webBookmarks.slice() : [];
        const idx = list.findIndex((b) => b.url === tab.url);
        if (idx >= 0) {
          list.splice(idx, 1);
        } else {
          let host = tab.url;
          try { host = new URL(tab.url).hostname.replace(/^www\./i, ""); } catch (_) {}
          list.unshift({
            title: (tab.title || "").trim() || host,
            url: tab.url,
            added_at: Math.floor(Date.now() / 1000),
          });
        }
        state.webBookmarks = list.slice(0, 40);
        scheduleSaveState();
        renderTopBar();
        if (tab.viewHome) renderContent(false);
        return;
      }
      if (act === "web-remove-bookmark") {
        e.stopPropagation();
        const idx = Number(actionEl.dataset.index);
        if (Number.isInteger(idx) && idx >= 0 && Array.isArray(state.webBookmarks)) {
          state.webBookmarks.splice(idx, 1);
          scheduleSaveState();
          renderContent(false);
        }
        return;
      }
      if (act === "reset-global-hotkeys") {
        state.recordingHotkey = null;
        state.globalHotkeys = { ...DEFAULT_GLOBAL_HOTKEYS };
        scheduleSaveState();
        applyGlobalHotkeysToBackend();
        return renderModal();
      }
      if (act === "close-channel") {
        state.channelView = null;
        return renderContent(true);
      }
      if (act === "minimize-music") {
        state.autoMinimizedMusic = null;
        state.playerOpen = false;
        state.theater = false;
        document.body.classList.remove("theater");
        if (state.fullscreen) return setFullscreen(false);
        return renderAll(false);
      }
      if (act === "close-player") {
        if (state.playerKind === "music") {
          state.autoMinimizedMusic = null;
          state.playerOpen = false;
          return renderAll(false);
        }
        if (state.playingVideo) state.lastClosedVideo = state.playingVideo;
        state.autoMinimizedVideo = null;
        destroyLiveVideo(true);
        state.playingVideo = null;
        state.liveStream = null;
        closeActiveLiveChat();
        state.playerOpen = false;
        state.theater = false;
        document.body.classList.remove("theater");
        if (state.fullscreen) return setFullscreen(false);
        return renderAll(true);
      }
      if (act === "yt-login") return startYtLogin();
      if (act === "yt-logout") return logoutYtAccount();
      if (act === "yt-refresh-account") {
        state.userMenuOpen = false;
        return refreshYtAccount().then(() => {
          ensureYoutubeHome(true, true);
          ensureYtmHome(true);
          if (state.platform === "ytmusic" && state.subtab === "Mi música") ensureYtmLibrary(true);
          if (state.platform === "ytmusic" && state.subtab === "Historial") ensureYtmHistory(true);
        });
      }
      if (act === "toggle-user-menu") {
        state.userMenuOpen = !state.userMenuOpen;
        const ump = document.getElementById("user-menu-pop");
        if (ump) ump.classList.toggle("open", state.userMenuOpen);
        syncAllOverlays(false);
        return;
      }
      if (act === "reload-yt") {
        return ensureYoutubeHome(true, true);
      }
      if (act === "reload-ytm") return ensureYtmHome(true);
      if (act === "reload-ytm-library") return ensureYtmLibrary(true);
      if (act === "reload-ytm-history") return ensureYtmHistory(true);
      if (act === "submit-ytm-search") return searchYtm(state.searchQuery);
      if (act === "toggle-ytm-lyrics") {
        state.ytmRightTab = state.ytmRightTab === "lyrics" ? "queue" : "lyrics";
        if (state.ytmRightTab === "lyrics" && state.playingMusic) {
          ensureYtmLyrics(state.playingMusic, false);
        }
        renderContent(false);
        if (state.ytmRightTab === "lyrics") requestAnimationFrame(() => syncActiveLyricDom(true));
        return;
      }
      if (act === "reload-ytm-lyrics") {
        if (state.playingMusic) ensureYtmLyrics(state.playingMusic, true);
        return;
      }
      if (act === "close-ytm-artist") {
        const reopenPlayer = Boolean(state.ytmArtistView && state.ytmArtistView.fromPlayer && state.playingMusic && state.musicActive);
        state.ytmArtistView = null;
        if (reopenPlayer) {
          state.playerKind = "music";
          state.playerOpen = true;
          return renderAll(false);
        }
        return renderContent(true);
      }
      if (act === "play-ytm-artist" && state.ytmArtistView && state.ytmArtistView.data) {
        const aTracks = state.ytmArtistView.data.tracks || [];
        if (aTracks.length) {
          state.musicQueue = aTracks.slice();
          return resolveAndPlayMusic(aTracks[0], { fromQueue: true });
        }
        return;
      }
      if (act === "shuffle-ytm-artist" && state.ytmArtistView && state.ytmArtistView.data) {
        const aTracks = (state.ytmArtistView.data.tracks || []).slice();
        if (aTracks.length) {
          for (let i = aTracks.length - 1; i > 0; i -= 1) {
            const j = Math.floor(Math.random() * (i + 1));
            const tmp = aTracks[i];
            aTracks[i] = aTracks[j];
            aTracks[j] = tmp;
          }
          state.musicQueue = aTracks;
          return resolveAndPlayMusic(aTracks[0], { fromQueue: true });
        }
        return;
      }
      if (act === "close-ytm-playlist") {
        state.ytmPlaylistView = null;
        return renderContent(true);
      }
      if (act === "play-ytm-playlist" && state.ytmPlaylistView && state.ytmPlaylistView.data) {
        const plTracks = state.ytmPlaylistView.data.tracks || [];
        if (plTracks.length) {
          state.musicQueue = plTracks.slice();
          return resolveAndPlayMusic(plTracks[0], { fromQueue: true });
        }
        return;
      }
      if (act === "reload-yt-favs") {
        return ensureYoutubeFavs(true);
      }
      if (act === "replay-yt-video") {
        state.ytEnded = false;
        const vid = document.getElementById("sp-live-video");
        const aud = document.getElementById("sp-yt-audio");
        if (vid) {
          vid.currentTime = 0;
          if (aud && aud.src) try { aud.currentTime = 0; } catch (_) {}
          state.paused = false;
          vid.play().catch(() => {});
        }
        return renderContent(false);
      }
      if (act === "dismiss-yt-ended") {
        state.ytEnded = false;
        const ov = document.querySelector(".yt-end-overlay");
        if (ov) ov.remove();
        return;
      }
      if (act === "next-yt-page" || act === "more-yt") {
        const nextP = (state.pages.youtube || 0) + 1;
        const haveEnough = state.ytFeed && state.ytFeed.items && state.ytFeed.items.length >= (nextP + 1) * 24;
        if (haveEnough) {
          state.pages.youtube = nextP;
          const area = document.getElementById("content-area");
          if (area) area.scrollTop = 0;
          return renderContent(true);
        }
        return loadMoreYoutubeHome(nextP);
      }
      if (act === "submit-yt-search") return searchYoutube(state.searchQuery);
      if (act === "toggle-yt-info") {
        state.ytInfoOpen = !state.ytInfoOpen;
        return renderContent(false);
      }
      if (act === "reload-live") {
        return ensureLiveFeed(true);
      }
      if (act === "reload-kick-cats") {
        return ensureKickCategories(state.searchQuery, true);
      }
      if (act === "reload-kick-cat" && state.kickCategoryView) {
        return openKickCategory(
          state.kickCategoryView.slug,
          state.kickCategoryView.name,
          state.kickCategoryView.lang || "ES",
          state.kickCategoryView.fromPlayer
        );
      }
      if (act === "close-kick-cat") {
        const reopenKickPlayer = Boolean(
          state.kickCategoryView &&
          state.kickCategoryView.fromPlayer &&
          state.playingVideo &&
          state.playingVideo.kind === "kick"
        );
        const reopenKickChat = Boolean(reopenKickPlayer && state.kickCategoryView.fromPlayerChat);
        state.kickCategoryView = null;
        if (reopenKickPlayer) {
          state.activeDeck = "video";
          state.playerKind = "kick";
          state.playerOpen = true;
          state.liveChatOpen = reopenKickChat;
          document.body.classList.toggle("live-chat-open", reopenKickChat);
          renderAll(false);
          if (reopenKickChat && state.playingVideo) {
            hydrateAndConnectLiveChat(
              "kick",
              state.playingVideo.login || state.playingVideo.id,
              state.playingVideo.chatroomId || null
            );
          }
          return;
        }
        if (state.subtab === "Categorías") {
          ensureKickCategories(state.searchQuery, false);
        } else {
          ensureLiveFeed(false);
        }
        return renderContent(true);
      }
      if (act === "retry-live-stream" && state.playingVideo) {
        if (state.playerKind === "video" || state.playerKind === "youtube") {
          state.ytFatalRetried = false;
          return resolveAndPlayYoutube(state.playingVideo.id);
        }
        return resolveAndPlayLive(state.playerKind, state.playingVideo.login || state.playingVideo.id, false);
      }
      if (act === "test-notify-sound") {
        return playSoftChime();
      }
      if (act === "seek-live-edge") {
        const vid = document.getElementById("sp-live-video");
        const aud = document.getElementById("sp-yt-audio");
        if (vid) {
          let targetEdge = null;
          if (hlsInstance && hlsInstance.liveSyncPosition) {
            targetEdge = hlsInstance.liveSyncPosition;
          } else if (vid.seekable && vid.seekable.length) {
            targetEdge = Math.max(0, vid.seekable.end(vid.seekable.length - 1) - 1.5);
          }
          if (targetEdge !== null) {
            try { vid.currentTime = targetEdge; } catch (_) {}
            if (aud && (aud.src || hlsAudioInstance)) {
              try { aud.currentTime = targetEdge; } catch (_) {}
            }
          }
          state.paused = false;
          vid.play().catch(() => {});
          syncVideoElementState();
          updateYtTimeDom();
        }
        return;
      }
      if (act === "tickets-reload") {
        return ensureTicketsLoaded(true, true);
      }
      if (act === "tickets-cancel-edit") {
        state.tickets.editingId = "";
        state.tickets.draft = {
          title: "",
          description: "",
          kind: "bug",
          platform: state.ticketsLastPlat || "General",
          priority: "normal",
        };
        return renderContent(false);
      }
      if (act === "tickets-clear-resolved") {
        const cur = state.tickets.items || [];
        const deletedIds = cur.filter((x) => x.status === "resolved").map((x) => x.id);
        const remaining = cur.filter((x) => x.status !== "resolved");
        return persistTicketsList(remaining, deletedIds);
      }
      if (act === "tickets-copy-prompt") {
        const msg = "Lee el apartado de tickets en SwiftPlay-v2/TICKETS.md y resuelve los tickets pendientes.";
        if (navigator.clipboard && navigator.clipboard.writeText) {
          navigator.clipboard.writeText(msg).catch(() => {});
        }
        state.tickets.copiedPrompt = true;
        renderContent(false);
        setTimeout(() => {
          state.tickets.copiedPrompt = false;
          if (state.platform === "tickets" && !state.playerOpen) renderContent(false);
        }, 1600);
        return;
      }
      if (act === "clear-search") {
        state.searchQuery = "";
        state.searchSuggest = [];
        state.searchSuggestCats = [];
        renderTopBar();
        if (state.platform === "youtube") {
          state.ytSearch = { query: "", loading: false, error: "", videos: [], channels: [], reqSeq: state.ytSearch.reqSeq };
          renderContent(true);
        } else if (state.platform === "ytmusic") {
          state.ytmSearch = { query: "", loading: false, error: "", tracks: [], collections: [], artists: [], reqSeq: state.ytmSearch.reqSeq };
          renderContent(true);
        } else {
          ensureLiveFeed(true);
        }
        return;
      }
      if (act === "resume-last-media" && state.resumeMedia) {
        const rm = state.resumeMedia;
        state.resumeMedia = null;
        if (rm.kind === "twitch" || rm.kind === "kick") {
          state.platform = rm.kind;
        } else if (rm.kind === "music") {
          state.platform = "ytmusic";
          state.musicProgress = rm.progress || 0;
          if (rm.id && !state.historyMusic.some((x) => x.id === rm.id)) {
            state.historyMusic.unshift({
              id: rm.id,
              videoId: rm.id,
              kind: "song",
              title: rm.title || "YouTube Music",
              author: rm.author || "YouTube Music",
              album: rm.meta || "",
              dur: rm.dur || "",
              durationSec: 0,
              thumbUrl: rm.thumb_url || rm.thumbUrl || "",
              playlistId: null,
              browseId: null,
              bg: musicColorFromId(rm.id),
            });
          }
        } else {
          state.platform = "youtube";
          state.videoProgress = rm.progress || 0;
          if (rm.id && !state.historyVideos.some((x) => x.id === rm.id)) {
            state.historyVideos.unshift({
              id: rm.id,
              login: rm.login || "",
              channelId: rm.login && rm.login.startsWith("UC") ? rm.login : "",
              kind: "video",
              title: rm.title || "YouTube",
              author: rm.author || "YouTube",
              meta: rm.meta || "",
              dur: rm.dur || "",
              thumbUrl: rm.thumb_url || rm.thumbUrl || "",
              avatarUrl: "",
              live: rm.dur === "EN VIVO",
            });
          }
        }
        const targetId = (rm.kind === "twitch" || rm.kind === "kick") ? (rm.login || rm.id) : (rm.id || rm.login);
        return openMedia(targetId, rm.kind);
      }
      if (act === "dismiss-resume-media") {
        state.resumeMedia = null;
        state.lastMedia = null;
        scheduleSaveState();
        return renderContent(false);
      }
      if (act === "submit-live-search") {
        const pop = document.getElementById("search-suggest-pop");
        if (pop) pop.classList.remove("open");
        state.channelView = null;
        state.pages[state.platform] = 0;
        return ensureLiveFeed(true);
      }
      if (act === "reopen-pip") {
        return expandMiniPipToPlayer();
      }
      if (act === "stop-pip") {
        saveYtPlaybackProgress(true);
        if (state.playingVideo) state.lastClosedVideo = state.playingVideo;
        state.autoMinimizedVideo = null;
        destroyLiveVideo(true);
        state.playingVideo = null;
        state.liveStream = null;
        updateMiniPipVisibility();
        renderBottomBar();
        updatePipPeekVisibility();
        return;
      }
      if (act === "reopen-closed-pip") {
        const item = state.lastClosedVideo;
        if (!item) return;
        state.lastClosedVideo = null;
        if (item.kind === "twitch" || item.kind === "kick") {
          state.platform = item.kind;
        }
        const targetId = (item.kind === "twitch" || item.kind === "kick") ? (item.login || item.id) : (item.id || item.login);
        return openMedia(targetId, item.kind);
      }
      if (act === "dismiss-closed-pip") {
        state.lastClosedVideo = null;
        renderBottomBar();
        updatePipPeekVisibility();
        return;
      }
      if (act === "toggle-chat-sync") {
        state.chatSyncEnabled = !state.chatSyncEnabled;
        if (!state.chatSyncEnabled) flushChatSyncQueue(true);
        const btn = document.querySelector('[data-action="toggle-chat-sync"]');
        if (btn) btn.classList.toggle("active", Boolean(state.chatSyncEnabled));
        showWpToast(
          state.chatSyncEnabled
            ? "Chat sincronizado con el retraso del video."
            : "Chat en tiempo real (sin delay)."
        );
        return;
      }
      if (act === "toggle-live-chat") {
        return toggleLiveChat();
      }
      if (act === "reopen-music-deck" || act === "reopen-deck") {
        return toggleMusicPlayer();
      }
      if (act === "toggle-music-play") {
        if (isWpGuestReadOnly()) return showWpToast("Modo Solo escuchar activo.");
        state.musicPaused = !state.musicPaused;
        syncMusicElementState();
        return;
      }
      if (act === "toggle-music-mute") {
        state.musicMuted = !state.musicMuted;
        scheduleSaveState();
        syncMusicElementState();
        return;
      }
      if (act === "toggle-video-play" || act === "toggle-play") {
        state.paused = !state.paused;
        syncVideoElementState();
        if (state.paused) saveYtPlaybackProgress(true);
        return;
      }
      if (act === "toggle-pip-vol") {
        const vw = document.getElementById("pip-vol-wrap");
        const pip = document.getElementById("sp-mini-pip");
        if (vw) vw.classList.toggle("open");
        if (pip) pip.classList.add("pip-controls-visible");
        return;
      }
      if (act === "toggle-video-mute" || act === "toggle-mute") {
        state.muted = !state.muted;
        scheduleSaveState();
        syncVideoElementState();
        showVideoHud(state.muted ? "🔇 Silenciado" : `🔊 ${state.volume}%`);
        return;
      }
      if (act === "prev-music") return stepMusic(-1);
      if (act === "next-music") return stepMusic(1);
      if (act === "toggle-theater") return toggleTheater();
      if (act === "toggle-fullscreen") return setFullscreen(!state.fullscreen);
      if (act === "replay-cascade") {
        renderContent(false);
        requestAnimationFrame(() => renderContent(true));
      }
      if (act === "update-restart") {
        if (state.updateReady && state.updateSource === "local") {
          tauriInvoke("trigger_update_restart").catch(() => {});
        } else if (!state.updateBuilding) {
          state.updateBuilding = true;
          state.updateProgress = 4;
          state.updatePhase = "Iniciando compilación...";
          renderRail();
          tauriInvoke("start_background_update").catch((err) => {
            state.updateBuilding = false;
            state.updateProgress = 0;
            showWpToast(String(err || "No se pudo iniciar la compilación."));
            renderRail();
          });
        }
        return;
      }
    }

    const vidStage = e.target.closest("#video-stage");
    if (
      vidStage &&
      state.playerOpen &&
      state.playerKind !== "music" &&
      state.playingVideo &&
      !state.playerLoading &&
      !state.playerError &&
      !e.target.closest(".video-hover-chrome, button, input, select, a, .video-stage-overlay, .yt-end-overlay")
    ) {
      if (e.detail >= 2) {
        clearTimeout(stageClickTimer);
        stageClickTimer = null;
        toggleTheater();
        return;
      }
      clearTimeout(stageClickTimer);
      stageClickTimer = setTimeout(() => {
        stageClickTimer = null;
        if (!state.playerOpen || !state.playingVideo) return;
        state.paused = !state.paused;
        syncVideoElementState();
        if (state.paused) saveYtPlaybackProgress(true);
      }, 210);
      return;
    }

    const bigCover = e.target.closest(".music-big-cover");
    if (bigCover) {
      if (e.detail >= 2) {
        clearTimeout(musicCoverClickTimer);
        musicCoverClickTimer = null;
        state.autoMinimizedMusic = null;
        state.playerOpen = false;
        state.theater = false;
        document.body.classList.remove("theater");
        if (state.fullscreen) return setFullscreen(false);
        return renderAll(false);
      }
      clearTimeout(musicCoverClickTimer);
      musicCoverClickTimer = setTimeout(() => {
        musicCoverClickTimer = null;
        if (isWpGuestReadOnly()) return showWpToast("Modo Solo escuchar activo.");
        state.musicPaused = !state.musicPaused;
        syncMusicElementState();
      }, 220);
      return;
    }

    const barSlim = e.target.closest("#bar-slim");
    if (barSlim && !e.target.closest("button, input, .bar-pip-reopen")) {
      return toggleMusicPlayer();
    }
  });

  // Never keep focus border/key-capture stuck on range sliders or buttons (keep select open until changed)
  document.addEventListener("pointerup", (e) => {
    const ctrl = e.target.closest('input[type="range"], button');
    requestAnimationFrame(() => {
      if (ctrl && document.activeElement === ctrl && typeof ctrl.blur === "function") {
        ctrl.blur();
      } else if (document.activeElement && document.activeElement.matches && document.activeElement.matches('input[type="range"], button')) {
        document.activeElement.blur();
      }
    });
  });
  document.addEventListener("change", (e) => {
    const ctrl = e.target.closest('input[type="range"], select');
    if (ctrl && typeof ctrl.blur === "function") {
      ctrl.blur();
    }
  });

  let volWheelStartTs = 0;
  let volWheelLastTs = 0;
  let volHudTimer = null;

  function applyAdaptiveVolumeWheel(deltaY, target = "video") {
    if (!deltaY) return;
    const now = performance.now();
    if (now - volWheelLastTs > 550) {
      volWheelStartTs = now;
    }
    volWheelLastTs = now;
    const elapsed = now - volWheelStartTs;
    const step = elapsed < 700 ? 1 : elapsed < 1500 ? 3 : 5;
    const dir = deltaY < 0 ? 1 : -1;
    if (target === "music") {
      state.musicMuted = false;
      state.musicVolume = Math.max(0, Math.min(100, state.musicVolume + dir * step));
      scheduleSaveState();
      syncMusicElementState();
      const mHud = document.getElementById("music-vol-hud");
      if (mHud) {
        mHud.textContent = `${state.musicVolume === 0 ? "🔇" : "🔊"} ${state.musicVolume}%`;
        mHud.classList.add("show");
        clearTimeout(volHudTimer);
        volHudTimer = setTimeout(() => {
          const h = document.getElementById("music-vol-hud");
          if (h) h.classList.remove("show");
        }, 900);
      }
      return;
    }
    state.muted = false;
    state.volume = Math.max(0, Math.min(100, state.volume + dir * step));
    scheduleSaveState();
    syncVideoElementState();
    const hud = document.getElementById("video-vol-hud");
    if (hud) {
      hud.textContent = `${state.volume === 0 ? "🔇" : "🔊"} ${state.volume}%`;
      hud.classList.add("show");
      clearTimeout(volHudTimer);
      volHudTimer = setTimeout(() => {
        const h = document.getElementById("video-vol-hud");
        if (h) h.classList.remove("show");
      }, 900);
    }
  }

  document.addEventListener(
    "wheel",
    (e) => {
      if (e.target.closest("#sp-mini-pip") && e.ctrlKey) {
        e.preventDefault();
        const delta = e.deltaY < 0 ? 44 : -44;
        state.pipWidth = clampPipWidth((state.pipWidth || 296) + delta);
        positionMiniPipCorner(false);
        scheduleSaveState();
        return;
      }
      if (e.target.closest("#sp-mini-pip") || e.target.closest(".video-stage") || e.target.closest(".video-controls-bar")) {
        e.preventDefault();
        return applyAdaptiveVolumeWheel(e.deltaY, "video");
      }
      if (e.target.closest("#bar-slim") || e.target.closest(".music-cover-panel")) {
        e.preventDefault();
        return applyAdaptiveVolumeWheel(e.deltaY, "music");
      }
      const row = e.target.closest(".shelf-row");
      if (!row || !e.shiftKey) return;
      const delta = Math.abs(e.deltaY) >= Math.abs(e.deltaX) ? e.deltaY : e.deltaX;
      if (delta !== 0) {
        e.preventDefault();
        row.scrollLeft += delta * 1.35;
      }
    },
    { passive: false }
  );

  document.addEventListener("change", (e) => {
    if (e.target.dataset.ytSpeed !== undefined) {
      state.ytSpeed = Number(e.target.value) || 1;
      syncVideoElementState();
      return;
    }
    if (e.target.dataset.liveQuality !== undefined) {
      const opt = e.target.options && e.target.options[e.target.selectedIndex];
      const proxyUrl = e.target.value;
      const label = (opt && opt.dataset && opt.dataset.label) || "Auto";
      if (state.playerKind === "video" || state.playerKind === "youtube") {
        if (state.ytMedia) state.ytMedia.selected_label = label;
        const vid = document.getElementById("sp-live-video");
        const curT = vid ? Number(vid.currentTime || 0) : state.ytCurTime;
        const hasAud = opt && opt.dataset && opt.dataset.hasAudio === "1";
        const isHls = (opt && opt.dataset && opt.dataset.isHls === "1") || proxyUrl.includes("/m3u8") || proxyUrl.includes("/ytmaster");
        if (isHls || (state.ytMedia && state.ytMedia.is_live)) {
          attachHlsToVideo(proxyUrl, hasAud ? null : (state.ytMedia && state.ytMedia.audio_proxy_url) || null, state.ytMedia && state.ytMedia.is_live ? 0 : curT);
        } else if (state.ytMedia) {
          attachYtVodToVideo(proxyUrl, hasAud ? "" : state.ytMedia.audio_proxy_url, curT);
        }
        return;
      }
      if (state.liveStream) {
        state.liveStream.proxy_url = proxyUrl;
        state.liveStream.selected_label = label;
      }
      attachHlsToVideo(proxyUrl);
      return;
    }
    if (e.target.dataset.wpChk === "ctrl") {
      state.watchparty.allowGuestControl = e.target.checked;
      if (state.watchparty.partyHostCode === state.watchparty.myCode) {
        state.watchparty.partyAllowGuestControl = e.target.checked;
      }
      scheduleSaveState(true);
      pushWpPresence(true);
      if ((state.platform === "ytmusic" && state.subtab === "Escuchar juntos") || (state.playerOpen && state.playerKind === "music")) {
        renderContent(false);
      }
    }
  });

  document.addEventListener("input", (e) => {
    if (e.target.dataset.vol === "video" || e.target.dataset.vol === "master") {
      state.muted = false;
      state.volume = Number(e.target.value);
      scheduleSaveState();
      syncVideoElementState();
    }
    if (e.target.dataset.vol === "music") {
      state.musicMuted = false;
      state.musicVolume = Number(e.target.value);
      scheduleSaveState();
      syncMusicElementState();
    }
    if (e.target.dataset.wpOverlay === "opacity") {
      state.watchparty.overlayOpacity = Number(e.target.value);
      renderModal();
    }
    if (e.target.dataset.seek === "video") {
      const val = Number(e.target.value);
      state.videoProgress = val;
      e.target.style.setProperty("--range-pct", `${(val / 10).toFixed(1)}%`);
      const vid = document.getElementById("sp-live-video");
      const aud = document.getElementById("sp-yt-audio");
      if (isCurrentVideoLive()) {
        if (vid) {
          const win = getLiveSeekWindow(vid);
          if (win.span >= 2) {
            const targetT = val >= 992
              ? (win.syncEdge || Math.max(win.start, win.end - 1.5))
              : (win.start + (val / 1000) * win.span);
            try { vid.currentTime = targetT; } catch (_) {}
            if (aud && (aud.src || hlsAudioInstance)) {
              try { aud.currentTime = targetT; } catch (_) {}
            }
            updateYtTimeDom();
          }
        }
      } else if (state.ytDurSec > 0) {
        const targetT = (val / 1000) * state.ytDurSec;
        state.ytCurTime = targetT;
        if (vid) try { vid.currentTime = targetT; } catch (_) {}
        if (aud && aud.src) try { aud.currentTime = targetT; } catch (_) {}
        updateYtTimeDom();
      }
    }
    if (e.target.closest("#tickets-form")) {
      const f = e.target.closest("#tickets-form");
      const titleEl = f.querySelector("#tk-title-input");
      const descEl = f.querySelector("#tk-desc-input");
      const platEl = f.querySelector("#tk-plat-select");
      const prioEl = f.querySelector("#tk-prio-select");
      const kindEl = f.querySelector('input[name="kind"]:checked');
      state.tickets.draft = {
        title: titleEl ? titleEl.value : "",
        description: descEl ? descEl.value : "",
        platform: platEl ? platEl.value : "General",
        priority: prioEl ? prioEl.value : "normal",
        kind: kindEl ? kindEl.value : "bug",
      };
      if (e.target.name === "kind") {
        f.querySelectorAll(".tk-radio-pill").forEach((lbl) => {
          const r = lbl.querySelector('input[type="radio"]');
          lbl.classList.toggle("selected", Boolean(r && r.checked));
        });
      }
      return;
    }
    if (e.target.id === "tk-filter-search") {
      const pos = e.target.selectionStart;
      state.tickets.search = e.target.value;
      renderContent(false);
      const nextInp = document.getElementById("tk-filter-search");
      if (nextInp) {
        nextInp.focus();
        if (typeof pos === "number") {
          try { nextInp.setSelectionRange(pos, pos); } catch (_) {}
        }
      }
      return;
    }
    if (e.target.dataset.seek === "music") {
      if (isWpGuestReadOnly()) return;
      const val = Number(e.target.value);
      state.musicProgress = val;
      e.target.style.setProperty("--range-pct", `${(val / 10).toFixed(1)}%`);
      const aud = document.getElementById("sp-music-audio");
      const dur = (aud && Number.isFinite(aud.duration) && aud.duration > 0) ? aud.duration : Number(state.musicDurSec || 0);
      if (dur > 0) {
        const targetT = (val / 1000) * dur;
        state.musicCurTime = targetT;
        if (aud && aud.src) try { aud.currentTime = targetT; } catch (_) {}
        const curEl = document.getElementById("bar-music-cur");
        if (curEl) curEl.textContent = fmtMusicTime(targetT);
        scheduleWpSeekSync();
      }
    }
  });

  document.addEventListener("submit", (e) => {
    if (e.target && e.target.id === "tickets-form") {
      e.preventDefault();
      const titleEl = document.getElementById("tk-title-input");
      const descEl = document.getElementById("tk-desc-input");
      const platEl = document.getElementById("tk-plat-select");
      const prioEl = document.getElementById("tk-prio-select");
      const kindEl = e.target.querySelector('input[name="kind"]:checked');

      const title = ((titleEl && titleEl.value) || "").trim();
      const description = ((descEl && descEl.value) || "").trim();
      if (!title) {
        if (titleEl) titleEl.focus();
        return;
      }
      const platform = (platEl && platEl.value) || "General";
      const priority = (prioEl && prioEl.value) || "normal";
      const kind = (kindEl && kindEl.value) || "bug";
      const curList = Array.isArray(state.tickets.items) ? state.tickets.items.slice() : [];
      const stamp = formatNowTicketStamp();
      const nowMs = Date.now();

      if (state.tickets.editingId) {
        const idx = curList.findIndex((x) => x.id === state.tickets.editingId);
        if (idx >= 0) {
          curList[idx] = {
            ...curList[idx],
            title,
            description,
            platform,
            priority,
            kind,
            updated_at_ms: nowMs,
          };
        }
        state.tickets.editingId = "";
      } else {
        curList.unshift({
          id: nextTicketId(curList),
          title,
          description,
          kind,
          platform,
          priority,
          status: "pending",
          author: (state.tickets && state.tickets.authorName) || "",
          created_at: stamp,
          resolved_at: "",
          updated_at_ms: nowMs,
        });
      }

      state.tickets.draft = {
        title: "",
        description: "",
        kind: "bug",
        platform: state.ticketsLastPlat || platform || "General",
        priority: "normal",
      };
      persistTicketsList(curList);
      return;
    }
    if (e.target && (e.target.id === "web-top-form" || e.target.id === "web-home-form")) {
      e.preventDefault();
      const inp = e.target.querySelector("input");
      const val = ((inp && inp.value) || "").trim();
      if (val) openWebUrl(val);
      return;
    }
    if (e.target.dataset.wpNameForm) {
      e.preventDefault();
      const inp = e.target.querySelector('input[data-wp-name-field="1"]') || document.getElementById("wp-name-input");
      const clean = ((inp && inp.value) || "").trim().slice(0, 32);
      state.watchparty.displayName = clean;
      state.watchparty.nameSaved = true;
      const effName = getWpLocalDisplayName();
      if (state.watchparty.partyHostCode && state.watchparty.partyHostCode === state.watchparty.myCode) {
        state.watchparty.partyHostName = effName;
      }
      if (Array.isArray(state.watchparty.partyMembers)) {
        state.watchparty.partyMembers = state.watchparty.partyMembers.map((m) =>
          m && m.code === state.watchparty.myCode ? { ...m, name: effName } : m
        );
      }
      scheduleSaveState(true);
      pushWpPresence(true);
      showWpToast(clean ? `Nombre visible: ${clean}` : `Usando nombre predeterminado (${effName})`);
      if (state.modal) renderModal();
      renderContent(false);
      setTimeout(() => {
        state.watchparty.nameSaved = false;
        if (state.modal) renderModal();
        else if ((state.platform === "ytmusic" && state.subtab === "Escuchar juntos") || (state.playerOpen && state.playerKind === "music" && state.ytmRightTab === "watchparty")) {
          rerenderMusicWpSafe();
        }
      }, 1500);
      return;
    }
    if (e.target.dataset.wpRelayForm) {
      e.preventDefault();
      const inp = document.getElementById("wp-relay-input");
      const url = ((inp && inp.value) || "").trim();
      if (!url) return;
      state.watchparty.relayUrl = url;
      state.watchparty.showRelaySetup = false;
      scheduleSaveState(true);
      connectWatchParty(false);
      return renderContent(false);
    }
    if (e.target.dataset.wpAddForm) {
      e.preventDefault();
      const inp = document.getElementById("wp-add-code");
      const code = ((inp && inp.value) || "").trim().toUpperCase().replace(/[^A-Z0-9_-]/g, "").slice(0, 24);
      if (!code || code.length < 4 || code === state.watchparty.myCode) {
        showWpToast("Código inválido (mínimo 4 caracteres, distinto al tuyo).");
        return;
      }
      if (!state.watchparty.friends.some((f) => f.code === code)) {
        state.watchparty.friends.push({
          code,
          name: code,
        });
        scheduleSaveState(true);
        if (state.watchparty.connected) {
          tauriInvoke("wp_set_friends", { friends: state.watchparty.friends.map((f) => f.code) }).catch(() => {});
          tauriInvoke("wp_lookup_code", { code }).catch(() => {});
        }
      }
      if (inp) inp.value = "";
      return renderContent(false);
    }
  });

  document.addEventListener("keydown", (e) => {
    if (state.recordingHotkey) {
      e.preventDefault();
      e.stopPropagation();
      if (e.key === "Escape") {
        state.recordingHotkey = null;
        return renderModal();
      }
      const combo = formatCapturedKey(e);
      if (combo) {
        const slot = state.recordingHotkey;
        state.recordingHotkey = null;
        state.globalHotkeys[slot] = combo;
        scheduleSaveState();
        applyGlobalHotkeysToBackend();
        return renderModal();
      }
      return;
    }

    const tgt = e.target;
    const typing =
      tgt &&
      ((tgt.tagName === "INPUT" && !["range", "checkbox", "radio", "button", "submit"].includes(String(tgt.type || "").toLowerCase())) ||
        tgt.tagName === "TEXTAREA" ||
        tgt.isContentEditable);

    if (e.ctrlKey && e.key.toLowerCase() === "l") {
      e.preventDefault();
      const s = document.getElementById("top-search-input");
      if (s) s.focus();
      return;
    }

    if (e.key === "Escape") {
      if (state.modal) { state.modal = null; return renderModal(); }
      if (state.fullscreen || fsTransitioning) return setFullscreen(false);
      if (state.discordTheater) {
        state.discordTheater = false;
        document.body.classList.remove("dc-theater");
        return;
      }
      if (state.theater) return toggleTheater();
      if (state.playerOpen) {
        if (state.playerKind === "music") {
          state.autoMinimizedMusic = null;
          state.playerOpen = false;
          return renderAll(false);
        }
        return toggleTheater();
      }
      return;
    }

    if (typing) return;

    if (e.key === "Tab") {
      e.preventDefault();
      const rot = getEnabledRotationPlatforms();
      if (rot.length <= 1) return;
      const idx = Math.max(0, rot.indexOf(state.platform));
      const next = rot[(idx + (e.shiftKey ? -1 : 1) + rot.length) % rot.length];
      return switchPlatform(next, true);
    }

    if (e.key === "?") {
      state.modal = state.modal === "shortcuts" ? null : "shortcuts";
      return renderModal();
    }

    if (e.key.toLowerCase() === "c") {
      if (state.playerOpen && (state.playerKind === "twitch" || state.playerKind === "kick")) {
        return toggleLiveChat();
      }
      if (state.playerOpen && state.playerKind !== "music") {
        state.ytInfoOpen = !state.ytInfoOpen;
        return renderContent(false);
      }
    }
    if (e.key.toLowerCase() === "m" && state.playingVideo && state.playerKind !== "music") {
      e.preventDefault();
      state.muted = !state.muted;
      scheduleSaveState();
      syncVideoElementState();
      showVideoHud(state.muted ? "🔇 Silenciado" : `🔊 ${state.volume}%`);
      return;
    }
    if ((e.key === "ArrowLeft" || e.key.toLowerCase() === "j") && state.playingVideo && state.playerKind !== "music") {
      e.preventDefault();
      return seekVideoBy(e.key === "ArrowLeft" ? -5 : -10);
    }
    if ((e.key === "ArrowRight" || e.key.toLowerCase() === "l") && state.playingVideo && state.playerKind !== "music") {
      e.preventDefault();
      return seekVideoBy(e.key === "ArrowRight" ? 5 : 10);
    }
    if (e.key.toLowerCase() === "t" || e.key.toLowerCase() === "i") return toggleTheater();
    if (e.key.toLowerCase() === "r") return toggleMusicPlayer();
    if (e.key.toLowerCase() === "f") {
      if ((state.playerOpen && state.playerKind !== "music") || state.platform === "discord") {
        return setFullscreen(!state.fullscreen);
      }
    }
    if (e.key === " " || e.key.toLowerCase() === "k") {
      if (e.key.toLowerCase() === "k" && (!state.playingVideo || state.playerKind === "music")) return;
      e.preventDefault();
      const inMusicView = (state.playerOpen && state.playerKind === "music") || (!state.playerOpen && state.platform === "ytmusic" && state.musicActive);
      if (inMusicView && state.playingMusic) {
        state.musicPaused = !state.musicPaused;
        syncMusicElementState();
        return;
      }
      if (state.playingVideo) {
        state.paused = !state.paused;
        syncVideoElementState();
        if (state.paused) saveYtPlaybackProgress(true);
      }
    }
  });

  function renderMetricsDom() {
    const m = lastMetrics;
    if (!m) return;
    const cpuEl = document.getElementById("rm-cpu");
    const gpuEl = document.getElementById("rm-gpu");
    const wsEl = document.getElementById("rm-ws");
    const privEl = document.getElementById("rm-priv");
    const boxEl = document.getElementById("rail-metrics");
    const fmtMb = (v) => (v >= 1000 ? `${(v / 1024).toFixed(1)}G` : `${Math.round(v)}M`);
    if (cpuEl) cpuEl.textContent = `${Math.round(m.cpu_pct || 0)}%`;
    if (gpuEl) gpuEl.textContent = `${Math.round(m.gpu_pct || 0)}%`;
    if (wsEl) wsEl.textContent = fmtMb(m.ram_real_mb || 0);
    if (privEl) privEl.textContent = fmtMb(m.ram_commit_mb || 0);
    if (boxEl) {
      boxEl.title = `Consumo de SwiftPlay (${m.proc_count || 1} procesos)\nCPU: ${(m.cpu_pct || 0).toFixed(1)}%\nGPU: ${(m.gpu_pct || 0).toFixed(1)}%\nRAM Real (Working Set): ${(m.ram_real_mb || 0).toFixed(1)} MB\nRAM Asignada (Privada/Commit): ${(m.ram_commit_mb || 0).toFixed(1)} MB`;
    }
  }

  function pollAppMetrics(force = false) {
    if (!force && document.hidden) return;
    tauriInvoke("get_app_metrics")
      .then((m) => {
        if (!m) return;
        lastMetrics = m;
        renderMetricsDom();
      })
      .catch(() => {});
  }

  async function pollFavoritesLive() {
    if (!state.notifyFavLive || favPollInFlight) return;
    const twList = isServiceEnabled("twitch") ? Array.from(state.favorites.twitch) : [];
    const kkList = isServiceEnabled("kick") ? Array.from(state.favorites.kick) : [];
    const ytChList = isServiceEnabled("youtube") && Array.isArray(state.ytFavorites) ? state.ytFavorites : [];
    if (!twList.length && !kkList.length && !ytChList.length) return;

    favPollInFlight = true;
    try {
      const checks = [];
      if (twList.length) {
        checks.push(
          tauriInvoke("twitch_get_channels_status", { logins: twList })
            .then((res) => ({ platform: "twitch", items: res || [] }))
            .catch(() => null)
        );
      }
      if (kkList.length) {
        checks.push(
          tauriInvoke("kick_get_channels_status", { slugs: kkList })
            .then((res) => ({ platform: "kick", items: res || [] }))
            .catch(() => null)
        );
      }
      if (ytChList.length) {
        checks.push(
          tauriInvoke("yt_check_favorites_uploads", { channelIds: ytChList.map((c) => c.id) })
            .then((res) => ({ platform: "youtube", items: res || [] }))
            .catch(() => null)
        );
      }

      const batches = await Promise.all(checks);
      let newlyLiveCount = 0;
      let ytUpdatedState = false;
      const nowMs = Date.now();
      const nowSec = nowMs / 1000;
      const LIVE_NOTIFY_COOLDOWN_MS = 30 * 60 * 1000;

      for (const batch of batches) {
        if (!batch) continue;
        if (batch.platform === "youtube") {
          for (const item of batch.items) {
            const fav = state.ytFavorites.find((f) => f.id === item.channel_id);
            if (!fav || !item.id) continue;
            const pubUnix = Number(item.published_unix || 0);
            const prevPubUnix = Number(ytLastPublishedUnix.get(fav.id) || 0);
            const isRecent = pubUnix === 0 || (nowSec - pubUnix) < (7 * 86400);

            if (!fav.last_video_id) {
              fav.last_video_id = item.id;
              if (pubUnix > 0) ytLastPublishedUnix.set(fav.id, pubUnix);
              notifiedYtVideoIds.add(item.id);
              ytUpdatedState = true;
            } else if (!favPollSeeded) {
              notifiedYtVideoIds.add(fav.last_video_id);
              notifiedYtVideoIds.add(item.id);
              if (fav.last_video_id !== item.id) {
                fav.last_video_id = item.id;
                ytUpdatedState = true;
                if (isRecent) {
                  newlyLiveCount += 1;
                  state.alerts.add("youtube");
                  showYtUploadToast(item);
                }
              }
              if (pubUnix > prevPubUnix) ytLastPublishedUnix.set(fav.id, pubUnix);
            } else if (fav.last_video_id !== item.id) {
              const alreadyNotified = notifiedYtVideoIds.has(item.id);
              const isOlderThanPrev = pubUnix > 0 && prevPubUnix > 0 && pubUnix < prevPubUnix;
              notifiedYtVideoIds.add(item.id);
              if (notifiedYtVideoIds.size > 400) {
                const firstOld = notifiedYtVideoIds.values().next().value;
                if (firstOld !== undefined) notifiedYtVideoIds.delete(firstOld);
              }
              if (!isOlderThanPrev) {
                fav.last_video_id = item.id;
                if (pubUnix > prevPubUnix) ytLastPublishedUnix.set(fav.id, pubUnix);
                ytUpdatedState = true;
                if (!alreadyNotified && isRecent) {
                  newlyLiveCount += 1;
                  state.alerts.add("youtube");
                  showYtUploadToast(item);
                }
              }
            } else if (pubUnix > prevPubUnix) {
              ytLastPublishedUnix.set(fav.id, pubUnix);
            }
          }
          continue;
        }

        const map = knownLiveState[batch.platform];
        const offStreak = liveOfflineStreak[batch.platform];
        for (const item of batch.items) {
          const key = String(item.login || "").toLowerCase();
          if (!key) continue;
          const prev = map.get(key);
          const nowLive = Boolean(item.is_live);
          const cooldownKey = `${batch.platform}:${key}`;
          if (nowLive) {
            offStreak.set(key, 0);
            map.set(key, true);
            const lastAt = Number(lastLiveNotifiedAt.get(cooldownKey) || 0);
            if (favPollSeeded && prev === false && (nowMs - lastAt) >= LIVE_NOTIFY_COOLDOWN_MS) {
              lastLiveNotifiedAt.set(cooldownKey, nowMs);
              newlyLiveCount += 1;
              state.alerts.add(batch.platform);
              showToastNotification(item);
            }
          } else {
            const streak = Number(offStreak.get(key) || 0) + 1;
            offStreak.set(key, streak);
            // Require 2 consecutive offline checks before marking offline so brief API hiccups never re-trigger notifications
            if (!favPollSeeded || prev === undefined || streak >= 2) {
              map.set(key, false);
            }
          }
        }
      }
      if (ytUpdatedState) scheduleSaveState();
      if (newlyLiveCount > 0) {
        playSoftChime();
        renderRail();
      }
      favPollSeeded = true;
    } finally {
      favPollInFlight = false;
    }
  }

  async function bootstrapApp() {
    const splashEl = document.getElementById("sp-boot-splash");
    const splashStatus = document.getElementById("boot-splash-status");
    const splashBar = document.getElementById("boot-splash-bar");
    const setSplash = (pct, msg) => {
      if (splashBar) splashBar.style.width = `${Math.max(0, Math.min(100, pct))}%`;
      if (splashStatus && msg) splashStatus.textContent = msg;
    };

    setSplash(20, "Cargando preferencias...");
    try {
      const saved = await tauriInvoke("load_app_state");
      if (saved) {
        if (typeof saved.theme_idx === "number") state.themeIdx = saved.theme_idx;
        if (typeof saved.follow_system_theme === "boolean") state.followSystemTheme = saved.follow_system_theme;
        if (typeof saved.use_custom_theme === "boolean") state.useCustomTheme = saved.use_custom_theme;
        if (saved.custom_base) state.customBase = saved.custom_base;
        if (saved.custom_accent) state.customAccent = saved.custom_accent;
        if (typeof saved.volume === "number") state.volume = saved.volume;
        if (typeof saved.muted === "boolean") state.muted = saved.muted;
        if (typeof saved.music_volume === "number") state.musicVolume = saved.music_volume;
        if (typeof saved.music_muted === "boolean") state.musicMuted = saved.music_muted;
        if (Array.isArray(saved.music_saved)) {
          state.musicSavedItems = hydrateSavedMusic(saved.music_saved);
          state.myMusic = new Set(state.musicSavedItems.map((x) => x.id));
        }
        if (Array.isArray(saved.music_history)) {
          state.historyMusic = hydrateSavedMusic(saved.music_history);
        }
        if (saved.default_quality) state.defaultQuality = saved.default_quality;
        if (typeof saved.notify_fav_live === "boolean") state.notifyFavLive = saved.notify_fav_live;
        if (typeof saved.notify_sound_enabled === "boolean") state.notifySoundEnabled = saved.notify_sound_enabled;
        if (typeof saved.notify_sound_volume === "number") state.notifySoundVolume = saved.notify_sound_volume;
        if (typeof saved.discord_auto_connect === "boolean") state.discordAutoConnect = saved.discord_auto_connect;
        if (typeof saved.discord_notify_mode === "string") state.discordNotifyMode = saved.discord_notify_mode;
        if (Array.isArray(saved.discord_allowed_channels)) state.discordAllowedChannels = saved.discord_allowed_channels;
        if (Array.isArray(saved.twitch_favorites)) state.favorites.twitch = new Set(saved.twitch_favorites);
        if (Array.isArray(saved.kick_favorites)) state.favorites.kick = new Set(saved.kick_favorites);
        if (Array.isArray(saved.youtube_favorites)) state.ytFavorites = saved.youtube_favorites;
        if (saved.pip_corner) state.pipCorner = saved.pip_corner;
        if (typeof saved.pip_width === "number" && saved.pip_width >= 220) state.pipWidth = saved.pip_width;
        if (saved.last_media && saved.last_media.id && saved.last_media.title) {
          state.resumeMedia = saved.last_media;
          state.lastMedia = saved.last_media;
        }
        if (saved.global_hotkeys && typeof saved.global_hotkeys === "object") {
          state.globalHotkeys = { ...DEFAULT_GLOBAL_HOTKEYS, ...saved.global_hotkeys };
        }
        if (saved.yt_progress && typeof saved.yt_progress === "object") {
          for (const [k, v] of Object.entries(saved.yt_progress)) {
            if (k && v) {
              state.ytProgressMap[k] = {
                pos: Number(v.position_sec || 0),
                dur: Number(v.duration_sec || 0),
                pct: Number(v.pct || 0),
                updated_at: Number(v.updated_at || 0),
              };
            }
          }
        }
        if (Array.isArray(saved.yt_history)) {
          state.historyVideos = saved.yt_history
            .filter((x) => x && x.id && x.title)
            .map((x) => {
              if (x.progress > 0 && !state.ytProgressMap[x.id]) {
                state.ytProgressMap[x.id] = { pos: 0, dur: 0, pct: Number(x.progress || 0), updated_at: 0 };
              }
              return {
                id: x.id,
                login: x.login || x.author || "",
                channelId: (x.login && x.login.startsWith("UC")) ? x.login : "",
                kind: "video",
                title: x.title,
                author: x.author || "YouTube",
                meta: x.meta || "",
                dur: x.dur || "",
                watchedPct: Number((getYtProgressEntry(x.id) && getYtProgressEntry(x.id).pct) || x.progress || 0),
                thumbUrl: x.thumb_url || "",
                avatarUrl: "",
                live: x.dur === "EN VIVO",
              };
            });
        }
        if (Array.isArray(saved.disabled_services)) {
          const validSet = new Set(SP.PLATFORMS.map((p) => p.id));
          const cleanDis = saved.disabled_services
            .map((x) => String(x || "").trim().toLowerCase())
            .filter((x) => validSet.has(x));
          state.disabledServices = new Set(cleanDis);
          if (state.disabledServices.size >= SP.PLATFORMS.length) {
            state.disabledServices.delete("youtube");
          }
        }
        if (!isServiceEnabled(state.platform) || state.platform === "watchparty") {
          state.platform = firstEnabledPlatform();
          state.subtab = defaultSubtabFor(state.platform);
        }
        if (Array.isArray(saved.web_bookmarks)) {
          state.webBookmarks = saved.web_bookmarks.filter((b) => b && b.url).slice(0, 40);
        }
        if (Array.isArray(saved.web_history)) {
          state.webHistory = saved.web_history.filter((h) => h && h.url).slice(0, 15);
        }
        if (typeof saved.watchparty_relay_url === "string") {
          state.watchparty.relayUrl = saved.watchparty_relay_url.trim();
        }
        if (typeof saved.watchparty_code === "string" && saved.watchparty_code.trim()) {
          state.watchparty.myCode = saved.watchparty_code.trim();
        }
        if (typeof saved.watchparty_secret === "string" && saved.watchparty_secret.trim()) {
          state.watchparty.secret = saved.watchparty_secret.trim();
        }
        if (typeof saved.watchparty_display_name === "string") {
          state.watchparty.displayName = saved.watchparty_display_name.trim();
        }
        if (typeof saved.watchparty_allow_guest_control === "boolean") {
          state.watchparty.allowGuestControl = saved.watchparty_allow_guest_control;
        }
        if (Array.isArray(saved.watchparty_friends)) {
          state.watchparty.friends = saved.watchparty_friends
            .filter((f) => f && f.code)
            .map((f) => ({ code: String(f.code).trim().toUpperCase(), name: String(f.name || f.code).trim() }));
        }
      }
    } catch (_) {}

    applyTheme();
    setSplash(32, "Verificando cuenta y precargando feeds...");

    function initMiniPipDrag() {
      const pip = document.getElementById("sp-mini-pip");
      const resizer = document.getElementById("mini-pip-resize");
      if (!pip) return;
      let startX = 0, startY = 0, origL = 0, origT = 0, origW = 296, origR = 0, origB = 0;
      let dragging = false, resizing = false, moved = false;
      let pipHideTimer = null;

      function pingPipControls() {
        pip.classList.add("pip-controls-visible");
        clearTimeout(pipHideTimer);
        pipHideTimer = setTimeout(() => {
          if (
            !dragging &&
            !resizing &&
            !pip.querySelector("#pip-vol-slider:active") &&
            !pip.querySelector("#pip-seek-slider:active") &&
            !pip.querySelector(".mini-pip-vol-wrap.open")
          ) {
            pip.classList.remove("pip-controls-visible");
          }
        }, 1050);
      }

      function hidePipControls() {
        clearTimeout(pipHideTimer);
        if (!dragging && !resizing && !pip.querySelector("#pip-vol-slider:active")) {
          const vw = document.getElementById("pip-vol-wrap");
          if (vw) vw.classList.remove("open");
          pip.classList.remove("pip-controls-visible");
        }
      }

      pip.addEventListener("mouseenter", pingPipControls);
      pip.addEventListener("mousemove", pingPipControls);
      pip.addEventListener("mouseleave", hidePipControls);
      pip.addEventListener("input", pingPipControls);

      if (resizer) {
        resizer.addEventListener("pointerdown", (e) => {
          if (e.button !== 0) return;
          e.stopPropagation();
          resizing = true;
          const rect = pip.getBoundingClientRect();
          startX = e.clientX;
          startY = e.clientY;
          origW = rect.width;
          origR = rect.right;
          origB = rect.bottom;
          pip.classList.add("dragging");
          resizer.setPointerCapture(e.pointerId);
        });

        resizer.addEventListener("pointermove", (e) => {
          if (!resizing) return;
          const dx = startX - e.clientX;
          const dy = Math.round(((startY - e.clientY) * 16) / 9);
          const delta = Math.abs(dx) >= Math.abs(dy) ? dx : dy;
          const newW = clampPipWidth(origW + delta);
          const newH = Math.round((newW * 9) / 16);
          state.pipWidth = newW;
          pip.style.width = `${newW}px`;
          pip.style.height = `${newH}px`;
          applyPipSizeClasses(pip, newW);
          pip.style.left = `${Math.max(8, origR - newW)}px`;
          pip.style.top = `${Math.max(8, origB - newH)}px`;
        });

        const endResize = (e) => {
          if (!resizing) return;
          resizing = false;
          try { resizer.releasePointerCapture(e.pointerId); } catch (_) {}
          pip.classList.remove("dragging");
          positionMiniPipCorner(true);
          scheduleSaveState();
        };
        resizer.addEventListener("pointerup", endResize);
        resizer.addEventListener("pointercancel", endResize);
      }

      pip.addEventListener("pointerdown", (e) => {
        if (e.button !== 0) return;
        if (e.target.closest("button") || e.target.closest("input") || e.target.closest("#mini-pip-resize") || e.target.closest(".mini-pip-vol-pop") || e.target.closest(".mini-pip-seek-wrap")) return;
        dragging = true;
        moved = false;
        const rect = pip.getBoundingClientRect();
        startX = e.clientX;
        startY = e.clientY;
        origL = rect.left;
        origT = rect.top;
        pip.setPointerCapture(e.pointerId);
      });

      pip.addEventListener("pointermove", (e) => {
        if (!dragging) return;
        const dx = e.clientX - startX;
        const dy = e.clientY - startY;
        if (!moved && Math.hypot(dx, dy) > 5) {
          moved = true;
          pip.classList.add("dragging");
        }
        if (!moved) return;
        const maxL = window.innerWidth - pip.offsetWidth - 8;
        const maxT = window.innerHeight - pip.offsetHeight - 8;
        const nx = Math.max(8, Math.min(maxL, origL + dx));
        const ny = Math.max(8, Math.min(maxT, origT + dy));
        pip.style.left = `${nx}px`;
        pip.style.top = `${ny}px`;
      });

      let pipClickTimer = null;
      let pipLastTapTs = 0;

      const endDrag = (e) => {
        if (!dragging) return;
        dragging = false;
        try { pip.releasePointerCapture(e.pointerId); } catch (_) {}
        pip.classList.remove("dragging");
        if (!moved) {
          const now = performance.now();
          if (now - pipLastTapTs < 260) {
            pipLastTapTs = 0;
            clearTimeout(pipClickTimer);
            pipClickTimer = null;
            toggleTheater();
            return;
          }
          pipLastTapTs = now;
          clearTimeout(pipClickTimer);
          pipClickTimer = setTimeout(() => {
            pipClickTimer = null;
            if (state.playingVideo && (!state.playerOpen || state.playerKind === "music")) {
              state.paused = !state.paused;
              syncVideoElementState();
              if (state.paused) saveYtPlaybackProgress(true);
              pingPipControls();
            }
          }, 230);
          return;
        }
        const rect = pip.getBoundingClientRect();
        const cx = rect.left + rect.width / 2;
        const cy = rect.top + rect.height / 2;
        const corners = ["tl", "tr", "bl", "br"];
        let best = "br";
        let bestDist = Infinity;
        for (const c of corners) {
          const pt = pipCornerCoords(c);
          const pcx = pt.left + pip.offsetWidth / 2;
          const pcy = pt.top + pip.offsetHeight / 2;
          const d = Math.hypot(cx - pcx, cy - pcy);
          if (d < bestDist) {
            bestDist = d;
            best = c;
          }
        }
        state.pipCorner = best;
        positionMiniPipCorner(true);
        scheduleSaveState();
      };

      pip.addEventListener("pointerup", endDrag);
      pip.addEventListener("pointercancel", endDrag);
      window.addEventListener("resize", () => {
        state.pipWidth = clampPipWidth(state.pipWidth);
        if (!pip.classList.contains("hidden")) positionMiniPipCorner(false);
      });
    }

    let updateNotifiedSource = "";
    function pollUpdateReady() {
      tauriInvoke("check_update_ready")
        .then((res) => {
          const isReady = Boolean(res && typeof res === "object" ? res.ready : res);
          const source = isReady
            ? String((res && typeof res === "object" && res.source) || "local")
            : "";
          if (isReady !== state.updateReady || source !== state.updateSource) {
            state.updateReady = isReady;
            state.updateSource = source;
            renderRail();
            if (isReady && source !== updateNotifiedSource) {
              updateNotifiedSource = source;
              const isGit = source === "git";
              tauriInvoke("send_native_notification", {
                title: isGit ? "Actualización disponible en GitHub" : "Nueva versión de SwiftPlay v2 lista",
                body: isGit
                  ? "Un colaborador subió cambios nuevos. Haz clic en ↺ en la barra izquierda para actualizar y reiniciar."
                  : "Haz clic en ↺ en la barra izquierda para reiniciar y actualizar.",
              }).catch(() => {});
              playSoftChime();
            }
          }
        })
        .catch(() => {});
    }

    ensureGlobalEventListeners();
    applyGlobalHotkeysToBackend();
    syncDiscordNotifyCfgToBackend();
    initMiniPipDrag();
    renderAll(false);

    try {
      const binfo = await tauriInvoke("get_app_build_info");
      const rawTag = binfo && (binfo.build_tag || binfo.tag || binfo.version);
      if (rawTag) {
        state.appBuildTag = String(rawTag);
        state.appBuildBranch = String((binfo && binfo.branch) || "");
      }
    } catch (_) {}
    logInfo("BOOT", `UI ready · ${state.appBuildTag}${state.appBuildBranch ? ` (${state.appBuildBranch})` : ""}`);

    try {
      const prof = await tauriInvoke("yt_get_account_status");
      if (prof) state.ytAccount = prof;
    } catch (_) {}
    renderTopBar();

    let doneTasks = 0;
    let totalTasks = 1;
    const bumpTask = (label) => {
      doneTasks += 1;
      const pct = 35 + Math.round((doneTasks / totalTasks) * 61);
      setSplash(pct, label);
    };

    const preloadList = [];
    if (isServiceEnabled("youtube")) {
      preloadList.push(ensureYoutubeHome(true).finally(() => bumpTask("YouTube listo...")));
    }
    if (isServiceEnabled("twitch")) {
      preloadList.push(ensureLiveFeedFor("twitch", "Español", "", true).finally(() => bumpTask("Twitch listo...")));
    }
    if (isServiceEnabled("kick")) {
      preloadList.push(ensureLiveFeedFor("kick", "Español", "", true).finally(() => bumpTask("Kick listo...")));
    }
    if (isServiceEnabled("youtube") || isServiceEnabled("twitch") || isServiceEnabled("kick")) {
      preloadList.push(pollFavoritesLive().finally(() => bumpTask("Favoritos sincronizados")));
    }
    totalTasks = Math.max(1, preloadList.length);
    if (isServiceEnabled("ytmusic")) {
      ensureYtmHome(false).catch(() => {});
    }
    if (preloadList.length > 0) {
      const preloadTasks = Promise.allSettled(preloadList);
      await Promise.race([preloadTasks, new Promise((r) => setTimeout(r, 6500))]);
    }

    setSplash(100, "¡Listo!");
    renderAll(true);
    if (splashEl) {
      splashEl.classList.add("done");
      setTimeout(() => { if (splashEl.parentNode) splashEl.remove(); }, 320);
    }

    ensureTicketsLoaded(false);
    pollAppMetrics(true);
    setInterval(() => {
      if (!document.hidden && state.playingVideo && isCurrentVideoLive()) {
        updateYtTimeDom();
      }
    }, 1000);
    setInterval(pollAppMetrics, 4000);
    setInterval(pollFavoritesLive, 90000);
    setTimeout(pollUpdateReady, 2000);
    setTimeout(autoConnectDiscordBackground, 1800);
    setTimeout(() => {
      tauriInvoke("wp_get_status").then((st) => {
        if (st && typeof st === "object") {
          state.watchparty.connected = Boolean(st.connected);
          state.watchparty.connecting = Boolean(st.connecting);
          if (st.error) state.watchparty.error = String(st.error);
          if (st.code) state.watchparty.myCode = String(st.code);
          if (isWpPanelVisible()) rerenderMusicWpSafe();
        }
      }).catch(() => {});
      if (state.watchparty && state.watchparty.relayUrl) connectWatchParty(true);
    }, 1500);
    setInterval(() => {
      const wp = state.watchparty;
      if (!wp || !wp.connected || !state.musicActive || state.musicPaused) return;
      if (wp.partyHostCode && wp.partyHostCode !== wp.myCode) return;
      pushWpPresence(true);
    }, 15000);
    setInterval(pollUpdateReady, 8000);
    document.addEventListener("visibilitychange", () => {
      if (!document.hidden) pollAppMetrics(true);
    });
    const contentEl = document.getElementById("content-area");
    if (contentEl && typeof ResizeObserver !== "undefined") {
      new ResizeObserver(() => syncAllOverlays(false)).observe(contentEl);
    }
    window.addEventListener("resize", () => syncAllOverlays(false));
  }

  window.addEventListener("beforeunload", () => {
    saveYtPlaybackProgress(true);
  });

  bootstrapApp();
})();
