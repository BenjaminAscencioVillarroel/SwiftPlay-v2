import { esc, initial } from "../../core/view_helpers.js";

export function renderMusicWatchPartyPanel(state, compact = false) {
  const SP = window.SP;
  const wp = state.watchparty || {};
  const hasRelay = Boolean((wp.relayUrl || "").trim());
  const isAuth = Boolean(
    typeof wp.username === "string" &&
    wp.username.trim().length >= 3 &&
    typeof wp.token === "string" &&
    wp.token.trim().length >= 16
  );
  const myUsername = (wp.username || "").trim();
  const myCode = myUsername ? myUsername.toUpperCase() : String(wp.myCode || "").trim().toUpperCase();
  const showSetup = !hasRelay || Boolean(wp.showRelaySetup);

  const statusLabel = !isAuth
    ? "Cuenta única"
    : wp.connected
      ? "Conectado"
      : wp.connecting
        ? "Conectando..."
        : "Desconectado";
  const statusColor = !isAuth
    ? "#7DD3FC"
    : wp.connected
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
  const isHost = inParty && myCode && wp.partyHostCode === myCode;
  const readOnly = inParty && !isHost && !wp.partyAllowGuestControl;
  const members = Array.isArray(wp.partyMembers) ? wp.partyMembers : [];
  const incomingRequests = Array.isArray(wp.incomingRequests) ? wp.incomingRequests : [];
  const outgoingRequests = Array.isArray(wp.outgoingRequests) ? wp.outgoingRequests : [];
  const authMode = wp.authMode === "login" ? "login" : "register";
  const draft = wp.authDraft || {};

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
            <div style="font-size:11.5px;color:var(--muted);display:flex;align-items:center;gap:6px;flex-wrap:wrap;margin-top:2px">
              ${isAuth
                ? `<span class="wp-user-pill">@${esc(myUsername)}</span><span>Tus amigos te agregan con este usuario único</span>`
                : `<span>${hasRelay ? "Crea tu usuario o inicia sesión para escuchar música en grupo" : "Conecta primero tu servidor WatchParty"}</span>`}
            </div>
          </div>
        </div>
        <div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap">
          ${isAuth ? `
            <button class="subtab-pill" type="button" data-wp-act="copy-username">${wp.copied ? "Copiado ✓" : "Copiar usuario"}</button>
            ${hasRelay
              ? `<button class="subtab-pill" type="button" data-wp-act="toggle-power">${wp.connected || wp.connecting ? "Desconectar" : "Conectar"}</button>`
              : ""}
            <button class="subtab-pill ${showSetup ? "active" : ""}" type="button" data-wp-act="toggle-relay-setup" title="Configurar URL del servidor WatchParty">Servidor</button>
            <button class="subtab-pill wp-logout-btn" type="button" data-wp-act="logout" title="Cerrar sesión en este PC">Cerrar sesión</button>
          ` : `
            <button class="subtab-pill ${showSetup ? "active" : ""}" type="button" data-wp-act="toggle-relay-setup" title="Configurar URL del servidor WatchParty">Servidor</button>
          `}
        </div>
      </div>

      ${showSetup ? `
        <form class="wp-setup-card" data-wp-relay-form="1">
          <div style="font-size:12.5px;font-weight:700;color:var(--text)">Servidor WatchParty (primera vez)</div>
          <div style="font-size:11.5px;color:var(--muted);line-height:1.45">
            Pega una sola vez la URL de tu Cloudflare Worker (se guarda localmente en tu PC).
          </div>
          <div style="display:flex;gap:8px;align-items:center;flex-wrap:wrap">
            <input
              class="wp-add-input"
              id="wp-relay-input"
              type="text"
              value="${esc(wp.relayUrl || "")}"
              placeholder="https://swiftplay-watchparty.nubitas.workers.dev"
              autocomplete="off"
            />
            <button class="subtab-pill active" type="submit">${isAuth ? "Guardar y conectar" : "Guardar servidor"}</button>
            ${hasRelay ? `<button class="subtab-pill" type="button" data-wp-act="toggle-relay-setup">Cancelar</button>` : ""}
          </div>
        </form>
      ` : ""}

      ${hasRelay && !isAuth ? `
        <div class="wp-auth-card">
          <div class="wp-auth-tabs" role="tablist">
            <button
              class="wp-auth-tab ${authMode === "register" ? "active" : ""}"
              type="button"
              data-wp-act="switch-auth-mode"
              data-wp-auth-mode="register"
            >Crear cuenta</button>
            <button
              class="wp-auth-tab ${authMode === "login" ? "active" : ""}"
              type="button"
              data-wp-act="switch-auth-mode"
              data-wp-auth-mode="login"
            >Iniciar sesión</button>
          </div>
          <form class="wp-auth-fields" data-wp-auth-form="1">
            <label class="wp-auth-field">
              <span>Nombre de usuario único</span>
              <input
                class="wp-add-input"
                id="wp-auth-user"
                type="text"
                maxlength="20"
                value="${esc(draft.username || "")}"
                placeholder="Ej: NuBa"
                autocomplete="username"
              />
              <span class="wp-auth-hint">3 a 20 caracteres (letras, números, _ o -). Con este nombre te agregarán tus amigos.</span>
            </label>
            <label class="wp-auth-field">
              <span>Contraseña</span>
              <input
                class="wp-add-input"
                id="wp-auth-pass"
                type="password"
                maxlength="72"
                value="${esc(draft.password || "")}"
                placeholder="Mínimo 6 caracteres"
                autocomplete="${authMode === "register" ? "new-password" : "current-password"}"
              />
            </label>
            ${authMode === "register" ? `
              <label class="wp-auth-field">
                <span>Confirmar contraseña</span>
                <input
                  class="wp-add-input"
                  id="wp-auth-pass2"
                  type="password"
                  maxlength="72"
                  value="${esc(draft.confirm || "")}"
                  placeholder="Repite tu contraseña"
                  autocomplete="new-password"
                />
              </label>
            ` : ""}
            ${(wp.authError || wp.error) ? `<div class="wp-err-line">${esc(wp.authError || wp.error)}</div>` : ""}
            <div style="display:flex;align-items:center;justify-content:space-between;gap:10px;flex-wrap:wrap;margin-top:2px">
              <span style="font-size:11px;color:var(--muted)">Tu sesión queda guardada en este PC para entrar directo al abrir SwiftPlay.</span>
              <button class="subtab-pill active" type="submit" ${wp.authBusy ? "disabled" : ""}>
                ${wp.authBusy
                  ? "Conectando..."
                  : (authMode === "register" ? "Crear cuenta y entrar" : "Iniciar sesión")}
              </button>
            </div>
          </form>
        </div>
      ` : ""}

      ${hasRelay && isAuth ? `
        ${wp.error ? `<div class="wp-err-line">${esc(wp.error)}</div>` : ""}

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
                  : (wp.partyNeedsRejoin
                    ? "Reconectando con la sala..."
                    : `${readOnly ? "Solo escuchar (controles bloqueados)" : "Control compartido activo"}`)}
                ${members.length ? ` · ${members.map((m) => esc(m.name || m.code)).join(", ")}` : ""}
              </div>
            </div>
            ${!isHost ? `<button class="subtab-pill" type="button" data-wp-act="leave-party">Salir</button>` : ""}
          </div>
        ` : ""}

        ${incomingRequests.length ? `
          <div class="wp-req-box">
            <div class="wp-req-title">Solicitudes recibidas (${incomingRequests.length})</div>
            ${incomingRequests
              .map((r) => `
                <div class="wp-req-row">
                  <div class="wp-friend-ava">${esc(initial(r.name || r.code))}</div>
                  <div style="min-width:0;flex:1">
                    <div style="font-size:12.5px;font-weight:700;color:var(--text)">@${esc(r.name || r.code)}</div>
                    <div style="font-size:11px;color:var(--muted)">quiere agregarte en WatchParty</div>
                  </div>
                  <div style="display:flex;align-items:center;gap:6px;flex-shrink:0">
                    <button class="subtab-pill active" type="button" data-wp-req-accept="${esc(r.code)}" ${wp.connected ? "" : "disabled"}>Aceptar</button>
                    <button class="subtab-pill" type="button" data-wp-req-reject="${esc(r.code)}" ${wp.connected ? "" : "disabled"}>Rechazar</button>
                  </div>
                </div>
              `)
              .join("")}
          </div>
        ` : ""}

        <form class="wp-add-row" data-wp-add-form="1">
          <input class="wp-add-input" id="wp-add-code" placeholder="Enviar solicitud por usuario (ej: Pablo)" autocomplete="off" />
          <button class="subtab-pill active" type="submit" ${wp.addBusy ? "disabled" : ""}>${wp.addBusy ? "Enviando..." : "Enviar solicitud"}</button>
        </form>
        ${wp.addError ? `<div class="wp-err-line">${esc(wp.addError)}</div>` : ""}

        ${outgoingRequests.length ? `
          <div class="wp-req-out-box">
            <div class="wp-req-title">Solicitudes pendientes (${outgoingRequests.length})</div>
            ${outgoingRequests
              .map((r) => `
                <div class="wp-req-row is-out">
                  <div style="min-width:0;flex:1;font-size:12px;color:var(--muted)">
                    <strong style="color:var(--text)">@${esc(r.name || r.code)}</strong> · Esperando confirmación
                  </div>
                  <button class="subtab-pill" type="button" data-wp-req-cancel="${esc(r.code)}" ${wp.connected ? "" : "disabled"}>Cancelar</button>
                </div>
              `)
              .join("")}
          </div>
        ` : ""}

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
                      <div style="display:flex;align-items:center;gap:7px;flex-wrap:wrap">
                        <span style="font-size:13px;font-weight:700;color:var(--text)">${esc(f.name)}</span>
                        <span style="font-size:10.5px;font-weight:700;color:${fColor}">● ${fStatusText}</span>
                      </div>
                      <div style="font-size:11.5px;color:var(--muted);white-space:nowrap;overflow:hidden;text-overflow:ellipsis;margin-top:2px">${esc(trackTxt)}</div>
                    </div>
                    <div style="display:flex;align-items:center;gap:6px;flex-shrink:0">
                      ${isJoined
                        ? `<button class="subtab-pill" type="button" data-wp-act="leave-party">Salir</button>`
                        : `<button class="subtab-pill ${online ? "active" : ""}" type="button" data-wp-join="${esc(f.code)}" ${online && wp.connected ? "" : "disabled"} title="${online ? (f.allowGuestControl ? "Unirse con control compartido" : "Unirse en modo Solo escuchar") : "Tu amigo debe estar conectado"}">${f.allowGuestControl ? "Unirse" : "Solo escuchar"}</button>`}
                      <button class="dc-icon-btn" type="button" data-wp-remove="${esc(f.code)}" title="Eliminar amigo (mutuo)">×</button>
                    </div>
                  </div>`;
              })
              .join("")
            : `<div class="web-empty">Envía una solicitud con el usuario de un amigo. Cuando la acepte, ambos quedarán agregados aquí.</div>`}
        </div>
      ` : ""}
    </div>`;
}
