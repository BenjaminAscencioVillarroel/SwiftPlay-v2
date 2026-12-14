/**
 * Wrapper seguro sobre Tauri invoke y event.listen con trazado unificado por módulo.
 */

export function tauriInvoke(cmd, args = {}) {
  const api = window.__TAURI__ && window.__TAURI__.core;
  if (!api || !api.invoke) return Promise.reject("Tauri API no disponible");
  return api.invoke(cmd, args);
}

export function uiTrace(msg, moduleName = "UI") {
  try {
    tauriInvoke("app_log", {
      module: String(moduleName || "UI"),
      msg: String(msg || ""),
    }).catch(() => {});
  } catch (_) {}
}

export function tauriListen(event, handler, moduleName = "EVENT") {
  const evApi = window.__TAURI__ && window.__TAURI__.event;
  if (!evApi || !evApi.listen || typeof handler !== "function") {
    return Promise.resolve(() => {});
  }
  return evApi.listen(event, (ev) => {
    try {
      handler(ev);
    } catch (err) {
      uiTrace(
        `EVENT_ERR(${event}): ${err && err.message ? err.message : String(err || "")}`,
        moduleName
      );
    }
  });
}
