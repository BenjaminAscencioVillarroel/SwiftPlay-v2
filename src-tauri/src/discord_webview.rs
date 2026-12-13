use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Mutex, OnceLock};
use tauri::webview::{Color, NewWindowResponse, PermissionKind, PermissionResponse, WebviewBuilder};
use tauri::{AppHandle, Emitter, LogicalPosition, LogicalSize, Manager, Position, Rect, Size, WebviewUrl};

pub const DISCORD_LABEL: &str = "discord-child";
static DISCORD_VISIBLE: AtomicBool = AtomicBool::new(false);
static DISCORD_APPLY_SEQ: std::sync::atomic::AtomicU64 = std::sync::atomic::AtomicU64::new(0);
static MAIN_FOCUSED: AtomicBool = AtomicBool::new(true);
static DISCORD_NOTIFY_CFG: OnceLock<Mutex<(String, Vec<String>)>> = OnceLock::new();

fn notify_cfg_lock() -> &'static Mutex<(String, Vec<String>)> {
    DISCORD_NOTIFY_CFG.get_or_init(|| Mutex::new(("all".to_string(), Vec::new())))
}

pub fn set_discord_notify_config(mode: String, allowed_channels: Vec<String>) {
    let clean_mode = match mode.trim() {
        "dms" | "dms_and_channels" | "off" => mode.trim().to_string(),
        _ => "all".to_string(),
    };
    let clean_list: Vec<String> = allowed_channels
        .into_iter()
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty())
        .collect();
    if let Ok(mut g) = notify_cfg_lock().lock() {
        *g = (clean_mode, clean_list);
    }
}

fn has_channel_allowlist() -> bool {
    notify_cfg_lock()
        .lock()
        .map(|g| g.0 == "dms_and_channels" && !g.1.is_empty())
        .unwrap_or(false)
}

fn sync_discord_allowlist_flag(app: &AppHandle) {
    let has_allow = has_channel_allowlist();
    let app_h = app.clone();
    let _ = app.run_on_main_thread(move || {
        if let Some(wv) = app_h.get_webview(DISCORD_LABEL) {
            let js = if has_allow {
                "window.__SP_DC_HAS_ALLOWLIST = true;"
            } else {
                "window.__SP_DC_HAS_ALLOWLIST = false;"
            };
            let _ = wv.eval(js);
        }
    });
}

#[tauri::command]
pub fn update_discord_notify_config(
    app: AppHandle,
    mode: String,
    allowed_channels: Vec<String>,
) -> Result<(), String> {
    set_discord_notify_config(mode, allowed_channels);
    sync_discord_allowlist_flag(&app);
    Ok(())
}

pub fn should_allow_discord_notify(kind: &str, title: &str, context: &str, muted: bool) -> bool {
    let (mode, allowed) = notify_cfg_lock()
        .lock()
        .map(|g| (g.0.clone(), g.1.clone()))
        .unwrap_or_else(|_| ("all".to_string(), Vec::new()));

    match mode.as_str() {
        "off" => false,
        "dms" => kind == "dm" && !muted,
        "dms_and_channels" => {
            if kind == "dm" {
                return !muted;
            }
            let hay = format!("{} {}", title, context).to_ascii_lowercase();
            allowed.iter().any(|pat| {
                let norm = pat.trim().trim_start_matches('#').to_ascii_lowercase();
                !norm.is_empty() && hay.contains(&norm)
            })
        }
        _ => !muted,
    }
}

#[cfg(target_os = "windows")]
fn is_main_or_child_foreground(app: &AppHandle) -> bool {
    let Some(win) = app.get_webview_window("main") else {
        return false;
    };
    if win.is_minimized().unwrap_or(false) {
        return false;
    }
    #[link(name = "user32")]
    extern "system" {
        fn GetForegroundWindow() -> isize;
        fn GetAncestor(hwnd: isize, ga_flags: u32) -> isize;
    }
    const GA_ROOT: u32 = 2;
    if let Ok(hwnd) = win.hwnd() {
        let main_hwnd = hwnd.0 as isize;
        if main_hwnd != 0 {
            unsafe {
                let fg = GetForegroundWindow();
                if fg == 0 {
                    return false;
                }
                return fg == main_hwnd || GetAncestor(fg, GA_ROOT) == main_hwnd;
            }
        }
    }
    win.is_focused().unwrap_or(false)
}

#[cfg(not(target_os = "windows"))]
fn is_main_or_child_foreground(app: &AppHandle) -> bool {
    app.get_webview_window("main")
        .map(|win| win.is_focused().unwrap_or(false) && !win.is_minimized().unwrap_or(false))
        .unwrap_or(false)
}

fn sync_discord_unfocused_flag(app: &AppHandle) {
    let visible = DISCORD_VISIBLE.load(Ordering::SeqCst);
    let unfocused = !MAIN_FOCUSED.load(Ordering::SeqCst) || !visible;
    let hidden_cls = if !visible { "true" } else { "false" };
    if let Some(wv) = app.get_webview(DISCORD_LABEL) {
        let js = if unfocused {
            format!("window.__SP_DC_UNFOCUSED = true; try {{ if (document.documentElement) document.documentElement.classList.toggle('sp-dc-hidden', {hidden_cls}); window.dispatchEvent(new Event('blur')); document.dispatchEvent(new Event('visibilitychange')); }} catch (_) {{}}")
        } else {
            format!("window.__SP_DC_UNFOCUSED = false; try {{ if (document.documentElement) document.documentElement.classList.toggle('sp-dc-hidden', {hidden_cls}); document.dispatchEvent(new Event('visibilitychange')); }} catch (_) {{}}")
        };
        let _ = wv.eval(&js);
    }
}

pub fn is_discord_visible() -> bool {
    DISCORD_VISIBLE.load(Ordering::SeqCst)
}

pub fn on_main_focus_changed(app: &AppHandle, focused: bool) {
    let eff_focused = focused || is_main_or_child_foreground(app);
    MAIN_FOCUSED.store(eff_focused, Ordering::SeqCst);
    sync_discord_unfocused_flag(app);
}

fn is_viewing_discord_focused(app: &AppHandle) -> bool {
    DISCORD_VISIBLE.load(Ordering::SeqCst) && is_main_or_child_foreground(app)
}

fn focus_main_webview(app: &AppHandle) {
    if let Some(main_wv) = app.get_webview("main") {
        let _ = main_wv.set_focus();
    } else if let Some(main_win) = app.get_webview_window("main") {
        let _ = main_win.set_focus();
    }
}
const DISCORD_URL: &str = "https://discord.com/channels/@me";
const DISCORD_USER_AGENT: &str = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/133.0.0.0 Safari/537.36";

const DISCORD_INIT_SCRIPT: &str = r#"
(function() {
  try {
    if (window.__SP_DC_INIT) return;
    window.__SP_DC_INIT = true;
    const style = document.createElement('style');
    style.textContent = `
      /* Ocultar banner/aviso de descargar Discord Desktop App */
      [class*="downloadButton"],
      [class*="notice-"][class*="info-"],
      a[href*="/download"][class*="button"] {
        display: none !important;
      }
      ::-webkit-scrollbar { width: 7px; height: 7px; }
      ::-webkit-scrollbar-thumb { background: rgba(255,255,255,0.16); border-radius: 4px; }
      ::-webkit-scrollbar-track { background: transparent; }
      html.sp-dc-hidden *, html.sp-dc-hidden *::before, html.sp-dc-hidden *::after {
        animation-play-state: paused !important;
        transition: none !important;
      }
    `;
    const inject = () => {
      if (document.head && !style.parentNode) document.head.appendChild(style);
    };
    inject();
    document.addEventListener('DOMContentLoaded', inject, { once: true });

    const emitKey = (keyName) => {
      try {
        window.location.href = 'https://swiftplay.local/key/' + encodeURIComponent(keyName) + '?n=' + Date.now();
      } catch (_) {}
    };

    window.__SP_DC_UNFOCUSED = false;
    let isDiscordActuallyUnfocused = () => Boolean(window.__SP_DC_UNFOCUSED);
    try {
      const origHasFocus = Document.prototype.hasFocus;
      isDiscordActuallyUnfocused = () =>
        Boolean(window.__SP_DC_UNFOCUSED) || !origHasFocus.call(document);
      Document.prototype.hasFocus = function() {
        if (window.__SP_DC_UNFOCUSED) return false;
        return origHasFocus.call(this);
      };
      Object.defineProperty(document, 'hidden', {
        configurable: true,
        get: () => isDiscordActuallyUnfocused()
      });
      Object.defineProperty(document, 'visibilityState', {
        configurable: true,
        get: () => (isDiscordActuallyUnfocused() ? 'hidden' : 'visible')
      });
      window.addEventListener('blur', () => {
        try { document.dispatchEvent(new Event('visibilitychange')); } catch (_) {}
      });
      window.addEventListener('focus', () => {
        try { document.dispatchEvent(new Event('visibilitychange')); } catch (_) {}
      });
    } catch (_) {}

    const toPngAvatar = (u) => {
      const s = String(u || '').trim();
      if (!s) return '';
      return s.includes('cdn.discordapp.com') ? s.replace(/\.webp(\?|$)/i, '.png$1') : s;
    };

    const notifyNavQueue = [];
    const logNavQueue = [];
    let navTimer = null;

    const isDiscordBooted = () => {
      if (document.readyState !== 'complete') return false;
      const mount = document.getElementById('app-mount');
      return Boolean(mount && mount.childElementCount > 0);
    };

    const flushNavQueue = () => {
      navTimer = null;
      if (!notifyNavQueue.length && !logNavQueue.length) return;
      if (!isDiscordBooted()) {
        navTimer = setTimeout(flushNavQueue, 250);
        return;
      }
      if (notifyNavQueue.length > 0) {
        const qs = notifyNavQueue.shift();
        if (qs) {
          try { window.location.href = 'https://swiftplay.local/notify?' + qs; } catch (_) {}
        }
      } else if (logNavQueue.length > 0) {
        const msg = logNavQueue.shift();
        if (msg) {
          try { window.location.href = 'https://swiftplay.local/dc_log?m=' + encodeURIComponent(msg); } catch (_) {}
        }
      }
      if (notifyNavQueue.length > 0 || logNavQueue.length > 0) {
        navTimer = setTimeout(flushNavQueue, 35);
      }
    };

    const scheduleNavFlush = () => {
      if (!navTimer) {
        if (isDiscordBooted() && (notifyNavQueue.length + logNavQueue.length) === 1) {
          flushNavQueue();
        } else {
          navTimer = setTimeout(flushNavQueue, 35);
        }
      }
    };

    const dcLog = (msg) => {
      try {
        if (logNavQueue.length >= 25) return;
        logNavQueue.push(String(msg || '').slice(0, 320));
        scheduleNavFlush();
      } catch (_) {}
    };

    const emitNotify = (title, body, icon, kindOverride, ctxOverride, isMuted) => {
      try {
        const p = window.location.pathname || '';
        const metaKind = p.startsWith('/channels/@me') ? 'dm' : 'channel';
        const metaCtx = (document.title || '')
          .replace(/^\(\d+\)\s*/, '')
          .replace(/^Discord\s*\|\s*/i, '')
          .trim();
        const k = kindOverride || metaKind;
        const c = ctxOverride !== undefined ? ctxOverride : metaCtx;
        const focusedFlag = isDiscordActuallyUnfocused() ? '0' : '1';
        const qs = 't=' + encodeURIComponent(String(title || 'Discord'))
          + '&b=' + encodeURIComponent(String(body || ''))
          + '&i=' + encodeURIComponent(toPngAvatar(icon))
          + '&k=' + encodeURIComponent(k)
          + '&c=' + encodeURIComponent(c)
          + '&m=' + (isMuted ? '1' : '0')
          + '&f=' + focusedFlag
          + '&n=' + Date.now();
        notifyNavQueue.push(qs);
        scheduleNavFlush();
      } catch (_) {}
    };

    window.__SP_DC_GW_READY = false;
    window.__SP_DC_FLUX_READY = false;
    window.__SP_ALLOW_AUDIO_UNTIL = 0;
    window.__SP_DC_HAS_ALLOWLIST = false;
    let lastStructuredNotifyTs = 0;
    let lastNotifiedMsgTs = 0;
    let lastNativeNotifyTs = 0;
    let myUserId = '';
    const guildMap = new Map();
    const channelMap = new Map();
    const mutedGuilds = new Set();
    const mutedChannels = new Set();
    const seenMsgIds = new Set();
    let wpUserStore = null;
    let wpChannelStore = null;
    let wpGuildStore = null;
    let wpSettingsStore = null;

    const syncUserGuildSettingEntry = (gs) => {
      if (!gs || typeof gs !== 'object') return;
      const gid = gs.guild_id ? String(gs.guild_id) : '';
      if (gid) {
        if (gs.muted) mutedGuilds.add(gid);
        else mutedGuilds.delete(gid);
      }
      const ov = gs.channel_overrides;
      if (Array.isArray(ov)) {
        for (const c of ov) {
          if (!c || !c.channel_id) continue;
          if (c.muted) mutedChannels.add(String(c.channel_id));
          else mutedChannels.delete(String(c.channel_id));
        }
      } else if (ov && typeof ov === 'object') {
        for (const [cid, c] of Object.entries(ov)) {
          if (c && c.muted) mutedChannels.add(String(cid));
          else mutedChannels.delete(String(cid));
        }
      }
    };

    const populateGuildChannels = (g) => {
      if (!g || !g.id) return;
      const gid = String(g.id);
      const gName = (g.properties && g.properties.name) || g.name || '';
      if (gName) guildMap.set(gid, String(gName));
      if (Array.isArray(g.channels)) {
        for (const ch of g.channels) {
          if (ch && ch.id) {
            channelMap.set(String(ch.id), {
              name: ch.name || '',
              type: ch.type,
              guild_id: gid,
            });
          }
        }
      }
    };

    const handleIncomingDiscordMessage = (msg, source) => {
      try {
        if (!msg || !msg.id || !msg.author) return;
        const msgId = String(msg.id);
        if (seenMsgIds.has(msgId)) return;
        seenMsgIds.add(msgId);
        if (seenMsgIds.size > 100) {
          const oldest = seenMsgIds.values().next().value;
          if (oldest !== undefined) seenMsgIds.delete(oldest);
        }

        let meId = myUserId;
        try {
          const cu = wpUserStore && wpUserStore.getCurrentUser ? wpUserStore.getCurrentUser() : null;
          if (cu && cu.id) meId = String(cu.id);
        } catch (_) {}
        if (meId && String(msg.author.id) === meId) return;

        let ch = channelMap.get(String(msg.channel_id)) || null;
        try {
          if (!ch && wpChannelStore && wpChannelStore.getChannel) {
            ch = wpChannelStore.getChannel(msg.channel_id) || null;
          }
        } catch (_) {}

        const gId = msg.guild_id || (ch && ch.guild_id) || null;
        const isDm = !gId || Boolean(ch && (ch.type === 1 || ch.type === 3));

        let guildName = gId ? (guildMap.get(String(gId)) || '') : '';
        try {
          if (!guildName && gId && wpGuildStore && wpGuildStore.getGuild) {
            const g = wpGuildStore.getGuild(gId);
            if (g && g.name) guildName = String(g.name);
          }
        } catch (_) {}

        const mentioned = Boolean(msg.mention_everyone)
          || (Array.isArray(msg.mentions) && Boolean(meId) && msg.mentions.some((u) => u && String(u.id) === meId));

        let isMuted = false;
        if (!mentioned) {
          let checkedStore = false;
          if (wpSettingsStore) {
            try {
              if (isDm) {
                if (typeof wpSettingsStore.isChannelMuted === 'function') {
                  isMuted = Boolean(wpSettingsStore.isChannelMuted(null, msg.channel_id));
                  checkedStore = true;
                }
              } else {
                const chM = typeof wpSettingsStore.isChannelMuted === 'function'
                  && Boolean(wpSettingsStore.isChannelMuted(gId, msg.channel_id));
                const gM = typeof wpSettingsStore.isMuted === 'function'
                  && Boolean(wpSettingsStore.isMuted(gId));
                isMuted = chM || gM;
                checkedStore = true;
              }
            } catch (_) {}
          }
          if (!checkedStore) {
            isMuted = mutedChannels.has(String(msg.channel_id))
              || Boolean(gId && mutedGuilds.has(String(gId)));
          }
        }

        if (isMuted && !window.__SP_DC_HAS_ALLOWLIST) {
          return;
        }

        const authorName = String(msg.author.global_name || msg.author.username || 'Discord').trim();
        const chName = ch && ch.name ? String(ch.name).trim() : '';
        const title = isDm ? authorName : (chName ? `${authorName} (#${chName})` : authorName);
        const context = isDm
          ? authorName
          : [chName ? ('#' + chName) : '', guildName].filter(Boolean).join(' | ');

        let body = String(msg.content || '').trim();
        if (!body) {
          if (Array.isArray(msg.attachments) && msg.attachments.length > 0) {
            const att = msg.attachments[0];
            const ct = String((att && (att.content_type || att.contentType)) || '');
            body = ct.startsWith('image/') ? '🖼️ Envió una imagen' : '📎 Envió un archivo';
          } else if (Array.isArray(msg.sticker_items) && msg.sticker_items.length > 0) {
            body = 'Sticker: ' + String((msg.sticker_items[0] && msg.sticker_items[0].name) || '');
          } else if (Array.isArray(msg.embeds) && msg.embeds.length > 0) {
            body = String((msg.embeds[0] && msg.embeds[0].title) || 'Envió un enlace');
          } else {
            body = 'Te envió un mensaje';
          }
        }

        let icon = '';
        if (msg.author.avatar) {
          icon = `https://cdn.discordapp.com/avatars/${msg.author.id}/${msg.author.avatar}.png?size=128`;
        } else {
          try {
            const idx = Number((BigInt(msg.author.id || '0') >> 22n) % 6n);
            icon = `https://cdn.discordapp.com/embed/avatars/${idx}.png`;
          } catch (_) {
            icon = 'https://cdn.discordapp.com/embed/avatars/0.png';
          }
        }

        lastStructuredNotifyTs = Date.now();
        if (!isMuted) {
          lastNotifiedMsgTs = lastStructuredNotifyTs;
        }
        emitNotify(title, body, icon, isDm ? 'dm' : 'channel', context, isMuted);
      } catch (_) {}
    };

    const handleGatewayDispatch = (t, d, source) => {
      try {
        if (!t || !d) return;
        if (t === 'READY' || t === 'CONNECTION_OPEN') {
          if (d.user && d.user.id) myUserId = String(d.user.id);
          if (Array.isArray(d.guilds)) {
            for (const g of d.guilds) populateGuildChannels(g);
          }
          if (Array.isArray(d.private_channels)) {
            for (const ch of d.private_channels) {
              if (ch && ch.id) {
                channelMap.set(String(ch.id), {
                  name: ch.name || '',
                  type: ch.type,
                  guild_id: null,
                });
              }
            }
          }
          if (Array.isArray(d.user_guild_settings)) {
            for (const s of d.user_guild_settings) syncUserGuildSettingEntry(s);
          } else if (d.user_guild_settings && Array.isArray(d.user_guild_settings.entries)) {
            for (const s of d.user_guild_settings.entries) syncUserGuildSettingEntry(s);
          }
          dcLog('gw_ready src=' + source + ' guilds=' + guildMap.size + ' ch=' + channelMap.size);
        } else if (t === 'GUILD_CREATE') {
          populateGuildChannels(d);
        } else if (t === 'CHANNEL_CREATE' || t === 'CHANNEL_UPDATE') {
          if (d.id) {
            channelMap.set(String(d.id), {
              name: d.name || '',
              type: d.type,
              guild_id: d.guild_id ? String(d.guild_id) : null,
            });
          }
        } else if (t === 'USER_GUILD_SETTINGS_UPDATE') {
          syncUserGuildSettingEntry(d);
        } else if (t === 'MESSAGE_CREATE') {
          const msg = (d && d.message) ? d.message : d;
          if (msg && msg.id && msg.author && !d.optimistic) {
            handleIncomingDiscordMessage(msg, source);
          }
        }
      } catch (_) {}
    };

    // Capa 1: taps sin depender de Webpack (JSON.parse + Worker + WebSocket pasivo)
    let origJsonParse = JSON.parse;
    try {
      JSON.parse = function(text, reviver) {
        const res = arguments.length >= 2
          ? origJsonParse.call(this, text, reviver)
          : origJsonParse.call(this, text);
        try {
          if (res && typeof res === 'object' && res.op === 0 && typeof res.t === 'string' && res.d) {
            window.__SP_DC_GW_READY = true;
            handleGatewayDispatch(res.t, res.d, 'json');
          }
        } catch (_) {}
        return res;
      };
    } catch (_) {}

    try {
      if (typeof window.Worker === 'function') {
        const OrigWorker = window.Worker;
        window.Worker = function(scriptURL, options) {
          const w = arguments.length >= 2 ? new OrigWorker(scriptURL, options) : new OrigWorker(scriptURL);
          try {
            w.addEventListener('message', (ev) => {
              try {
                let data = ev && ev.data;
                if (typeof data === 'string' && (data.includes('"MESSAGE_CREATE"') || data.includes('"READY"'))) {
                  data = origJsonParse(data);
                }
                if (data && typeof data === 'object') {
                  if (data.op === 0 && typeof data.t === 'string' && data.d) {
                    window.__SP_DC_GW_READY = true;
                    handleGatewayDispatch(data.t, data.d, 'worker');
                  } else if (data.type === 'MESSAGE_CREATE' && data.message) {
                    window.__SP_DC_GW_READY = true;
                    handleGatewayDispatch('MESSAGE_CREATE', data.message, 'worker');
                  }
                }
              } catch (_) {}
            });
          } catch (_) {}
          return w;
        };
        window.Worker.prototype = OrigWorker.prototype;
      }
    } catch (_) {}

    try {
      if (typeof window.WebSocket === 'function') {
        const OrigWS = window.WebSocket;
        window.WebSocket = function(url, protocols) {
          const ws = arguments.length >= 2 ? new OrigWS(url, protocols) : new OrigWS(url);
          try {
            const uStr = String(url || '');
            if (uStr.includes('gateway.discord.gg')) {
              ws.addEventListener('message', (ev) => {
                try {
                  if (typeof ev.data === 'string' && ev.data.includes('"op":0')) {
                    const pkt = origJsonParse(ev.data);
                    if (pkt && pkt.op === 0 && typeof pkt.t === 'string' && pkt.d) {
                      window.__SP_DC_GW_READY = true;
                      handleGatewayDispatch(pkt.t, pkt.d, 'ws');
                    }
                  }
                } catch (_) {}
              });
            }
          } catch (_) {}
          return ws;
        };
        window.WebSocket.prototype = OrigWS.prototype;
        try {
          window.WebSocket.CONNECTING = OrigWS.CONNECTING;
          window.WebSocket.OPEN = OrigWS.OPEN;
          window.WebSocket.CLOSING = OrigWS.CLOSING;
          window.WebSocket.CLOSED = OrigWS.CLOSED;
        } catch (_) {}
      }
    } catch (_) {}

    // Capa 2: Hook flexible de FluxDispatcher via webpackChunkdiscord_app (respaldo pasivo)
    let fluxAttempts = 0;
    const attachDiscordFluxHook = () => {
      try {
        if (window.__SP_DC_FLUX_READY || window.__SP_DC_GW_READY) return true;
        const wpChunk = window.webpackChunkdiscord_app;
        if (!wpChunk || typeof wpChunk.push !== 'function') {
          return false;
        }
        let wpRequire = null;
        try {
          wpChunk.push([
            [Symbol('sp_notify')],
            {},
            (req) => { wpRequire = req; }
          ]);
          if (typeof wpChunk.pop === 'function') wpChunk.pop();
        } catch (_) {}
        if (!wpRequire || !wpRequire.c) {
          return false;
        }

        let FluxDispatcher = null;
        const checkCand = (o) => {
          try {
            if (!o || (typeof o !== 'object' && typeof o !== 'function')) return;
            if (o === window || o === document || (o.nodeType && typeof o.nodeName === 'string')) return;
            if (!FluxDispatcher
                && typeof o.subscribe === 'function'
                && typeof o.dispatch === 'function'
                && typeof o.unsubscribe === 'function'
                && (typeof o.register === 'function'
                    || typeof o.wait === 'function'
                    || Boolean(o._actionHandlers || o._subscriptions || o._interceptors || o._orderedActionHandlers))) {
              FluxDispatcher = o;
            }
            if (!wpUserStore
                && typeof o.getCurrentUser === 'function'
                && typeof o.getUser === 'function') {
              wpUserStore = o;
            }
            if (!wpChannelStore
                && typeof o.getChannel === 'function'
                && typeof o.getDMFromUserId === 'function') {
              wpChannelStore = o;
            }
            if (!wpGuildStore
                && typeof o.getGuild === 'function'
                && typeof o.getGuilds === 'function') {
              wpGuildStore = o;
            }
            if (!wpSettingsStore
                && typeof o.isMuted === 'function'
                && typeof o.isChannelMuted === 'function') {
              wpSettingsStore = o;
            }
          } catch (_) {}
        };

        const mods = Object.values(wpRequire.c);
        for (const mod of mods) {
          try {
            const exp = mod && mod.exports;
            if (!exp || (typeof exp !== 'object' && typeof exp !== 'function')) continue;
            checkCand(exp);
            try {
              if (exp.default) checkCand(exp.default);
            } catch (_) {}
            try {
              for (const k of Object.keys(exp)) {
                if (k === 'default') continue;
                try {
                  checkCand(exp[k]);
                } catch (_) {}
              }
            } catch (_) {}
            if (FluxDispatcher && wpUserStore && wpChannelStore && wpGuildStore && wpSettingsStore) {
              break;
            }
          } catch (_) {}
        }

        if (!FluxDispatcher) return false;

        FluxDispatcher.subscribe('CONNECTION_OPEN', (ev) => {
          handleGatewayDispatch('CONNECTION_OPEN', ev, 'flux');
        });
        FluxDispatcher.subscribe('MESSAGE_CREATE', (ev) => {
          if (!ev || ev.optimistic) return;
          handleGatewayDispatch('MESSAGE_CREATE', ev, 'flux');
        });
        FluxDispatcher.subscribe('GUILD_CREATE', (ev) => {
          if (ev && ev.guild) handleGatewayDispatch('GUILD_CREATE', ev.guild, 'flux');
          else handleGatewayDispatch('GUILD_CREATE', ev, 'flux');
        });
        FluxDispatcher.subscribe('CHANNEL_CREATE', (ev) => {
          if (ev && ev.channel) handleGatewayDispatch('CHANNEL_CREATE', ev.channel, 'flux');
          else handleGatewayDispatch('CHANNEL_CREATE', ev, 'flux');
        });
        window.__SP_DC_FLUX_READY = true;
        return true;
      } catch (_) {
        return false;
      }
    };

    if (!attachDiscordFluxHook()) {
      const fluxPollTimer = setInterval(() => {
        fluxAttempts += 1;
        if (window.__SP_DC_GW_READY || attachDiscordFluxHook() || fluxAttempts >= 40) {
          clearInterval(fluxPollTimer);
        }
      }, 1500);
    }

    // Capa 4: Silenciado seguro solo de pings de mensaje entrante (sin cortar atajos ni audio general)
    try {
      const origMediaPlay = HTMLMediaElement.prototype.play;
      HTMLMediaElement.prototype.play = function(...args) {
        try {
          if (this.tagName === 'AUDIO' && !this.srcObject) {
            const src = String(this.currentSrc || this.src || '');
            if (/\.(mp3|ogg|wav)(\?|$)/i.test(src) || /\/assets\/[a-f0-9]+\./i.test(src)) {
              const now = Date.now();
              const allowHotkeyAudio = now < (window.__SP_ALLOW_AUDIO_UNTIL || 0);
              const recentMsgNotify = (now - lastNotifiedMsgTs) < 750;
              if (!allowHotkeyAudio && recentMsgNotify && isDiscordActuallyUnfocused()) {
                return Promise.resolve();
              }
            }
          }
        } catch (_) {}
        return origMediaPlay.apply(this, args);
      };
    } catch (_) {}

    // Capa 3: Respaldo via Notification API nativa
    try {
      class SwiftPlayNotification {
        constructor(title, opts = {}) {
          this.title = String(title || 'Discord');
          this.body = opts && opts.body ? String(opts.body) : '';
          this.icon = opts && opts.icon ? String(opts.icon) : '';
          this.tag = opts && opts.tag ? String(opts.tag) : '';
          this.onclick = null;
          this.onclose = null;
          this.onerror = null;
          this.onshow = null;
          lastNativeNotifyTs = Date.now();
          if (Date.now() - lastStructuredNotifyTs > 1500) {
            lastStructuredNotifyTs = Date.now();
            lastNotifiedMsgTs = lastStructuredNotifyTs;
            const isChannel = /^#|\(#/.test(this.title) || /\(#/.test(this.title);
            emitNotify(this.title, this.body, this.icon, isChannel ? 'channel' : 'dm', this.title, false);
          }
        }
        close() {}
        addEventListener() {}
        removeEventListener() {}
        dispatchEvent() { return true; }
      }
      SwiftPlayNotification.permission = 'granted';
      SwiftPlayNotification.requestPermission = () => Promise.resolve('granted');
      SwiftPlayNotification.maxActions = 0;
      Object.defineProperty(window, 'Notification', {
        value: SwiftPlayNotification,
        configurable: true,
        writable: true,
      });

      if (window.ServiceWorkerRegistration && window.ServiceWorkerRegistration.prototype) {
        window.ServiceWorkerRegistration.prototype.showNotification = function(title, opts = {}) {
          lastNativeNotifyTs = Date.now();
          const tStr = String(title || 'Discord');
          if (Date.now() - lastStructuredNotifyTs > 1500) {
            lastStructuredNotifyTs = Date.now();
            lastNotifiedMsgTs = lastStructuredNotifyTs;
            const isChannel = /^#|\(#/.test(tStr) || /\(#/.test(tStr);
            emitNotify(tStr, opts && opts.body, opts && opts.icon, isChannel ? 'channel' : 'dm', tStr, false);
          }
          return Promise.resolve();
        };
      }
    } catch (_) {}

    setTimeout(() => {
      try {
        const host = window.location.hostname || '';
        if (!host.endsWith('discord.com')) return;
        const mount = document.getElementById('app-mount');
        if (mount && mount.childElementCount > 0) {
          sessionStorage.removeItem('__sp_dc_autoreloaded');
          return;
        }
        if (!sessionStorage.getItem('__sp_dc_autoreloaded')) {
          sessionStorage.setItem('__sp_dc_autoreloaded', '1');
          window.location.reload();
        }
      } catch (_) {}
    }, 4500);

    // Capa 5: Evitar que al transmitir pantalla/ventana en Discord se capture el propio audio del canal de voz
    try {
      if (navigator.mediaDevices && typeof navigator.mediaDevices.getDisplayMedia === 'function') {
        const origGetDisplayMedia = navigator.mediaDevices.getDisplayMedia.bind(navigator.mediaDevices);
        const sup = typeof navigator.mediaDevices.getSupportedConstraints === 'function'
          ? navigator.mediaDevices.getSupportedConstraints()
          : {};
        navigator.mediaDevices.getDisplayMedia = async function(constraints) {
          let next = constraints;
          try {
            if (constraints && typeof constraints === 'object' && constraints.audio) {
              const baseAudio = typeof constraints.audio === 'object' ? { ...constraints.audio } : {};
              if (sup && sup.restrictOwnAudio && baseAudio.restrictOwnAudio === undefined) {
                baseAudio.restrictOwnAudio = true;
              }
              next = { ...constraints, audio: baseAudio };
            }
          } catch (_) {}
          try {
            return await origGetDisplayMedia(next);
          } catch (err) {
            if (next !== constraints && err && (err.name === 'OverconstrainedError' || err.name === 'TypeError')) {
              return await origGetDisplayMedia(constraints);
            }
            throw err;
          }
        };
      }
    } catch (_) {}

    window.addEventListener('keydown', function(e) {
      try {
        if (e.ctrlKey || e.altKey || e.metaKey) return;
        const rawTarget = e.target && e.target.closest
          ? e.target.closest('input, textarea, select, [contenteditable="true"], [role="textbox"]')
          : null;
        const active = document.activeElement;
        const checkEl = rawTarget || active;
        const tag = checkEl && checkEl.tagName ? checkEl.tagName.toUpperCase() : '';
        const isTyping = Boolean(
          checkEl && (
            tag === 'INPUT' ||
            tag === 'TEXTAREA' ||
            tag === 'SELECT' ||
            checkEl.isContentEditable ||
            (checkEl.getAttribute && (checkEl.getAttribute('contenteditable') === 'true' || checkEl.getAttribute('role') === 'textbox'))
          )
        );
        if (isTyping) return;

        if (e.key === 'Tab') {
          e.preventDefault();
          e.stopPropagation();
          emitKey(e.shiftKey ? 'shift_tab' : 'tab');
        } else if ((e.key === 't' || e.key === 'T') && !e.shiftKey) {
          e.preventDefault();
          e.stopPropagation();
          emitKey('t');
        } else if ((e.key === 'r' || e.key === 'R') && !e.shiftKey) {
          e.preventDefault();
          e.stopPropagation();
          emitKey('r');
        } else if (e.key === 'Escape') {
          emitKey('escape');
        }
      } catch (_) {}
    }, true);
  } catch (_) {}
})();
"#;

fn run_discord_toggle_js(app: &AppHandle, kind: &str) {
    let app_h = app.clone();
    let kind_owned = kind.to_string();
    let _ = app.run_on_main_thread(move || {
        let Some(wv) = app_h.get_webview(DISCORD_LABEL) else {
            return;
        };
        let js = format!(
            r#"(function(kind) {{
  try {{
    window.__SP_ALLOW_AUDIO_UNTIL = Date.now() + 1200;
    const cacheKey = kind === 'mute' ? '__SP_DC_BTN_MUTE' : '__SP_DC_BTN_DEAFEN';
    const cached = window[cacheKey];
    if (cached && cached.isConnected) {{
      cached.click();
      return;
    }}
    const keywords = kind === 'mute'
      ? ['silenciar', 'desactivar silencio', 'mute', 'unmute']
      : ['ensordecer', 'deafen', 'undeafen'];
    const panels = document.querySelector('section[aria-label*="Usuario"], section[aria-label*="User"], [class*="panels_"]') || document;
    const btns = Array.from(panels.querySelectorAll('button, [role="switch"]'));
    for (const b of btns) {{
      const lbl = ((b.getAttribute('aria-label') || '') + ' ' + (b.title || '')).toLowerCase();
      if (keywords.some(k => lbl.includes(k))) {{
        window[cacheKey] = b;
        b.click();
        return;
      }}
    }}
    const switches = Array.from(panels.querySelectorAll('button[aria-checked], [role="switch"][aria-checked]'));
    const idx = kind === 'mute' ? 0 : 1;
    if (switches[idx]) {{
      window[cacheKey] = switches[idx];
      switches[idx].click();
    }}
  }} catch (_) {{}}
}})('{kind_owned}');"#
        );
        let _ = wv.eval(&js);
    });
}

pub fn toggle_discord_mute(app: &AppHandle) {
    run_discord_toggle_js(app, "mute");
}

pub fn toggle_discord_deafen(app: &AppHandle) {
    run_discord_toggle_js(app, "deafen");
}

pub fn parse_discord_unread(title: &str) -> (u32, bool) {
    let trimmed = title.trim();
    if let Some(rest) = trimmed.strip_prefix('(') {
        if let Some(end) = rest.find(')') {
            let num_str = rest[..end].trim();
            if let Ok(n) = num_str.parse::<u32>() {
                return (n, n > 0);
            }
        }
    }
    if trimmed.starts_with('•') || trimmed.starts_with('·') || trimmed.starts_with('*') {
        return (0, true);
    }
    (0, false)
}

fn open_url_external(url: &str) {
    #[cfg(target_os = "windows")]
    {
        use std::os::windows::process::CommandExt;
        const CREATE_NO_WINDOW: u32 = 0x08000000;
        let _ = std::process::Command::new("cmd.exe")
            .args(["/C", "start", "", url])
            .creation_flags(CREATE_NO_WINDOW)
            .spawn();
    }
}

#[cfg(target_os = "windows")]
fn ensure_child_zorder(parent_hwnd: isize) {
    if parent_hwnd == 0 {
        return;
    }
    #[repr(C)]
    #[derive(Default)]
    struct RectW {
        left: i32,
        top: i32,
        right: i32,
        bottom: i32,
    }
    const GWL_STYLE: i32 = -16;
    const WS_CLIPSIBLINGS: i32 = 0x04000000;
    const SWP_NOSIZE: u32 = 0x0001;
    const SWP_NOMOVE: u32 = 0x0002;
    const SWP_NOACTIVATE: u32 = 0x0010;
    const SWP_FRAMECHANGED: u32 = 0x0020;

    #[link(name = "user32")]
    extern "system" {
        fn FindWindowExW(
            parent: isize,
            child_after: isize,
            class_name: *const u16,
            window_name: *const u16,
        ) -> isize;
        fn GetWindowLongW(hwnd: isize, n_index: i32) -> i32;
        fn SetWindowLongW(hwnd: isize, n_index: i32, dw_new_long: i32) -> i32;
        fn IsWindowVisible(hwnd: isize) -> i32;
        fn GetClientRect(hwnd: isize, rect: *mut RectW) -> i32;
        fn SetWindowPos(
            hwnd: isize,
            insert_after: isize,
            x: i32,
            y: i32,
            cx: i32,
            cy: i32,
            flags: u32,
        ) -> i32;
    }

    let mut class_utf16: Vec<u16> = "WRY_WEBVIEW".encode_utf16().collect();
    class_utf16.push(0);

    unsafe {
        let mut p_rect = RectW::default();
        GetClientRect(parent_hwnd, &mut p_rect);
        let p_w = p_rect.right - p_rect.left;
        let p_h = p_rect.bottom - p_rect.top;

        let mut cur = FindWindowExW(parent_hwnd, 0, class_utf16.as_ptr(), std::ptr::null());
        let mut child_to_raise: isize = 0;
        while cur != 0 {
            let st = GetWindowLongW(cur, GWL_STYLE);
            if (st & WS_CLIPSIBLINGS) == 0 {
                SetWindowLongW(cur, GWL_STYLE, st | WS_CLIPSIBLINGS);
                SetWindowPos(
                    cur,
                    0,
                    0,
                    0,
                    0,
                    0,
                    SWP_NOMOVE | SWP_NOSIZE | SWP_NOACTIVATE | SWP_FRAMECHANGED,
                );
            }
            let mut c_rect = RectW::default();
            if IsWindowVisible(cur) != 0 && GetClientRect(cur, &mut c_rect) != 0 {
                let c_w = c_rect.right - c_rect.left;
                let c_h = c_rect.bottom - c_rect.top;
                if c_w < p_w || c_h < p_h {
                    child_to_raise = cur;
                }
            }
            cur = FindWindowExW(parent_hwnd, cur, class_utf16.as_ptr(), std::ptr::null());
        }
        if child_to_raise != 0 {
            SetWindowPos(
                child_to_raise,
                0,
                0,
                0,
                0,
                0,
                SWP_NOMOVE | SWP_NOSIZE | SWP_NOACTIVATE,
            );
        }
    }
}

#[cfg(not(target_os = "windows"))]
fn ensure_child_zorder(_parent_hwnd: isize) {}

pub fn sync_zorder_for_app(app: &AppHandle) {
    #[cfg(target_os = "windows")]
    if let Some(win) = app.get_window("main") {
        if let Ok(hwnd) = win.hwnd() {
            let hwnd_val = hwnd.0 as isize;
            let _ = win.run_on_main_thread(move || {
                ensure_child_zorder(hwnd_val);
            });
        }
    }
}

pub fn close_discord(app: &AppHandle) {
    DISCORD_VISIBLE.store(false, Ordering::SeqCst);
    if let Some(wv) = app.get_webview(DISCORD_LABEL) {
        let _ = wv.close();
    }
}

#[tauri::command]
pub async fn discord_open(
    app: AppHandle,
    x: f64,
    y: f64,
    width: f64,
    height: f64,
    visible: bool,
) -> Result<bool, String> {
    let px = x.max(0.0);
    let py = y.max(0.0);
    let pw = width.max(100.0);
    let ph = height.max(100.0);

    if let Some(_existing) = app.get_webview(DISCORD_LABEL) {
        let seq = DISCORD_APPLY_SEQ.fetch_add(1, Ordering::SeqCst) + 1;
        let app_mt = app.clone();
        let _ = app.run_on_main_thread(move || {
            if DISCORD_APPLY_SEQ.load(Ordering::SeqCst) != seq {
                return;
            }
            let Some(existing) = app_mt.get_webview(DISCORD_LABEL) else {
                return;
            };
            let _ = existing.set_bounds(Rect {
                position: Position::Logical(LogicalPosition::new(px, py)),
                size: Size::Logical(LogicalSize::new(pw, ph)),
            });
            if visible {
                let was_visible = DISCORD_VISIBLE.swap(true, Ordering::SeqCst);
                let _ = existing.show();
                #[cfg(target_os = "windows")]
                if let Some(win) = app_mt.get_window("main") {
                    if let Ok(hwnd) = win.hwnd() {
                        ensure_child_zorder(hwnd.0 as isize);
                    }
                }
                if !was_visible {
                    sync_discord_unfocused_flag(&app_mt);
                    crate::set_webview_memory_low(&existing, false);
                }
            } else {
                let _ = existing.hide();
                if DISCORD_VISIBLE.swap(false, Ordering::SeqCst) {
                    focus_main_webview(&app_mt);
                    sync_discord_unfocused_flag(&app_mt);
                    crate::set_webview_memory_low(&existing, true);
                    crate::sys_metrics::schedule_trim_memory_delayed(1500);
                }
            }
        });
        return Ok(true);
    }

    let app_clone = app.clone();
    tokio::task::spawn_blocking(move || -> Result<bool, String> {
        let win = app_clone
            .get_window("main")
            .ok_or_else(|| "Ventana principal no encontrada".to_string())?;
        let parsed_url: tauri::Url = DISCORD_URL
            .parse()
            .map_err(|e| format!("URL inválida: {}", e))?;

        let app_nav = app_clone.clone();
        // IMPORTANTE: sin data_directory separado, WebView2 reutiliza el mismo Browser, GPU y red de "main".
        let builder = WebviewBuilder::new(DISCORD_LABEL, WebviewUrl::External(parsed_url))
            .user_agent(DISCORD_USER_AGENT)
            .background_color(Color(11, 12, 14, 255))
            .initialization_script(DISCORD_INIT_SCRIPT)
            .on_navigation(move |url| {
                if url.host_str() == Some("swiftplay.local") {
                    if let Some(rest) = url.path().strip_prefix("/key/") {
                        let key_name = rest.trim_matches('/');
                        if !key_name.is_empty() {
                            let _ = app_nav.emit(
                                "discord-key",
                                serde_json::json!({ "key": key_name }),
                            );
                        }
                    } else if url.path().starts_with("/dc_log") {
                        let mut msg = String::new();
                        for (k, v) in url.query_pairs() {
                            if k.as_ref() == "m" {
                                msg = v.into_owned();
                            }
                        }
                        if !msg.is_empty() {
                            crate::append_discord_log(&format!("[JS] {msg}"));
                        }
                    } else if url.path().starts_with("/notify") {
                        let mut title = String::new();
                        let mut body = String::new();
                        let mut icon = String::new();
                        let mut kind = String::from("dm");
                        let mut context = String::new();
                        let mut muted = false;
                        let mut js_focused = false;
                        for (k, v) in url.query_pairs() {
                            match k.as_ref() {
                                "t" => title = v.into_owned(),
                                "b" => body = v.into_owned(),
                                "i" => icon = v.into_owned(),
                                "k" => kind = v.into_owned(),
                                "c" => context = v.into_owned(),
                                "m" => muted = v == "1",
                                "f" => js_focused = v == "1",
                                _ => {}
                            }
                        }
                        let non_empty = !title.is_empty() || !body.is_empty();
                        let allowed = non_empty && should_allow_discord_notify(&kind, &title, &context, muted);
                        let viewing = is_viewing_discord_focused(&app_nav)
                            || (DISCORD_VISIBLE.load(Ordering::SeqCst) && js_focused);
                        if allowed {
                            crate::append_discord_log(&format!(
                                "[NAV] title={:?} kind={} ctx={:?} muted={} viewing_focused={}",
                                title, kind, context, muted, viewing
                            ));
                        }
                        if allowed && !viewing {
                                let t_clone = if title.is_empty() {
                                    "Discord".to_string()
                                } else {
                                    title.clone()
                                };
                                let icon_opt = if icon.is_empty() { None } else { Some(icon.as_str()) };
                                let rep_tag = crate::stable_toast_tag(&format!(
                                    "{}|{}",
                                    t_clone, context
                                ));
                                let app_chime = app_nav.clone();
                            crate::send_windows_toast_tagged(
                                &t_clone,
                                &body,
                                icon_opt,
                                3800,
                                Some(&rep_tag),
                                Some(Box::new(move || {
                                    let _ = app_chime.emit(
                                        "discord-notify",
                                        serde_json::json!({ "play_chime": true }),
                                    );
                                })),
                            );
                        }
                    }
                    return false;
                }
                true
            })
            .on_permission_request(|_wv, kind| match kind {
                PermissionKind::Microphone
                | PermissionKind::Camera
                | PermissionKind::Notifications => PermissionResponse::Allow,
                _ => PermissionResponse::Default,
            })
            .on_new_window(|url, _features| {
                let host = url.host_str().unwrap_or("").to_lowercase();
                let is_discord_auth = host == "discord.com"
                    || host.ends_with(".discord.com")
                    || host == "discordapp.com"
                    || host.ends_with(".discordapp.com")
                    || host == "accounts.google.com"
                    || host.ends_with(".hcaptcha.com")
                    || host == "hcaptcha.com"
                    || host.ends_with(".cloudflare.com")
                    || host == "challenges.cloudflare.com";
                if is_discord_auth {
                    NewWindowResponse::Allow
                } else {
                    if url.scheme() == "http" || url.scheme() == "https" {
                        open_url_external(url.as_str());
                    }
                    NewWindowResponse::Deny
                }
            })
            .on_document_title_changed(|wv, title| {
                let (unread_count, has_unread) = parse_discord_unread(&title);
                let _ = wv.app_handle().emit(
                    "discord-status",
                    serde_json::json!({
                        "title": title,
                        "unread_count": unread_count,
                        "has_unread": has_unread
                    }),
                );
            });

        let child = win
            .add_child(
                builder,
                LogicalPosition::new(px, py),
                LogicalSize::new(pw, ph),
            )
            .map_err(|e| format!("No se pudo montar Discord WebView: {}", e))?;

        if visible {
            DISCORD_VISIBLE.store(true, Ordering::SeqCst);
            let _ = child.show();
            let _ = child.set_bounds(Rect {
                position: Position::Logical(LogicalPosition::new(px, py)),
                size: Size::Logical(LogicalSize::new(pw, ph)),
            });
            sync_zorder_for_app(&app_clone);
            sync_discord_unfocused_flag(&app_clone);
            sync_discord_allowlist_flag(&app_clone);
            crate::set_webview_memory_low(&child, false);
        } else {
            DISCORD_VISIBLE.store(false, Ordering::SeqCst);
            let _ = child.hide();
            sync_discord_unfocused_flag(&app_clone);
            sync_discord_allowlist_flag(&app_clone);
        }
        Ok(true)
    })
    .await
    .map_err(|e| format!("Error montando Discord WebView: {}", e))?
}

#[tauri::command]
pub fn discord_set_bounds(
    app: AppHandle,
    x: f64,
    y: f64,
    width: f64,
    height: f64,
    visible: bool,
) -> Result<bool, String> {
    if app.get_webview(DISCORD_LABEL).is_none() {
        return Ok(false);
    }
    let seq = DISCORD_APPLY_SEQ.fetch_add(1, Ordering::SeqCst) + 1;
    let rx = x.max(0.0);
    let ry = y.max(0.0);
    let rw = width.max(100.0);
    let rh = height.max(100.0);
    let app_mt = app.clone();
    let _ = app.run_on_main_thread(move || {
        if DISCORD_APPLY_SEQ.load(Ordering::SeqCst) != seq {
            return;
        }
        let Some(wv) = app_mt.get_webview(DISCORD_LABEL) else {
            return;
        };
        if visible && width > 40.0 && height > 40.0 {
            let was_visible = DISCORD_VISIBLE.swap(true, Ordering::SeqCst);
            let _ = wv.set_bounds(Rect {
                position: Position::Logical(LogicalPosition::new(rx, ry)),
                size: Size::Logical(LogicalSize::new(rw, rh)),
            });
            let _ = wv.show();
            #[cfg(target_os = "windows")]
            if let Some(win) = app_mt.get_window("main") {
                if let Ok(hwnd) = win.hwnd() {
                    ensure_child_zorder(hwnd.0 as isize);
                }
            }
            if !was_visible {
                sync_discord_unfocused_flag(&app_mt);
                crate::set_webview_memory_low(&wv, false);
            }
        } else {
            let _ = wv.hide();
            if DISCORD_VISIBLE.swap(false, Ordering::SeqCst) {
                focus_main_webview(&app_mt);
                sync_discord_unfocused_flag(&app_mt);
                crate::set_webview_memory_low(&wv, true);
                crate::sys_metrics::schedule_trim_memory_delayed(1500);
            }
        }
    });
    Ok(true)
}

#[tauri::command]
pub async fn discord_hibernate(app: AppHandle) -> Result<bool, String> {
    if let Some(wv) = app.get_webview(DISCORD_LABEL) {
        wv.close()
            .map_err(|e| format!("Error hibernando Discord: {}", e))?;
    }
    if DISCORD_VISIBLE.swap(false, Ordering::SeqCst) {
        focus_main_webview(&app);
    }
    Ok(true)
}

#[tauri::command]
pub async fn discord_reload(app: AppHandle) -> Result<bool, String> {
    if let Some(wv) = app.get_webview(DISCORD_LABEL) {
        wv.eval("window.location.reload()")
            .map_err(|e| format!("Error recargando Discord: {}", e))?;
        return Ok(true);
    }
    Ok(false)
}

#[tauri::command]
pub fn discord_is_mounted(app: AppHandle) -> bool {
    app.get_webview(DISCORD_LABEL).is_some()
}

#[tauri::command]
pub fn dc_js_log(msg: String) {
    let trimmed: String = msg.chars().take(400).collect();
    crate::append_discord_log(&format!("[UI] {trimmed}"));
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_parse_discord_unread() {
        assert_eq!(parse_discord_unread("(3) Discord | #general"), (3, true));
        assert_eq!(parse_discord_unread("• Discord | Mensajes directos"), (0, true));
        assert_eq!(parse_discord_unread("Discord | Amigos"), (0, false));
    }

    #[test]
    fn test_discord_notify_filter() {
        set_discord_notify_config("all".to_string(), vec![]);
        assert!(should_allow_discord_notify("dm", "Benja", "@Benja", false));
        assert!(!should_allow_discord_notify("dm", "Benja", "@Benja", true));
        assert!(should_allow_discord_notify("channel", "Juan (#general)", "Servidor 1", false));

        set_discord_notify_config("dms".to_string(), vec!["general".to_string()]);
        assert!(should_allow_discord_notify("dm", "Benja", "@Benja", false));
        assert!(!should_allow_discord_notify("dm", "Benja", "@Benja", true));
        assert!(!should_allow_discord_notify("channel", "Juan (#general)", "#general | Servidor 1", false));

        set_discord_notify_config(
            "dms_and_channels".to_string(),
            vec!["#general".to_string(), "Servidor 1".to_string()],
        );
        assert!(should_allow_discord_notify("dm", "Benja", "@Benja", false));
        assert!(should_allow_discord_notify("channel", "Juan", "#general | Mi Server", true));
        assert!(should_allow_discord_notify("channel", "Juan", "#clips | Servidor 1", false));
        assert!(!should_allow_discord_notify("channel", "Pedro", "#offtopic | Otro Server", false));

        set_discord_notify_config("off".to_string(), vec!["general".to_string()]);
        assert!(!should_allow_discord_notify("dm", "Benja", "@Benja", false));
        set_discord_notify_config("all".to_string(), vec![]);
    }
}
