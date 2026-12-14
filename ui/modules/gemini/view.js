import { esc } from "../../core/view_helpers.js";

export function renderGemini(state) {
  const SP = window.SP;
  if (state.geminiMounted) {
    return `<div class="dc-root" id="gm-host-slot"></div>`;
  }
  if (state.geminiLoading) {
    return `
      <div class="dc-root" id="gm-host-slot">
        <div class="dc-setup-wrap">
          <div class="dc-setup-card" style="text-align:center;align-items:center;gap:12px">
            <div class="spinner-ring"></div>
            <div style="font-size:15px;font-weight:700">Cargando Gemini Web...</div>
            <div style="font-size:12.5px;color:var(--muted);max-width:380px">
              Reutiliza el motor Chromium de SwiftPlay v2 para ahorrar RAM y conserva tu sesión de Google cuando lo cierras.
            </div>
          </div>
        </div>
      </div>`;
  }
  return `
    <div class="dc-root" id="gm-host-slot">
      <div class="dc-setup-wrap">
        <div class="dc-setup-card" style="text-align:center;align-items:center;gap:14px">
          ${SP.platformIconSvg("gemini", "#4E8CFF", 38)}
          <div style="font-size:17px;font-weight:700">Gemini Web apagado · 0 MB</div>
          <div style="font-size:13px;line-height:1.55;color:var(--muted);max-width:430px">
            Permanece apagado a 0 MB hasta que entras aquí. Cuando termines de usarlo puedes cerrarlo arriba para liberar toda su RAM sin perder tu sesión de Google.
          </div>
          ${state.geminiError ? `<div style="font-size:12px;color:#FF6B81;max-width:420px">${esc(state.geminiError)}</div>` : ""}
          <button class="subtab-pill active" data-action="gemini-open" style="padding:8px 18px;font-size:13px">▶ Abrir Gemini</button>
        </div>
      </div>
    </div>`;
}
