/**
 * Wrapper seguro sobre Tauri invoke y event.listen con trazado de errores aislado.
 */

export function tauriInvoke(cmd, args = {}) {
  const api = window.__TAURI__ && window.__TAURI__.core;
  if (!api || !api.invoke) return Promise.reject("Tauri API no disponible");
  return api.invoke(cmd, args);
}

export function uiTrace(msg) {
  try {
    tauriInvoke("dc_js_log", { msg: String(msg || "") }).catch(() => {});
  } catch (_) {}
}

export function tauriListen(event, handler) {
  const evApi = window.__TAURI__ && window.__TAURI__.event;
  if (!evApi || !evApi.listen || typeof handler !== "function") {
    return Promise.resolve(() => {});
  }
  return evApi.listen(event, (ev) => {
    try {
      handler(ev);
    } catch (err) {
      uiTrace(`EVENT_ERR(${event}): ${err && err.message ? err.message : String(err || "")}`);
    }
  });
}
