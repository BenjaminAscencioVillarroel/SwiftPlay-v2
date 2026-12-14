import { esc, initial } from "../../core/view_helpers.js";

export function renderMusicWatchPartyPanel(state, compact = false) {
  const SP = window.SP;
  const wp = state.watchparty || {};
  const myCode = wp.myCode || "SP-0000";
  const fallbackName = (state.ytAccount && state.ytAccount.authenticated && state.ytAccount.name) || myCode;
  const currentName = (wp.displayName && wp.displayName.trim()) || fallbackName;
  const hasRelay = Boolean((wp.relayUrl || "").trim());
  const showSetup = !hasRelay || Boolean(wp.showRelaySetup);
  const statusLabel = wp.connected
    ? "Conectado"
    : wp.connecting
      ? "Conectando..."
      : "Desconectado";
  const statusColor = wp.connected
    ? "var(--talk)"
    : wp.connecting
      ? "#FACC15"
      : "var(--muted)";

  const savedFriends = Array.isArray(wp.friends) ? wp.friends : [];
  const liveMap = new Map(
    (Array.isArray(wp.friendsLive) ? wp.friendsLive : [])
      .filter((f) => f && f.code)
      .map((f) => [String(f.code).trim().toUpperCase(), f])
  );
  const mergedFriends = savedFriends.map((sf) => {
    const code = String(sf.code || "").trim().toUpperCase();
    const live = liveMap.get(code);
    return {
      code,
      name: (live && live.name) || sf.name || code,
      status: (live && live.status) || "offline",
      music: live ? live.music : null,
      allowGuestControl: live ? live.allow_guest_control !== false : true,
      guests: (live && live.music_guests) || 0,
    };
  });

  const inParty = Boolean(wp.partyHostCode);
  const isHost = inParty && wp.partyHostCode === myCode;
  const readOnly = inParty && !isHost && !wp.partyAllowGuestControl;
  const members = Array.isArray(wp.partyMembers) ? wp.partyMembers : [];

  return `
    <div class="wp-music-panel ${compact ? "is-compact" : ""}">
      <div class="wp-music-head">
        <div style="display:flex;align-items:center;gap:9px;min-width:0;flex-wrap:wrap">
          <div class="wp-music-ico">${SP.platformIconSvg("watchparty", "var(--accent)", 18)}</div>
          <div>
            <div style="font-size:${compact ? "13.5px" : "15px"};font-weight:800;display:flex;align-items:center;gap:8px">
              <span>Escuchar juntos</span>
              <span style="font-size:11px;font-weight:700;color:${statusColor}">● ${statusLabel}</span>
            </div>
            <div style="font-size:11.5px;color:var(--muted)">
              <strong style="color:var(--text)">${esc(currentName)}</strong> · Código: <strong style="color:var(--text)">${esc(myCode)}</strong>
            </div>
          </div>
        </div>
        <div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap">
          <button class="subtab-pill" type="button" data-wp-act="copy-code">${wp.copied ? "Copiado ✓" : "Copiar"}</button>
          ${hasRelay
            ? `<button class="subtab-pill" type="button" data-wp-act="toggle-power">${wp.connected || wp.connecting ? "Desconectar" : "Conectar"}</button>`
            : ""}
          <button class="subtab-pill ${showSetup ? "active" : ""}" type="button" data-wp-act="toggle-relay-setup" title="Configurar URL del servidor WatchParty">Servidor</button>
        </div>
      </div>

      <form class="wp-name-card" data-wp-name-form="1">
        <div class="wp-name-card-head">
          <span style="font-size:12px;font-weight:700;color:var(--text)">Tu nombre visible</span>
          <span style="font-size:11px;color:var(--muted)">Así te verán tus amigos en WatchParty</span>
        </div>
        <div class="wp-add-row">
          <input
            class="wp-add-input"
            id="wp-name-input"
            data-wp-name-field="1"
            type="text"
            maxlength="32"
            value="${esc(wp.displayName || "")}"
            placeholder="Elige tu nombre (por defecto: ${esc(fallbackName)})"
            autocomplete="off"
          />
          <button class="subtab-pill ${wp.nameSaved ? "active" : ""}" type="submit">${wp.nameSaved ? "Guardado ✓" : "Guardar"}</button>
        </div>
      </form>

      ${wp.error ? `<div class="wp-err-line">${esc(wp.error)}</div>` : ""}

      ${showSetup ? `
        <form class="wp-setup-card" data-wp-relay-form="1">
          <div style="font-size:12.5px;font-weight:700;color:var(--text)">Servidor WatchParty (primera vez)</div>
          <div style="font-size:11.5px;color:var(--muted);line-height:1.45">
            Pega una sola vez la URL de tu Cloudflare Worker (se guarda localmente en tu PC y no queda en el código).
          </div>
          <div style="display:flex;gap:8px;align-items:center;flex-wrap:wrap">
            <input
              class="wp-add-input"
              id="wp-relay-input"
              type="text"
              value="${esc(wp.relayUrl || "")}"
              placeholder="https://tu-worker.workers.dev"
              autocomplete="off"
            />
            <button class="subtab-pill active" type="submit">Guardar y conectar</button>
            ${hasRelay ? `<button class="subtab-pill" type="button" data-wp-act="toggle-relay-setup">Cancelar</button>` : ""}
          </div>
        </form>
      ` : ""}

      <label class="wp-perm-row">
        <div>
          <div style="font-size:12.5px;font-weight:700;color:var(--text)">Permitir que invitados controlen mi sala</div>
          <div style="font-size:11px;color:var(--muted)">Si lo desactivas, tus amigos quedan en modo Solo escuchar</div>
        </div>
        <input type="checkbox" ${wp.allowGuestControl ? "checked" : ""} data-wp-chk="ctrl" style="accent-color:var(--accent);width:17px;height:17px;cursor:pointer" />
      </label>

      ${inParty ? `
        <div class="wp-party-banner ${readOnly ? "is-readonly" : ""}">
          <div style="min-width:0;flex:1">
            <div style="font-size:12.5px;font-weight:800;color:var(--text)">
              ${isHost
                ? "Tu sala activa de YT Music"
                : `Escuchando con ${esc(wp.partyHostName || wp.partyHostCode)}`}
            </div>
            <div style="font-size:11.5px;color:var(--muted);margin-top:2px">
              ${isHost
                ? `${members.length || 1} en sala · ${wp.allowGuestControl ? "Control compartido" : "Invitados solo escuchan"}`
                : `${readOnly ? "Solo escuchar (controles bloqueados)" : "Control compartido activo"}`}
              ${members.length ? ` · ${members.map((m) => esc(m.name || m.code)).join(", ")}` : ""}
            </div>
          </div>
          ${!isHost ? `<button class="subtab-pill" type="button" data-wp-act="leave-party">Salir</button>` : ""}
        </div>
      ` : ""}

      <form class="wp-add-row" data-wp-add-form="1">
        <input class="wp-add-input" id="wp-add-code" placeholder="Agregar amigo por código (ej: PABLO-4K8P)" autocomplete="off" />
        <button class="subtab-pill active" type="submit">+ Agregar</button>
      </form>

      <div class="wp-friends-list">
        ${mergedFriends.length
          ? mergedFriends
            .map((f) => {
              const isJoined = inParty && wp.partyHostCode === f.code;
              const online = f.status !== "offline";
              const fColor = f.status === "active" ? "var(--talk)" : f.status === "idle" ? "#FACC15" : "var(--muted)";
              const fStatusText = f.status === "active" ? "Activo" : f.status === "idle" ? "Inactivo" : "Desconectado";
              const trackTxt = f.music && f.music.title
                ? `${f.music.title}${f.music.author ? ` · ${f.music.author}` : ""}`
                : (online ? "Sin reproducción actual" : "Sin conexión");
              return `
                <div class="wp-friend-row ${isJoined ? "joined" : ""}">
                  <div class="wp-friend-ava ${f.status === "active" ? "" : f.status === "idle" ? "idle" : "off"}">${esc(initial(f.name))}</div>
                  <div style="min-width:0;flex:1">
                    <div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap">
                      <span style="font-size:13px;font-weight:700;color:var(--text)">${esc(f.name)}</span>
                      <span class="wp-plat-tag">${esc(f.code)}</span>
                      <span style="font-size:10.5px;font-weight:700;color:${fColor}">● ${fStatusText}</span>
                    </div>
                    <div style="font-size:11.5px;color:var(--muted);white-space:nowrap;overflow:hidden;text-overflow:ellipsis;margin-top:2px">${esc(trackTxt)}</div>
                  </div>
                  <div style="display:flex;align-items:center;gap:6px;flex-shrink:0">
                    ${isJoined
                      ? `<button class="subtab-pill" type="button" data-wp-act="leave-party">Salir</button>`
                      : `<button class="subtab-pill ${online ? "active" : ""}" type="button" data-wp-join="${esc(f.code)}" ${online && wp.connected ? "" : "disabled"} title="${online ? (f.allowGuestControl ? "Unirse con control compartido" : "Unirse en modo Solo escuchar") : "Tu amigo debe estar conectado"}">${f.allowGuestControl ? "Unirse" : "Solo escuchar"}</button>`}
                    <button class="dc-icon-btn" type="button" data-wp-remove="${esc(f.code)}" title="Quitar amigo">×</button>
                  </div>
                </div>`;
            })
            .join("")
          : `<div class="web-empty">Agrega el código de un amigo para ver qué escucha en YT Music y unirte en 1 clic.</div>`}
      </div>
    </div>`;
}
