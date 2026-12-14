import { safeCall } from "./module_boundary.js";
import { logInfo } from "./logger.js";

/**
 * Devuelve el rectángulo actual del área principal (#content-area) para posicionar WebViews hijos.
 */
export function getContentAreaRect() {
  const area = document.getElementById("content-area");
  if (!area) return { x: 0, y: 0, width: 0, height: 0 };
  const r = area.getBoundingClientRect();
  return {
    x: Math.max(0, Math.round(r.left)),
    y: Math.max(0, Math.round(r.top)),
    width: Math.max(0, Math.round(r.width)),
    height: Math.max(0, Math.round(r.height)),
  };
}

/**
 * Árbitro único para WebViews hijos (discord, gemini, web).
 * Garantiza que primero se oculten todos los overlays ajenos antes de mostrar el activo.
 */
export function createOverlayManager() {
  const adapters = new Map();
  const sigCache = new Map();

  function register(id, adapter) {
    if (!id || !adapter) return;
    adapters.set(id, adapter);
    sigCache.set(id, "");
  }

  function invalidate(id) {
    if (id) {
      if (sigCache.has(id)) sigCache.set(id, "");
      return;
    }
    for (const k of sigCache.keys()) sigCache.set(k, "");
  }

  function hideOthers(exceptId = "") {
    for (const [id, adapter] of adapters.entries()) {
      if (exceptId && id === exceptId) continue;
      const anyMounted = Boolean(safeCall(`overlay:${id}:isMounted`, () => adapter.isMounted(), false));
      if (anyMounted && sigCache.get(id) !== "0") {
        sigCache.set(id, "0");
        logInfo(`OVERLAY:${id}`, "hide");
        safeCall(`overlay:${id}:hide`, () => adapter.onHide(false));
      }
    }
  }

  function syncAll(forceSync = false) {
    for (const [id, adapter] of adapters.entries()) {
      const shouldShow = Boolean(safeCall(`overlay:${id}:shouldShow`, () => adapter.shouldShow(), false));
      const anyMounted = Boolean(safeCall(`overlay:${id}:isMounted`, () => adapter.isMounted(), false));
      const activeMounted = Boolean(safeCall(`overlay:${id}:isActiveMounted`, () => (adapter.isActiveMounted ? adapter.isActiveMounted() : anyMounted), false));
      if ((!shouldShow || !activeMounted) && anyMounted) {
        if (forceSync || sigCache.get(id) !== "0") {
          sigCache.set(id, "0");
          logInfo(`OVERLAY:${id}`, "hide");
          safeCall(`overlay:${id}:hide`, () => adapter.onHide(forceSync));
        }
      }
    }

    for (const [id, adapter] of adapters.entries()) {
      const shouldShow = Boolean(safeCall(`overlay:${id}:shouldShow`, () => adapter.shouldShow(), false));
      if (!shouldShow) continue;
      const mounted = Boolean(safeCall(`overlay:${id}:isActiveMounted`, () => (adapter.isActiveMounted ? adapter.isActiveMounted() : adapter.isMounted()), false));
      if (!mounted) continue;
      const rect = safeCall(`overlay:${id}:rect`, () => (adapter.getRect ? adapter.getRect() : getContentAreaRect()), null);
      if (!rect || rect.width < 50 || rect.height < 50) continue;
      const extra = adapter.getSigExtra ? String(safeCall(`overlay:${id}:sig`, () => adapter.getSigExtra(), "") || "") : "";
      const sig = `1|${rect.x}|${rect.y}|${rect.width}|${rect.height}${extra ? `|${extra}` : ""}`;
      if (forceSync || sig !== sigCache.get(id)) {
        sigCache.set(id, sig);
        logInfo(`OVERLAY:${id}`, `show ${rect.width}x${rect.height}@${rect.x},${rect.y}`);
        safeCall(`overlay:${id}:show`, () => adapter.onShow(rect, forceSync));
      }
    }
  }

  function open(id, opts = {}) {
    const adapter = adapters.get(id);
    if (!adapter) return;
    const forceSync = Boolean(opts && opts.forceSync);

    for (const [otherId, other] of adapters.entries()) {
      if (otherId === id) continue;
      const mounted = Boolean(safeCall(`overlay:${otherId}:isMounted`, () => other.isMounted(), false));
      if (mounted && (forceSync || sigCache.get(otherId) !== "0")) {
        sigCache.set(otherId, "0");
        safeCall(`overlay:${otherId}:hide`, () => other.onHide(forceSync));
      }
    }

    const shouldShow = Boolean(safeCall(`overlay:${id}:shouldShow`, () => adapter.shouldShow(), false));
    if (!shouldShow) {
      syncAll(forceSync);
      return;
    }
    const mounted = Boolean(safeCall(`overlay:${id}:isActiveMounted`, () => (adapter.isActiveMounted ? adapter.isActiveMounted() : adapter.isMounted()), false));
    const anyMounted = Boolean(safeCall(`overlay:${id}:isMounted`, () => adapter.isMounted(), false));
    const loading = Boolean(adapter.isLoading ? safeCall(`overlay:${id}:loading`, () => adapter.isLoading(), false) : false);
    if (!mounted && !loading) {
      const rect = safeCall(`overlay:${id}:rect`, () => (adapter.getRect ? adapter.getRect() : getContentAreaRect()), null);
      if (!rect || rect.width < 50 || rect.height < 50) return;
      if (anyMounted) {
        logInfo(`OVERLAY:${id}`, "hide-before-open");
        safeCall(`overlay:${id}:hide`, () => adapter.onHide(true));
      }
      sigCache.set(id, "");
      logInfo(`OVERLAY:${id}`, `open ${rect.width}x${rect.height}@${rect.x},${rect.y}`);
      safeCall(`overlay:${id}:open`, () => adapter.onOpen(rect, opts));
      return;
    }
    syncAll(forceSync);
  }

  function syncOne(id, opts = {}) {
    if (opts && opts.openIfNeeded) {
      open(id, opts);
    } else {
      syncAll(Boolean(opts && opts.forceSync));
    }
  }

  return { register, invalidate, hideOthers, syncAll, open, syncOne };
}
