import { uiTrace } from "./tauri.js";

/**
 * EventBus desacoplado con aislamiento try/catch por suscriptor.
 */
export function createEventBus() {
  const listeners = new Map();

  function on(event, fn) {
    if (!event || typeof fn !== "function") return () => {};
    let set = listeners.get(event);
    if (!set) {
      set = new Set();
      listeners.set(event, set);
    }
    set.add(fn);
    return () => off(event, fn);
  }

  function off(event, fn) {
    const set = listeners.get(event);
    if (!set) return;
    set.delete(fn);
    if (set.size === 0) listeners.delete(event);
  }

  function emit(event, payload) {
    const set = listeners.get(event);
    if (!set || set.size === 0) return;
    for (const fn of Array.from(set)) {
      try {
        fn(payload);
      } catch (err) {
        uiTrace(`BUS_ERR(${event}): ${err && err.message ? err.message : String(err || "")}`);
      }
    }
  }

  return { on, off, emit };
}

export const bus = createEventBus();
