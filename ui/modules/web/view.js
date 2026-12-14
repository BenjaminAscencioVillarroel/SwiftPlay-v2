import { esc, delayStyle, cardAnimClass } from "../../core/view_helpers.js";

export function renderWeb(state, animate = false) {
  const tabs = Array.isArray(state.webTabs) && state.webTabs.length
    ? state.webTabs
    : [{ slot: 0, url: "", title: "", input: "", mounted: false, loading: false, error: "", viewHome: true }];
  const activeTab = tabs.find((t) => t.slot === state.activeWebTabSlot) || tabs[0];

  const hostOf = (rawUrl) => {
    try {
      return new URL(rawUrl).hostname.replace(/^www\./i, "");
    } catch {
      return rawUrl || "";
    }
  };

  const tabLabel = (t) => {
    const title = (t.title || "").trim();
    if (title) return title;
    if (t.url) return hostOf(t.url);
    return "Nueva pestaña";
  };

  const tabstripHtml = `
    <div class="web-tabstrip">
      ${[0, 1, 2]
        .map((slot) => {
          const t = tabs.find((x) => x.slot === slot);
          if (!t) {
            return `
              <button class="web-tab-empty" type="button" data-action="web-tab-new" data-slot="${slot}" title="Abrir pestaña ${slot + 1} de 3">
                <span>+</span>
                <span>Nueva pestaña</span>
              </button>`;
          }
          const isActive = t.slot === activeTab.slot;
          const indCls = t.loading ? "is-loading" : t.mounted ? "is-live" : "";
          const lbl = tabLabel(t);
          return `
            <div class="web-tab ${isActive ? "active" : ""}" data-action="web-tab-select" data-slot="${t.slot}" title="${esc(t.url || lbl)}">
              <span class="web-tab-ind ${indCls}"></span>
              <span class="web-tab-title">${esc(lbl)}</span>
              <button class="web-tab-close" type="button" data-action="web-tab-close" data-slot="${t.slot}" title="Cerrar pestaña">✕</button>
            </div>`;
        })
        .join("")}
      <div class="web-load-bar ${activeTab.loading && !activeTab.viewHome ? "active" : ""}" id="web-load-bar"></div>
    </div>`;

  let stageHtml = "";
  if (!activeTab.viewHome && activeTab.mounted) {
    stageHtml = `<div class="web-stage" id="web-host-slot"></div>`;
  } else if (!activeTab.viewHome && activeTab.loading) {
    stageHtml = `
      <div class="web-stage" id="web-host-slot">
        <div class="dc-setup-wrap">
          <div class="dc-setup-card" style="text-align:center;align-items:center;gap:12px">
            <div class="spinner-ring"></div>
            <div style="font-size:15px;font-weight:700">Abriendo web...</div>
            <div style="font-size:12.5px;color:var(--muted);max-width:380px">
              Pestaña ${activeTab.slot + 1} de 3 · sesiones persistentes y reposo automático en segundo plano.
            </div>
          </div>
        </div>
      </div>`;
  } else {
    const bookmarks = Array.isArray(state.webBookmarks) ? state.webBookmarks : [];
    const bgTabs = tabs.filter((t) => t.mounted && t.slot !== activeTab.slot);

    const bmHtml = bookmarks.length
      ? `<div class="web-favs-row">
          ${bookmarks
            .map((b, idx) => {
              const host = hostOf(b.url);
              const letter = (b.title || host || "W").trim().charAt(0).toUpperCase();
              return `
                <div class="web-card web-card-fav ${cardAnimClass(animate)}" ${delayStyle(85 + Math.min(idx, 12) * 35, animate)} data-action="web-open-url" data-url="${esc(b.url)}" title="${esc(b.url)}">
                  <div class="web-card-badge">${esc(letter)}</div>
                  <div class="web-card-info">
                    <div class="web-card-title">${esc(b.title || host)}</div>
                    <div class="web-card-host">${esc(host)}</div>
                  </div>
                  <button class="web-card-del" type="button" data-action="web-remove-bookmark" data-index="${idx}" title="Quitar de favoritos">✕</button>
                </div>`;
            })
            .join("")}
        </div>`
      : `<div class="web-empty ${cardAnimClass(animate)}" ${delayStyle(85, animate)}>Aún no tienes favoritos. Abre una web y presiona <strong>★</strong> arriba para fijarla aquí.</div>`;

    const bgTabsDelayBase = 110 + Math.min(bookmarks.length, 6) * 25;
    const bgTabsHtml = bgTabs.length
      ? `<div class="web-section">
          <div class="web-section-head ${cardAnimClass(animate)}" ${delayStyle(bgTabsDelayBase, animate)}>
            <span class="web-section-title">Pestañas en pausa</span>
            <span class="web-section-count">${bgTabs.length}</span>
          </div>
          <div class="web-favs-row">
            ${bgTabs
              .map((t, tIdx) => {
                const host = hostOf(t.url);
                const title = tabLabel(t);
                const letter = title.charAt(0).toUpperCase();
                return `
                  <div class="web-card web-card-fav ${cardAnimClass(animate)}" ${delayStyle(bgTabsDelayBase + 25 + Math.min(tIdx, 6) * 35, animate)} data-action="web-resume" data-slot="${t.slot}" title="${esc(t.url)}">
                    <div class="web-card-badge web-card-badge-tab">${esc(letter)}</div>
                    <div class="web-card-info">
                      <div class="web-card-title">${esc(title)}</div>
                      <div class="web-card-host">${esc(host || "En pausa")}</div>
                    </div>
                  </div>`;
              })
              .join("")}
          </div>
        </div>`
      : "";

    stageHtml = `
      <div class="web-stage web-stage-home" id="web-host-slot">
        <div class="web-stage-status ${cardAnimClass(animate)}" ${delayStyle(0, animate)}>
          ${activeTab.mounted
            ? `<button class="web-resume-pill" type="button" data-action="web-resume" data-slot="${activeTab.slot}">▶ Volver a ${esc(tabLabel(activeTab))}</button>`
            : `<span class="dc-status-pill">Apagado · 0 MB</span>`}
        </div>

        <div class="web-home-center">
          <form class="web-home-search ${cardAnimClass(animate)}" ${delayStyle(25, animate)} id="web-home-form">
            <div class="web-home-input-wrap">
              <svg class="web-search-ico" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="11" cy="11" r="7"/><path d="M20 20l-3.5-3.5"/></svg>
              <input
                id="web-home-input"
                class="web-home-input"
                type="text"
                value=""
                placeholder="Buscar en Google o escribir URL..."
                autocomplete="off"
              />
            </div>
          </form>

          ${activeTab.error ? `<div style="font-size:12px;color:#FF6B81">${esc(activeTab.error)}</div>` : ""}

          <div class="web-divider ${cardAnimClass(animate)}" ${delayStyle(45, animate)}></div>

          <div class="web-section">
            <div class="web-section-head ${cardAnimClass(animate)}" ${delayStyle(60, animate)}>
              <span class="web-section-title">★ Favoritos (${bookmarks.length})</span>
            </div>
            ${bmHtml}
          </div>

          ${bgTabsHtml}
        </div>
      </div>`;
  }

  return `<div class="web-shell">${tabstripHtml}${stageHtml}</div>`;
}
