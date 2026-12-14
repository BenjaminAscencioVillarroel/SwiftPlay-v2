import { esc } from "../../core/view_helpers.js";

export function renderDiscord(state) {
  const SP = window.SP;
  if (state.discordLoading || (state.discordMounted && !state.discordHibernated)) {
    return `
      <div class="dc-root" id="dc-host-slot">
        <div class="dc-setup-wrap">
          <div class="dc-setup-card" style="text-align:center;align-items:center;gap:12px">
            <div class="spinner-ring"></div>
            <div style="font-size:15px;font-weight:700">Conectando con Discord Web...</div>
            <div style="font-size:12.5px;color:var(--muted);max-width:380px">
              Compartiendo motor Chromium con SwiftPlay v2. Puedes usar voz E2EE, pantalla compartida, servidores y DMs reales.
            </div>
            ${state.discordMounted && !state.discordLoading ? `<button class="subtab-pill" data-action="discord-reload" style="margin-top:4px">↻ Reintentar carga</button>` : ""}
          </div>
        </div>
      </div>`;
  }
  const isHib = Boolean(state.discordHibernated);
  return `
    <div class="dc-root" id="dc-host-slot">
      <div class="dc-setup-wrap">
        <div class="dc-setup-card" style="text-align:center;align-items:center;gap:14px">
          ${SP.platformIconSvg("discord", "#5865F2", 38)}
          <div style="font-size:17px;font-weight:700">${isHib ? "Discord hibernado · 0 MB" : "Discord Web real · 0 MB"}</div>
          <div style="font-size:13px;line-height:1.55;color:var(--muted);max-width:430px">
            Comparte el motor Chromium de SwiftPlay para consumir menos RAM. Mientras estés en otras pestañas queda oculto manteniendo tu voz y alertas activas, o puedes hibernarlo cuando quieras a 0 MB.
          </div>
          ${state.discordError ? `<div style="font-size:12px;color:#FF6B81;max-width:420px">${esc(state.discordError)}</div>` : ""}
          <button class="subtab-pill active" data-action="discord-open" style="padding:8px 18px;font-size:13px">▶ Abrir Discord</button>
        </div>
      </div>
    </div>`;
}
