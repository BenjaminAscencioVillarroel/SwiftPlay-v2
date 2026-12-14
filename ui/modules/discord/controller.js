import { tauriInvoke } from "../../core/tauri.js";
import { getContentAreaRect } from "../../core/overlay_manager.js";
import { logInfo, logError } from "../../core/logger.js";

export function createDiscordController({
  state,
  overlayManager,
  ensureDiscordEventListeners,
  isServiceEnabled,
  renderTopBar,
  renderContent,
  renderAll,
}) {
  overlayManager.register("discord", {
    shouldShow: () =>
      state.platform === "discord" &&
      !state.playerOpen &&
      !state.modal &&
      !state.userMenuOpen &&
      !state.fullscreen &&
      !state.discordHibernated,
    isMounted: () => Boolean(state.discordMounted),
    isLoading: () => Boolean(state.discordLoading),
    getRect: () => getContentAreaRect(),
    onOpen: (rect) => {
      ensureDiscordEventListeners();
      state.discordLoading = true;
      state.discordError = "";
      renderTopBar();
      if (state.platform === "discord") renderContent(false);
      logInfo("DISCORD", "open_start");
      tauriInvoke("discord_open", { ...rect, visible: true })
        .then(() => {
          state.discordLoading = false;
          state.discordMounted = true;
          overlayManager.invalidate("discord");
          renderTopBar();
          logInfo("DISCORD", "open_ok");
          requestAnimationFrame(() => overlayManager.syncAll(false));
        })
        .catch((err) => {
          logError("DISCORD", `open_err err=${String(err || "")}`);
          state.discordLoading = false;
          state.discordMounted = false;
          overlayManager.invalidate("discord");
          state.discordError = String(err || "No se pudo abrir Discord");
          if (state.platform === "discord") renderAll(false);
        });
    },
    onShow: (rect) => {
      ensureDiscordEventListeners();
      tauriInvoke("discord_set_bounds", { ...rect, visible: true })
        .then((ok) => {
          if (ok === false) {
            state.discordMounted = false;
            state.discordLoading = false;
            overlayManager.invalidate("discord");
            overlayManager.open("discord");
          }
        })
        .catch(() => overlayManager.invalidate("discord"));
    },
    onHide: () => {
      tauriInvoke("discord_set_bounds", { x: 0, y: 0, width: 100, height: 100, visible: false })
        .catch(() => overlayManager.invalidate("discord"));
    },
  });

  function syncDiscordOverlay(openIfNeeded = false, forceSync = false) {
    overlayManager.syncOne("discord", { openIfNeeded, forceSync });
  }

  function autoConnectDiscordBackground() {
    if (!isServiceEnabled("discord") || !state.discordAutoConnect || state.discordMounted || state.discordLoading || state.discordHibernated) {
      return;
    }
    ensureDiscordEventListeners();
    const shouldShowNow =
      state.platform === "discord" &&
      !state.playerOpen &&
      !state.modal &&
      !state.userMenuOpen &&
      !state.fullscreen;
    const rect = shouldShowNow ? getContentAreaRect() : { x: 0, y: 0, width: 800, height: 600 };
    state.discordLoading = true;
    state.discordError = "";
    if (state.platform === "discord") renderTopBar();
    logInfo("DISCORD", `autoconnect visible=${shouldShowNow}`);
    tauriInvoke("discord_open", { ...rect, visible: shouldShowNow })
      .then(() => {
        state.discordLoading = false;
        state.discordMounted = true;
        overlayManager.invalidate("discord");
        renderTopBar();
        requestAnimationFrame(() => overlayManager.syncAll(false));
      })
      .catch((err) => {
        logError("DISCORD", `autoconnect_err err=${String(err || "")}`);
        state.discordLoading = false;
      });
  }

  function handleDiscordAction(act) {
    if (act === "discord-open") {
      logInfo("DISCORD", "action_open");
      state.discordHibernated = false;
      state.discordError = "";
      overlayManager.invalidate("discord");
      if (!state.discordMounted) {
        syncDiscordOverlay(true);
      } else {
        renderAll(false);
        requestAnimationFrame(() => syncDiscordOverlay(false, false));
      }
      return true;
    }
    if (act === "discord-hibernate") {
      logInfo("DISCORD", "action_hibernate");
      tauriInvoke("discord_hibernate").catch(() => {});
      state.discordLoading = false;
      state.discordMounted = false;
      state.discordHibernated = true;
      state.discordError = "";
      overlayManager.invalidate("discord");
      state.discordUnreadCount = 0;
      state.discordHasUnread = false;
      state.alerts.delete("discord");
      renderAll(false);
      return true;
    }
    if (act === "discord-reload") {
      logInfo("DISCORD", `action_reload mounted=${Boolean(state.discordMounted)}`);
      if (!state.discordMounted) {
        state.discordHibernated = false;
        state.discordError = "";
        overlayManager.invalidate("discord");
        syncDiscordOverlay(true);
      } else {
        tauriInvoke("discord_reload")
          .then((ok) => {
            if (ok === false) {
              state.discordMounted = false;
              state.discordHibernated = false;
              overlayManager.invalidate("discord");
              syncDiscordOverlay(true);
            }
          })
          .catch(() => {});
      }
      return true;
    }
    return false;
  }

  return {
    syncDiscordOverlay,
    autoConnectDiscordBackground,
    handleDiscordAction,
  };
}
