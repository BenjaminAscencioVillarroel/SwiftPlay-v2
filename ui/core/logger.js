import { tauriInvoke } from "./tauri.js";

/**
 * Logger unificado por módulo hacia swiftplay_debug.log (nunca lanza errores).
 */
function writeLog(level, moduleName, msg) {
  try {
    const mod = String(moduleName || "UI").trim() || "UI";
    const text = `[${level}] ${String(msg || "")}`;
    tauriInvoke("app_log", { module: mod, msg: text }).catch(() => {});
  } catch (_) {}
}

export function logInfo(moduleName, msg) {
  writeLog("INFO", moduleName, msg);
}

export function logWarn(moduleName, msg) {
  writeLog("WARN", moduleName, msg);
}

export function logError(moduleName, msg) {
  writeLog("ERROR", moduleName, msg);
}
