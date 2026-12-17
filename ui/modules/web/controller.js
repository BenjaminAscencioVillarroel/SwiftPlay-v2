import { tauriInvoke } from "../../core/tauri.js";
import { getContentAreaRect } from "../../core/overlay_manager.js";
import { logInfo, logError } from "../../core/logger.js";

export function createWebTab(slot) {
  return {
    slot,
    url: "",
    title: "",
    input: "",
    mounted: false,
    loading: false,
    error: "",
    viewHome: true,
  };
}

export function createWebController({
  state,
  overlayManager,
  renderTopBar,
  renderContent,
  renderAll,
  renderModal,
  scheduleSaveState,
}) {
  function activeWebTab() {
    return (
      state.webTabs.find((t) => t.slot === state.activeWebTabSlot) ||
      state.webTabs[0] ||
      null
    );
  }

  function getWebTab(slot) {
    const n = Number(slot);
    return state.webTabs.find((t) => t.slot === n) || null;
  }

  function anyWebMounted() {
    return state.webTabs.some((t) => t.mounted);
  }

  function nextFreeWebSlot() {
    return [0, 1, 2].find((s) => !state.webTabs.some((t) => t.slot === s));
  }

  function getWebRect() {
    const slotEl = document.getElementById("web-host-slot");
    if (slotEl) {
      const r = slotEl.getBoundingClientRect();
      if (r.width >= 50 && r.height >= 50) {
        return {
          x: Math.max(0, Math.round(r.left)),
          y: Math.max(0, Math.round(r.top)),
          width: Math.max(0, Math.round(r.width)),
          height: Math.max(0, Math.round(r.height)),
        };
      }
    }
    const base = getContentAreaRect();
    return {
      x: base.x,
      y: base.y + 30,
      width: base.width,
      height: Math.max(0, base.height - 30),
    };
  }

  function webTabDisplayLabel(tab) {
    if (!tab) return "Nueva pestaña";
    const t = (tab.title || "").trim();
    if (t) return t;
    if (tab.url) {
      try {
        return new URL(tab.url).hostname.replace(/^www\./i, "");
      } catch (_) {
        return tab.url;
      }
    }
    return "Nueva pestaña";
  }

  function updateWebLoadingUi() {
    if (state.platform !== "web") return;
    const active = activeWebTab();
    const reloadBtn = document.querySelector('[data-action="web-reload"]');
    if (reloadBtn) reloadBtn.classList.toggle("spinning", Boolean(active && active.loading));
    const loadBar = document.getElementById("web-load-bar");
    if (loadBar) {
      loadBar.classList.toggle("active", Boolean(active && active.loading && !active.viewHome));
    }
    document.querySelectorAll(".web-tab[data-slot]").forEach((el) => {
      const t = getWebTab(el.dataset.slot);
      const ind = el.querySelector(".web-tab-ind");
      if (ind && t) {
        ind.className = `web-tab-ind ${t.loading ? "is-loading" : t.mounted ? "is-live" : ""}`;
      }
    });
  }

  function updateWebTabTitleDom(tab) {
    if (state.platform !== "web" || !tab) return;
    const labelEl = document.querySelector(`.web-tab[data-slot="${tab.slot}"] .web-tab-title`);
    if (labelEl) labelEl.textContent = webTabDisplayLabel(tab);
  }

  function resolveWebTarget(raw) {
    const q = String(raw || "").trim();
    if (!q) return "";
    if (/^https?:\/\//i.test(q)) return q;
    if (!/\s/.test(q) && (/^localhost(:\d+)?(\/|$)/i.test(q) || /^(\d{1,3}\.){3}\d{1,3}/.test(q) || /\.[a-z]{2,}(\/|$)/i.test(q))) {
      return `https://${q}`;
    }
    return `https://www.google.com/search?q=${encodeURIComponent(q)}`;
  }

  function normalizeWebHistoryKey(rawUrl) {
    try {
      const u = new URL(rawUrl);
      if (u.hostname.includes("google.") && u.pathname === "/search") return "";
      if (u.hostname.startsWith("accounts.google.")) return "";
      return `${u.origin}${u.pathname}`.replace(/\/+$/, "");
    } catch {
      return "";
    }
  }

  function recordWebHistory(url, title) {
    if (!url || !/^https?:\/\//i.test(url)) return;
    const key = normalizeWebHistoryKey(url);
    if (!key) return;
    let fallbackHost = url;
    try {
      fallbackHost = new URL(url).hostname.replace(/^www\./i, "");
    } catch (_) {}
    const cleanTitle = (title || "").trim() || fallbackHost;
    const list = Array.isArray(state.webHistory) ? state.webHistory.slice() : [];
    const filtered = list.filter((item) => normalizeWebHistoryKey(item.url) !== key);
    filtered.unshift({ title: cleanTitle, url, visited_at: Math.floor(Date.now() / 1000) });
    state.webHistory = filtered.slice(0, 15);
    scheduleSaveState();
  }

  function syncWebOverlay(openIfNeeded = false, initialUrl = "", forceSync = false) {
    overlayManager.syncOne("web", { openIfNeeded, initialUrl, forceSync });
  }

  function openWebUrl(raw) {
    const target = resolveWebTarget(raw);
    if (!target) return;
    let tab = activeWebTab();
    if (!tab) {
      tab = createWebTab(0);
      state.webTabs = [tab];
      state.activeWebTabSlot = 0;
    }
    logInfo("WEB", `open_url slot=${tab.slot} mounted=${Boolean(tab.mounted)} target=${target}`);
    tab.error = "";
    tab.url = target;
    tab.input = target;
    tab.viewHome = false;
    if (!tab.mounted) {
      syncWebOverlay(true, target);
    } else {
      tab.loading = true;
      renderTopBar();
      renderContent(false);
      updateWebLoadingUi();
      requestAnimationFrame(() => syncWebOverlay(false));
      tauriInvoke("web_navigate", { tabId: tab.slot, url: target }).catch((err) => {
        logError("WEB", `navigate_err slot=${tab.slot} err=${String(err || "")}`);
        tab.loading = false;
        tab.error = String(err || "No se pudo navegar");
        tab.viewHome = true;
        if (state.platform === "web") renderAll(false);
      });
    }
  }

  overlayManager.register("web", {
    shouldShow: () => {
      const tab = activeWebTab();
      return (
        state.platform === "web" &&
        !state.playerOpen &&
        !state.modal &&
        !state.userMenuOpen &&
        !state.fullscreen &&
        Boolean(tab) &&
        !tab.viewHome
      );
    },
    isMounted: () => anyWebMounted(),
    isActiveMounted: () => {
      const tab = activeWebTab();
      return Boolean(tab && tab.mounted);
    },
    isLoading: () => {
      const tab = activeWebTab();
      return Boolean(tab && tab.loading);
    },
    getRect: () => getWebRect(),
    getSigExtra: () => {
      const tab = activeWebTab();
      return tab ? String(tab.slot) : "";
    },
    onOpen: (rect, opts) => {
      const tab = activeWebTab();
      if (!tab) return;
      const initialUrl = (opts && opts.initialUrl) || "";
      tab.loading = true;
      tab.error = "";
      renderTopBar();
      if (state.platform === "web") renderContent(false);
      const openingSlot = tab.slot;
      logInfo("WEB", `web_open slot=${openingSlot}`);
      tauriInvoke("web_open", {
        tabId: openingSlot,
        url: initialUrl || tab.url || null,
        ...rect,
        visible: true,
      })
        .then(() => {
          const cur = getWebTab(openingSlot);
          if (!cur) return;
          cur.mounted = true;
          cur.loading = false;
          overlayManager.invalidate("web");
          renderTopBar();
          if (state.platform === "web") {
            renderContent(false);
            updateWebLoadingUi();
          }
          requestAnimationFrame(() => overlayManager.syncAll(true));
        })
        .catch((err) => {
          logError("WEB", `web_open_err slot=${openingSlot} err=${String(err || "")}`);
          const cur = getWebTab(openingSlot);
          if (!cur) return;
          cur.loading = false;
          cur.mounted = false;
          cur.viewHome = true;
          overlayManager.invalidate("web");
          cur.error = String(err || "No se pudo abrir la web");
          if (state.platform === "web") renderAll(false);
        });
    },
    onShow: (rect) => {
      const tab = activeWebTab();
      if (!tab || !tab.mounted) {
        if (anyWebMounted()) {
          tauriInvoke("web_hide_all").catch(() => overlayManager.invalidate("web"));
        }
        return;
      }
      tauriInvoke("web_set_bounds", { tabId: tab.slot, ...rect, visible: true })
        .catch(() => overlayManager.invalidate("web"));
    },
    onHide: () => {
      if (!anyWebMounted()) return;
      tauriInvoke("web_hide_all").catch(() => overlayManager.invalidate("web"));
    },
  });

  function handleWebAction(act, actionEl, e) {
    if (act === "web-open-url") {
      const url = actionEl.dataset.url || "";
      if (url) openWebUrl(url);
      return true;
    }
    if (act === "web-open-from-history") {
      const url = actionEl.dataset.url || "";
      state.modal = null;
      renderModal();
      if (url) openWebUrl(url);
      return true;
    }
    if (act === "web-remove-history") {
      if (e) e.stopPropagation();
      const idx = Number(actionEl.dataset.index);
      if (Number.isInteger(idx) && idx >= 0 && Array.isArray(state.webHistory)) {
        state.webHistory.splice(idx, 1);
        scheduleSaveState();
        renderModal();
      }
      return true;
    }
    if (act === "web-clear-history") {
      state.webHistory = [];
      scheduleSaveState();
      renderModal();
      return true;
    }
    if (act === "web-tab-select") {
      const slot = Number(actionEl.dataset.slot);
      const tab = getWebTab(slot);
      if (!tab) return true;
      state.activeWebTabSlot = tab.slot;
      logInfo("WEB", `tab_select slot=${tab.slot} mounted=${Boolean(tab.mounted)} viewHome=${Boolean(tab.viewHome)}`);
      overlayManager.syncAll(true);
      renderTopBar();
      renderContent(Boolean(tab.viewHome));
      updateWebLoadingUi();
      requestAnimationFrame(() => overlayManager.syncAll(false));
      return true;
    }
    if (act === "web-tab-new") {
      if (state.webTabs.length >= 3) return true;
      const reqSlot = actionEl.dataset.slot !== undefined ? Number(actionEl.dataset.slot) : undefined;
      const slot = (reqSlot !== undefined && [0, 1, 2].includes(reqSlot) && !getWebTab(reqSlot))
        ? reqSlot
        : nextFreeWebSlot();
      if (slot === undefined) return true;
      state.webTabs.push(createWebTab(slot));
      state.webTabs.sort((a, b) => a.slot - b.slot);
      state.activeWebTabSlot = slot;
      logInfo("WEB", `tab_new slot=${slot}`);
      overlayManager.syncAll(true);
      renderTopBar();
      renderContent(true);
      return true;
    }
    if (act === "web-tab-close") {
      if (e) e.stopPropagation();
      const slot = Number(actionEl.dataset.slot);
      const idx = state.webTabs.findIndex((t) => t.slot === slot);
      if (idx < 0) return true;
      const tab = state.webTabs[idx];
      logInfo("WEB", `tab_close slot=${slot} mounted=${Boolean(tab.mounted)}`);
      if (tab.mounted) {
        tauriInvoke("web_close_tab", { tabId: slot }).catch(() => {});
      }
      if (state.webTabs.length === 1) {
        state.webTabs[0] = createWebTab(slot);
        state.activeWebTabSlot = slot;
      } else {
        state.webTabs.splice(idx, 1);
        if (state.activeWebTabSlot === slot) {
          const next = state.webTabs[Math.min(idx, state.webTabs.length - 1)];
          state.activeWebTabSlot = next.slot;
        }
      }
      overlayManager.syncAll(true);
      renderTopBar();
      renderContent(Boolean(activeWebTab() && activeWebTab().viewHome));
      updateWebLoadingUi();
      requestAnimationFrame(() => overlayManager.syncAll(false));
      return true;
    }
    if (act === "web-back") {
      const tab = activeWebTab();
      if (tab && tab.mounted) {
        if (tab.viewHome) {
          tab.viewHome = false;
          renderTopBar();
          renderContent(false);
          updateWebLoadingUi();
          requestAnimationFrame(() => overlayManager.syncAll(true));
        }
        tauriInvoke("web_back", { tabId: tab.slot }).catch(() => {});
      }
      return true;
    }
    if (act === "web-forward") {
      const tab = activeWebTab();
      if (tab && tab.mounted) {
        if (tab.viewHome) {
          tab.viewHome = false;
          renderTopBar();
          renderContent(false);
          updateWebLoadingUi();
          requestAnimationFrame(() => overlayManager.syncAll(true));
        }
        tauriInvoke("web_forward", { tabId: tab.slot }).catch(() => {});
      }
      return true;
    }
    if (act === "web-reload") {
      const tab = activeWebTab();
      if (tab && (tab.mounted || tab.loading)) {
        tab.loading = true;
        updateWebLoadingUi();
        tauriInvoke("web_reload", { tabId: tab.slot }).catch(() => {});
      }
      return true;
    }
    if (act === "web-home") {
      const tab = activeWebTab();
      if (tab) {
        tab.viewHome = true;
        logInfo("WEB", `tab_home slot=${tab.slot}`);
        overlayManager.syncAll(true);
        renderTopBar();
        renderContent(true);
      }
      return true;
    }
    if (act === "web-resume") {
      const targetSlot = actionEl.dataset.slot !== undefined
        ? Number(actionEl.dataset.slot)
        : state.activeWebTabSlot;
      const tab = getWebTab(targetSlot);
      if (tab && tab.mounted) {
        state.activeWebTabSlot = tab.slot;
        tab.viewHome = false;
        logInfo("WEB", `tab_resume slot=${tab.slot}`);
        renderTopBar();
        renderContent(false);
        updateWebLoadingUi();
        requestAnimationFrame(() => overlayManager.syncAll(true));
      }
      return true;
    }
    if (act === "web-hibernate") {
      logInfo("WEB", "hibernate");
      overlayManager.invalidate("web");
      tauriInvoke("web_hibernate").catch(() => {});
      state.webTabs = [createWebTab(0)];
      state.activeWebTabSlot = 0;
      renderTopBar();
      renderContent(true);
      return true;
    }
    if (act === "web-toggle-bookmark") {
      const tab = activeWebTab();
      if (!tab || !tab.url) return true;
      const list = Array.isArray(state.webBookmarks) ? state.webBookmarks.slice() : [];
      const idx = list.findIndex((b) => b.url === tab.url);
      if (idx >= 0) {
        list.splice(idx, 1);
      } else {
        let host = tab.url;
        try { host = new URL(tab.url).hostname.replace(/^www\./i, ""); } catch (_) {}
        list.unshift({
          title: (tab.title || "").trim() || host,
          url: tab.url,
          added_at: Math.floor(Date.now() / 1000),
        });
      }
      state.webBookmarks = list.slice(0, 40);
      scheduleSaveState();
      renderTopBar();
      if (tab.viewHome) renderContent(false);
      return true;
    }
    if (act === "web-remove-bookmark") {
      if (e) e.stopPropagation();
      const idx = Number(actionEl.dataset.index);
      if (Number.isInteger(idx) && idx >= 0 && Array.isArray(state.webBookmarks)) {
        state.webBookmarks.splice(idx, 1);
        scheduleSaveState();
        renderContent(false);
      }
      return true;
    }
    return false;
  }

  return {
    createWebTab,
    activeWebTab,
    getWebTab,
    anyWebMounted,
    nextFreeWebSlot,
    getWebRect,
    webTabDisplayLabel,
    updateWebLoadingUi,
    updateWebTabTitleDom,
    resolveWebTarget,
    normalizeWebHistoryKey,
    recordWebHistory,
    openWebUrl,
    syncWebOverlay,
    handleWebAction,
  };
}
