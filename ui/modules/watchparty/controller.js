import { tauriInvoke } from "../../core/tauri.js";
import { logInfo, logWarn, logError } from "../../core/logger.js";

const VALID_USERNAME_RE = /^[a-zA-Z0-9_-]{3,20}$/;
const DEFAULT_TEST_USER = "test";
const DEFAULT_TEST_PASS = "test123";

export function createWatchPartyController({
  state,
  scheduleSaveState,
  renderContent,
  renderBottomBar,
  renderModal,
  getHlsMusicInstance,
  syncMusicElementState,
  updateMusicProgressDom,
  resolveAndPlayMusic,
  showToast,
}) {
  let wpApplyingRemoteSyncCount = 0;
  let wpPendingAnchor = null; // { videoId, basePos, receivedAtMs, dur, paused }
  let wpPresenceTimer = null;
  let wpSeekSyncTimer = null;
  let wpStatusPollTimer = null;
  let wpRejoinTimer = null;
  let wpHostDropTimer = null;

  function clearRejoinTimers() {
    clearTimeout(wpRejoinTimer);
    wpRejoinTimer = null;
    clearTimeout(wpHostDropTimer);
    wpHostDropTimer = null;
    wpState().partyNeedsRejoin = false;
  }

  function scheduleHostDropTimeout(hostCode) {
    if (wpHostDropTimer) return;
    wpHostDropTimer = setTimeout(() => {
      wpHostDropTimer = null;
      const wp = wpState();
      if (!wp.partyNeedsRejoin || !wp.partyHostCode || wp.partyHostCode !== hostCode) return;
      clearTimeout(wpRejoinTimer);
      wpRejoinTimer = null;
      wp.partyNeedsRejoin = false;
      tauriInvoke("wp_leave_music_party").catch(() => {});
      wp.partyHostCode = "";
      wp.partyHostName = "";
      wp.partyMembers = [];
      wp.partyRev = 0;
      renderBottomBar();
      refreshVisibleUi();
      showWpToast("La sala se cerró porque el anfitrión se desconectó.");
    }, 35000);
  }

  function attemptPartyRejoin(hostCode, delayMs = 0) {
    if (!hostCode) return;
    clearTimeout(wpRejoinTimer);
    wpRejoinTimer = setTimeout(() => {
      wpRejoinTimer = null;
      const wp = wpState();
      if (!wp.connected || !wp.partyNeedsRejoin || wp.partyHostCode !== hostCode) return;
      logInfo("WATCHPARTY", `party_rejoin_attempt host=${hostCode}`);
      tauriInvoke("wp_join_music_party", { hostCode }).catch(() => {});
    }, delayMs);
  }

  function computeAnchorPos(anchor) {
    if (!anchor) return 0;
    let pos = Number(anchor.basePos || 0);
    if (!anchor.paused) {
      const elapsed = Math.max(0, (Date.now() - Number(anchor.receivedAtMs || Date.now())) / 1000);
      pos += elapsed;
    }
    const dur = Number(anchor.dur || 0);
    if (dur > 0) pos = Math.min(dur, pos);
    return Math.max(0, pos);
  }

  function getPendingStartPos(videoId) {
    if (!wpPendingAnchor || wpPendingAnchor.videoId !== String(videoId || "")) return 0;
    return computeAnchorPos(wpPendingAnchor);
  }

  function wpState() {
    return state.watchparty || (state.watchparty = {});
  }

  function isAuthenticated() {
    const wp = wpState();
    return Boolean(
      typeof wp.username === "string" &&
      wp.username.trim().length >= 3 &&
      typeof wp.token === "string" &&
      wp.token.trim().length >= 16
    );
  }

  function getEffectiveCode() {
    const wp = wpState();
    if (typeof wp.username === "string" && wp.username.trim().length >= 3) {
      return wp.username.trim().toUpperCase();
    }
    return String(wp.myCode || "").trim().toUpperCase();
  }

  function getLocalDisplayName() {
    const wp = wpState();
    if (wp.username && wp.username.trim()) return wp.username.trim();
    if (wp.displayName && wp.displayName.trim()) return wp.displayName.trim();
    if (state.ytAccount && state.ytAccount.authenticated && state.ytAccount.name) {
      return state.ytAccount.name;
    }
    return getEffectiveCode() || "SwiftPlay";
  }

  function isPanelVisible() {
    return Boolean(
      (state.platform === "ytmusic" && state.subtab === "Escuchar juntos") ||
      (state.playerOpen && state.playerKind === "music" && state.ytmRightTab === "watchparty")
    );
  }

  function isApplyingRemoteSync() {
    return wpApplyingRemoteSyncCount > 0;
  }

  function isGuestReadOnly() {
    const wp = wpState();
    const myCode = getEffectiveCode();
    return Boolean(wp && wp.partyHostCode && wp.partyHostCode !== myCode && !wp.partyAllowGuestControl);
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

  function rerenderPanelSafe() {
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
    const sel = active.id ? `#${active.id}` : "";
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

  function refreshVisibleUi() {
    if (isPanelVisible()) rerenderPanelSafe();
    if (state.modal === "settings") renderModal();
  }

  function syncFromSavedState(saved) {
    if (!saved || typeof saved !== "object") return;
    const wp = wpState();
    if (typeof saved.watchparty_relay_url === "string") {
      wp.relayUrl = saved.watchparty_relay_url.trim();
    }
    if (typeof saved.watchparty_username === "string") {
      wp.username = saved.watchparty_username.trim();
    }
    if (typeof saved.watchparty_token === "string") {
      wp.token = saved.watchparty_token.trim();
    }
    if (typeof saved.watchparty_code === "string" && saved.watchparty_code.trim()) {
      wp.myCode = saved.watchparty_code.trim().toUpperCase();
    }
    if (wp.username && wp.username.length >= 3) {
      wp.myCode = wp.username.toUpperCase();
    }
    if (typeof saved.watchparty_secret === "string" && saved.watchparty_secret.trim()) {
      wp.secret = saved.watchparty_secret.trim();
    }
    if (typeof saved.watchparty_display_name === "string") {
      wp.displayName = saved.watchparty_display_name.trim();
    }
    if (typeof saved.watchparty_allow_guest_control === "boolean") {
      wp.allowGuestControl = saved.watchparty_allow_guest_control;
    }
    if (Array.isArray(saved.watchparty_friends)) {
      const seen = new Set();
      const own = getEffectiveCode();
      wp.friends = saved.watchparty_friends
        .filter((f) => f && f.code)
        .map((f) => ({
          code: String(f.code).trim().toUpperCase(),
          name: String(f.name || f.code).trim(),
        }))
        .filter((f) => {
          if (f.code.length < 3 || f.code === own || seen.has(f.code)) return false;
          seen.add(f.code);
          return true;
        });
    }
  }

  function serializeForSave() {
    const wp = wpState();
    return {
      watchparty_relay_url: wp.relayUrl || "",
      watchparty_username: wp.username || "",
      watchparty_token: wp.token || "",
      watchparty_code: getEffectiveCode() || wp.myCode || "",
      watchparty_secret: wp.secret || "",
      watchparty_display_name: wp.username || wp.displayName || "",
      watchparty_allow_guest_control: wp.allowGuestControl !== false,
      watchparty_friends: Array.isArray(wp.friends)
        ? wp.friends.slice(0, 80).map((f) => ({ code: String(f.code || ""), name: String(f.name || "") }))
        : [],
    };
  }

  function mergeFriendsList(serverFriends, serverDetail) {
    const wp = wpState();
    const own = getEffectiveCode();
    const map = new Map();
    for (const f of Array.isArray(wp.friends) ? wp.friends : []) {
      const code = String(f && f.code || "").trim().toUpperCase();
      if (code.length < 3 || code === own) continue;
      map.set(code, { code, name: String(f.name || code).trim() || code });
    }
    if (Array.isArray(serverDetail)) {
      for (const item of serverDetail) {
        if (!item || !item.code) continue;
        const code = String(item.code).trim().toUpperCase();
        if (code.length < 3 || code === own) continue;
        map.set(code, { code, name: String(item.name || code).trim() || code });
      }
    }
    if (Array.isArray(serverFriends)) {
      for (const raw of serverFriends) {
        const code = String(raw || "").trim().toUpperCase();
        if (code.length < 3 || code === own) continue;
        if (!map.has(code)) {
          map.set(code, { code, name: code });
        }
      }
    }
    wp.friends = Array.from(map.values()).slice(0, 80);
  }

  function buildMusicDeckPayload() {
    const t = state.playingMusic;
    if (!state.musicActive || !t || !t.id) return null;
    const aud = document.getElementById("sp-music-audio");
    const pos = aud && Number.isFinite(aud.currentTime) ? Number(aud.currentTime) : Number(state.musicCurTime || 0);
    const dur = aud && Number.isFinite(aud.duration) && aud.duration > 0
      ? Number(aud.duration)
      : Number(state.musicDurSec || t.durationSec || 0);
    const fullQueue = Array.isArray(state.musicQueue) ? state.musicQueue : [];
    const rawIdx = fullQueue.findIndex((q) => q && q.id === t.id);
    let queue;
    if (rawIdx >= 0) {
      const startIdx = fullQueue.length > 50
        ? Math.max(0, Math.min(rawIdx - 5, fullQueue.length - 50))
        : 0;
      queue = fullQueue.slice(startIdx, startIdx + 50);
    } else {
      queue = [t, ...fullQueue.slice(0, 49)];
    }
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

  function pushPresence(immediate = false) {
    const wp = wpState();
    if (!wp.connected || !isAuthenticated()) return;
    clearTimeout(wpPresenceTimer);
    const send = () => {
      if (!wpState().connected || !isAuthenticated()) return;
      tauriInvoke("wp_update_presence", {
        name: getLocalDisplayName(),
        allowGuestControl: Boolean(wpState().allowGuestControl),
        music: buildMusicDeckPayload(),
      }).catch(() => {});
    };
    if (immediate) send();
    else wpPresenceTimer = setTimeout(send, 400);
  }

  function pushPartyAction(action = "sync") {
    const wp = wpState();
    if (!wp.connected || !isAuthenticated() || isApplyingRemoteSync()) return;
    if (!wp.partyHostCode) {
      pushPresence(true);
      return;
    }
    const myCode = getEffectiveCode();
    if (wp.partyHostCode !== myCode && !wp.partyAllowGuestControl) return;
    const deck = buildMusicDeckPayload();
    if (!deck) return;
    logInfo(
      "WATCHPARTY",
      `sync_push action=${action} host=${wp.partyHostCode} id=${deck.video_id} pos=${Number(deck.pos || 0).toFixed(1)} paused=${Boolean(deck.paused)} qLen=${Array.isArray(deck.queue) ? deck.queue.length : 0}`
    );
    tauriInvoke("wp_party_sync", {
      hostCode: wp.partyHostCode,
      action,
      music: deck,
    }).catch(() => {});
  }

  function scheduleSeekSync() {
    clearTimeout(wpSeekSyncTimer);
    wpSeekSyncTimer = setTimeout(() => {
      pushPartyAction("seek");
    }, 180);
  }

  function stopStatusPoll() {
    if (wpStatusPollTimer) {
      clearInterval(wpStatusPollTimer);
      wpStatusPollTimer = null;
    }
  }

  function startStatusPoll() {
    stopStatusPoll();
    let tries = 0;
    wpStatusPollTimer = setInterval(() => {
      tries += 1;
      if (tries > 20) {
        stopStatusPoll();
        return;
      }
      tauriInvoke("wp_get_status").then((st) => {
        if (!st || typeof st !== "object") return;
        const wp = wpState();
        const nextConn = Boolean(st.connected);
        const nextIng = Boolean(st.connecting);
        const nextErr = String(st.error || "");
        const changed =
          wp.connected !== nextConn ||
          wp.connecting !== nextIng ||
          wp.error !== nextErr;
        wp.connected = nextConn;
        wp.connecting = nextIng;
        wp.error = nextErr;
        if (st.code) wp.myCode = String(st.code);
        if (changed) refreshVisibleUi();
        if (nextConn || (!nextIng && tries >= 2)) stopStatusPoll();
      }).catch(() => {});
    }, 600);
  }

  function connect(silent = false) {
    const wp = wpState();
    if (!wp.relayUrl || !wp.relayUrl.trim()) {
      if (!silent) {
        wp.showRelaySetup = true;
        refreshVisibleUi();
      }
      return;
    }
    if (!isAuthenticated()) {
      wp.connected = false;
      wp.connecting = false;
      if (!silent) refreshVisibleUi();
      return;
    }
    const myCode = getEffectiveCode();
    wp.myCode = myCode;
    wp.error = "";
    wp.connecting = true;
    startStatusPoll();
    const friendCodes = (wp.friends || []).map((f) => f.code).filter(Boolean);
    logInfo("WATCHPARTY", `connect_start user=${wp.username} friends=${friendCodes.length}`);
    tauriInvoke("wp_connect", {
      relayUrl: wp.relayUrl.trim(),
      code: myCode,
      secret: wp.token.trim(),
      username: wp.username.trim(),
      name: wp.username.trim(),
      avatarUrl: (state.ytAccount && state.ytAccount.avatar_url) || null,
      friends: friendCodes,
      allowGuestControl: Boolean(wp.allowGuestControl),
      music: buildMusicDeckPayload(),
    }).catch((err) => {
      logError("WATCHPARTY", `connect_err err=${String(err || "")}`);
      wp.connecting = false;
      wp.connected = false;
      wp.error = String(err || "No se pudo conectar con WatchParty");
      refreshVisibleUi();
    });
  }

  function disconnect() {
    const wp = wpState();
    stopStatusPoll();
    clearRejoinTimers();
    tauriInvoke("wp_disconnect").catch(() => {});
    wp.connected = false;
    wp.connecting = false;
    wp.partyHostCode = "";
    wp.partyHostName = "";
    wp.partyMembers = [];
    wp.partyRev = 0;
    renderBottomBar();
    refreshVisibleUi();
  }

  async function submitAuthForm() {
    const wp = wpState();
    if (wp.authBusy) return;
    const mode = wp.authMode === "login" ? "login" : "register";
    const userEl = document.getElementById("wp-auth-user");
    const passEl = document.getElementById("wp-auth-pass");
    const pass2El = document.getElementById("wp-auth-pass2");

    const username = ((userEl && userEl.value) || wp.authDraft?.username || "").trim().replace(/^@+/, "");
    const password = String((passEl && passEl.value) || wp.authDraft?.password || "");
    const confirm = String((pass2El && pass2El.value) || wp.authDraft?.confirm || "");

    if (!wp.relayUrl || !wp.relayUrl.trim()) {
      wp.showRelaySetup = true;
      wp.authError = "Configura primero la URL del servidor WatchParty.";
      refreshVisibleUi();
      return;
    }
    if (!VALID_USERNAME_RE.test(username)) {
      wp.authError = "El usuario debe tener entre 3 y 20 caracteres (solo letras, números, _ o -).";
      refreshVisibleUi();
      return;
    }
    if (password.length < 6 || password.length > 72) {
      wp.authError = "La contraseña debe tener entre 6 y 72 caracteres.";
      refreshVisibleUi();
      return;
    }
    if (mode === "register" && password !== confirm) {
      wp.authError = "Las contraseñas no coinciden.";
      refreshVisibleUi();
      return;
    }

    wp.authBusy = true;
    wp.authError = "";
    wp.error = "";
    refreshVisibleUi();
    try {
      const cmd = mode === "register" ? "wp_register" : "wp_login";
      const res = await tauriInvoke(cmd, {
        relayUrl: wp.relayUrl.trim(),
        username,
        password,
      });
      if (!res || !res.token) {
        throw new Error((res && res.error) || "Respuesta incompleta del servidor WatchParty.");
      }
      wp.username = String(res.username || username).trim();
      wp.token = String(res.token || "").trim();
      wp.myCode = String(res.code || wp.username.toUpperCase()).trim().toUpperCase();
      wp.displayName = wp.username;
      wp.authDraft = { username: "", password: "", confirm: "" };
      wp.authError = "";
      wp.error = "";
      mergeFriendsList(res.friends, res.friends_detail);
      scheduleSaveState(true);
      logInfo("WATCHPARTY", `auth_ok mode=${mode} user=${wp.username}`);
      showWpToast(mode === "register" ? `Cuenta creada: @${wp.username}` : `Sesión iniciada: @${wp.username}`);
      connect(false);
    } catch (err) {
      const msg = String(err || "No se pudo autenticar.");
      logError("WATCHPARTY", `auth_err mode=${mode} err=${msg}`);
      wp.authError = msg;
    } finally {
      wp.authBusy = false;
      refreshVisibleUi();
    }
  }

  function logout() {
    const wp = wpState();
    stopStatusPoll();
    const prevUser = wp.username || "";
    const prevToken = wp.token || "";
    const relayUrl = wp.relayUrl || "";
    tauriInvoke("wp_logout", { relayUrl, username: prevUser, token: prevToken }).catch(() => {});
    wp.username = "";
    wp.token = "";
    wp.connected = false;
    wp.connecting = false;
    wp.error = "";
    wp.authError = "";
    wp.authMode = "login";
    wp.authDraft = { username: prevUser, password: "", confirm: "" };
    wp.partyHostCode = "";
    wp.partyHostName = "";
    wp.partyMembers = [];
    wp.partyRev = 0;
    wp.friendsLive = [];
    wp.incomingRequests = [];
    wp.outgoingRequests = [];
    wp.addBusy = false;
    wp.addError = "";
    wpPendingAnchor = null;
    scheduleSaveState(true);
    renderBottomBar();
    refreshVisibleUi();
    showWpToast("Sesión de WatchParty cerrada.");
  }

  async function autoLoginDefaultTestAccount() {
    const wp = wpState();
    if (!state.isTestInstance || !wp.relayUrl || !wp.relayUrl.trim() || isAuthenticated() || wp.authBusy) {
      return;
    }
    wp.authMode = "login";
    wp.authDraft = { username: DEFAULT_TEST_USER, password: DEFAULT_TEST_PASS, confirm: "" };
    wp.authBusy = true;
    wp.authError = "";
    refreshVisibleUi();
    try {
      const res = await tauriInvoke("wp_login", {
        relayUrl: wp.relayUrl.trim(),
        username: DEFAULT_TEST_USER,
        password: DEFAULT_TEST_PASS,
      });
      if (res && res.token) {
        wp.username = String(res.username || DEFAULT_TEST_USER).trim();
        wp.token = String(res.token || "").trim();
        wp.myCode = String(res.code || wp.username.toUpperCase()).trim().toUpperCase();
        wp.displayName = wp.username;
        wp.authDraft = { username: "", password: "", confirm: "" };
        wp.authError = "";
        wp.error = "";
        mergeFriendsList(res.friends, res.friends_detail);
        scheduleSaveState(true);
        logInfo("WATCHPARTY", `test_autologin_ok user=${wp.username}`);
        connect(true);
      } else {
        logWarn("WATCHPARTY", "test_autologin_incomplete");
      }
    } catch (err) {
      logWarn("WATCHPARTY", `test_autologin_err err=${String(err || "")}`);
      wp.authMode = "login";
      wp.authDraft = { username: DEFAULT_TEST_USER, password: DEFAULT_TEST_PASS, confirm: "" };
    } finally {
      wp.authBusy = false;
      refreshVisibleUi();
    }
  }

  function applyPendingAudioStart(aud) {
    if (!aud || !wpPendingAnchor) return false;
    const curId = state.playingMusic && state.playingMusic.id;
    if (curId && curId !== wpPendingAnchor.videoId) {
      wpPendingAnchor = null;
      return false;
    }
    const anchor = wpPendingAnchor;
    const targetPos = computeAnchorPos(anchor);
    if (targetPos > 1.0 && Math.abs(Number(aud.currentTime || 0) - targetPos) > 1.2) {
      try { aud.currentTime = targetPos; } catch (_) {}
      state.musicCurTime = targetPos;
      updateMusicProgressDom();
    }
    if (anchor.paused) {
      wpPendingAnchor = null;
      state.musicPaused = true;
      try { aud.pause(); } catch (_) {}
      syncMusicElementState({ fromWpSync: true });
      return true;
    }
    if (aud.readyState >= 2) {
      wpPendingAnchor = null;
    }
    return false;
  }

  function applyRemotePartyState(payload) {
    if (!payload || payload.deck !== "music") return;
    const wp = wpState();
    const myCode = getEffectiveCode();

    const rev = Number(payload.rev || 0);
    const isJoin = payload.reason === "join" || payload.action === "join";
    const incomingHost = String(payload.host_code || "").trim().toUpperCase();
    if (incomingHost && wp.partyHostCode && incomingHost !== wp.partyHostCode) {
      wp.partyRev = 0;
    }
    if (!isJoin && rev > 0 && rev <= (wp.partyRev || 0)) {
      logWarn("WATCHPARTY", `sync_drop_stale rev=${rev} curRev=${wp.partyRev} action=${payload.action || ""}`);
      return;
    }
    if (rev > 0) wp.partyRev = rev;
    clearTimeout(wpPresenceTimer);
    clearRejoinTimers();

    wp.partyHostCode = incomingHost || wp.partyHostCode || "";
    wp.partyHostName = payload.host_name || wp.partyHostName || wp.partyHostCode;
    wp.partyAllowGuestControl = payload.allow_guest_control !== false;
    if (Array.isArray(payload.members)) {
      wp.partyMembers = payload.members;
    }

    if (!isJoin && payload.updated_by && String(payload.updated_by).toUpperCase() === myCode) {
      if (isPanelVisible() || (state.playerOpen && state.playerKind === "music")) rerenderPanelSafe();
      return;
    }

    const st = payload.state;
    if (!st || !st.video_id) {
      renderBottomBar();
      if (isPanelVisible() || (state.playerOpen && state.playerKind === "music")) rerenderPanelSafe();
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
      let queueChanged = false;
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
          const curTrackId = state.playingMusic && state.playingMusic.id;
          const keepExistingQueue =
            payload.action === "presence" &&
            st.video_id === curTrackId &&
            mappedQueue.length <= 1 &&
            Array.isArray(state.musicQueue) &&
            state.musicQueue.length > 1;
          if (!keepExistingQueue) {
            const prevQueueIds = (Array.isArray(state.musicQueue) ? state.musicQueue : []).map((x) => x && x.id).join(",");
            const nextQueueIds = mappedQueue.map((x) => x.id).join(",");
            if (prevQueueIds !== nextQueueIds) {
              state.musicQueue = mappedQueue;
              queueChanged = true;
            }
          }
        }
      }

      const nowSec = Date.now() / 1000;
      const rawElapsed = st.paused ? 0 : Math.max(0, nowSec - Number(st.updated_at || nowSec));
      const maxElapsed = isJoin ? Math.max(0, Number(st.duration_sec || 600)) : 8;
      const elapsed = Math.min(maxElapsed, rawElapsed);
      const dur = Number(st.duration_sec || 0);
      let expectedPos = Math.max(0, Number(st.pos || 0) + elapsed);
      if (dur > 0) expectedPos = Math.min(dur, expectedPos);

      logInfo(
        "WATCHPARTY",
        `sync_apply rev=${rev} action=${payload.action || ""} host=${wp.partyHostCode} id=${st.video_id} expectedPos=${expectedPos.toFixed(1)} paused=${Boolean(st.paused)} qLen=${Array.isArray(st.queue) ? st.queue.length : 0}`
      );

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
        wpPendingAnchor = {
          videoId: String(st.video_id),
          basePos: expectedPos,
          receivedAtMs: Date.now(),
          dur,
          paused: Boolean(st.paused),
        };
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
        wpPendingAnchor = null;
        const prevPaused = state.musicPaused;
        state.musicPaused = Boolean(st.paused);
        syncMusicElementState({ fromWpSync: true });
        const aud = document.getElementById("sp-music-audio");
        const hlsMusic = typeof getHlsMusicInstance === "function" ? getHlsMusicInstance() : null;
        if (aud && (aud.src || hlsMusic)) {
          const curT = Number(aud.currentTime || 0);
          const tol = payload.action === "seek" ? 1.0 : 2.8;
          if (Math.abs(curT - expectedPos) > tol) {
            logInfo(
              "WATCHPARTY",
              `sync_drift_seek cur=${curT.toFixed(1)} expected=${expectedPos.toFixed(1)} diff=${(curT - expectedPos).toFixed(1)}`
            );
            try { aud.currentTime = expectedPos; } catch (_) {}
            state.musicCurTime = expectedPos;
            updateMusicProgressDom();
          }
        }
        if (prevPaused !== state.musicPaused) {
          renderBottomBar();
        }
        if (isPanelVisible() || (queueChanged && state.playerOpen && state.playerKind === "music")) {
          rerenderPanelSafe();
        }
        releaseSync(250);
      }
    } catch (_) {
      releaseSync(200);
    }
  }

  function registerTauriListeners(evApi) {
    if (!evApi || typeof evApi.listen !== "function") return;

    evApi.listen("wp-status", (ev) => {
      const p = ev && ev.payload;
      if (!p) return;
      const wp = wpState();
      const wasConnected = Boolean(wp.connected);
      wp.connected = Boolean(p.connected);
      wp.connecting = Boolean(p.connecting);
      wp.error = String(p.error || "");
      if (p.code) wp.myCode = String(p.code);
      if (wp.connected || !wp.connecting) stopStatusPoll();
      if (!wasConnected && wp.connected) {
        const myCode = getEffectiveCode();
        if (wp.partyHostCode && wp.partyHostCode === myCode) {
          pushPresence(true);
          setTimeout(() => {
            const w = wpState();
            if (w.connected && w.partyHostCode === myCode && state.musicActive) {
              pushPartyAction("sync");
            }
          }, 700);
        } else if (wp.partyHostCode && wp.partyNeedsRejoin) {
          attemptPartyRejoin(wp.partyHostCode, 200);
        }
      }
      refreshVisibleUi();
    });

    evApi.listen("wp-auth-expired", () => {
      const wp = wpState();
      logWarn("WATCHPARTY", "auth_expired event received");
      stopStatusPoll();
      clearRejoinTimers();
      const prevUser = wp.username || "";
      wp.token = "";
      wp.connected = false;
      wp.connecting = false;
      wp.authMode = "login";
      wp.authDraft = { username: prevUser, password: "", confirm: "" };
      wp.authError = "Tu sesión expiró o es inválida. Inicia sesión de nuevo.";
      wp.partyHostCode = "";
      wp.partyHostName = "";
      wp.partyMembers = [];
      wp.partyRev = 0;
      wp.incomingRequests = [];
      wp.outgoingRequests = [];
      wp.addBusy = false;
      wp.addError = "";
      wpPendingAnchor = null;
      scheduleSaveState(true);
      renderBottomBar();
      refreshVisibleUi();
    });

    evApi.listen("wp-friends", (ev) => {
      const p = ev && ev.payload;
      if (!p || !Array.isArray(p.friends)) return;
      const wp = wpState();
      wp.friendsLive = p.friends;
      if (isAuthenticated()) {
        const own = getEffectiveCode();
        wp.friends = p.friends
          .filter((lf) => lf && lf.code && String(lf.code).trim().toUpperCase() !== own)
          .map((lf) => {
            const code = String(lf.code).trim().toUpperCase();
            return {
              code,
              name: String(lf.name || code).trim() || code,
            };
          });
        scheduleSaveState();
      } else {
        let changedNames = false;
        p.friends.forEach((lf) => {
          const local = (wp.friends || []).find((x) => x.code === lf.code);
          if (local && lf.name && lf.name !== local.name && lf.name !== lf.code) {
            local.name = lf.name;
            changedNames = true;
          }
        });
        if (changedNames) scheduleSaveState();
      }
      if (wp.partyHostCode && wp.partyNeedsRejoin) {
        const hostEntry = p.friends.find(
          (lf) => lf && String(lf.code || "").trim().toUpperCase() === wp.partyHostCode
        );
        if (hostEntry && hostEntry.online) {
          attemptPartyRejoin(wp.partyHostCode, 150);
        }
      }
      if (isPanelVisible()) rerenderPanelSafe();
    });

    evApi.listen("wp-friend-requests", (ev) => {
      const p = ev && ev.payload;
      if (!p) return;
      const wp = wpState();
      wp.incomingRequests = Array.isArray(p.incoming) ? p.incoming : [];
      wp.outgoingRequests = Array.isArray(p.outgoing) ? p.outgoing : [];
      if (isPanelVisible()) rerenderPanelSafe();
    });

    evApi.listen("wp-friend-request-result", (ev) => {
      const p = ev && ev.payload;
      if (!p) return;
      const wp = wpState();
      wp.addBusy = false;
      if (!p.ok) {
        wp.addError = String(p.error || "No se pudo enviar la solicitud.");
        showWpToast(wp.addError);
        logWarn("WATCHPARTY", `friend_req_err code=${p.code || ""} err=${wp.addError}`);
      } else {
        wp.addError = "";
        if (p.status === "sent" || p.status === "accepted") {
          const inp = document.getElementById("wp-add-code");
          if (inp) inp.value = "";
        }
        if (p.message) showWpToast(String(p.message));
        logInfo("WATCHPARTY", `friend_req_ok status=${p.status || ""} code=${p.code || ""}`);
      }
      if (isPanelVisible()) rerenderPanelSafe();
    });

    evApi.listen("wp-friend-update", (ev) => {
      const f = ev && ev.payload && ev.payload.friend;
      if (!f || !f.code) return;
      const wp = wpState();
      const list = Array.isArray(wp.friendsLive) ? wp.friendsLive.slice() : [];
      const idx = list.findIndex((x) => x.code === f.code);
      if (idx >= 0) list[idx] = f;
      else list.push(f);
      wp.friendsLive = list;
      const local = (wp.friends || []).find((x) => x.code === f.code);
      if (local && f.name && f.name !== local.name && f.name !== f.code) {
        local.name = f.name;
        scheduleSaveState();
      }
      if (wp.partyHostCode && wp.partyNeedsRejoin && String(f.code).trim().toUpperCase() === wp.partyHostCode && f.online) {
        attemptPartyRejoin(wp.partyHostCode, 150);
      }
      if (isPanelVisible()) rerenderPanelSafe();
    });

    evApi.listen("wp-party-state", (ev) => {
      if (ev && ev.payload) applyRemotePartyState(ev.payload);
    });

    evApi.listen("wp-party-members", (ev) => {
      const p = ev && ev.payload;
      if (!p || p.deck !== "music") return;
      const wp = wpState();
      const myCode = getEffectiveCode();
      const hostCode = String(p.host_code || "").trim().toUpperCase();
      const members = Array.isArray(p.members) ? p.members : [];
      if (hostCode && hostCode === myCode) {
        const prevRo = isGuestReadOnly();
        if (members.length > 1) {
          wp.partyHostCode = myCode;
          wp.partyHostName = getLocalDisplayName();
          wp.partyAllowGuestControl = p.allow_guest_control !== false;
          wp.partyMembers = members;
        } else if (wp.partyHostCode === myCode) {
          wp.partyHostCode = "";
          wp.partyHostName = "";
          wp.partyMembers = [];
          wp.partyRev = 0;
        }
        if (prevRo !== isGuestReadOnly()) renderBottomBar();
        if (isPanelVisible() || (state.playerOpen && state.playerKind === "music")) rerenderPanelSafe();
        return;
      }
      if (wp.partyHostCode && hostCode === wp.partyHostCode) {
        const prevRo = isGuestReadOnly();
        wp.partyAllowGuestControl = p.allow_guest_control !== false;
        wp.partyMembers = members;
        if (members.length === 0) {
          logWarn("WATCHPARTY", `party_members_empty host=${hostCode} scheduling_rejoin`);
          wp.partyNeedsRejoin = true;
          scheduleHostDropTimeout(hostCode);
          attemptPartyRejoin(hostCode, 3000);
        } else {
          clearRejoinTimers();
        }
        if (prevRo !== isGuestReadOnly()) renderBottomBar();
        if (isPanelVisible() || (state.playerOpen && state.playerKind === "music")) rerenderPanelSafe();
      }
    });

    evApi.listen("wp-notice", (ev) => {
      const msg = ev && ev.payload && ev.payload.message;
      if (msg) showWpToast(msg);
    });

    evApi.listen("wp-lookup-result", (ev) => {
      const p = ev && ev.payload;
      if (!p || !p.code) return;
      const wp = wpState();
      const code = String(p.code).trim().toUpperCase();
      if (p.found) {
        const list = Array.isArray(wp.friendsLive) ? wp.friendsLive.slice() : [];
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
        wp.friendsLive = list;

        const local = (wp.friends || []).find((x) => String(x.code || "").trim().toUpperCase() === code);
        if (local && p.name && p.name !== local.name) {
          local.name = String(p.name);
          scheduleSaveState();
        }
        if (isPanelVisible()) rerenderPanelSafe();
      } else {
        showWpToast(`No se encontró ningún usuario llamado "${p.code}".`);
      }
    });
  }

  function handleClick(e) {
    const wp = wpState();

    const wpReqAccept = e.target.closest("[data-wp-req-accept]");
    if (wpReqAccept) {
      const from = String(wpReqAccept.dataset.wpReqAccept || "").trim().toUpperCase();
      if (!from || !wp.connected) return true;
      logInfo("WATCHPARTY", `friend_req_respond from=${from} accept=true`);
      tauriInvoke("wp_respond_friend_request", { from, accept: true }).catch((err) => showWpToast(String(err)));
      return true;
    }

    const wpReqReject = e.target.closest("[data-wp-req-reject]");
    if (wpReqReject) {
      const from = String(wpReqReject.dataset.wpReqReject || "").trim().toUpperCase();
      if (!from || !wp.connected) return true;
      logInfo("WATCHPARTY", `friend_req_respond from=${from} accept=false`);
      tauriInvoke("wp_respond_friend_request", { from, accept: false }).catch((err) => showWpToast(String(err)));
      return true;
    }

    const wpReqCancel = e.target.closest("[data-wp-req-cancel]");
    if (wpReqCancel) {
      const to = String(wpReqCancel.dataset.wpReqCancel || "").trim().toUpperCase();
      if (!to || !wp.connected) return true;
      tauriInvoke("wp_cancel_friend_request", { to }).catch((err) => showWpToast(String(err)));
      return true;
    }

    const wpRem = e.target.closest("[data-wp-remove]");
    if (wpRem) {
      e.stopPropagation();
      const code = String(wpRem.dataset.wpRemove || "").trim().toUpperCase();
      logInfo("WATCHPARTY", `friend_remove code=${code}`);
      wp.friends = (wp.friends || []).filter((f) => f.code !== code);
      wp.friendsLive = (wp.friendsLive || []).filter((f) => f.code !== code);
      scheduleSaveState(true);
      if (wp.connected) {
        if (isAuthenticated()) {
          tauriInvoke("wp_remove_friend", { code }).catch(() => {});
        } else {
          tauriInvoke("wp_set_friends", { friends: wp.friends.map((f) => f.code) }).catch(() => {});
        }
      }
      renderContent(false);
      return true;
    }

    const wpJoin = e.target.closest("[data-wp-join]");
    if (wpJoin) {
      const hostCode = String(wpJoin.dataset.wpJoin || "").trim().toUpperCase();
      if (!hostCode || !wp.connected) return true;
      if (wp.partyHostCode === hostCode) {
        clearRejoinTimers();
        tauriInvoke("wp_leave_music_party").catch(() => {});
        wp.partyHostCode = "";
        wp.partyHostName = "";
        wp.partyMembers = [];
        wp.partyRev = 0;
        renderBottomBar();
        renderContent(false);
        return true;
      }
      wp.partyRev = 0;
      tauriInvoke("wp_join_music_party", { hostCode }).catch((err) => showWpToast(String(err)));
      return true;
    }

    const wpAct = e.target.closest("[data-wp-act]");
    if (wpAct) {
      const a = wpAct.dataset.wpAct;
      if (a === "toggle-power") {
        if (wp.connected || wp.connecting) {
          disconnect();
        } else if (!isAuthenticated()) {
          showWpToast("Inicia sesión primero en YT Music → Escuchar juntos.");
        } else {
          connect(false);
        }
        if (state.modal) renderModal();
        else renderContent(false);
        return true;
      }
      if (a === "toggle-relay-setup") {
        wp.showRelaySetup = !wp.showRelaySetup;
        renderContent(false);
        return true;
      }
      if (a === "leave-party") {
        clearRejoinTimers();
        tauriInvoke("wp_leave_music_party").catch(() => {});
        wp.partyHostCode = "";
        wp.partyHostName = "";
        wp.partyMembers = [];
        wp.partyRev = 0;
        renderBottomBar();
        renderContent(false);
        return true;
      }
      if (a === "copy-username" || a === "copy-code") {
        const textToCopy = (wp.username && wp.username.trim()) || getEffectiveCode();
        if (navigator.clipboard && textToCopy) {
          navigator.clipboard.writeText(textToCopy).catch(() => {});
        }
        wp.copied = true;
        renderContent(false);
        setTimeout(() => {
          wpState().copied = false;
          if (isPanelVisible()) rerenderPanelSafe();
        }, 1200);
        return true;
      }
      if (a === "switch-auth-mode") {
        const nextMode = wpAct.dataset.wpAuthMode === "login" ? "login" : "register";
        if (wp.authMode !== nextMode) {
          wp.authMode = nextMode;
          wp.authError = "";
          renderContent(false);
        }
        return true;
      }
      if (a === "logout") {
        logout();
        return true;
      }
      return true;
    }

    return false;
  }

  function handleChange(e) {
    if (e.target && e.target.dataset && e.target.dataset.wpChk === "ctrl") {
      const wp = wpState();
      wp.allowGuestControl = e.target.checked;
      if (wp.partyHostCode && wp.partyHostCode === getEffectiveCode()) {
        wp.partyAllowGuestControl = e.target.checked;
      }
      scheduleSaveState(true);
      pushPresence(true);
      if (isPanelVisible()) renderContent(false);
      return true;
    }
    return false;
  }

  function handleInput(e) {
    const id = e && e.target && e.target.id;
    if (id !== "wp-auth-user" && id !== "wp-auth-pass" && id !== "wp-auth-pass2") {
      return false;
    }
    const wp = wpState();
    if (!wp.authDraft || typeof wp.authDraft !== "object") {
      wp.authDraft = { username: "", password: "", confirm: "" };
    }
    if (id === "wp-auth-user") wp.authDraft.username = e.target.value;
    else if (id === "wp-auth-pass") wp.authDraft.password = e.target.value;
    else if (id === "wp-auth-pass2") wp.authDraft.confirm = e.target.value;
    return true;
  }

  function handleSubmit(e) {
    if (!e || !e.target || !e.target.dataset) return false;
    const wp = wpState();

    if (e.target.dataset.wpRelayForm) {
      e.preventDefault();
      const inp = document.getElementById("wp-relay-input");
      const url = ((inp && inp.value) || "").trim();
      if (!url) return true;
      wp.relayUrl = url;
      wp.showRelaySetup = false;
      wp.authError = "";
      scheduleSaveState(true);
      if (isAuthenticated()) {
        connect(false);
      } else if (state.isTestInstance) {
        autoLoginDefaultTestAccount();
      }
      renderContent(false);
      return true;
    }

    if (e.target.dataset.wpAuthForm) {
      e.preventDefault();
      submitAuthForm();
      return true;
    }

    if (e.target.dataset.wpAddForm) {
      e.preventDefault();
      if (wp.addBusy) return true;
      const inp = document.getElementById("wp-add-code");
      const cleanName = ((inp && inp.value) || "").trim().replace(/^@+/, "");
      const code = cleanName.toUpperCase();
      const own = getEffectiveCode();
      if (!VALID_USERNAME_RE.test(cleanName) || code === own) {
        wp.addError = "Usuario inválido (3 a 20 caracteres, letras/números/_/-, distinto al tuyo).";
        showWpToast(wp.addError);
        renderContent(false);
        return true;
      }
      if (!wp.connected) {
        wp.addError = "Conéctate primero para enviar una solicitud.";
        showWpToast(wp.addError);
        renderContent(false);
        return true;
      }
      wp.addBusy = true;
      wp.addError = "";
      logInfo("WATCHPARTY", `friend_req_send to=${cleanName}`);
      renderContent(false);
      tauriInvoke("wp_send_friend_request", { to: cleanName })
        .then((sent) => {
          if (!sent) {
            wp.addBusy = false;
            wp.addError = "No se pudo enviar la solicitud al servidor.";
            renderContent(false);
          }
        })
        .catch((err) => {
          wp.addBusy = false;
          wp.addError = String(err || "No se pudo enviar la solicitud.");
          renderContent(false);
        });
      return true;
    }

    return false;
  }

  function startBootSync() {
    setTimeout(() => {
      tauriInvoke("wp_get_status").then((st) => {
        if (st && typeof st === "object") {
          const wp = wpState();
          wp.connected = Boolean(st.connected);
          wp.connecting = Boolean(st.connecting);
          if (st.error) wp.error = String(st.error);
          if (st.code) wp.myCode = String(st.code);
          if (isPanelVisible()) rerenderPanelSafe();
        }
      }).catch(() => {});
      const wp = wpState();
      if (wp && wp.relayUrl && isAuthenticated()) {
        connect(true);
      } else if (state.isTestInstance && wp && wp.relayUrl && !isAuthenticated()) {
        autoLoginDefaultTestAccount();
      }
    }, 1500);

    setInterval(() => {
      const wp = wpState();
      if (!wp || !wp.connected || !state.musicActive || state.musicPaused) return;
      if (wp.partyHostCode && wp.partyHostCode !== getEffectiveCode()) return;
      pushPresence(true);
    }, 15000);
  }

  return {
    isAuthenticated,
    getEffectiveCode,
    getLocalDisplayName,
    isPanelVisible,
    isApplyingRemoteSync,
    isGuestReadOnly,
    rerenderPanelSafe,
    showToast: showWpToast,
    syncFromSavedState,
    serializeForSave,
    buildMusicDeckPayload,
    pushPresence,
    pushPartyAction,
    scheduleSeekSync,
    getPendingStartPos,
    applyPendingAudioStart,
    applyRemotePartyState,
    connect,
    disconnect,
    logout,
    registerTauriListeners,
    handleClick,
    handleChange,
    handleInput,
    handleSubmit,
    startBootSync,
  };
}
