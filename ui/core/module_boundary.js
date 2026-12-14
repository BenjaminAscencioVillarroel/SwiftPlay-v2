import { uiTrace } from "./tauri.js";

function escHtml(str) {
  return String(str == null ? "" : str)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

/**
 * Ejecuta una función de módulo aislada para que un error no rompa el resto de SwiftPlay.
 */
export function safeCall(moduleName, fn, fallback = undefined) {
  try {
    return fn();
  } catch (err) {
    const msg = err && err.message ? err.message : String(err || "Error inesperado");
    uiTrace(`[MOD:${moduleName}] ${msg}`);
    return fallback;
  }
}

/**
 * Envuelve el renderizado HTML de un módulo en un error boundary visual con botón de reintento opcional.
 */
export function safeRender(moduleName, renderFn, onRetryAction = "") {
  try {
    return renderFn();
  } catch (err) {
    const msg = err && err.message ? err.message : String(err || "Error inesperado");
    uiTrace(`[RENDER:${moduleName}] ${msg}`);
    return `
      <div style="padding:48px 18px;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:12px;text-align:center;color:var(--muted)">
        <div style="font-size:15px;font-weight:700;color:var(--text)">No se pudo renderizar ${escHtml(moduleName)}</div>
        <div style="font-size:12.5px;max-width:440px;color:#FF6B81">${escHtml(msg)}</div>
        ${onRetryAction ? `<button type="button" class="subtab-pill active" data-action="${escHtml(onRetryAction)}">Reintentar</button>` : ""}
      </div>
    `;
  }
}
