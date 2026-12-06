(function () {
  const SP = window.SP;
  const sysLightMql = window.matchMedia ? window.matchMedia("(prefers-color-scheme: light)") : null;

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
    playingVideo: SP.VIDEO_PAGES_24[0][0],
    playingVideoPlatform: "youtube",
    playingMusic: SP.MUSIC_SHELVES_16[0].items[0],
    activeDeck: "video",
    playerOpen: false,
    playerKind: "video",
    playerLoading: false,
    discordTheater: false,
    paused: false,
    volume: 75,
    muted: false,
    videoProgress: 24,
    musicProgress: 38,
    historyVideos: SP.VIDEO_PAGES_24[0].slice(0, 4),
    myMusic: new Set(["m1", "m3", "m5"]),
    historyMusic: SP.MUSIC_SHELVES_16[0].items.slice(0, 5),
    musicQueue: SP.MUSIC_SHELVES_16.flatMap((s) => s.items).slice(0, 16),
    alerts: new Set(),
    favorites: { twitch: new Set(["tw1", "tw2"]), kick: new Set(["kk2", "kk5"]) },
    channelView: null,
    watchparty: {
      connected: true,
      myCode: "FINZ-4A9K",
      copied: false,
      shareActivity: true,
      guestControl: true,
      overlayMode: "status",
      overlayOpacity: 85,
      joinedKey: "",
      friends: [
        {
          code: "SEBA-8K1M",
          name: "Seba",
          status: "active",
          summary: "YouTube: Cómo optimizar tu PC · Twitch: Mixwell",
          youtube: { title: "Cómo optimizar tu PC sin perder calidad", sub: "TechLatino · 14:22", bg: "#1E293B" },
          twitch: { title: "RANKEDS HASTA RADIANTE · !sorteo", sub: "Mixwell · EN VIVO", bg: "#311B4D" },
          kick: null,
          ytmusic: { title: "Alone (slowed and reverb)", sub: "Alan Walker · 2:58", bg: "#312E81" },
        },
        {
          code: "MATI-3R9Q",
          name: "Mati",
          status: "active",
          summary: "Kick: WestCOL · YT Music: Digital Love",
          youtube: { title: "Top 10 juegos indie que sorprendieron", sub: "PixelReview · 16:15", bg: "#3B0764" },
          twitch: { title: "CHARLANDO CON EL CHAT + REACCIONES", sub: "IlloJuan · EN VIVO", bg: "#3B1D5E" },
          kick: { title: "TORNEO MILLONARIO · FINAL EN VIVO", sub: "WestCOL · EN VIVO", bg: "#0F291E" },
          ytmusic: { title: "Digital Love", sub: "Daft Punk · 4:58", bg: "#0F766E" },
        },
      ],
    },
    wpExpanded: new Set(["SEBA-8K1M", "MATI-3R9Q"]),
    chatPeer: "Seba",
    chats: {
      Seba: [
        { author: "Seba", time: "17:50", text: "Oye qué limpio quedó SwiftPlay v2 con todos los mensajes ordenados a la izquierda." },
        { author: "Benjamín", time: "17:52", text: "Sí, y a la derecha puedes ver al tiro qué video estoy viendo para unirte." },
      ],
      Mati: [
        { author: "Mati", time: "16:20", text: "¿Probamos WatchParty con YouTube y música al mismo tiempo?" },
      ],
      Nico: [
        { author: "Nico", time: "14:05", text: "Avísame cuando empiece el directo en Twitch." },
      ],
    },
    modal: null,
  };

  let loadTimer = null;
  let lastSyncedSig = "";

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
    if (p === "youtube") return ["Inicio", "Historial"];
    if (p === "ytmusic") return ["Inicio", "Mi música", "Historial"];
    if (p === "twitch" || p === "kick") return ["Español", "Global", "Favoritos"];
    return [];
  }

  function switchPlatform(p, animate = true) {
    state.platform = p;
    state.alerts.delete(p);
    state.playerOpen = false;
    state.theater = false;
    state.discordTheater = false;
    document.body.classList.remove("theater", "dc-theater");
    if (state.fullscreen) setFullscreen(false);
    state.channelView = null;
    state.searchQuery = "";
    state.subtab = defaultSubtabFor(p);
    renderAll(animate);
  }

  function openMedia(id, kind) {
    if (kind === "music") {
      const found = SP.MUSIC_SHELVES_16.flatMap((s) => s.items).find((x) => x.id === id);
      if (!found) return;
      const enteringPlayer = !state.playerOpen || state.playerKind !== "music";
      state.playingMusic = found;
      state.activeDeck = "music";
      state.playerKind = "music";
      state.playerOpen = true;
      state.paused = false;
      state.historyMusic = [found, ...state.historyMusic.filter((x) => x.id !== found.id)].slice(0, 12);
      renderAll(enteringPlayer);
      return;
    }

    const pool = kind === "video" ? SP.VIDEO_PAGES_24.flat() : kind === "twitch" ? SP.TWITCH_PAGES_24.flat() : SP.KICK_PAGES_24.flat();
    const found = pool.find((x) => x.id === id);
    if (!found) return;
    state.playingVideo = found;
    state.playingVideoPlatform = kind === "video" ? "youtube" : kind;
    state.activeDeck = "video";
    state.playerKind = kind;
    state.playerOpen = true;
    state.paused = false;
    state.playerLoading = true;
    if (kind === "video") {
      state.historyVideos = [found, ...state.historyVideos.filter((x) => x.id !== found.id)].slice(0, 12);
    }
    renderAll(false);
    clearTimeout(loadTimer);
    loadTimer = setTimeout(() => {
      state.playerLoading = false;
      renderContent(false);
    }, 650);
  }

  function toggleTheater() {
    if (state.platform === "discord") {
      if (state.fullscreen) setFullscreen(false);
      state.discordTheater = !state.discordTheater;
      document.body.classList.toggle("dc-theater", state.discordTheater);
      return;
    }
    if (state.platform === "ytmusic") {
      if (!state.playingMusic) return;
      if (state.playerOpen && state.fullscreen) setFullscreen(false);
      state.playerKind = "music";
      state.playerOpen = !state.playerOpen;
      return renderAll(state.playerOpen);
    }
    if (state.platform === "youtube" || state.platform === "twitch" || state.platform === "kick") {
      if (!state.playingVideo || state.playingVideoPlatform !== state.platform) return;
      if (state.playerOpen && state.fullscreen) {
        setFullscreen(false);
      }
      state.playerKind = state.playingVideo.kind;
      state.playerOpen = !state.playerOpen;
      state.theater = false;
      document.body.classList.remove("theater");
      return renderAll(false);
    }
  }

  let fsHideTimer = null;

  function pingFullscreenControls() {
    document.body.classList.remove("fs-controls-hidden");
    clearTimeout(fsHideTimer);
    if (!state.fullscreen) return;
    fsHideTimer = setTimeout(() => {
      if (state.fullscreen && !document.querySelector(".video-controls-bar:hover")) {
        document.body.classList.add("fs-controls-hidden");
      }
    }, 500);
  }

  async function setFullscreen(want) {
    state.fullscreen = Boolean(want);
    document.body.classList.toggle("fullscreen", state.fullscreen);
    clearTimeout(fsHideTimer);
    if (state.fullscreen) {
      pingFullscreenControls();
    } else {
      document.body.classList.remove("fs-controls-hidden");
    }
    try {
      const api = window.__TAURI__ && window.__TAURI__.window;
      if (api && api.getCurrentWindow) {
        await api.getCurrentWindow().setFullscreen(state.fullscreen);
      }
    } catch (_) {}
    renderContent(false);
    renderBottomBar();
  }

  function renderRail() {
    const rail = document.getElementById("rail");
    const c = activeThemeColors();
    const primary = SP.PLATFORMS.filter((p) => p.inRotation);
    const social = SP.PLATFORMS.filter((p) => !p.inRotation);

    const btnHtml = (p) => {
      const active = state.platform === p.id;
      const iconColor = p.color || "var(--muted)";
      const platCss = p.id === "ytmusic" ? "#FF2E54" : p.color || "var(--accent)";
      const alertCss = p.id === "chats" ? "var(--accent)" : platCss;
      const hasAlert = state.alerts.has(p.id);
      return `<button class="rail-btn ${active ? "active" : ""} ${hasAlert ? "has-alert" : ""}" style="--plat-color:${platCss};--alert-color:${alertCss}" data-rail="${p.id}" aria-label="${p.label}">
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
      <div class="rail-spacer" data-tauri-drag-region></div>
      <div class="rail-metrics" id="rail-metrics" title="Cargando consumo de SwiftPlay v2...">
        <div class="rail-m-row"><span>CPU</span><span class="rail-m-val" id="rm-cpu">--%</span></div>
        <div class="rail-m-row"><span>GPU</span><span class="rail-m-val" id="rm-gpu">--%</span></div>
        <div class="rail-m-row"><span>RAM</span><span class="rail-m-val" id="rm-ws">--</span></div>
        <div class="rail-m-row"><span>ASG</span><span class="rail-m-val" id="rm-priv">--</span></div>
      </div>
      <button class="rail-btn" data-open-modal="shortcuts" aria-label="Atajos">
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="9"/><path d="M9.5 9a2.5 2.5 0 0 1 5 .5c0 1.5-2.5 2-2.5 3.5"/><circle cx="12" cy="17" r=".8" fill="currentColor"/></svg>
      </button>
      <button class="rail-btn" data-open-modal="settings" aria-label="Ajustes">
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 0 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06A1.65 1.65 0 0 0 9 4.6a1.65 1.65 0 0 0 1-1.51V3a2 2 0 0 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9c.26.6.78 1 1.51 1H21a2 2 0 0 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z"/></svg>
      </button>
      <button class="rail-btn" data-action="update-restart" aria-label="Actualizar y reiniciar">
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="23 4 23 10 17 10"/><path d="M20.49 15a9 9 0 1 1-2.12-9.36L23 10"/></svg>
      </button>
    `;
  }

  function renderTopBar() {
    const bar = document.getElementById("top-bar");
    const hideTop = (state.playerOpen && state.playerKind !== "music") || state.fullscreen;
    bar.classList.toggle("hidden", hideTop);
    if (hideTop) return;

    const pObj = SP.PLATFORMS.find((x) => x.id === state.platform) || SP.PLATFORMS[0];
    const tabs = subtabsFor(state.platform);
    const showSearch = state.platform !== "watchparty";
    const isDiscord = state.platform === "discord";

    let leftControls = "";
    if (tabs.length) {
      leftControls = `<div class="tab-group">${tabs.map((t) => `<button class="subtab-pill ${state.subtab === t ? "active" : ""}" data-subtab="${t}">${t}</button>`).join("")}</div>`;
    } else if (isDiscord) {
      leftControls = `<span class="dc-status-pill">En construcción · 0 MB</span>`;
    } else if (state.platform === "watchparty") {
      leftControls = `<span class="dc-status-pill">${state.watchparty.connected ? "Conectado" : "Desconectado"}</span>`;
    } else if (state.platform === "chats") {
      leftControls = `<span class="dc-status-pill">SwiftPlay Directo</span>`;
    }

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
               <input id="top-search-input" placeholder="Buscar en ${pObj.label}... [Ctrl+L]" value="${state.searchQuery.replace(/"/g, "&quot;")}" />
             </div>
             <div class="drag-spacer" data-tauri-drag-region></div>`
          : `<div class="drag-spacer" data-tauri-drag-region></div>`
      }
      <div class="top-tools" data-tauri-drag-region>
        ${
          tabs.length
            ? `<button class="tool-btn" data-action="replay-cascade" title="Repetir animación">↻</button>`
            : ""
        }
        <div class="user-chip">
          <div class="user-avatar">B</div>
          <span>Benjamín</span>
        </div>
        ${SP.views.winControlsHtml()}
      </div>
    `;

    const input = document.getElementById("top-search-input");
    if (input) {
      input.addEventListener("input", (e) => {
        state.searchQuery = e.target.value;
        renderContent(true);
      });
    }
  }

  function renderContent(animate) {
    const area = document.getElementById("content-area");
    const fullBleed = state.playerOpen || state.platform === "discord" || state.platform === "chats";
    const isYtm = state.playerOpen ? state.playerKind === "music" : state.platform === "ytmusic";
    area.classList.toggle("no-pad", fullBleed);
    area.classList.toggle("is-ytmusic", isYtm);

    if (state.playerOpen) {
      area.innerHTML = SP.views.renderPlayerView(state, animate);
      return;
    }

    if (state.platform === "ytmusic") {
      area.innerHTML = SP.views.renderMusic(state, animate);
    } else if (state.platform === "discord") {
      area.innerHTML = SP.views.renderDiscord(state);
    } else if (state.platform === "watchparty") {
      area.innerHTML = SP.views.renderWatchParty(state);
    } else if (state.platform === "chats") {
      area.innerHTML = SP.views.renderChats(state);
    } else {
      area.innerHTML = SP.views.renderVideoOrLive(state, animate);
    }
  }

  function renderBottomBar() {
    const bar = document.getElementById("bar-slim");
    const show = (!state.playerOpen || state.playerKind === "music") && !state.fullscreen && (state.playingVideo || state.playingMusic);
    bar.classList.toggle("hidden", !show);
    if (!show) return;

    const isMusic = state.activeDeck === "music" && state.playingMusic;
    const item = isMusic ? state.playingMusic : state.playingVideo;
    const isLive = !isMusic && Boolean(item.live || item.kind === "twitch" || item.kind === "kick");
    const canSwitch = Boolean(state.playingVideo && state.playingMusic);
    const kindIcon = isMusic ? "ytmusic" : item.kind === "video" ? "youtube" : item.kind;
    const platLabel = isMusic ? "YT Music" : item.kind === "twitch" ? "Twitch" : item.kind === "kick" ? "Kick" : "YouTube";
    const shownVol = state.muted ? 0 : state.volume;

    bar.innerHTML = `
      <div class="bar-deck" data-action="reopen-deck">
        <div class="bar-art" style="background:${item.bg || "var(--surface2)"}">${SP.platformIconSvg(kindIcon, "#FFFFFF", 18)}</div>
        <div class="bar-meta">
          <div class="bar-title">${item.title}</div>
          <div class="bar-sub">${platLabel} · ${item.author}</div>
        </div>
      </div>
      <div class="bar-controls">
        ${isMusic ? `<button class="subtab-pill" data-action="prev-music">⏮</button>` : ""}
        <button class="bar-play-btn" data-action="toggle-play">${state.paused ? "▶" : "⏸"}</button>
        ${isMusic ? `<button class="subtab-pill" data-action="next-music">⏭</button>` : ""}
        ${
          isLive
            ? `<span style="font-size:11.5px;font-weight:700;color:var(--live);display:flex;align-items:center;gap:5px;margin-left:4px">● EN VIVO</span>`
            : `<span style="font-size:11px;color:var(--muted);min-width:34px">02:14</span>
               <input class="seek-slider" type="range" min="0" max="100" value="${isMusic ? state.musicProgress : state.videoProgress}" data-seek="${isMusic ? "music" : "video"}" />
               <span style="font-size:11px;color:var(--muted)">${item.dur || "3:20"}</span>`
        }
      </div>
      <div class="bar-right">
        <div class="vol-wrap" title="Rueda del ratón: 1% → 3% → 5% dinámico">
          <button class="dc-icon-btn" data-action="toggle-mute">${shownVol === 0 ? "🔇" : "🔊"}</button>
          <input class="vol-slider" type="range" min="0" max="100" value="${shownVol}" data-vol="master" />
          <span class="vol-pct" id="bar-vol-pct">${shownVol}%</span>
        </div>
        ${canSwitch ? `<button class="deck-switch-btn" data-action="switch-deck">${isMusic ? "Cambiar a Video" : "Cambiar a Música"}</button>` : ""}
      </div>
    `;
  }

  function renderModal() {
    const backdrop = document.getElementById("modal-backdrop");
    const box = document.getElementById("modal-box");
    backdrop.classList.toggle("open", Boolean(state.modal));
    if (!state.modal) return;

    if (state.modal === "shortcuts") {
      const keys = [
        ["Cambiar plataforma en rotación", "Tab / Shift + Tab"],
        ["Enfocar buscador superior", "Ctrl + L"],
        ["Modo teatro (en reproductor)", "T"],
        ["Pantalla completa (en reproductor)", "F / Esc"],
        ["Pausar o reanudar", "Espacio"],
        ["Abrir esta ayuda", "?"],
      ];
      box.innerHTML = `
        <div class="modal-head"><span>Atajos de teclado</span><button class="subtab-pill" data-close-modal="1">Cerrar</button></div>
        <div>${keys.map(([k, v]) => `<div class="shortcut-row"><span>${k}</span><span class="kbd">${v}</span></div>`).join("")}</div>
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
      <div style="font-size:12px;color:var(--muted);font-weight:700;margin-top:4px">WATCHPARTY Y OVERLAY FLOTANTE</div>
      <label class="color-pick-row" style="cursor:pointer">
        <span style="font-size:13px">Compartir qué estoy viendo o escuchando</span>
        <input type="checkbox" ${wp.shareActivity ? "checked" : ""} data-wp-chk="share" style="accent-color:var(--accent);width:17px;height:17px" />
      </label>
      <label class="color-pick-row" style="cursor:pointer">
        <span style="font-size:13px">Permitir control cruzado en mi sala</span>
        <input type="checkbox" ${wp.guestControl ? "checked" : ""} data-wp-chk="ctrl" style="accent-color:var(--accent);width:17px;height:17px" />
      </label>
      <div class="color-pick-row">
        <span style="font-size:13px">Modo del overlay flotante</span>
        <select class="wp-select" data-wp-overlay="mode">
          <option value="off" ${wp.overlayMode === "off" ? "selected" : ""}>Sin overlay</option>
          <option value="status" ${wp.overlayMode === "status" ? "selected" : ""}>Simple (ojito / estado)</option>
          <option value="full" ${wp.overlayMode === "full" ? "selected" : ""}>Extendido (personas + íconos)</option>
        </select>
      </div>
      <div class="color-pick-row">
        <span style="font-size:13px">Opacidad del overlay (${wp.overlayOpacity}%)</span>
        <input type="range" min="10" max="100" value="${wp.overlayOpacity}" style="width:140px;accent-color:var(--accent)" data-wp-overlay="opacity" />
      </div>
      <div class="color-pick-row">
        <span style="font-size:13px">Conexión WatchParty</span>
        <button class="subtab-pill" data-wp-act="toggle-power">${wp.connected ? "Desconectar" : "Conectar"}</button>
      </div>
    `;

    document.getElementById("chk-follow-sys").addEventListener("change", (e) => {
      state.followSystemTheme = e.target.checked;
      renderAll(false);
    });
    document.getElementById("pick-custom-base").addEventListener("input", (e) => {
      state.followSystemTheme = false;
      state.useCustomTheme = true;
      state.customBase = e.target.value;
      applyTheme();
      renderRail();
      renderModal();
    });
    document.getElementById("pick-custom-accent").addEventListener("input", (e) => {
      state.followSystemTheme = false;
      state.useCustomTheme = true;
      state.customAccent = e.target.value;
      applyTheme();
      renderRail();
      renderModal();
    });
  }

  function renderAll(animate = false) {
    applyTheme();
    renderRail();
    renderTopBar();
    renderContent(animate);
    renderBottomBar();
    renderModal();
  }

  function stepMusic(dir) {
    const all = SP.MUSIC_SHELVES_16.flatMap((s) => s.items);
    const idx = all.findIndex((x) => state.playingMusic && x.id === state.playingMusic.id);
    const nextIdx = (idx + dir + all.length) % all.length;
    openMedia(all[nextIdx].id, "music");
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

    const rail = e.target.closest("[data-rail]");
    if (rail) return switchPlatform(rail.dataset.rail, true);

    const sub = e.target.closest("[data-subtab]");
    if (sub) {
      state.subtab = sub.dataset.subtab;
      state.channelView = null;
      return renderAll(true);
    }

    const pageBtn = e.target.closest("[data-set-page]");
    if (pageBtn) {
      state.pages[state.platform] = Number(pageBtn.dataset.setPage);
      document.getElementById("content-area").scrollTop = 0;
      return renderContent(true);
    }

    const favBtn = e.target.closest("[data-fav-id]");
    if (favBtn) {
      e.stopPropagation();
      const k = favBtn.dataset.favKind;
      const id = favBtn.dataset.favId;
      if (state.favorites[k].has(id)) state.favorites[k].delete(id);
      else state.favorites[k].add(id);
      return renderContent(false);
    }

    const saveMusicBtn = e.target.closest("[data-save-music]");
    if (saveMusicBtn) {
      e.stopPropagation();
      const id = saveMusicBtn.dataset.saveMusic;
      if (state.myMusic.has(id)) state.myMusic.delete(id);
      else state.myMusic.add(id);
      return renderContent(false);
    }

    const remQueueBtn = e.target.closest("[data-remove-queue]");
    if (remQueueBtn) {
      e.stopPropagation();
      const qid = remQueueBtn.dataset.removeQueue;
      state.musicQueue = state.musicQueue.filter((x) => x.id !== qid);
      return renderContent(false);
    }

    const chTarget = e.target.closest("[data-channel]");
    if (chTarget) {
      e.stopPropagation();
      state.channelView = chTarget.dataset.channel;
      return renderContent(true);
    }

    const openTarget = e.target.closest("[data-open-id]");
    if (openTarget) return openMedia(openTarget.dataset.openId, openTarget.dataset.openKind);

    const shelfBtn = e.target.closest("[data-shelf-scroll]");
    if (shelfBtn) {
      const row = document.getElementById(`shelf-row-${shelfBtn.dataset.shelfScroll}`);
      if (row) row.scrollBy({ left: Number(shelfBtn.dataset.dir) * 520, behavior: "smooth" });
      return;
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
      return renderAll(false);
    }

    const wpRem = e.target.closest("[data-wp-remove]");
    if (wpRem) {
      e.stopPropagation();
      const code = wpRem.dataset.wpRemove;
      state.watchparty.friends = state.watchparty.friends.filter((f) => f.code !== code);
      return renderContent(false);
    }
    const wpJoin = e.target.closest("[data-wp-join]");
    if (wpJoin) {
      const val = wpJoin.dataset.wpJoin;
      state.watchparty.joinedKey = state.watchparty.joinedKey === val ? "" : val;
      return renderContent(false);
    }
    const wpAct = e.target.closest("[data-wp-act]");
    if (wpAct) {
      const a = wpAct.dataset.wpAct;
      if (a === "toggle-power") {
        state.watchparty.connected = !state.watchparty.connected;
        renderTopBar();
        return renderModal();
      }
      if (a === "copy-code") {
        if (navigator.clipboard) navigator.clipboard.writeText(state.watchparty.myCode).catch(() => {});
        state.watchparty.copied = true;
        setTimeout(() => {
          state.watchparty.copied = false;
          if (state.platform === "watchparty") renderContent(false);
        }, 1200);
      }
      return renderContent(false);
    }
    const wpBtn = e.target.closest("[data-wp-toggle]");
    if (wpBtn) {
      const code = wpBtn.dataset.wpToggle;
      if (state.wpExpanded.has(code)) state.wpExpanded.delete(code);
      else state.wpExpanded.add(code);
      return renderContent(false);
    }

    const peerBtn = e.target.closest("[data-chat-peer]");
    if (peerBtn) {
      state.chatPeer = peerBtn.dataset.chatPeer;
      return renderContent(false);
    }

    const actionEl = e.target.closest("[data-action]");
    if (actionEl) {
      const act = actionEl.dataset.action;
      if (act === "share-now-playing") {
        const cur = state.activeDeck === "music" ? state.playingMusic : state.playingVideo;
        if (cur) {
          state.chats[state.chatPeer].push({ author: "Benjamín", time: "Ahora", text: `Te comparto lo que estoy viendo: ${cur.title} (${cur.author})` });
          return renderContent(false);
        }
      }
      if (act === "join-chat-peer-live") {
        const f = state.watchparty.friends.find((x) => x.name === state.chatPeer);
        if (f && f.youtube) return openMedia("yt1", "video");
        return openMedia("m5", "music");
      }
      if (act === "close-channel") {
        state.channelView = null;
        return renderContent(true);
      }
      if (act === "close-player") {
        state.playerOpen = false;
        state.theater = false;
        document.body.classList.remove("theater");
        if (state.fullscreen) return setFullscreen(false);
        return renderAll(true);
      }
      if (act === "reopen-deck") {
        state.playerKind = state.activeDeck === "music" ? "music" : state.playingVideo.kind;
        state.playerOpen = true;
        return renderAll(state.playerKind === "music");
      }
      if (act === "switch-deck") {
        state.activeDeck = state.activeDeck === "music" ? "video" : "music";
        return renderBottomBar();
      }
      if (act === "toggle-play") {
        state.paused = !state.paused;
        renderContent(false);
        return renderBottomBar();
      }
      if (act === "toggle-mute") {
        state.muted = !state.muted;
        renderContent(false);
        return renderBottomBar();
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
        const api = window.__TAURI__ && window.__TAURI__.core;
        if (api && api.invoke) {
          api.invoke("trigger_update_restart").catch(() => {});
        }
        return;
      }
    }

    const barSlim = e.target.closest("#bar-slim");
    if (barSlim && !e.target.closest("button, input")) {
      state.playerKind = state.activeDeck === "music" ? "music" : state.playingVideo.kind;
      state.playerOpen = true;
      return renderAll(state.playerKind === "music");
    }
  });

  let volWheelStartTs = 0;
  let volWheelLastTs = 0;
  let volHudTimer = null;

  function applyAdaptiveVolumeWheel(deltaY) {
    if (!deltaY) return;
    const now = performance.now();
    if (now - volWheelLastTs > 550) {
      volWheelStartTs = now;
    }
    volWheelLastTs = now;
    const elapsed = now - volWheelStartTs;
    const step = elapsed < 700 ? 1 : elapsed < 1500 ? 3 : 5;
    const dir = deltaY < 0 ? 1 : -1;
    state.muted = false;
    state.volume = Math.max(0, Math.min(100, state.volume + dir * step));
    document.querySelectorAll('[data-vol="master"]').forEach((el) => {
      el.value = state.volume;
    });
    const bPct = document.getElementById("bar-vol-pct");
    if (bPct) bPct.textContent = `${state.volume}%`;
    const vPct = document.getElementById("video-vol-pct");
    if (vPct) vPct.textContent = `${state.volume}%`;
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
      if (e.target.closest("#bar-slim") || e.target.closest(".video-stage") || e.target.closest(".video-controls-bar")) {
        e.preventDefault();
        return applyAdaptiveVolumeWheel(e.deltaY);
      }
      const row = e.target.closest(".shelf-row");
      if (!row) return;
      if (Math.abs(e.deltaY) >= Math.abs(e.deltaX) && e.deltaY !== 0) {
        e.preventDefault();
        row.scrollLeft += e.deltaY * 1.35;
      }
    },
    { passive: false }
  );

  document.addEventListener("change", (e) => {
    if (e.target.dataset.wpChk === "share") state.watchparty.shareActivity = e.target.checked;
    if (e.target.dataset.wpChk === "ctrl") state.watchparty.guestControl = e.target.checked;
    if (e.target.dataset.wpOverlay === "mode") state.watchparty.overlayMode = e.target.value;
  });

  document.addEventListener("input", (e) => {
    if (e.target.dataset.vol === "master") {
      state.muted = false;
      state.volume = Number(e.target.value);
      const bPct = document.getElementById("bar-vol-pct");
      if (bPct) bPct.textContent = `${state.volume}%`;
      const vPct = document.getElementById("video-vol-pct");
      if (vPct) vPct.textContent = `${state.volume}%`;
      document.querySelectorAll('[data-vol="master"]').forEach((el) => {
        if (el !== e.target) el.value = state.volume;
      });
    }
    if (e.target.dataset.wpOverlay === "opacity") {
      state.watchparty.overlayOpacity = Number(e.target.value);
      renderModal();
    }
    if (e.target.dataset.seek === "video") state.videoProgress = Number(e.target.value);
    if (e.target.dataset.seek === "music") state.musicProgress = Number(e.target.value);
  });

  document.addEventListener("submit", (e) => {
    if (e.target.dataset.wpAddForm) {
      e.preventDefault();
      const inp = document.getElementById("wp-add-code");
      const code = ((inp && inp.value) || "").trim().toUpperCase();
      if (!code) return;
      if (!state.watchparty.friends.some((f) => f.code === code)) {
        state.watchparty.friends.push({
          code,
          name: `Amigo ${code.slice(0, 4)}`,
          status: "active",
          summary: "YouTube: Guía de rendimiento · YT Music: Nightcall",
          youtube: { title: "Análisis de rendimiento nativo en Windows", sub: "CoreBench · 15:30", bg: "#0F172A" },
          twitch: null,
          kick: null,
          ytmusic: { title: "Nightcall", sub: "Kavinsky · 4:18", bg: "#7F1D1D" },
        });
        state.wpExpanded.add(code);
      }
      return renderContent(false);
    }
    if (e.target.dataset.dmForm) {
      e.preventDefault();
      const inp = document.getElementById("dm-msg-input");
      const val = (inp && inp.value || "").trim();
      if (!val) return;
      state.chats[state.chatPeer].push({ author: "Benjamín", time: "Ahora", text: val });
      renderContent(false);
      const box = document.getElementById("dm-chat-list");
      if (box) box.scrollTop = box.scrollHeight;
    }
  });

  document.addEventListener("keydown", (e) => {
    const typing = e.target.tagName === "INPUT" || e.target.tagName === "TEXTAREA";

    if (e.ctrlKey && e.key.toLowerCase() === "l") {
      e.preventDefault();
      const s = document.getElementById("top-search-input");
      if (s) s.focus();
      return;
    }

    if (e.key === "Escape") {
      if (state.modal) { state.modal = null; return renderModal(); }
      if (state.fullscreen) return setFullscreen(false);
      if (state.discordTheater) {
        state.discordTheater = false;
        document.body.classList.remove("dc-theater");
        return;
      }
      if (state.theater) return toggleTheater();
      if (state.playerOpen) {
        state.playerOpen = false;
        return renderAll(true);
      }
      return;
    }

    if (typing) return;

    if (e.key === "Tab") {
      e.preventDefault();
      const rot = SP.PLATFORMS.filter((p) => p.inRotation).map((p) => p.id);
      const idx = Math.max(0, rot.indexOf(state.platform));
      const next = rot[(idx + (e.shiftKey ? -1 : 1) + rot.length) % rot.length];
      return switchPlatform(next, true);
    }

    if (e.key === "?") {
      state.modal = state.modal === "shortcuts" ? null : "shortcuts";
      return renderModal();
    }

    if (e.key.toLowerCase() === "t") return toggleTheater();
    if (e.key.toLowerCase() === "f") {
      if (state.playerOpen || state.platform === "discord") {
        return setFullscreen(!state.fullscreen);
      }
    }
    if (e.key === " ") {
      e.preventDefault();
      state.paused = !state.paused;
      renderContent(false);
      renderBottomBar();
    }
  });

  function tauriInvoke(cmd, args = {}) {
    const api = window.__TAURI__ && window.__TAURI__.core;
    if (!api || !api.invoke) return Promise.reject("Tauri API no disponible");
    return api.invoke(cmd, args);
  }

  function pollAppMetrics() {
    tauriInvoke("get_app_metrics")
      .then((m) => {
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
      })
      .catch(() => {});
  }

  renderAll(true);
  pollAppMetrics();
  setInterval(pollAppMetrics, 2000);
})();
