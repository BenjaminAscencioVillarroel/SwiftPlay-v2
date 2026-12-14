import { tauriInvoke } from "../../core/tauri.js";
import { esc } from "../../core/view_helpers.js";
import { logError } from "../../core/logger.js";

export function buildModifierPrefix(e) {
  const parts = [];
  if (e.ctrlKey) parts.push("Ctrl");
  if (e.altKey) parts.push("Alt");
  if (e.shiftKey) parts.push("Shift");
  if (e.metaKey) parts.push("Win");
  return parts;
}

export function formatCapturedKey(e) {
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

export function formatCapturedMouse(e) {
  const btnMap = { 1: "Mouse3", 3: "Mouse4", 4: "Mouse5" };
  const mb = btnMap[e.button];
  if (!mb) return "";
  return [...buildModifierPrefix(e), mb].join("+");
}

export function formatCapturedWheel(e) {
  const parts = buildModifierPrefix(e);
  if (!parts.length || !e.deltaY) return "";
  return [...parts, e.deltaY < 0 ? "WheelUp" : "WheelDown"].join("+");
}

export function createSettingsController({
  state,
  overlayManager,
  DEFAULT_GLOBAL_HOTKEYS,
  HOTKEY_SLOTS,
  getWpLocalDisplayName,
  isServiceEnabled,
  applyTheme,
  renderRail,
  renderAll,
  scheduleSaveState,
  autoConnectDiscordBackground,
}) {
  function applyGlobalHotkeysToBackend() {
    tauriInvoke("update_global_hotkeys", { cfg: state.globalHotkeys }).catch((err) => {
      logError("SETTINGS", `hotkeys_err err=${String(err || "")}`);
    });
  }

  function syncDiscordNotifyCfgToBackend() {
    tauriInvoke("update_discord_notify_config", {
      mode: state.discordNotifyMode || "all",
      allowedChannels: Array.isArray(state.discordAllowedChannels) ? state.discordAllowedChannels : [],
    }).catch((err) => {
      logError("SETTINGS", `discord_notify_cfg_err err=${String(err || "")}`);
    });
  }

  function renderModal() {
    const SP = window.SP;
    const backdrop = document.getElementById("modal-backdrop");
    const box = document.getElementById("modal-box");
    backdrop.classList.toggle("open", Boolean(state.modal));
    overlayManager.syncAll(false);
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

    const SETTINGS_TABS = [
      ["appearance", "Apariencia"],
      ["services", "Servicios"],
      ["playback", "Reproducción"],
      ["social", "Discord y WP"],
      ["hotkeys", "Atajos"],
    ];
    const validTabs = SETTINGS_TABS.map(([id]) => id);
    const activeTab = validTabs.includes(state.settingsTab) ? state.settingsTab : "appearance";
    state.settingsTab = activeTab;

    const animScaleVal = Number.isFinite(Number(state.animScale))
      ? Math.max(0, Math.min(3.0, Number(state.animScale)))
      : 1.33;
    const animScaleMusicVal = Number.isFinite(Number(state.animScaleMusic))
      ? Math.max(0, Math.min(3.0, Number(state.animScaleMusic)))
      : 0.80;
    const formatAnimLabel = (val, normalTarget = 1.33) => {
      if (val <= 0.01) return "Sin animaciones (0x)";
      if (val < normalTarget - 0.18) return `Rápido (${val.toFixed(2)}x)`;
      if (val <= normalTarget + 0.22) return `Normal (${val.toFixed(2)}x)`;
      if (val <= normalTarget + 0.90) return `Suave / Lento (${val.toFixed(2)}x)`;
      return `Muy lento (${val.toFixed(2)}x)`;
    };
    const ANIM_PRESETS = [
      ["0", "Sin anim."],
      ["0.8", "Rápido"],
      ["1.33", "Normal"],
      ["2", "Suave"],
      ["2.8", "Muy lento"],
    ];
    const ANIM_MUSIC_PRESETS = [
      ["0", "Sin anim."],
      ["0.55", "Rápido"],
      ["0.8", "Normal"],
      ["1.4", "Suave"],
      ["2.2", "Muy lento"],
    ];

    const wp = state.watchparty;
    let tabPanelHtml = "";

    if (activeTab === "appearance") {
      tabPanelHtml = `
        <label class="color-pick-row" style="cursor:pointer">
          <span style="font-size:13px;font-weight:600">Seguir tema claro/oscuro de Windows automáticamente</span>
          <input type="checkbox" id="chk-follow-sys" ${state.followSystemTheme ? "checked" : ""} style="accent-color:var(--accent);width:17px;height:17px" />
        </label>
        <div style="font-size:12px;color:var(--muted);font-weight:700">VELOCIDAD DE ANIMACIONES</div>
        <div class="anim-speed-card">
          <div class="anim-speed-head">
            <span style="font-size:13px;font-weight:600">Videos, directos, Web y UI general</span>
            <span id="lbl-anim-scale" style="font-size:12px;font-weight:700;color:var(--accent)">${formatAnimLabel(animScaleVal, 1.33)}</span>
          </div>
          <div style="display:flex;align-items:center;gap:10px">
            <span style="font-size:11px;color:var(--muted)">Instantáneo</span>
            <input type="range" id="rng-anim-scale" min="0" max="3" step="0.05" value="${animScaleVal.toFixed(2)}" style="flex:1;accent-color:var(--accent)" />
            <span style="font-size:11px;color:var(--muted)">Muy lento</span>
          </div>
          <div class="anim-preset-row">
            ${ANIM_PRESETS.map(([pVal, pLabel]) => {
              const isAct = Math.abs(animScaleVal - Number(pVal)) <= 0.06;
              return `<button type="button" class="subtab-pill ${isAct ? "active" : ""}" data-anim-preset="${pVal}">${pLabel}</button>`;
            }).join("")}
          </div>
          <div class="anim-preview-strip">
            <div class="anim-preview-chips">
              <div class="anim-preview-chip cascade-item" style="--delay:0ms"></div>
              <div class="anim-preview-chip cascade-item" style="--delay:55ms"></div>
              <div class="anim-preview-chip cascade-item" style="--delay:110ms"></div>
            </div>
            <button type="button" class="subtab-pill" id="btn-anim-preview">Probar</button>
          </div>
        </div>
        <div class="anim-speed-card">
          <div class="anim-speed-head">
            <span style="font-size:13px;font-weight:600">YT Music (listas y reproductor)</span>
            <span id="lbl-anim-scale-music" style="font-size:12px;font-weight:700;color:#FF2E54">${formatAnimLabel(animScaleMusicVal, 0.80)}</span>
          </div>
          <div style="display:flex;align-items:center;gap:10px">
            <span style="font-size:11px;color:var(--muted)">Instantáneo</span>
            <input type="range" id="rng-anim-scale-music" min="0" max="3" step="0.05" value="${animScaleMusicVal.toFixed(2)}" style="flex:1;accent-color:#FF2E54" />
            <span style="font-size:11px;color:var(--muted)">Muy lento</span>
          </div>
          <div class="anim-preset-row">
            ${ANIM_MUSIC_PRESETS.map(([pVal, pLabel]) => {
              const isAct = Math.abs(animScaleMusicVal - Number(pVal)) <= 0.06;
              return `<button type="button" class="subtab-pill ${isAct ? "active" : ""}" data-anim-music-preset="${pVal}">${pLabel}</button>`;
            }).join("")}
          </div>
          <div class="anim-preview-strip">
            <div class="anim-preview-chips">
              <div class="anim-preview-chip is-music-preview cascade-item" style="--delay:0ms"></div>
              <div class="anim-preview-chip is-music-preview cascade-item" style="--delay:55ms"></div>
              <div class="anim-preview-chip is-music-preview cascade-item" style="--delay:110ms"></div>
            </div>
            <button type="button" class="subtab-pill" id="btn-anim-preview-music">Probar</button>
          </div>
        </div>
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
      `;
    } else if (activeTab === "services") {
      const enabledCount = SP.PLATFORMS.filter((p) => (isServiceEnabled ? isServiceEnabled(p.id) : true)).length;
      tabPanelHtml = `
        <div style="font-size:12px;color:var(--muted);font-weight:700">SERVICIOS ACTIVOS EN SWIFTPLAY</div>
        <div style="font-size:12px;color:var(--muted);margin-top:-4px">Apaga los servicios que no uses para ocultarlos de la rotación y liberar memoria.</div>
        <div class="svc-settings-grid">
          ${SP.PLATFORMS.map((p) => {
            const on = isServiceEnabled ? isServiceEnabled(p.id) : true;
            const clr = p.color || "var(--accent)";
            const isLastOn = on && enabledCount <= 1;
            const ttl = isLastOn
              ? "Debe quedar al menos un servicio activo"
              : `${p.label}: ${on ? "Activado (clic para apagar)" : "Apagado (clic para activar)"}`;
            return `
              <button type="button" class="svc-settings-row ${on ? "on" : "off"}" style="--svc-color:${clr}" data-toggle-svc="${p.id}" ${isLastOn ? "disabled" : ""} title="${esc(ttl)}">
                <span class="svc-settings-left">
                  <span class="svc-settings-ico">${SP.platformIconSvg(p.id, on ? clr : "var(--muted)", 18)}</span>
                  <span class="svc-settings-name">${esc(p.label)}</span>
                </span>
                <span class="svc-settings-pill ${on ? "on" : "off"}">${on ? "Activo" : "Apagado"}</span>
              </button>`;
          }).join("")}
        </div>
      `;
    } else if (activeTab === "playback") {
      tabPanelHtml = `
        <div style="font-size:12px;color:var(--muted);font-weight:700">REPRODUCCIÓN Y NOTIFICACIONES</div>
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
          <span id="lbl-notify-vol" style="font-size:13px">Volumen del aviso (${state.notifySoundVolume}%)</span>
          <div style="display:flex;align-items:center;gap:8px">
            <input type="range" id="rng-notify-vol" min="5" max="100" value="${state.notifySoundVolume}" style="width:120px;accent-color:var(--accent)" />
            <button class="subtab-pill" data-action="test-notify-sound">Probar</button>
          </div>
        </div>
      `;
    } else if (activeTab === "social") {
      tabPanelHtml = `
        <div style="font-size:12px;color:var(--muted);font-weight:700">DISCORD</div>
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
        <div class="color-pick-row">
          ${wp.username && wp.token
            ? `<div style="display:flex;flex-direction:column;gap:2px">
                 <span style="font-size:13px;font-weight:600">Cuenta WatchParty: <strong>@${esc(wp.username)}</strong></span>
                 <span style="font-size:11px;color:var(--muted)">${wp.connected ? "Conectado al relay" : wp.connecting ? "Conectando..." : "Desconectado"}</span>
               </div>
               <div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap">
                 <button type="button" class="subtab-pill" data-wp-act="toggle-power">${wp.connected || wp.connecting ? "Desconectar" : "Conectar"}</button>
                 <button type="button" class="subtab-pill wp-logout-btn" data-wp-act="logout">Cerrar sesión</button>
               </div>`
            : `<div style="display:flex;flex-direction:column;gap:2px">
                 <span style="font-size:13px;font-weight:600">Cuenta WatchParty: sin sesión iniciada</span>
                 <span style="font-size:11px;color:var(--muted)">Crea tu usuario único o inicia sesión desde YT Music → Escuchar juntos.</span>
               </div>`}
        </div>
        <label class="color-pick-row" style="cursor:pointer">
          <span style="font-size:13px">Permitir que invitados controlen mi sala (si lo quitas: Solo escuchar)</span>
          <input type="checkbox" ${wp.allowGuestControl ? "checked" : ""} data-wp-chk="ctrl" style="accent-color:var(--accent);width:17px;height:17px" />
        </label>
        ${state.isTestInstance
          ? `<div class="color-pick-row"><span style="font-size:12.5px;color:var(--muted)">Estás usando la instancia de pruebas (perfil aislado <code>wp_test</code> · se cierra por completo al salir).</span></div>`
          : `<div class="color-pick-row">
               <div style="display:flex;flex-direction:column;gap:2px">
                 <span style="font-size:13px;font-weight:600">Instancia de pruebas WatchParty</span>
                 <span style="font-size:11px;color:var(--muted)">Abre una copia aislada (0% consumo al cerrarla)</span>
               </div>
               <button type="button" class="subtab-pill active" data-action="spawn-wp-test">Abrir copia test</button>
             </div>`}
        <div style="font-size:11.5px;color:var(--muted);margin-top:-4px">Administra tu servidor, amigos y sala desde <strong>YT Music → Escuchar juntos</strong>.</div>
      `;
    } else {
      tabPanelHtml = `
        <div style="display:flex;align-items:center;justify-content:space-between">
          <span style="font-size:12px;color:var(--muted);font-weight:700">ATAJOS GLOBALES (JUEGOS Y SEGUNDO PLANO)</span>
          <button class="subtab-pill" type="button" data-action="reset-global-hotkeys" style="padding:3px 10px;font-size:11.5px">Restaurar</button>
        </div>
        <div style="font-size:11.5px;color:var(--muted);margin-top:-4px">Haz clic en un botón y presiona teclas, botones laterales o rueda con Alt/Ctrl (ej: Alt+Mouse4 / Alt+WheelUp).</div>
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
    }

    box.innerHTML = `
      <div class="modal-head"><span>Ajustes generales</span><button class="subtab-pill" data-close-modal="1">Cerrar</button></div>
      <div class="settings-tabs" role="tablist" aria-label="Categorías de ajustes">
        ${SETTINGS_TABS.map(([id, label]) => `
          <button type="button" role="tab" class="settings-tab" data-settings-tab="${id}" aria-selected="${activeTab === id ? "true" : "false"}">${label}</button>
        `).join("")}
      </div>
      <div class="settings-tab-panel" role="tabpanel">
        ${tabPanelHtml}
      </div>
    `;

    box.querySelectorAll("[data-settings-tab]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const nextTab = btn.dataset.settingsTab || "appearance";
        if (nextTab === state.settingsTab) return;
        state.settingsTab = nextTab;
        if (nextTab !== "hotkeys") state.recordingHotkey = null;
        renderModal();
      });
    });

    const replayAnimPreview = (selector = ".anim-preview-chip:not(.is-music-preview)") => {
      box.querySelectorAll(selector).forEach((chip) => {
        chip.classList.remove("cascade-item");
        void chip.offsetWidth;
        chip.classList.add("cascade-item");
      });
    };
    const updateAnimScaleUi = (nextVal, triggerPreview = false) => {
      const clamped = Math.max(0, Math.min(3.0, Number(nextVal) || 0));
      state.animScale = clamped;
      applyTheme();
      scheduleSaveState();
      const lbl = document.getElementById("lbl-anim-scale");
      if (lbl) lbl.textContent = formatAnimLabel(clamped, 1.33);
      const rng = document.getElementById("rng-anim-scale");
      if (rng) rng.value = clamped.toFixed(2);
      box.querySelectorAll("[data-anim-preset]").forEach((pBtn) => {
        pBtn.classList.toggle("active", Math.abs(clamped - Number(pBtn.dataset.animPreset)) <= 0.06);
      });
      if (triggerPreview) replayAnimPreview(".anim-preview-chip:not(.is-music-preview)");
    };
    const updateAnimMusicScaleUi = (nextVal, triggerPreview = false) => {
      const clamped = Math.max(0, Math.min(3.0, Number(nextVal) || 0));
      state.animScaleMusic = clamped;
      applyTheme();
      scheduleSaveState();
      const lbl = document.getElementById("lbl-anim-scale-music");
      if (lbl) lbl.textContent = formatAnimLabel(clamped, 0.80);
      const rng = document.getElementById("rng-anim-scale-music");
      if (rng) rng.value = clamped.toFixed(2);
      box.querySelectorAll("[data-anim-music-preset]").forEach((pBtn) => {
        pBtn.classList.toggle("active", Math.abs(clamped - Number(pBtn.dataset.animMusicPreset)) <= 0.06);
      });
      if (triggerPreview) replayAnimPreview(".anim-preview-chip.is-music-preview");
    };

    const rngAnim = document.getElementById("rng-anim-scale");
    if (rngAnim) {
      rngAnim.addEventListener("input", (e) => {
        updateAnimScaleUi(e.target.value, false);
      });
      rngAnim.addEventListener("change", () => {
        replayAnimPreview(".anim-preview-chip:not(.is-music-preview)");
      });
    }
    box.querySelectorAll("[data-anim-preset]").forEach((btn) => {
      btn.addEventListener("click", () => {
        updateAnimScaleUi(btn.dataset.animPreset, true);
      });
    });
    const btnAnimPrev = document.getElementById("btn-anim-preview");
    if (btnAnimPrev) {
      btnAnimPrev.addEventListener("click", () => replayAnimPreview(".anim-preview-chip:not(.is-music-preview)"));
    }

    const rngAnimMusic = document.getElementById("rng-anim-scale-music");
    if (rngAnimMusic) {
      rngAnimMusic.addEventListener("input", (e) => {
        updateAnimMusicScaleUi(e.target.value, false);
      });
      rngAnimMusic.addEventListener("change", () => {
        replayAnimPreview(".anim-preview-chip.is-music-preview");
      });
    }
    box.querySelectorAll("[data-anim-music-preset]").forEach((btn) => {
      btn.addEventListener("click", () => {
        updateAnimMusicScaleUi(btn.dataset.animMusicPreset, true);
      });
    });
    const btnAnimMusicPrev = document.getElementById("btn-anim-preview-music");
    if (btnAnimMusicPrev) {
      btnAnimMusicPrev.addEventListener("click", () => replayAnimPreview(".anim-preview-chip.is-music-preview"));
    }

    const chkFollowSys = document.getElementById("chk-follow-sys");
    if (chkFollowSys) {
      chkFollowSys.addEventListener("change", (e) => {
        state.followSystemTheme = e.target.checked;
        scheduleSaveState();
        renderAll(false);
      });
    }
    const pickCustomBase = document.getElementById("pick-custom-base");
    if (pickCustomBase) {
      pickCustomBase.addEventListener("input", (e) => {
        state.followSystemTheme = false;
        state.useCustomTheme = true;
        state.customBase = e.target.value;
        scheduleSaveState();
        applyTheme();
        renderRail();
        renderModal();
      });
    }
    const pickCustomAccent = document.getElementById("pick-custom-accent");
    if (pickCustomAccent) {
      pickCustomAccent.addEventListener("input", (e) => {
        state.followSystemTheme = false;
        state.useCustomTheme = true;
        state.customAccent = e.target.value;
        scheduleSaveState();
        applyTheme();
        renderRail();
        renderModal();
      });
    }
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
        const lblVol = document.getElementById("lbl-notify-vol");
        if (lblVol) lblVol.textContent = `Volumen del aviso (${state.notifySoundVolume}%)`;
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

  return {
    applyGlobalHotkeysToBackend,
    buildModifierPrefix,
    formatCapturedKey,
    formatCapturedMouse,
    renderModal,
    syncDiscordNotifyCfgToBackend,
  };
}
