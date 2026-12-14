import { tauriInvoke } from "../../core/tauri.js";
import { logInfo, logError } from "../../core/logger.js";

export function platIdToTicketArea(id) {
  const map = {
    youtube: "YouTube",
    ytmusic: "YT Music",
    kick: "Kick",
    twitch: "Twitch",
    discord: "Discord",
    gemini: "Gemini",
    web: "Web",
    watchparty: "WatchParty",
  };
  return map[id] || "General";
}

export function formatNowTicketStamp() {
  const d = new Date();
  const pad = (n) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

export function createTicketsController({ state, renderRail, renderTopBar, renderContent }) {
  function nextTicketId(items) {
    const rawAuthor = String((state.tickets && state.tickets.authorName) || "SP").trim();
    const parts = rawAuthor.split(/\s+/).filter(Boolean);
    const initials = (parts.length >= 2
      ? `${parts[0][0]}${parts[1][0]}`
      : rawAuthor.slice(0, 2)
    ).toUpperCase().replace(/[^A-Z0-9]/g, "") || "SP";
    const stamp = Math.floor(Date.now() / 1000).toString(36).toUpperCase().slice(-4);
    const rand = Math.floor(Math.random() * 1296).toString(36).toUpperCase().padStart(2, "0");
    let candidate = `T-${initials}-${stamp}${rand}`;
    const used = new Set((items || []).map((t) => String(t.id || "").trim()));
    while (used.has(candidate)) {
      const r2 = Math.floor(Math.random() * 1296).toString(36).toUpperCase().padStart(2, "0");
      candidate = `T-${initials}-${stamp}${r2}`;
    }
    return candidate;
  }

  async function ensureTicketsLoaded(force = false, syncRemote = false) {
    if (state.tickets.loading || (state.tickets.loaded && !force && !syncRemote)) return;
    state.tickets.loading = true;
    state.tickets.error = "";
    if (state.platform === "tickets" && !state.playerOpen) {
      renderContent(false);
    }
    try {
      const res = await tauriInvoke(syncRemote ? "tickets_sync" : "tickets_list");
      if (res) {
        if (res.file_path) state.tickets.filePath = res.file_path;
        if (res.author_name) state.tickets.authorName = res.author_name;
        if (typeof res.remote_synced === "boolean") state.tickets.remoteSynced = res.remote_synced;
        if (res.remote_status) state.tickets.remoteStatus = res.remote_status;
        if (Array.isArray(res.items)) state.tickets.items = res.items;
        if (Array.isArray(res.contributors)) state.tickets.contributors = res.contributors;
      }
      state.tickets.loaded = true;
      logInfo("TICKETS", `loaded sync=${Boolean(syncRemote)} count=${(state.tickets.items || []).length}`);
    } catch (err) {
      logError("TICKETS", `load_err sync=${Boolean(syncRemote)} err=${String(err || "")}`);
      state.tickets.error = String(err || "No se pudieron cargar los tickets.");
    } finally {
      state.tickets.loading = false;
      renderRail();
      if (state.platform === "tickets" && !state.playerOpen) {
        renderTopBar();
        renderContent(false);
      }
    }
  }

  async function persistTicketsList(nextItems, deletedIds = []) {
    state.tickets.error = "";
    state.tickets.items = nextItems;
    state.tickets.loading = true;
    renderRail();
    if (state.platform === "tickets" && !state.playerOpen) {
      renderTopBar();
      renderContent(false);
    }
    try {
      const res = await tauriInvoke("tickets_save", {
        items: nextItems,
        deletedIds: Array.isArray(deletedIds) && deletedIds.length ? deletedIds : null,
      });
      if (res) {
        if (res.file_path) state.tickets.filePath = res.file_path;
        if (res.author_name) state.tickets.authorName = res.author_name;
        if (typeof res.remote_synced === "boolean") state.tickets.remoteSynced = res.remote_synced;
        if (res.remote_status) state.tickets.remoteStatus = res.remote_status;
        state.tickets.items = Array.isArray(res.items) ? res.items : nextItems;
        if (Array.isArray(res.contributors)) state.tickets.contributors = res.contributors;
      }
      state.tickets.loaded = true;
      logInfo("TICKETS", `saved count=${(state.tickets.items || []).length} deleted=${(deletedIds || []).length}`);
    } catch (err) {
      logError("TICKETS", `save_err err=${String(err || "")}`);
      state.tickets.error = String(err || "No se pudo guardar TICKETS.md.");
    } finally {
      state.tickets.loading = false;
      renderRail();
      if (state.platform === "tickets" && !state.playerOpen) {
        renderTopBar();
        renderContent(false);
      }
    }
  }

  function handleTicketClick(e) {
    const tkFilterBtn = e.target.closest("[data-ticket-filter]");
    if (tkFilterBtn) {
      state.tickets.filter = tkFilterBtn.dataset.ticketFilter || "pending";
      renderContent(false);
      return true;
    }

    const tkToggleBtn = e.target.closest("[data-ticket-toggle]");
    if (tkToggleBtn) {
      const tid = tkToggleBtn.dataset.ticketToggle;
      const stamp = formatNowTicketStamp();
      const nowMs = Date.now();
      const nextList = (state.tickets.items || []).map((item) => {
        if (item.id !== tid) return item;
        const willResolve = item.status !== "resolved";
        return {
          ...item,
          status: willResolve ? "resolved" : "pending",
          resolved_at: willResolve ? stamp : "",
          updated_at_ms: nowMs,
        };
      });
      persistTicketsList(nextList);
      return true;
    }

    const tkEditBtn = e.target.closest("[data-ticket-edit]");
    if (tkEditBtn) {
      const tid = tkEditBtn.dataset.ticketEdit;
      const found = (state.tickets.items || []).find((x) => x.id === tid);
      if (found) {
        state.tickets.editingId = found.id;
        state.tickets.draft = {
          title: found.title || "",
          description: found.description || "",
          kind: found.kind || "bug",
          platform: found.platform || "General",
          priority: found.priority || "normal",
          assignee: found.assignee || "",
        };
        renderContent(false);
        const inp = document.getElementById("tk-title-input");
        if (inp) inp.focus();
      }
      return true;
    }

    const tkDelBtn = e.target.closest("[data-ticket-delete]");
    if (tkDelBtn) {
      const tid = tkDelBtn.dataset.ticketDelete;
      if (state.tickets.editingId === tid) {
        state.tickets.editingId = "";
      }
      const nextList = (state.tickets.items || []).filter((x) => x.id !== tid);
      persistTicketsList(nextList, [tid]);
      return true;
    }

    return false;
  }

  return {
    platIdToTicketArea,
    formatNowTicketStamp,
    nextTicketId,
    ensureTicketsLoaded,
    persistTicketsList,
    handleTicketClick,
  };
}
