/**
 * SwiftPlay WatchParty Relay v2 — Cloudflare Worker + Durable Object
 * Zero dependencies, Hibernatable WebSockets, PBKDF2-SHA256 accounts, free-tier compatible.
 */

const VALID_USERNAME_RE = /^[a-zA-Z0-9_-]{3,20}$/;
const VALID_CODE_RE = /^[A-Z0-9_-]{3,24}$/;
const VALID_DECKS = new Set(["video", "music"]);
const MIN_PASSWORD_LEN = 6;
const MAX_PASSWORD_LEN = 72;
const MAX_ACCOUNT_TOKENS = 5;
const PBKDF2_ITERATIONS = 100_000;
const STALE_SOCKET_MS = 75_000;
const HOST_RECONNECT_GRACE_MS = 25_000;
const ALARM_INTERVAL_MS = 60_000;
const MAX_FILE_BYTES = 8 * 1024 * 1024;
const MAX_OFFLINE_FILE_BYTES = 80 * 1024;

const CORS_HEADERS = {
  "access-control-allow-origin": "*",
  "access-control-allow-methods": "GET, POST, OPTIONS",
  "access-control-allow-headers": "Content-Type, Authorization",
};

function sanitizeAttachment(raw) {
  if (!raw || typeof raw !== "object") return null;
  const rawName = String(raw.name || "").trim().slice(0, 120);
  const cleanName = rawName.replace(/[\\/:*?"<>|\x00-\x1F]/g, "_").trim();
  if (!cleanName) return null;
  const sizeNum = Math.round(Number(raw.size || 0) || 0);
  if (sizeNum <= 0 || sizeNum > MAX_FILE_BYTES) return null;
  const mime = String(raw.mime || "application/octet-stream").trim().slice(0, 100) || "application/octet-stream";
  const fileId = String(raw.file_id || "").trim().slice(0, 64);
  const totalChunks = Math.max(0, Math.min(64, Math.trunc(Number(raw.total_chunks || 0) || 0)));
  const dataB64 = String(raw.data_b64 || "");
  if (dataB64.length > 420_000) return null;
  if (!dataB64 && (!fileId || totalChunks <= 0)) return null;
  const out = {
    name: cleanName,
    mime,
    size: sizeNum,
  };
  if (fileId) out.file_id = fileId;
  if (totalChunks > 0) out.total_chunks = totalChunks;
  if (dataB64) out.data_b64 = dataB64;
  return out;
}

function jsonResponse(data, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      ...CORS_HEADERS,
      "content-type": "application/json; charset=utf-8",
      "cache-control": "no-store",
    },
  });
}

function normalizeCode(raw) {
  return String(raw || "").trim().toUpperCase();
}

function normalizeUsername(raw) {
  return String(raw || "").trim();
}

function accountStorageKey(usernameOrCode) {
  return `account:${normalizeUsername(usernameOrCode).toLowerCase()}`;
}

function bytesToHex(bytes) {
  let out = "";
  for (let i = 0; i < bytes.length; i += 1) {
    out += bytes[i].toString(16).padStart(2, "0");
  }
  return out;
}

function hexToBytes(hex) {
  const clean = String(hex || "").trim();
  if (!clean || clean.length % 2 !== 0) return new Uint8Array(0);
  const out = new Uint8Array(clean.length / 2);
  for (let i = 0; i < out.length; i += 1) {
    const byte = Number.parseInt(clean.slice(i * 2, i * 2 + 2), 16);
    if (!Number.isFinite(byte)) return new Uint8Array(0);
    out[i] = byte;
  }
  return out;
}

function randomHex(byteLen) {
  const buf = new Uint8Array(byteLen);
  crypto.getRandomValues(buf);
  return bytesToHex(buf);
}

async function hashPassword(password, saltHex) {
  const enc = new TextEncoder();
  const keyMaterial = await crypto.subtle.importKey(
    "raw",
    enc.encode(String(password || "")),
    "PBKDF2",
    false,
    ["deriveBits"]
  );
  const saltBytes = hexToBytes(saltHex);
  const bits = await crypto.subtle.deriveBits(
    {
      name: "PBKDF2",
      salt: saltBytes,
      iterations: PBKDF2_ITERATIONS,
      hash: "SHA-256",
    },
    keyMaterial,
    256
  );
  return bytesToHex(new Uint8Array(bits));
}

function timingSafeEqualHex(a, b) {
  const sa = String(a || "");
  const sb = String(b || "");
  if (!sa || sa.length !== sb.length) return false;
  let diff = 0;
  for (let i = 0; i < sa.length; i += 1) {
    diff |= sa.charCodeAt(i) ^ sb.charCodeAt(i);
  }
  return diff === 0;
}

async function readJsonBody(request) {
  try {
    const raw = await request.text();
    if (!raw || raw.length > 32_768) return null;
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === "object" ? parsed : null;
  } catch {
    return null;
  }
}

function sanitizeDeckState(raw, deck) {
  if (!raw || typeof raw !== "object") {
    return null;
  }
  const kindRaw = String(raw.kind || (deck === "music" ? "music" : "video"))
    .trim()
    .toLowerCase();
  const kind = deck === "music"
    ? "music"
    : kindRaw === "twitch"
      ? "twitch"
      : kindRaw === "kick"
        ? "kick"
        : "video";
  const videoId = String(raw.video_id || raw.id || "").trim().slice(0, 128);
  const title = String(raw.title || "").trim().slice(0, 180);
  if (!videoId && !title) {
    return null;
  }
  const posNum = Number(raw.pos ?? 0);
  const durNum = Number(raw.duration_sec ?? 0);
  const speedNum = Number(raw.speed ?? 1.0);
  const tsNum = Number(raw.updated_at ?? Date.now() / 1000);
  const out = {
    video_id: videoId,
    title,
    author: String(raw.author || "").trim().slice(0, 120),
    channel_id: String(raw.channel_id || "").trim().slice(0, 64),
    thumb_url: String(raw.thumb_url || "").trim().slice(0, 512),
    kind,
    is_live: Boolean(raw.is_live) || kind === "twitch" || kind === "kick",
    paused: Boolean(raw.paused),
    pos: Number.isFinite(posNum) && posNum >= 0 ? Math.round(posNum * 100) / 100 : 0,
    duration_sec: Number.isFinite(durNum) && durNum >= 0 ? Math.round(durNum) : 0,
    speed: Number.isFinite(speedNum) && speedNum >= 0.5 && speedNum <= 3.0 ? speedNum : 1.0,
    updated_at: Number.isFinite(tsNum) && tsNum > 0 ? tsNum : Date.now() / 1000,
    game_name: String(raw.game_name || "").trim().slice(0, 120),
    viewer_count: Math.max(0, Math.round(Number(raw.viewer_count || 0) || 0)),
    duration: String(raw.duration || "").trim().slice(0, 24),
  };
  if (deck === "music" && Array.isArray(raw.queue)) {
    const cleanQueue = [];
    for (const qItem of raw.queue.slice(0, 50)) {
      if (!qItem || typeof qItem !== "object") continue;
      const qId = String(qItem.video_id || qItem.id || "").trim().slice(0, 128);
      const qTitle = String(qItem.title || "").trim().slice(0, 180);
      if (!qId && !qTitle) continue;
      const qDur = Number(qItem.duration_sec ?? 0);
      cleanQueue.push({
        video_id: qId,
        title: qTitle,
        author: String(qItem.author || "").trim().slice(0, 120),
        channel_id: String(qItem.channel_id || "").trim().slice(0, 64),
        duration: String(qItem.duration || "").trim().slice(0, 24),
        duration_sec: Number.isFinite(qDur) && qDur >= 0 ? Math.round(qDur) : 0,
        thumb_url: String(qItem.thumb_url || "").trim().slice(0, 512),
      });
    }
    out.queue = cleanQueue;
    const rawIdx = Number(raw.queue_index ?? 0);
    out.queue_index = Number.isFinite(rawIdx)
      ? Math.max(-1, Math.min(cleanQueue.length - 1, Math.trunc(rawIdx)))
      : 0;
  }
  return out;
}

function meaningfulDeckKey(state) {
  if (!state || typeof state !== "object") return "null";
  const key = {
    video_id: state.video_id || "",
    kind: state.kind || "video",
    is_live: Boolean(state.is_live),
    paused: Boolean(state.paused),
    speed: Number(state.speed ?? 1.0),
  };
  if (key.paused) {
    key.pos = Math.round(Number(state.pos ?? 0) * 10) / 10;
  }
  if (Array.isArray(state.queue)) {
    key.queue = state.queue.map((q) => (q && q.video_id) || "");
    key.queue_index = Number(state.queue_index ?? 0);
  }
  return JSON.stringify(key);
}

export class WatchPartyHub {
  constructor(ctx, env) {
    this.ctx = ctx;
    this.env = env;
    this._socketsByCode = new Map();
    this._rooms = new Map(); // roomKey (`${hostCode}:${deck}`) -> Set<code>
    this._roomRev = new Map(); // roomKey -> number
    this._hydrated = false;
  }

  _ensureHydrated() {
    if (this._hydrated) return;
    this._hydrated = true;
    for (const ws of this.ctx.getWebSockets()) {
      const att = this._getAttachment(ws);
      if (!att || !att.code) continue;
      this._socketsByCode.set(att.code, ws);
      for (const deck of ["video", "music"]) {
        const hostCode = att.joined?.[deck];
        if (hostCode) {
          this._addMemberToRoom(hostCode, deck, att.code);
        }
      }
    }
  }

  async _scheduleAlarmIfNeeded() {
    if (this._socketsByCode.size === 0) return;
    const existing = await this.ctx.storage.getAlarm();
    if (!existing || existing <= Date.now()) {
      await this.ctx.storage.setAlarm(Date.now() + ALARM_INTERVAL_MS);
    }
  }

  async _scheduleGraceAlarm(targetMs) {
    const now = Date.now();
    const existing = await this.ctx.storage.getAlarm();
    if (!existing || existing <= now || existing > targetMs) {
      await this.ctx.storage.setAlarm(Math.max(now + 1000, targetMs));
    }
  }

  async _pruneExpiredGraceRooms() {
    const now = Date.now();
    const expiredHosts = new Set();
    for (const ws of this.ctx.getWebSockets()) {
      const att = this._getAttachment(ws);
      if (!att || !att.code || !att.host_offline_since) continue;
      let changed = false;
      for (const deck of ["video", "music"]) {
        const offlineSince = Number(att.host_offline_since[deck] || 0);
        const hostCode = att.joined?.[deck];
        if (!offlineSince || !hostCode || hostCode === att.code) continue;
        if (this._socketsByCode.has(hostCode)) {
          delete att.host_offline_since[deck];
          changed = true;
          continue;
        }
        if (now - offlineSince >= HOST_RECONNECT_GRACE_MS) {
          att.joined[deck] = null;
          delete att.host_offline_since[deck];
          this._removeMemberFromRoom(hostCode, deck, att.code);
          changed = true;
          expiredHosts.add(`${hostCode}:${deck}`);
          this._send(ws, {
            type: "party_notice",
            message: "La sala se cerró porque el anfitrión se desconectó.",
          });
          this._send(ws, {
            type: "party_members",
            host_code: hostCode,
            deck,
            members: [],
            allow_guest_control: false,
          });
        }
      }
      if (changed) {
        this._setAttachment(ws, att);
      }
    }
    for (const roomKey of expiredHosts) {
      const set = this._rooms.get(roomKey);
      if (set && set.size === 0) {
        this._rooms.delete(roomKey);
      }
    }
  }

  async _pruneStaleSockets() {
    const now = Date.now();
    const stale = [];
    for (const ws of this.ctx.getWebSockets()) {
      const att = this._getAttachment(ws);
      const lastSeen = Number(att?.last_seen_ms || 0);
      const closed = ws.readyState !== undefined && ws.readyState !== 1;
      if (!att || !att.code || closed || (lastSeen > 0 && now - lastSeen > STALE_SOCKET_MS)) {
        stale.push(ws);
      }
    }
    for (const ws of stale) {
      try {
        ws.close(4002, "Heartbeat timeout");
      } catch {
        // Ignore
      }
      await this._cleanupSocket(ws, { notifyOffline: true });
    }
    await this._pruneExpiredGraceRooms();
  }

  async alarm() {
    this._ensureHydrated();
    await this._pruneStaleSockets();
    await this._scheduleAlarmIfNeeded();
  }

  _roomKey(hostCode, deck) {
    return `${hostCode}:${deck}`;
  }

  _addMemberToRoom(hostCode, deck, memberCode) {
    const key = this._roomKey(hostCode, deck);
    let set = this._rooms.get(key);
    if (!set) {
      set = new Set();
      this._rooms.set(key, set);
    }
    set.add(memberCode);
  }

  _removeMemberFromRoom(hostCode, deck, memberCode) {
    const key = this._roomKey(hostCode, deck);
    const set = this._rooms.get(key);
    if (!set) return;
    set.delete(memberCode);
    if (set.size === 0) {
      this._rooms.delete(key);
    }
  }

  _getAttachment(ws) {
    try {
      return ws.deserializeAttachment() || null;
    } catch {
      return null;
    }
  }

  _setAttachment(ws, data) {
    try {
      ws.serializeAttachment(data);
    } catch {
      // Ignore if closing
    }
  }

  _send(ws, payload) {
    try {
      ws.send(JSON.stringify(payload));
      return true;
    } catch {
      return false;
    }
  }

  async _loadProfile(code) {
    return (await this.ctx.storage.get(`profile:${code}`)) || null;
  }

  async _saveProfile(code, profile) {
    await this.ctx.storage.put(`profile:${code}`, profile);
  }

  async _loadAccount(usernameOrCode) {
    const key = accountStorageKey(usernameOrCode);
    if (key === "account:") return null;
    return (await this.ctx.storage.get(key)) || null;
  }

  async _saveAccount(acc) {
    if (!acc || !acc.username_lower) return;
    await this.ctx.storage.put(`account:${acc.username_lower}`, acc);
  }

  _sanitizeFriendList(rawFriends, ownCode) {
    if (!Array.isArray(rawFriends)) return [];
    const seen = new Set();
    const out = [];
    for (const raw of rawFriends) {
      const fc = normalizeCode(raw);
      if (!fc || !VALID_CODE_RE.test(fc) || fc === ownCode || seen.has(fc)) continue;
      seen.add(fc);
      out.push(fc);
      if (out.length >= 100) break;
    }
    return out;
  }

  _sanitizeRequestsList(rawList, ownCode) {
    if (!Array.isArray(rawList)) return [];
    const seen = new Set();
    const out = [];
    for (const item of rawList) {
      if (!item || typeof item !== "object") continue;
      const code = normalizeCode(item.code);
      if (!code || !VALID_CODE_RE.test(code) || code === ownCode || seen.has(code)) continue;
      seen.add(code);
      const name = String(item.name || code).trim().slice(0, 64) || code;
      const atNum = Number(item.at || Date.now() / 1000);
      out.push({
        code,
        name,
        at: Number.isFinite(atNum) && atNum > 0 ? atNum : Date.now() / 1000,
      });
      if (out.length >= 50) break;
    }
    return out;
  }

  _ensureAccountArrays(acc) {
    if (!acc) return null;
    acc.friends = this._sanitizeFriendList(acc.friends, acc.code);
    acc.incoming_requests = this._sanitizeRequestsList(acc.incoming_requests, acc.code);
    acc.outgoing_requests = this._sanitizeRequestsList(acc.outgoing_requests, acc.code);
    return acc;
  }

  async _pushAccountSync(code) {
    const ws = this._socketsByCode.get(code);
    if (!ws) return;
    const att = this._getAttachment(ws);
    if (!att || !att.account_owned) return;
    const rawAcc = await this._loadAccount(code);
    if (!rawAcc) return;
    const acc = this._ensureAccountArrays(rawAcc);
    att.friends = acc.friends;
    this._setAttachment(ws, att);
    this._send(ws, {
      type: "friend_requests",
      incoming: acc.incoming_requests,
      outgoing: acc.outgoing_requests,
    });
    this._send(ws, {
      type: "friends_snapshot",
      friends: await this._buildFriendsSnapshot(att.friends),
    });
  }

  _roomMembersSummary(hostCode, deck) {
    const key = this._roomKey(hostCode, deck);
    const set = this._rooms.get(key);
    if (!set || set.size === 0) return [];
    const out = [];
    for (const mCode of set) {
      const ws = this._socketsByCode.get(mCode);
      const att = ws ? this._getAttachment(ws) : null;
      if (!att) continue;
      out.push({
        code: att.code,
        name: att.name || att.code,
        avatar_url: att.avatar_url || "",
        is_host: att.code === hostCode,
      });
    }
    return out;
  }

  _publicFriendPayload(code, storedProfile, storedAccount = null) {
    const ws = this._socketsByCode.get(code);
    const att = ws ? this._getAttachment(ws) : null;
    if (att) {
      const shareOn = att.share_enabled !== false;
      const vidMembers = this._roomMembersSummary(code, "video");
      const musMembers = this._roomMembersSummary(code, "music");
      return {
        code,
        name: att.name || storedAccount?.username || storedProfile?.name || code,
        avatar_url: att.avatar_url || storedProfile?.avatar_url || "",
        status: att.status === "idle" ? "idle" : "active",
        share_enabled: shareOn,
        allow_guest_control: att.allow_guest_control !== false,
        video: shareOn ? att.video || null : null,
        music: shareOn ? att.music || null : null,
        video_guests: Math.max(0, vidMembers.length - (vidMembers.some((m) => m.code === code) ? 1 : 0)),
        music_guests: Math.max(0, musMembers.length - (musMembers.some((m) => m.code === code) ? 1 : 0)),
        last_seen: Date.now() / 1000,
      };
    }
    return {
      code,
      name: storedAccount?.username || storedProfile?.name || code,
      avatar_url: storedProfile?.avatar_url || "",
      status: "offline",
      share_enabled: false,
      allow_guest_control: true,
      video: null,
      music: null,
      video_guests: 0,
      music_guests: 0,
      last_seen: storedProfile?.last_seen || 0,
    };
  }

  async _buildFriendsSnapshot(friendCodes) {
    const out = [];
    const seen = new Set();
    for (const raw of friendCodes || []) {
      const fc = normalizeCode(raw);
      if (!fc || !VALID_CODE_RE.test(fc) || seen.has(fc)) continue;
      seen.add(fc);
      const ws = this._socketsByCode.get(fc);
      const stored = ws ? null : await this._loadProfile(fc);
      const storedAcc = ws || stored?.name ? null : await this._loadAccount(fc);
      out.push(this._publicFriendPayload(fc, stored, storedAcc));
    }
    return out;
  }

  async _buildFriendsDetail(friendCodes) {
    const out = [];
    const seen = new Set();
    for (const raw of friendCodes || []) {
      const fc = normalizeCode(raw);
      if (!fc || !VALID_CODE_RE.test(fc) || seen.has(fc)) continue;
      seen.add(fc);
      const ws = this._socketsByCode.get(fc);
      const att = ws ? this._getAttachment(ws) : null;
      const acc = att ? null : await this._loadAccount(fc);
      const profile = att || acc ? null : await this._loadProfile(fc);
      out.push({
        code: fc,
        name: att?.name || acc?.username || profile?.name || fc,
      });
    }
    return out;
  }

  async _broadcastFriendState(targetCode) {
    const hasWs = this._socketsByCode.has(targetCode);
    const stored = hasWs ? null : await this._loadProfile(targetCode);
    const storedAcc = hasWs || stored?.name ? null : await this._loadAccount(targetCode);
    const payload = {
      type: "friend_state",
      friend: this._publicFriendPayload(targetCode, stored, storedAcc),
    };
    for (const [subCode, ws] of this._socketsByCode.entries()) {
      if (subCode === targetCode) continue;
      const att = this._getAttachment(ws);
      if (!att || !Array.isArray(att.friends)) continue;
      if (att.friends.includes(targetCode)) {
        this._send(ws, payload);
      }
    }
  }

  async _flushInbox(ws, code) {
    const inboxKey = `inbox:${code}`;
    const pendingInbox = await this.ctx.storage.get(inboxKey);
    if (!Array.isArray(pendingInbox) || pendingInbox.length === 0) {
      return;
    }
    await this.ctx.storage.delete(inboxKey);
    for (const item of pendingInbox) {
      if (item && typeof item === "object") {
        const outItem = { ...item };
        if (outItem.attachment && outItem.attachment._stored_file && outItem.id) {
          const fileKey = `inbox_file:${code}:${outItem.id}`;
          const b64 = await this.ctx.storage.get(fileKey);
          await this.ctx.storage.delete(fileKey);
          const attCopy = { ...outItem.attachment };
          delete attCopy._stored_file;
          if (typeof b64 === "string" && b64.length > 0) {
            attCopy.data_b64 = b64;
            outItem.attachment = attCopy;
          } else {
            outItem.attachment = null;
          }
        }
        this._send(ws, { type: "dm_message", message: outItem });
      }
    }
  }

  _bumpRev(hostCode, deck) {
    const key = this._roomKey(hostCode, deck);
    const prev = this._roomRev.get(key) || 0;
    const next = Math.max(Date.now(), prev + 1);
    this._roomRev.set(key, next);
    return next;
  }

  _broadcastRoomMembers(hostCode, deck) {
    const key = this._roomKey(hostCode, deck);
    const set = this._rooms.get(key);
    if (!set || set.size === 0) return;
    const hostWs = this._socketsByCode.get(hostCode);
    const hostAtt = hostWs ? this._getAttachment(hostWs) : null;
    const allowGuest = hostAtt ? hostAtt.allow_guest_control !== false : true;
    const members = this._roomMembersSummary(hostCode, deck);
    const msg = {
      type: "party_members",
      host_code: hostCode,
      deck,
      members,
      allow_guest_control: allowGuest,
    };
    for (const mCode of set) {
      const mWs = this._socketsByCode.get(mCode);
      if (mWs) this._send(mWs, msg);
    }
  }

  _broadcastPartyState(hostCode, deck, reason, action, updatedBy, updatedByName, excludeCode = null) {
    const key = this._roomKey(hostCode, deck);
    const set = this._rooms.get(key);
    if (!set || set.size === 0) return;
    const hostWs = this._socketsByCode.get(hostCode);
    const hostAtt = hostWs ? this._getAttachment(hostWs) : null;
    const state = hostAtt ? (deck === "music" ? hostAtt.music : hostAtt.video) : null;
    const allowGuest = hostAtt ? hostAtt.allow_guest_control !== false : true;
    const rev = this._roomRev.get(key) || this._bumpRev(hostCode, deck);
    const msg = {
      type: "party_state",
      host_code: hostCode,
      host_name: hostAtt?.name || hostCode,
      deck,
      reason,
      action: action || "",
      rev,
      state: state || null,
      updated_by: updatedBy || hostCode,
      updated_by_name: updatedByName || updatedBy || hostCode,
      allow_guest_control: allowGuest,
      members: this._roomMembersSummary(hostCode, deck),
    };
    for (const mCode of set) {
      if (excludeCode && mCode === excludeCode) continue;
      const mWs = this._socketsByCode.get(mCode);
      if (mWs) this._send(mWs, msg);
    }
  }

  _leaveDeckRoom(ws, att, deck) {
    const prevHost = att.joined?.[deck];
    if (!prevHost) return;
    att.joined[deck] = null;
    this._removeMemberFromRoom(prevHost, deck, att.code);
    this._setAttachment(ws, att);
    this._broadcastRoomMembers(prevHost, deck);
  }

  async _handleHttpApi(request, url) {
    if (request.method === "OPTIONS") {
      return new Response(null, { status: 204, headers: CORS_HEADERS });
    }

    if (url.pathname === "/api/check-username" && request.method === "GET") {
      const username = normalizeUsername(url.searchParams.get("u"));
      if (!VALID_USERNAME_RE.test(username)) {
        return jsonResponse({
          ok: true,
          valid: false,
          available: false,
          error: "Usa entre 3 y 20 caracteres (letras, números, _ o -).",
        });
      }
      const existing = await this._loadAccount(username);
      return jsonResponse({
        ok: true,
        valid: true,
        available: !existing,
        username,
      });
    }

    if (url.pathname === "/api/register" && request.method === "POST") {
      const body = await readJsonBody(request);
      if (!body) {
        return jsonResponse({ ok: false, error: "Cuerpo JSON inválido." }, 400);
      }
      const username = normalizeUsername(body.username);
      const password = String(body.password || "");
      if (!VALID_USERNAME_RE.test(username)) {
        return jsonResponse(
          {
            ok: false,
            error: "Nombre de usuario inválido. Usa entre 3 y 20 caracteres (letras, números, _ o -).",
          },
          400
        );
      }
      if (password.length < MIN_PASSWORD_LEN || password.length > MAX_PASSWORD_LEN) {
        return jsonResponse(
          {
            ok: false,
            error: `La contraseña debe tener entre ${MIN_PASSWORD_LEN} y ${MAX_PASSWORD_LEN} caracteres.`,
          },
          400
        );
      }
      const existing = await this._loadAccount(username);
      if (existing) {
        return jsonResponse(
          { ok: false, error: "Ese nombre de usuario ya está en uso." },
          409
        );
      }

      const salt = randomHex(16);
      const passwordHash = await hashPassword(password, salt);
      const token = randomHex(32);
      const code = normalizeCode(username);
      const now = Date.now() / 1000;

      const account = {
        username,
        username_lower: username.toLowerCase(),
        code,
        password_salt: salt,
        password_hash: passwordHash,
        tokens: [token],
        friends: [],
        incoming_requests: [],
        outgoing_requests: [],
        created_at: now,
        last_login_at: now,
      };
      await this._saveAccount(account);

      const prevProfile = await this._loadProfile(code);
      await this._saveProfile(code, {
        code,
        name: username,
        avatar_url: prevProfile?.avatar_url || "",
        account_owned: true,
        last_seen: now,
      });

      return jsonResponse({
        ok: true,
        username,
        code,
        token,
        friends: [],
        friends_detail: [],
      });
    }

    if (url.pathname === "/api/login" && request.method === "POST") {
      const body = await readJsonBody(request);
      if (!body) {
        return jsonResponse({ ok: false, error: "Cuerpo JSON inválido." }, 400);
      }
      const username = normalizeUsername(body.username);
      const password = String(body.password || "");
      if (!VALID_USERNAME_RE.test(username) || !password) {
        return jsonResponse({ ok: false, error: "Usuario o contraseña incorrectos." }, 401);
      }
      const account = await this._loadAccount(username);
      if (!account || !account.password_salt || !account.password_hash) {
        return jsonResponse({ ok: false, error: "Usuario o contraseña incorrectos." }, 401);
      }
      const attemptHash = await hashPassword(password, account.password_salt);
      if (!timingSafeEqualHex(attemptHash, account.password_hash)) {
        return jsonResponse({ ok: false, error: "Usuario o contraseña incorrectos." }, 401);
      }

      const token = randomHex(32);
      const prevTokens = Array.isArray(account.tokens) ? account.tokens : [];
      account.tokens = [...prevTokens, token].slice(-MAX_ACCOUNT_TOKENS);
      account.last_login_at = Date.now() / 1000;
      await this._saveAccount(account);

      const friends = Array.isArray(account.friends) ? account.friends : [];
      const friendsDetail = await this._buildFriendsDetail(friends);

      return jsonResponse({
        ok: true,
        username: account.username,
        code: account.code,
        token,
        friends,
        friends_detail: friendsDetail,
      });
    }

    if (url.pathname === "/api/logout" && request.method === "POST") {
      const body = await readJsonBody(request);
      if (body) {
        const username = normalizeUsername(body.username);
        const token = String(body.token || "").trim();
        if (username && token) {
          const account = await this._loadAccount(username);
          if (account && Array.isArray(account.tokens)) {
            account.tokens = account.tokens.filter((t) => !timingSafeEqualHex(t, token));
            await this._saveAccount(account);
          }
        }
      }
      return jsonResponse({ ok: true });
    }

    if (url.pathname === "/health" || url.pathname === "/") {
      return jsonResponse({
        ok: true,
        service: "swiftplay-watchparty",
        version: 3,
        auth_supported: true,
        friend_requests_supported: true,
        rev_monotonic: true,
        room_reconnect_grace: true,
        online: this._socketsByCode.size,
        dm_supported: true,
        file_supported: true,
      });
    }

    return jsonResponse({ ok: false, error: "Not found" }, 404);
  }

  async fetch(request) {
    this._ensureHydrated();
    await this._pruneStaleSockets();
    const url = new URL(request.url);
    if (request.headers.get("Upgrade")?.toLowerCase() !== "websocket") {
      return this._handleHttpApi(request, url);
    }

    const userParam = normalizeUsername(url.searchParams.get("user"));
    const tokenParam = String(url.searchParams.get("token") || "").trim();
    const usingUserAuth = userParam.length > 0;

    const code = usingUserAuth
      ? normalizeCode(userParam)
      : normalizeCode(url.searchParams.get("code"));
    const authSecret = usingUserAuth
      ? tokenParam
      : String(url.searchParams.get("secret") || "").trim();

    if (usingUserAuth && !VALID_USERNAME_RE.test(userParam)) {
      return new Response("Invalid WatchParty username", { status: 400 });
    }
    if (!VALID_CODE_RE.test(code) || authSecret.length < 16) {
      return new Response("Invalid WatchParty credentials", { status: 400 });
    }

    const account = await this._loadAccount(code);
    const stored = await this._loadProfile(code);

    let accountOwned = false;
    let displayName = stored?.name || code;
    let initialFriends = [];

    if (account) {
      const validToken =
        Array.isArray(account.tokens) &&
        account.tokens.some((t) => timingSafeEqualHex(t, authSecret));
      if (!validToken) {
        return new Response("Sesión inválida o expirada", { status: 401 });
      }
      accountOwned = true;
      displayName = account.username;
      initialFriends = this._sanitizeFriendList(account.friends, code);
    } else {
      if (usingUserAuth) {
        return new Response("Cuenta no encontrada", { status: 401 });
      }
      if (stored && stored.secret && !timingSafeEqualHex(stored.secret, authSecret)) {
        return new Response("WatchParty code ownership mismatch", { status: 403 });
      }
    }

    const oldWs = this._socketsByCode.get(code);
    const oldAtt = oldWs ? this._getAttachment(oldWs) : null;
    if (oldWs) {
      try {
        oldWs.close(4001, "Replaced by newer connection");
      } catch {
        // Ignore
      }
      await this._cleanupSocket(oldWs, { notifyOffline: false, preserveRooms: true });
    }

    const pair = new WebSocketPair();
    const [client, server] = Object.values(pair);

    const initialAtt = {
      code,
      secret: accountOwned ? "" : authSecret,
      account_owned: accountOwned,
      name: displayName,
      avatar_url: stored?.avatar_url || oldAtt?.avatar_url || "",
      friends: initialFriends,
      status: oldAtt?.status || "idle",
      share_enabled: oldAtt ? oldAtt.share_enabled !== false : true,
      allow_guest_control: oldAtt ? oldAtt.allow_guest_control !== false : true,
      video: oldAtt?.video || null,
      music: oldAtt?.music || null,
      joined: oldAtt?.joined || { video: null, music: null },
      host_offline_since: oldAtt?.host_offline_since || {},
      last_seen_ms: Date.now(),
    };

    this.ctx.acceptWebSocket(server);
    this._setAttachment(server, initialAtt);
    this._socketsByCode.set(code, server);
    if (!stored) {
      await this._saveProfile(code, {
        code,
        secret: accountOwned ? undefined : authSecret,
        account_owned: accountOwned,
        name: displayName,
        avatar_url: "",
        last_seen: Date.now() / 1000,
      });
    }
    await this._scheduleAlarmIfNeeded();

    return new Response(null, { status: 101, webSocket: client });
  }

  async webSocketMessage(ws, rawMessage) {
    this._ensureHydrated();
    const att = this._getAttachment(ws);
    if (!att || !att.code) return;
    att.last_seen_ms = Date.now();
    this._setAttachment(ws, att);

    let msg;
    try {
      const txt = typeof rawMessage === "string" ? rawMessage : new TextDecoder().decode(rawMessage);
      msg = JSON.parse(txt);
    } catch {
      return;
    }
    if (!msg || typeof msg !== "object") return;
    const type = String(msg.type || "").trim();

    if (type === "ping") {
      this._send(ws, { type: "pong", ts: Date.now() / 1000 });
      return;
    }

    if (type === "hello") {
      await this._pruneStaleSockets();
      const rawAccount = att.account_owned ? await this._loadAccount(att.code) : null;
      const account = rawAccount ? this._ensureAccountArrays(rawAccount) : null;
      const incomingName = String(msg.name || att.name || att.code).trim().slice(0, 64) || att.code;
      const name = account ? account.username : incomingName;
      const avatar = String(msg.avatar_url || "").trim().slice(0, 512);

      let friends = [];
      if (account) {
        friends = this._sanitizeFriendList(account.friends, att.code);
      } else if (Array.isArray(msg.friends)) {
        friends = this._sanitizeFriendList(msg.friends, att.code);
      } else {
        friends = att.friends || [];
      }

      att.name = name;
      att.avatar_url = avatar;
      att.friends = friends;
      att.status = msg.status === "idle" ? "idle" : "active";
      att.share_enabled = msg.share_enabled !== false;
      att.allow_guest_control = msg.allow_guest_control !== false;
      att.video = sanitizeDeckState(msg.video, "video");
      att.music = sanitizeDeckState(msg.music, "music");
      att.last_seen_ms = Date.now();
      this._setAttachment(ws, att);
      await this._scheduleAlarmIfNeeded();

      const profileDoc = {
        code: att.code,
        account_owned: Boolean(att.account_owned),
        name: att.name,
        avatar_url: att.avatar_url,
        last_seen: Date.now() / 1000,
      };
      if (!att.account_owned && att.secret) {
        profileDoc.secret = att.secret;
      }
      await this._saveProfile(att.code, profileDoc);

      this._send(ws, {
        type: "welcome",
        code: att.code,
        username: att.name,
        name: att.name,
        account_owned: Boolean(att.account_owned),
        account_friends: att.friends,
        dm_supported: true,
        file_supported: true,
      });
      this._send(ws, {
        type: "friends_snapshot",
        friends: await this._buildFriendsSnapshot(att.friends),
      });
      if (account) {
        this._send(ws, {
          type: "friend_requests",
          incoming: account.incoming_requests,
          outgoing: account.outgoing_requests,
        });
      }
      await this._broadcastFriendState(att.code);
      await this._flushInbox(ws, att.code);
      for (const deck of ["video", "music"]) {
        const hostRoom = this._rooms.get(this._roomKey(att.code, deck));
        if (hostRoom && hostRoom.size > 0) {
          att.joined = att.joined || { video: null, music: null };
          att.joined[deck] = att.code;
          this._addMemberToRoom(att.code, deck, att.code);
          this._setAttachment(ws, att);
          for (const memberCode of hostRoom) {
            if (memberCode === att.code) continue;
            const mWs = this._socketsByCode.get(memberCode);
            const mAtt = mWs ? this._getAttachment(mWs) : null;
            if (mWs && mAtt && mAtt.host_offline_since?.[deck]) {
              delete mAtt.host_offline_since[deck];
              this._setAttachment(mWs, mAtt);
            }
          }
          this._broadcastRoomMembers(att.code, deck);
          const deckState = deck === "music" ? att.music : att.video;
          if (deckState && deckState.video_id) {
            this._bumpRev(att.code, deck);
            this._broadcastPartyState(att.code, deck, "sync", "reconnect", att.code, att.name, att.code);
          }
        } else if (att.joined?.[deck] && att.joined[deck] !== att.code) {
          const targetHost = att.joined[deck];
          if (this._socketsByCode.has(targetHost) || this._rooms.has(this._roomKey(targetHost, deck))) {
            this._addMemberToRoom(targetHost, deck, att.code);
            this._broadcastRoomMembers(targetHost, deck);
          } else {
            att.joined[deck] = null;
            this._setAttachment(ws, att);
          }
        }
      }
      return;
    }

    if (type === "send_friend_request") {
      await this._pruneStaleSockets();
      if (!att.account_owned) {
        this._send(ws, {
          type: "friend_request_result",
          ok: false,
          code: "",
          error: "Debes iniciar sesión para enviar solicitudes de amistad.",
        });
        return;
      }
      const targetCode = normalizeCode(msg.to);
      if (!VALID_CODE_RE.test(targetCode) || targetCode === att.code) {
        this._send(ws, {
          type: "friend_request_result",
          ok: false,
          code: targetCode,
          error: "Usuario inválido.",
        });
        return;
      }
      const rawSender = await this._loadAccount(att.code);
      const rawTarget = await this._loadAccount(targetCode);
      if (!rawSender) return;
      if (!rawTarget) {
        this._send(ws, {
          type: "friend_request_result",
          ok: false,
          code: targetCode,
          error: "Ese usuario no existe en WatchParty.",
        });
        return;
      }
      const senderAcc = this._ensureAccountArrays(rawSender);
      const targetAcc = this._ensureAccountArrays(rawTarget);

      if (senderAcc.friends.includes(targetCode)) {
        if (!targetAcc.friends.includes(att.code)) {
          targetAcc.friends = this._sanitizeFriendList([...targetAcc.friends, att.code], targetCode);
          await this._saveAccount(targetAcc);
          await this._pushAccountSync(targetCode);
          await this._broadcastFriendState(att.code);
        }
        await this._pushAccountSync(att.code);
        this._send(ws, {
          type: "friend_request_result",
          ok: true,
          status: "already_friends",
          code: targetCode,
          name: targetAcc.username,
          message: `@${targetAcc.username} ya está en tus amigos.`,
        });
        return;
      }

      if (senderAcc.incoming_requests.some((r) => r.code === targetCode)) {
        senderAcc.incoming_requests = senderAcc.incoming_requests.filter((r) => r.code !== targetCode);
        senderAcc.outgoing_requests = senderAcc.outgoing_requests.filter((r) => r.code !== targetCode);
        targetAcc.incoming_requests = targetAcc.incoming_requests.filter((r) => r.code !== att.code);
        targetAcc.outgoing_requests = targetAcc.outgoing_requests.filter((r) => r.code !== att.code);
        senderAcc.friends = this._sanitizeFriendList([...senderAcc.friends, targetCode], att.code);
        targetAcc.friends = this._sanitizeFriendList([...targetAcc.friends, att.code], targetCode);
        await this._saveAccount(senderAcc);
        await this._saveAccount(targetAcc);
        await this._pushAccountSync(att.code);
        await this._pushAccountSync(targetCode);
        await this._broadcastFriendState(att.code);
        await this._broadcastFriendState(targetCode);
        const targetWs = this._socketsByCode.get(targetCode);
        if (targetWs) {
          this._send(targetWs, {
            type: "party_notice",
            message: `@${senderAcc.username} aceptó tu solicitud de amistad.`,
          });
        }
        this._send(ws, {
          type: "friend_request_result",
          ok: true,
          status: "accepted",
          code: targetCode,
          name: targetAcc.username,
          message: `Ahora tú y @${targetAcc.username} son amigos.`,
        });
        return;
      }

      if (senderAcc.outgoing_requests.some((r) => r.code === targetCode)) {
        this._send(ws, {
          type: "friend_request_result",
          ok: true,
          status: "already_pending",
          code: targetCode,
          name: targetAcc.username,
          message: `Ya enviaste una solicitud a @${targetAcc.username}.`,
        });
        return;
      }

      const now = Date.now() / 1000;
      senderAcc.outgoing_requests = this._sanitizeRequestsList(
        [{ code: targetCode, name: targetAcc.username, at: now }, ...senderAcc.outgoing_requests],
        att.code
      );
      targetAcc.incoming_requests = this._sanitizeRequestsList(
        [{ code: att.code, name: senderAcc.username, at: now }, ...targetAcc.incoming_requests],
        targetCode
      );
      await this._saveAccount(senderAcc);
      await this._saveAccount(targetAcc);
      await this._pushAccountSync(att.code);
      await this._pushAccountSync(targetCode);
      const targetWs = this._socketsByCode.get(targetCode);
      if (targetWs) {
        this._send(targetWs, {
          type: "party_notice",
          message: `@${senderAcc.username} te envió una solicitud de amistad.`,
        });
      }
      this._send(ws, {
        type: "friend_request_result",
        ok: true,
        status: "sent",
        code: targetCode,
        name: targetAcc.username,
        message: `Solicitud enviada a @${targetAcc.username}.`,
      });
      return;
    }

    if (type === "respond_friend_request") {
      await this._pruneStaleSockets();
      if (!att.account_owned) return;
      const fromCode = normalizeCode(msg.from);
      const accept = Boolean(msg.accept);
      if (!VALID_CODE_RE.test(fromCode) || fromCode === att.code) return;

      const rawMe = await this._loadAccount(att.code);
      if (!rawMe) return;
      const meAcc = this._ensureAccountArrays(rawMe);
      const rawOther = await this._loadAccount(fromCode);
      const otherAcc = rawOther ? this._ensureAccountArrays(rawOther) : null;

      meAcc.incoming_requests = meAcc.incoming_requests.filter((r) => r.code !== fromCode);
      if (accept) {
        meAcc.outgoing_requests = meAcc.outgoing_requests.filter((r) => r.code !== fromCode);
      }
      if (otherAcc) {
        otherAcc.outgoing_requests = otherAcc.outgoing_requests.filter((r) => r.code !== att.code);
        if (accept) {
          otherAcc.incoming_requests = otherAcc.incoming_requests.filter((r) => r.code !== att.code);
        }
      }

      if (accept && otherAcc) {
        meAcc.friends = this._sanitizeFriendList([...meAcc.friends, fromCode], att.code);
        otherAcc.friends = this._sanitizeFriendList([...otherAcc.friends, att.code], fromCode);
        await this._saveAccount(meAcc);
        await this._saveAccount(otherAcc);
        await this._pushAccountSync(att.code);
        await this._pushAccountSync(fromCode);
        await this._broadcastFriendState(att.code);
        await this._broadcastFriendState(fromCode);
        const otherWs = this._socketsByCode.get(fromCode);
        if (otherWs) {
          this._send(otherWs, {
            type: "party_notice",
            message: `@${meAcc.username} aceptó tu solicitud de amistad.`,
          });
        }
        this._send(ws, {
          type: "friend_request_result",
          ok: true,
          status: "accepted",
          code: fromCode,
          name: otherAcc.username,
          message: `@${otherAcc.username} ahora es tu amigo.`,
        });
      } else {
        await this._saveAccount(meAcc);
        if (otherAcc) await this._saveAccount(otherAcc);
        await this._pushAccountSync(att.code);
        await this._pushAccountSync(fromCode);
        this._send(ws, {
          type: "friend_request_result",
          ok: true,
          status: "rejected",
          code: fromCode,
          message: "Solicitud rechazada.",
        });
      }
      return;
    }

    if (type === "cancel_friend_request") {
      await this._pruneStaleSockets();
      if (!att.account_owned) return;
      const toCode = normalizeCode(msg.to);
      if (!VALID_CODE_RE.test(toCode) || toCode === att.code) return;

      const rawMe = await this._loadAccount(att.code);
      if (!rawMe) return;
      const meAcc = this._ensureAccountArrays(rawMe);
      meAcc.outgoing_requests = meAcc.outgoing_requests.filter((r) => r.code !== toCode);
      await this._saveAccount(meAcc);

      const rawOther = await this._loadAccount(toCode);
      if (rawOther) {
        const otherAcc = this._ensureAccountArrays(rawOther);
        otherAcc.incoming_requests = otherAcc.incoming_requests.filter((r) => r.code !== att.code);
        await this._saveAccount(otherAcc);
      }

      await this._pushAccountSync(att.code);
      await this._pushAccountSync(toCode);
      this._send(ws, {
        type: "friend_request_result",
        ok: true,
        status: "cancelled",
        code: toCode,
        message: "Solicitud cancelada.",
      });
      return;
    }

    if (type === "remove_friend") {
      await this._pruneStaleSockets();
      const targetCode = normalizeCode(msg.code);
      if (!VALID_CODE_RE.test(targetCode) || targetCode === att.code) return;

      if (att.account_owned) {
        const rawMe = await this._loadAccount(att.code);
        if (rawMe) {
          const meAcc = this._ensureAccountArrays(rawMe);
          meAcc.friends = meAcc.friends.filter((fc) => fc !== targetCode);
          await this._saveAccount(meAcc);
        }
        const rawOther = await this._loadAccount(targetCode);
        if (rawOther) {
          const otherAcc = this._ensureAccountArrays(rawOther);
          otherAcc.friends = otherAcc.friends.filter((fc) => fc !== att.code);
          await this._saveAccount(otherAcc);
        }
        await this._pushAccountSync(att.code);
        await this._pushAccountSync(targetCode);
      } else {
        att.friends = (att.friends || []).filter((fc) => fc !== targetCode);
        this._setAttachment(ws, att);
        this._send(ws, {
          type: "friends_snapshot",
          friends: await this._buildFriendsSnapshot(att.friends),
        });
      }
      return;
    }

    if (type === "set_friends") {
      await this._pruneStaleSockets();
      if (att.account_owned) {
        await this._pushAccountSync(att.code);
        await this._flushInbox(ws, att.code);
        return;
      }
      const friends = this._sanitizeFriendList(msg.friends, att.code);
      att.friends = friends;
      this._setAttachment(ws, att);
      this._send(ws, {
        type: "friends_snapshot",
        friends: await this._buildFriendsSnapshot(att.friends),
      });
      await this._flushInbox(ws, att.code);
      return;
    }

    if (type === "refresh_friends") {
      await this._pruneStaleSockets();
      this._send(ws, {
        type: "friends_snapshot",
        friends: await this._buildFriendsSnapshot(att.friends),
      });
      await this._flushInbox(ws, att.code);
      return;
    }

    if (type === "lookup") {
      const target = normalizeCode(msg.code);
      if (!VALID_CODE_RE.test(target) || target === att.code) {
        this._send(ws, { type: "lookup_result", code: target, found: false });
        return;
      }
      const onlineWs = this._socketsByCode.get(target);
      const onlineAtt = onlineWs ? this._getAttachment(onlineWs) : null;
      const storedAcc = onlineAtt ? null : await this._loadAccount(target);
      const stored = onlineAtt ? null : await this._loadProfile(target);
      if (onlineAtt) {
        this._send(ws, {
          type: "lookup_result",
          code: target,
          found: true,
          name: onlineAtt.name || target,
          avatar_url: onlineAtt.avatar_url || "",
          status: onlineAtt.status === "idle" ? "idle" : "active",
        });
      } else if (storedAcc) {
        this._send(ws, {
          type: "lookup_result",
          code: target,
          found: true,
          name: storedAcc.username || target,
          avatar_url: stored?.avatar_url || "",
          status: "offline",
        });
      } else if (stored) {
        this._send(ws, {
          type: "lookup_result",
          code: target,
          found: true,
          name: stored.name || target,
          avatar_url: stored.avatar_url || "",
          status: "offline",
        });
      } else {
        this._send(ws, { type: "lookup_result", code: target, found: false });
      }
      return;
    }

    if (type === "presence") {
      const prevAllow = att.allow_guest_control !== false;
      const prevVideoKey = meaningfulDeckKey(att.video);
      const prevMusicKey = meaningfulDeckKey(att.music);

      if (msg.name !== undefined && !att.account_owned) {
        att.name = String(msg.name || att.name || att.code).trim().slice(0, 64) || att.code;
      }
      if (msg.avatar_url !== undefined) {
        att.avatar_url = String(msg.avatar_url || "").trim().slice(0, 512);
      }
      if (msg.status !== undefined) {
        att.status = msg.status === "idle" ? "idle" : "active";
      }
      if (msg.share_enabled !== undefined) {
        att.share_enabled = Boolean(msg.share_enabled);
      }
      if (msg.allow_guest_control !== undefined) {
        att.allow_guest_control = Boolean(msg.allow_guest_control);
      }
      if (msg.video !== undefined) {
        att.video = sanitizeDeckState(msg.video, "video");
      }
      if (msg.music !== undefined) {
        att.music = sanitizeDeckState(msg.music, "music");
      }
      this._setAttachment(ws, att);

      if (prevAllow !== att.allow_guest_control) {
        this._broadcastRoomMembers(att.code, "video");
        this._broadcastRoomMembers(att.code, "music");
      }

      if (prevVideoKey !== meaningfulDeckKey(att.video)) {
        const vidSet = this._rooms.get(this._roomKey(att.code, "video"));
        if (vidSet && vidSet.size > 0) {
          this._bumpRev(att.code, "video");
          this._broadcastPartyState(att.code, "video", "sync", "presence", att.code, att.name, att.code);
        }
      }
      if (prevMusicKey !== meaningfulDeckKey(att.music)) {
        const musSet = this._rooms.get(this._roomKey(att.code, "music"));
        if (musSet && musSet.size > 0) {
          this._bumpRev(att.code, "music");
          this._broadcastPartyState(att.code, "music", "sync", "presence", att.code, att.name, att.code);
        }
      }

      await this._broadcastFriendState(att.code);
      return;
    }

    if (type === "join_party") {
      const hostCode = normalizeCode(msg.host_code);
      const deck = String(msg.deck || "").trim().toLowerCase();
      if (!VALID_CODE_RE.test(hostCode) || !VALID_DECKS.has(deck)) return;
      const hostWs = this._socketsByCode.get(hostCode);
      const hostAtt = hostWs ? this._getAttachment(hostWs) : null;
      if (!hostWs || !hostAtt) {
        this._send(ws, {
          type: "party_notice",
          message: "Tu amigo no está conectado en SwiftPlay en este momento.",
        });
        return;
      }

      this._leaveDeckRoom(ws, att, deck);
      if (!hostAtt.joined?.[deck]) {
        hostAtt.joined[deck] = hostCode;
        this._addMemberToRoom(hostCode, deck, hostCode);
        this._setAttachment(hostWs, hostAtt);
      }

      att.joined[deck] = hostCode;
      this._addMemberToRoom(hostCode, deck, att.code);
      this._setAttachment(ws, att);

      const key = this._roomKey(hostCode, deck);
      const rev = this._roomRev.get(key) || this._bumpRev(hostCode, deck);
      const deckState = deck === "music" ? hostAtt.music : hostAtt.video;
      this._send(ws, {
        type: "party_state",
        host_code: hostCode,
        host_name: hostAtt.name || hostCode,
        deck,
        reason: "join",
        action: "join",
        rev,
        state: deckState || null,
        updated_by: hostCode,
        updated_by_name: hostAtt.name || hostCode,
        allow_guest_control: hostAtt.allow_guest_control !== false,
        members: this._roomMembersSummary(hostCode, deck),
      });
      this._broadcastRoomMembers(hostCode, deck);
      await this._broadcastFriendState(hostCode);
      return;
    }

    if (type === "leave_party") {
      const deck = String(msg.deck || "").trim().toLowerCase();
      if (!VALID_DECKS.has(deck)) return;
      const prevHost = att.joined?.[deck];
      this._leaveDeckRoom(ws, att, deck);
      if (prevHost) {
        await this._broadcastFriendState(prevHost);
      }
      return;
    }

    if (type === "party_sync") {
      const hostCode = normalizeCode(msg.host_code || att.code);
      const deck = String(msg.deck || "").trim().toLowerCase();
      const action = String(msg.action || "sync").trim().slice(0, 32);
      if (!VALID_CODE_RE.test(hostCode) || !VALID_DECKS.has(deck)) return;

      const hostWs = this._socketsByCode.get(hostCode);
      const hostAtt = hostWs ? this._getAttachment(hostWs) : null;
      if (!hostWs || !hostAtt) return;

      const isHost = att.code === hostCode;
      const room = this._rooms.get(this._roomKey(hostCode, deck));
      const inRoom = Boolean(room && room.has(att.code));
      if (!isHost && (!inRoom || hostAtt.allow_guest_control === false)) {
        this._send(ws, {
          type: "party_notice",
          message: "El anfitrión desactivó el control compartido en esta sala.",
        });
        return;
      }

      if (!hostAtt.joined?.[deck]) {
        hostAtt.joined[deck] = hostCode;
        this._addMemberToRoom(hostCode, deck, hostCode);
      }

      const nextState = sanitizeDeckState(msg.state, deck);
      if (deck === "music") {
        hostAtt.music = nextState;
      } else {
        hostAtt.video = nextState;
      }
      hostAtt.status = nextState && !nextState.paused ? "active" : hostAtt.status;
      this._setAttachment(hostWs, hostAtt);

      this._bumpRev(hostCode, deck);
      this._broadcastPartyState(hostCode, deck, "sync", action, att.code, att.name, att.code);
      await this._broadcastFriendState(hostCode);
      return;
    }

    if (type === "dm_file_chunk") {
      const to = normalizeCode(msg.to);
      if (!VALID_CODE_RE.test(to) || to === att.code) return;
      if (!Array.isArray(att.friends) || !att.friends.includes(to)) return;
      const fileId = String(msg.file_id || "").trim().slice(0, 64);
      const totalChunks = Math.trunc(Number(msg.total_chunks || 0) || 0);
      const chunkIndex = Math.trunc(Number(msg.chunk_index ?? -1));
      const dataB64 = String(msg.data_b64 || "");
      if (!fileId || totalChunks < 1 || totalChunks > 64 || chunkIndex < 0 || chunkIndex >= totalChunks) {
        return;
      }
      if (!dataB64 || dataB64.length > 420_000) return;

      const targetWs = this._socketsByCode.get(to);
      if (targetWs && (targetWs.readyState === undefined || targetWs.readyState === 1)) {
        this._send(targetWs, {
          type: "dm_file_chunk",
          from_code: att.code,
          file_id: fileId,
          chunk_index: chunkIndex,
          total_chunks: totalChunks,
          data_b64: dataB64,
        });
      }
      return;
    }

    if (type === "direct_message") {
      const to = normalizeCode(msg.to);
      const clientId = String(msg.client_id || "").trim().slice(0, 64);
      if (!VALID_CODE_RE.test(to) || to === att.code) {
        this._send(ws, {
          type: "dm_ack",
          client_id: clientId,
          to_code: to,
          ok: false,
          error: "invalid_target",
        });
        return;
      }
      if (!Array.isArray(att.friends) || !att.friends.includes(to)) {
        this._send(ws, {
          type: "dm_ack",
          client_id: clientId,
          to_code: to,
          ok: false,
          error: "not_friend",
        });
        return;
      }
      const text = String(msg.text ?? "").replace(/\r\n/g, "\n").trim().slice(0, 1000);
      const attachment = msg.attachment ? sanitizeAttachment(msg.attachment) : null;
      if (msg.attachment && !attachment) {
        this._send(ws, {
          type: "dm_ack",
          client_id: clientId,
          to_code: to,
          ok: false,
          error: "invalid_file",
        });
        return;
      }
      if (!text && !attachment) return;

      const id = clientId || `wp_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
      const ts = Date.now() / 1000;
      const dmPayload = {
        id,
        from_code: att.code,
        from_name: att.name || att.code,
        from_avatar_url: att.avatar_url || "",
        to_code: to,
        text,
        ts,
      };
      if (attachment) {
        dmPayload.attachment = attachment;
      }

      const targetWs = this._socketsByCode.get(to);
      const targetAtt = targetWs ? this._getAttachment(targetWs) : null;
      const targetAlive =
        Boolean(targetWs) &&
        (targetWs.readyState === undefined || targetWs.readyState === 1) &&
        (!targetAtt || !targetAtt.last_seen_ms || Date.now() - Number(targetAtt.last_seen_ms) <= STALE_SOCKET_MS);
      let delivered = false;
      if (targetAlive) {
        delivered = this._send(targetWs, { type: "dm_message", message: dmPayload });
      }
      if (!delivered) {
        if (attachment) {
          const tooBigOffline =
            Number(attachment.total_chunks || 0) > 0 ||
            Number(attachment.size || 0) > MAX_OFFLINE_FILE_BYTES ||
            String(attachment.data_b64 || "").length > 112_000;
          if (tooBigOffline) {
            this._send(ws, {
              type: "dm_ack",
              client_id: id,
              to_code: to,
              ok: false,
              error: "peer_offline_large_file",
            });
            return;
          }
          const fileKey = `inbox_file:${to}:${id}`;
          await this.ctx.storage.put(fileKey, String(attachment.data_b64 || ""));
          dmPayload.attachment = {
            name: attachment.name,
            mime: attachment.mime,
            size: attachment.size,
            _stored_file: true,
          };
        }
        const inboxKey = `inbox:${to}`;
        const existing = await this.ctx.storage.get(inboxKey);
        const list = Array.isArray(existing) ? existing.filter((x) => x && x.id !== id) : [];
        list.push(dmPayload);
        await this.ctx.storage.put(inboxKey, list.slice(-50));
      }

      this._send(ws, {
        type: "dm_ack",
        client_id: id,
        to_code: to,
        ok: true,
        delivered,
        queued: !delivered,
        ts,
      });
    }
  }

  async _cleanupSocket(ws, { notifyOffline = true, preserveRooms = false } = {}) {
    const att = this._getAttachment(ws);
    if (!att || !att.code) return;
    const currentWs = this._socketsByCode.get(att.code);
    if (currentWs && currentWs !== ws) {
      return;
    }
    if (currentWs === ws) {
      this._socketsByCode.delete(att.code);
    }
    if (preserveRooms) {
      return;
    }

    let scheduledGrace = false;
    const now = Date.now();
    for (const deck of ["video", "music"]) {
      const hostCode = att.joined?.[deck];
      if (hostCode && hostCode !== att.code) {
        this._removeMemberFromRoom(hostCode, deck, att.code);
        this._broadcastRoomMembers(hostCode, deck);
      }
      const ownRoom = this._rooms.get(this._roomKey(att.code, deck));
      if (ownRoom && ownRoom.size > 0) {
        this._removeMemberFromRoom(att.code, deck, att.code);
        const remaining = this._rooms.get(this._roomKey(att.code, deck));
        if (remaining && remaining.size > 0) {
          for (const memberCode of [...remaining]) {
            if (memberCode === att.code) continue;
            const mWs = this._socketsByCode.get(memberCode);
            const mAtt = mWs ? this._getAttachment(mWs) : null;
            if (mWs && mAtt) {
              mAtt.host_offline_since = { ...(mAtt.host_offline_since || {}), [deck]: now };
              this._setAttachment(mWs, mAtt);
              scheduledGrace = true;
            }
          }
        }
      }
    }
    if (scheduledGrace) {
      await this._scheduleGraceAlarm(now + HOST_RECONNECT_GRACE_MS + 1000);
    }

    if (notifyOffline) {
      const profileDoc = {
        code: att.code,
        account_owned: Boolean(att.account_owned),
        name: att.name,
        avatar_url: att.avatar_url,
        last_seen: Date.now() / 1000,
      };
      if (!att.account_owned && att.secret) {
        profileDoc.secret = att.secret;
      }
      await this._saveProfile(att.code, profileDoc);
      await this._broadcastFriendState(att.code);
    }
  }

  async webSocketClose(ws) {
    this._ensureHydrated();
    await this._cleanupSocket(ws, { notifyOffline: true });
  }

  async webSocketError(ws) {
    this._ensureHydrated();
    await this._cleanupSocket(ws, { notifyOffline: true });
  }
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (request.method === "OPTIONS") {
      return new Response(null, { status: 204, headers: CORS_HEADERS });
    }
    if (
      url.pathname === "/health" ||
      url.pathname === "/" ||
      url.pathname === "/ws" ||
      url.pathname.startsWith("/api/") ||
      request.headers.get("Upgrade")?.toLowerCase() === "websocket"
    ) {
      const id = env.WATCHPARTY_HUB.idFromName("global");
      return env.WATCHPARTY_HUB.get(id).fetch(request);
    }
    return new Response("Not found", { status: 404 });
  },
};
