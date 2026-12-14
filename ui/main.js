import "./core/data.js";
import "./core/views_registry.js";
import { tauriInvoke, tauriListen, uiTrace } from "./core/tauri.js";
import { bus, createEventBus } from "./core/events.js";
import { safeCall, safeRender } from "./core/module_boundary.js";
import { createOverlayManager, getContentAreaRect } from "./core/overlay_manager.js";
import { logInfo, logWarn, logError } from "./core/logger.js";

window.__SP_CORE__ = {
  tauriInvoke,
  tauriListen,
  uiTrace,
  bus,
  createEventBus,
  safeCall,
  safeRender,
  createOverlayManager,
  getContentAreaRect,
  logInfo,
  logWarn,
  logError,
};

import "./app.js";
