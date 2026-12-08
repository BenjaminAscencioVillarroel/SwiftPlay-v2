(function () {
  window.SP = window.SP || {};
  const SP = window.SP;

  function esc(str) {
    return String(str || "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  function initial(name) {
    const clean = (name || "?").trim();
    return clean ? clean[0].toUpperCase() : "?";
  }

  function delayStyle(ms, animate) {
    return animate ? `style="--delay:${ms}ms"` : "";
  }

  function cardAnimClass(animate) {
    return animate ? "cascade-item" : "";
  }

  function winControlsHtml() {
    return `<div class="win-controls">
      <button class="win-btn" data-win="min" title="Minimizar">—</button>
      <button class="win-btn" data-win="max" title="Maximizar o restaurar">▢</button>
      <button class="win-btn close" data-win="close" title="Cerrar">✕</button>
    </div>`;
  }

  function fmtViewers(v) {
    if (typeof v === "string") return v;
    const n = Number(v || 0);
    if (!Number.isFinite(n) || n <= 0) return "";
    if (n >= 10000) return `${(n / 1000).toFixed(1).replace(/\.0$/, "")}K`;
    if (n >= 1000) return `${(n / 1000).toFixed(1).replace(/\.0$/, "")}K`;
    return String(n);
  }

  function renderCardGrid(items, kind, state, animate, isFavFn, emptyMsg) {
    if (!items.length) {
      return `<div style="padding:48px 16px;text-align:center;color:var(--muted);font-size:14px;">${esc(emptyMsg || "No hay elementos para mostrar aquí todavía.")}</div>`;
    }
    return `<div class="grid-4">${items
      .map((item, idx) => {
        const col = idx % 4;
        const row = Math.floor(idx / 4);
        const delay = row * 80 + col * 40;
        const isLive = item.live !== undefined ? Boolean(item.live) : (kind === "twitch" || kind === "kick");
        const isStreamPlatform = kind === "twitch" || kind === "kick";
        const fav = isFavFn ? isFavFn(item.id) : false;
        const vStr = fmtViewers(item.viewers || item.viewsText);
        const badgeHtml = isStreamPlatform
          ? (isLive
            ? `<span class="thumb-badge live">● EN VIVO</span>${vStr ? `<span class="thumb-viewers">${esc(vStr)}</span>` : ""}`
            : `<span class="thumb-badge offline">DESCONECTADO</span>`)
          : isLive
            ? `<span class="thumb-badge live">● EN VIVO</span>${vStr ? `<span class="thumb-viewers">${esc(vStr)}</span>` : ""}`
            : (item.dur ? `<span class="thumb-badge">${esc(item.dur)}</span>` : "");

        const starBtn = isStreamPlatform
          ? `<button class="card-fav-btn ${fav ? "fav" : ""}" data-fav-id="${esc(item.id)}" data-fav-kind="${kind}" title="${fav ? "Quitar de favoritos" : "Agregar a favoritos"}">${fav ? "★" : "☆"}</button>`
          : "";

        const thumbImgHtml = item.thumbUrl
          ? `<img class="thumb-img" src="${esc(item.thumbUrl)}" alt="" loading="lazy" decoding="async" onerror="this.remove()" />`
          : "";
        const avatarImgHtml = item.avatarUrl
          ? `<img class="avatar-img" src="${esc(item.avatarUrl)}" alt="" loading="lazy" decoding="async" onerror="this.remove()" />`
          : "";
        const chanKey = item.channelId || item.login || item.author;
        const savedEntry = state.ytProgressMap && state.ytProgressMap[item.id];
        const savedPct = savedEntry && typeof savedEntry === "object" ? Number(savedEntry.pct || 0) : Number(savedEntry || 0);
        const watchedPct = kind === "video" && !isLive
          ? Math.max(Number(item.watchedPct || 0), savedPct)
          : 0;
        const progressHtml = watchedPct > 0
          ? `<div class="yt-thumb-progress"><span style="width:${Math.min(100, Math.round(watchedPct))}%"></span></div>`
          : "";

        return `
        <article class="media-card ${cardAnimClass(animate)}" ${delayStyle(delay, animate)} data-open-id="${esc(item.id)}" data-open-kind="${kind}">
          <div class="media-thumb">
            <div class="thumb-art" style="background:${esc(item.bg || "var(--surface1)")}">
              ${SP.platformIconSvg(kind === "video" ? "youtube" : kind, "#FFFFFF", 40)}
              ${thumbImgHtml}
            </div>
            ${badgeHtml}
            ${progressHtml}
          </div>
          <div class="media-meta">
            <div class="avatar-circle" data-channel="${esc(chanKey)}" data-channel-name="${esc(item.author)}" title="Ver canal">${esc(initial(item.author))}${avatarImgHtml}</div>
            <div class="media-info">
              <div class="media-title">${esc(item.title)}</div>
              <div class="media-sub">
                <span class="link-author" data-channel="${esc(chanKey)}" data-channel-name="${esc(item.author)}">${esc(item.author)}</span>${item.meta ? ` · ${esc(item.meta)}` : ""}
              </div>
            </div>
            ${starBtn}
          </div>
        </article>`;
      })
      .join("")}</div>`;
  }

  function renderPager(pageCount, currentPage, pageAttr) {
    let html = `<div class="pager-bar">`;
    for (let i = 0; i < pageCount; i++) {
      html += `<button class="page-btn ${i === currentPage ? "active" : ""}" ${pageAttr}="${i}">${i + 1}</button>`;
    }
    html += `</div>`;
    return html;
  }

  function renderResumeBanner(state, allowedKinds) {
    const res = state.resumeMedia;
    if (!res || !allowedKinds.includes(res.kind)) return "";
    const heading = res.kind === "music"
      ? "CONTINUAR ESCUCHANDO"
      : res.kind === "video"
        ? "CONTINUAR VIENDO"
        : "CONTINUAR VIENDO EN VIVO";
    return `
      <div class="resume-banner">
        <div style="display:flex;align-items:center;gap:12px;min-width:0">
          ${SP.platformIconSvg(res.kind === "video" ? "youtube" : res.kind === "music" ? "ytmusic" : res.kind, platLiveColor(res.kind), 24)}
          <div style="min-width:0">
            <div style="font-size:11.5px;color:var(--muted);font-weight:700">${heading}</div>
            <div style="font-size:13.5px;font-weight:700;color:var(--text);white-space:nowrap;overflow:hidden;text-overflow:ellipsis">${esc(res.title)} · <span style="font-weight:500;color:var(--muted)">${esc(res.author)}</span></div>
          </div>
        </div>
        <div style="display:flex;align-items:center;gap:8px;flex-shrink:0">
          <button class="subtab-pill active" data-action="resume-last-media">▶ Reanudar</button>
          <button class="subtab-pill" data-action="dismiss-resume-media" title="Ocultar">✕</button>
        </div>
      </div>`;
  }

  function fmtFollowers(n) {
    const v = Number(n || 0);
    if (!Number.isFinite(v) || v <= 0) return "";
    if (v >= 1000000) return `${(v / 1000000).toFixed(1).replace(/\.0$/, "")}M seguidores`;
    if (v >= 1000) return `${(v / 1000).toFixed(1).replace(/\.0$/, "")}K seguidores`;
    return `${v} seguidores`;
  }

  function platLiveColor(p) {
    if (p === "kick") return "#53FC18";
    if (p === "twitch") return "#9146FF";
    if (p === "youtube" || p === "video") return "#FF0033";
    return "var(--live)";
  }

  function formatSec(sec) {
    const s = Math.max(0, Math.floor(Number(sec || 0)));
    const h = Math.floor(s / 3600);
    const m = Math.floor((s % 3600) / 60);
    const rem = s % 60;
    const pad = (x) => String(x).padStart(2, "0");
    return h > 0 ? `${h}:${pad(m)}:${pad(rem)}` : `${m}:${pad(rem)}`;
  }

  function renderYtChannelCard(ch, state) {
    const av = ch.avatar_url
      ? `<img class="avatar-img" src="${esc(ch.avatar_url)}" alt="" loading="lazy" decoding="async" onerror="this.remove()" />`
      : "";
    const chFav = Boolean(state && Array.isArray(state.ytFavorites) && state.ytFavorites.some((f) => f.id === ch.id));
    return `
      <div class="channel-row-card" data-svc="youtube" data-channel="${esc(ch.id)}" data-channel-name="${esc(ch.title)}">
        <div class="channel-row-avatar">${esc(initial(ch.title))}${av}</div>
        <div class="channel-row-meta">
          <div class="channel-row-name">${esc(ch.title)}</div>
          <div class="channel-row-sub">${esc([ch.handle, ch.subscribers].filter(Boolean).join(" · ") || "Canal de YouTube")}</div>
        </div>
        <button class="card-fav-btn ${chFav ? "fav" : ""}" data-yt-fav-id="${esc(ch.id)}" data-yt-fav-name="${esc(ch.title)}" data-yt-fav-av="${esc(ch.avatar_url || "")}" title="${chFav ? "Quitar de favoritos" : "Seguir en Favoritos"}">${chFav ? "★" : "☆"}</button>
      </div>`;
  }

  function renderChannelBannerCard(ch, p, isFavFn) {
    const fav = isFavFn ? isFavFn(ch.id) : false;
    const fStr = fmtFollowers(ch.followers);
    const subParts = [];
    if (ch.live) subParts.push(`● En vivo (${fmtViewers(ch.viewers) || "0"})`);
    if (fStr) subParts.push(fStr);
    else if (!ch.live) subParts.push("Desconectado");
    const avatarHtml = ch.avatarUrl
      ? `<img class="avatar-img" src="${esc(ch.avatarUrl)}" alt="" loading="lazy" decoding="async" onerror="this.remove()" />`
      : "";
    return `
      <div class="channel-row-card" data-svc="${esc(p)}" data-channel="${esc(ch.login || ch.author)}">
        <div class="channel-row-avatar">${esc(initial(ch.author))}${avatarHtml}</div>
        <div class="channel-row-meta">
          <div class="channel-row-name">${esc(ch.author)}</div>
          <div class="channel-row-sub" style="color:${ch.live ? platLiveColor(p) : "var(--muted)"}">${esc(subParts.join(" · "))}</div>
        </div>
        <button class="card-fav-btn ${fav ? "fav" : ""}" data-fav-id="${esc(ch.id)}" data-fav-kind="${p}" title="Favorito">${fav ? "★" : "☆"}</button>
      </div>`;
  }

  function playPauseSvg(paused) {
    return paused
      ? `<svg width="14" height="14" viewBox="0 0 16 16" fill="currentColor" style="display:block;transform:translateX(1px)"><polygon points="3.5,2 13.5,8 3.5,14"/></svg>`
      : `<svg width="14" height="14" viewBox="0 0 16 16" fill="currentColor" style="display:block"><rect x="3" y="2.5" width="3.5" height="11" rx="1"/><rect x="9.5" y="2.5" width="3.5" height="11" rx="1"/></svg>`;
  }

  SP.playPauseSvg = playPauseSvg;

  SP.views = {
    winControlsHtml,

    renderVideoOrLive(state, animate) {
      const p = state.platform;
      const q = (state.searchQuery || "").trim().toLowerCase();

      if (state.channelView) {
        if (p === "youtube") {
          const ych = state.ytChannelData || {};
          const ch = ych.data;
          const activeTab = ych.tab || "videos";
          const list = ch ? (activeTab === "streams" ? ch.streams : ch.videos) : [];
          const avHtml = ch && ch.avatar_url
            ? `<img class="avatar-img" src="${esc(ch.avatar_url)}" alt="" loading="lazy" decoding="async" onerror="this.remove()" />`
            : "";
          const chName = (ch && ch.title) || state.ytChannelName || state.channelView;
          const ytFavId = (ch && ch.id) || (String(state.channelView || "").startsWith("UC") ? state.channelView : "");
          const ytFav = Boolean(ytFavId && Array.isArray(state.ytFavorites) && state.ytFavorites.some((f) => f.id === ytFavId));
          return `
            <div class="channel-banner">
              <div class="channel-banner-left">
                <div class="channel-avatar-lg" style="position:relative;overflow:hidden">${esc(initial(chName))}${avHtml}</div>
                <div>
                  <div class="section-title">${esc(chName)}</div>
                  <div class="section-sub">${esc(ch ? [ch.handle, ch.subscribers].filter(Boolean).join(" · ") : "Cargando canal de YouTube...")}</div>
                </div>
              </div>
              <div style="display:flex;align-items:center;gap:8px">
                ${ytFavId ? `<button class="subtab-pill ${ytFav ? "active" : ""}" data-yt-fav-id="${esc(ytFavId)}" data-yt-fav-name="${esc(chName)}" data-yt-fav-av="${esc((ch && ch.avatar_url) || "")}">${ytFav ? "★ En Favoritos" : "☆ Seguir en Favoritos"}</button>` : ""}
                ${ch ? `
                  <button class="subtab-pill ${activeTab === "videos" ? "active" : ""}" data-yt-chtab="videos">Videos (${ch.videos.length})</button>
                  <button class="subtab-pill ${activeTab === "streams" ? "active" : ""}" data-yt-chtab="streams">Directos (${ch.streams.length})</button>
                ` : ""}
                <button class="subtab-pill" data-action="close-channel">← Volver</button>
              </div>
            </div>
            ${ych.loading
              ? `<div style="padding:56px 16px;display:flex;flex-direction:column;align-items:center;gap:12px;color:var(--muted)"><div class="spinner-ring"></div><div>Cargando canal de YouTube...</div></div>`
              : ych.error
                ? `<div style="padding:48px 16px;text-align:center;color:var(--muted)">${esc(ych.error)}</div>`
                : renderCardGrid(list, "video", state, animate, null, activeTab === "streams" ? "Este canal no tiene directos recientes." : "No se encontraron videos (sin Shorts) en este canal.")}
          `;
        }

        const chState = state.channelData || {};
        const chObj = chState.item;
        const chKey = String(state.channelView).toLowerCase();
        const isFav = state.favorites[p].has(chKey);
        const fStr = chObj ? fmtFollowers(chObj.followers) : "";
        const avatarHtml = chObj && chObj.avatarUrl
          ? `<img class="avatar-img" src="${esc(chObj.avatarUrl)}" alt="" loading="lazy" decoding="async" onerror="this.remove()" />`
          : "";
        return `
          <div class="channel-banner">
            <div class="channel-banner-left">
              <div class="channel-avatar-lg" style="position:relative;overflow:hidden">${esc(initial(chObj ? chObj.author : state.channelView))}${avatarHtml}</div>
              <div>
                <div class="section-title">${esc(chObj ? chObj.author : state.channelView)}</div>
                <div class="section-sub">${chObj && chObj.live ? `● EN VIVO · ${esc(chObj.meta)} · ${fmtViewers(chObj.viewers) || 0} espectadores` : (fStr || "Canal desconectado en este momento")}${chObj && chObj.bio ? ` · ${esc(chObj.bio)}` : ""}</div>
              </div>
            </div>
            <div style="display:flex;align-items:center;gap:8px">
              <button class="subtab-pill ${isFav ? "active" : ""}" data-fav-id="${esc(chKey)}" data-fav-kind="${p}">${isFav ? "★ En Favoritos" : "☆ Seguir en Favoritos"}</button>
              <button class="subtab-pill" data-action="close-channel">← Volver</button>
            </div>
          </div>
          ${chState.loading
            ? `<div style="padding:56px 16px;display:flex;flex-direction:column;align-items:center;gap:12px;color:var(--muted)"><div class="spinner-ring"></div><div>Cargando canal...</div></div>`
            : chObj && chObj.live
              ? renderCardGrid([chObj], p, state, animate, (id) => state.favorites[p].has(String(id).toLowerCase()))
              : `<div style="padding:56px 16px;text-align:center;color:var(--muted);font-size:14px;">Este canal no está transmitiendo en vivo en este momento.${isFav ? " Te avisaremos con una notificación apenas abra directo." : " Agrégalo a Favoritos para recibir aviso cuando empiece."}</div>`
          }
        `;
      }

      if (p === "youtube") {
        if (state.subtab === "Favoritos") {
          const favChs = Array.isArray(state.ytFavorites) ? state.ytFavorites : [];
          const favFeed = state.ytFavFeed || { loading: false, items: [] };
          const favItems = (favFeed.items || []).filter((it) =>
            !q || it.title.toLowerCase().includes(q) || it.author.toLowerCase().includes(q)
          );
          return `
            ${favChs.length ? `
              <div class="section-head">
                <div><div class="section-title">Canales favoritos de YouTube</div><div class="section-sub">Te avisaremos apenas suban un video nuevo</div></div>
                <button class="tool-btn" data-action="reload-yt-favs" title="Comprobar videos nuevos">↻ Comprobar</button>
              </div>
              <div class="channels-strip">
                ${favChs.map((f) => renderYtChannelCard({ id: f.id, title: f.name || f.id, avatar_url: f.avatar_url || "", handle: "", subscribers: "Siguiendo en YouTube" }, state)).join("")}
              </div>
            ` : ""}
            <div class="section-head">
              <div><div class="section-title">Últimos videos de tus favoritos</div></div>
            </div>
            ${favFeed.loading && !favItems.length
              ? `<div style="padding:56px 16px;display:flex;flex-direction:column;align-items:center;gap:12px;color:var(--muted)"><div class="spinner-ring"></div><div>Buscando últimos videos de tus canales favoritos...</div></div>`
              : renderCardGrid(favItems, "video", state, animate, null, "No tienes canales favoritos en YouTube todavía. Entra a cualquier canal o video y toca ☆ para seguirlo y recibir notificaciones de nuevos videos.")}
          `;
        }
        if (state.subtab === "Historial") {
          const filtered = q
            ? state.historyVideos.filter((v) => v.title.toLowerCase().includes(q) || v.author.toLowerCase().includes(q))
            : state.historyVideos;
          return `
            <div class="section-head">
              <div><div class="section-title">Historial de videos</div><div class="section-sub">Videos reproducidos recientemente</div></div>
            </div>
            ${renderCardGrid(filtered, "video", state, animate, null, "Todavía no has reproducido videos en YouTube.")}
          `;
        }
        if (q) {
          const sr = state.ytSearch || {};
          if (sr.loading) {
            return `
              <div class="section-head"><div><div class="section-title">Buscando "${esc(state.searchQuery)}" en YouTube...</div></div></div>
              <div style="padding:64px 16px;display:flex;flex-direction:column;align-items:center;gap:12px;color:var(--muted)">
                <div class="spinner-ring"></div><div>Consultando YouTube sin Shorts...</div>
              </div>`;
          }
          if (sr.error) {
            return `
              <div class="section-head"><div><div class="section-title">Búsqueda en YouTube</div></div></div>
              <div style="padding:48px 16px;text-align:center;color:var(--muted)">${esc(sr.error)}</div>`;
          }
          const vids = sr.videos || [];
          const chs = sr.channels || [];
          return `
            ${chs.length ? `
              <div class="section-head"><div><div class="section-title">Canales</div></div></div>
              <div class="channels-strip">${chs.slice(0, 8).map((c) => renderYtChannelCard(c, state)).join("")}</div>
            ` : ""}
            <div class="section-head">
              <div><div class="section-title">Videos y directos para "${esc(state.searchQuery)}"</div></div>
              <button class="tool-btn" data-action="submit-yt-search">↻ Actualizar</button>
            </div>
            ${renderCardGrid(vids, "video", state, animate, null, `No hay videos ni directos para "${state.searchQuery}".`)}
          `;
        }

        const yf = state.ytFeed || { loading: false, error: "", items: [], continuation: null };
        const items = (yf.items || []).filter((it) => {
          if (it.live) return true;
          const savedE = state.ytProgressMap && state.ytProgressMap[it.id];
          const savedPct = savedE && typeof savedE === "object" ? Number(savedE.pct || 0) : Number(savedE || 0);
          return Math.max(Number(it.watchedPct || 0), savedPct) <= 95;
        });
        const acc = state.ytAccount || {};
        const homeTitle = acc.authenticated
          ? `Inicio · ${acc.name || "Tu cuenta"}`
          : "Inicio";

        if (yf.loading && !items.length) {
          return `
            <div class="section-head"><div><div class="section-title">${esc(homeTitle)}</div></div></div>
            <div style="padding:72px 16px;display:flex;flex-direction:column;align-items:center;gap:12px;color:var(--muted)">
              <div class="spinner-ring"></div>
              <div>Cargando recomendaciones reales de YouTube...</div>
            </div>`;
        }
        if (yf.error && !items.length) {
          return `
            <div class="section-head"><div><div class="section-title">${esc(homeTitle)}</div></div></div>
            <div style="padding:64px 16px;display:flex;flex-direction:column;align-items:center;gap:12px;text-align:center">
              <div style="font-size:14px;font-weight:600;color:var(--text)">No se pudo cargar YouTube</div>
              <div style="font-size:12.5px;color:var(--muted);max-width:440px">${esc(yf.error)}</div>
              <button class="subtab-pill active" data-action="reload-yt">Reintentar</button>
            </div>`;
        }

        const pageIdx = state.pages.youtube || 0;
        const fullPages = Math.max(1, Math.floor(items.length / 24));
        const hasPartialTail = items.length > fullPages * 24 && !yf.continuation;
        const pageCount = fullPages + (hasPartialTail ? 1 : 0);
        const safePage = Math.min(pageIdx, Math.max(0, pageCount - 1));
        const slice = items.slice(safePage * 24, (safePage + 1) * 24);
        const resumeHtml = safePage === 0 ? renderResumeBanner(state, ["video"]) : "";

        return `
          ${resumeHtml}
          <div class="section-head">
            <div style="display:flex;align-items:center;gap:10px">
              <div class="section-title">${esc(homeTitle)}</div>
              ${acc.authenticated && acc.is_premium ? `<span class="yt-prem-badge">PREMIUM</span>` : ""}
              ${!acc.authenticated ? `<button class="subtab-pill" data-action="yt-login" title="Conectar tu cuenta de Google para tus recomendaciones y Premium" style="border-color:rgba(255,0,51,0.45);color:#FF7A8F">Conectar cuenta Google</button>` : ""}
            </div>
            <div style="display:flex;align-items:center;gap:8px">
              <button class="tool-btn" data-action="reload-yt" title="Borrar caché y cargar recomendaciones nuevas">↻ Actualizar</button>
              ${renderPager(pageCount, safePage, "data-set-page")}
              ${yf.continuation ? `<button class="tool-btn" data-action="next-yt-page" title="Cargar siguiente página (24 videos)">${yf.loadingMore ? "Cargando..." : "Siguiente →"}</button>` : ""}
            </div>
          </div>
          ${renderCardGrid(slice, "video", state, animate)}
          ${yf.loadingMore
            ? `<div style="padding:24px 16px;display:flex;align-items:center;justify-content:center;gap:10px;color:var(--muted);font-size:12.5px"><div class="spinner-ring" style="width:20px;height:20px"></div><span>Cargando más videos...</span></div>`
            : ""}
        `;
      }

      const liveFeed = state.liveFeeds && state.liveFeeds[p] ? state.liveFeeds[p] : { loading: false, error: "", items: [] };
      const allLiveItems = liveFeed.items || [];
      const pageIdx = state.pages[p] || 0;
      const isFavFn = (id) => state.favorites[p].has(String(id).toLowerCase());
      const platName = p === "twitch" ? "Twitch" : "Kick";
      const titleLabel = q
        ? `Búsqueda en ${platName}: "${state.searchQuery}"`
        : `Directos en ${platName} — ${state.subtab}`;

      if (liveFeed.loading) {
        return `
          <div class="section-head">
            <div><div class="section-title">${esc(titleLabel)}</div></div>
          </div>
          <div style="padding:72px 16px;display:flex;flex-direction:column;align-items:center;gap:12px;color:var(--muted);font-size:13.5px">
            <div class="spinner-ring"></div>
            <div>Cargando canales reales de ${platName}...</div>
          </div>`;
      }

      if (liveFeed.error && !allLiveItems.length) {
        return `
          <div class="section-head">
            <div><div class="section-title">${esc(titleLabel)}</div></div>
          </div>
          <div style="padding:64px 16px;display:flex;flex-direction:column;align-items:center;gap:12px;text-align:center">
            <div style="font-size:14px;font-weight:600;color:var(--text)">No se pudo cargar ${platName}</div>
            <div style="font-size:12.5px;color:var(--muted);max-width:440px">${esc(liveFeed.error)}</div>
            <button class="subtab-pill active" data-action="reload-live">Reintentar</button>
          </div>`;
      }

      const pageCount = Math.max(1, Math.ceil(allLiveItems.length / 24));
      const safePage = Math.min(pageIdx, pageCount - 1);
      const slice = allLiveItems.slice(safePage * 24, (safePage + 1) * 24);
      const emptyMsg = state.subtab === "Favoritos" && !q
        ? `No tienes canales favoritos en ${platName} todavía. Toca ☆ en cualquier canal para guardarlo y recibir aviso cuando abra directo.`
        : `No se encontraron canales activos en ${platName}.`;

      if (q) {
        const liveStreams = Array.isArray(liveFeed.streams) ? liveFeed.streams : allLiveItems.filter((x) => x.live);
        const matchedChannels = Array.isArray(liveFeed.channels) ? liveFeed.channels.slice(0, 12) : allLiveItems.slice(0, 12);
        return `
          <div class="section-head">
            <div><div class="section-title">Streams en vivo</div></div>
            <button class="tool-btn" data-action="reload-live" title="Actualizar búsqueda">↻ Actualizar</button>
          </div>
          ${renderCardGrid(liveStreams, p, state, animate, isFavFn, `No hay streams en vivo para "${state.searchQuery}" en ${platName}.`)}
          <div class="section-head" style="margin-top:24px">
            <div><div class="section-title">Canales</div></div>
          </div>
          ${matchedChannels.length
            ? `<div class="channels-strip">${matchedChannels.map((ch) => renderChannelBannerCard(ch, p, isFavFn)).join("")}</div>`
            : `<div style="padding:12px 0;color:var(--muted);font-size:13.5px">No se encontraron canales para "${esc(state.searchQuery)}".</div>`
          }
        `;
      }

      const liveResume = safePage === 0 && state.subtab !== "Favoritos" ? renderResumeBanner(state, [p]) : "";
      return `
        ${liveResume}
        <div class="section-head">
          <div><div class="section-title">${esc(titleLabel)}</div></div>
          <div style="display:flex;align-items:center;gap:8px">
            <button class="tool-btn" data-action="reload-live" title="Actualizar directos">↻ Actualizar</button>
            ${pageCount > 1 ? renderPager(pageCount, safePage, "data-set-page") : ""}
          </div>
        </div>
        ${renderCardGrid(slice, p, state, animate, isFavFn, emptyMsg)}
      `;
    },

    renderMusic(state, animate) {
      const renderTrackThumb = (t, iconSize = 18) => {
        const bg = esc((t && t.bg) || "#1E222E");
        const img = t && t.thumbUrl
          ? `<img class="music-art-img" src="${esc(t.thumbUrl)}" alt="" loading="lazy" decoding="async" onerror="this.remove()" />`
          : "";
        return `${img}${SP.platformIconSvg("ytmusic", "rgba(255,255,255,0.45)", iconSize)}`;
      };

      const eqOverlayHtml = () => `
        <span class="eq-overlay ${state.musicPaused ? "paused" : ""}" aria-hidden="true">
          <span class="eq-bars"><i></i><i></i><i></i><i></i></span>
        </span>`;

      const renderTrackRow = (t, idx, fromSrc = "list") => {
        const playing = state.playingMusic && state.playingMusic.id === t.id;
        const saved = state.myMusic && state.myMusic.has(t.id);
        const subText = [t.author, t.album].filter(Boolean).join(" · ");
        return `
          <div class="track-row ${playing ? "playing" : ""} ${cardAnimClass(animate)}" ${delayStyle(idx * 45, animate)} data-open-id="${esc(t.id)}" data-open-kind="music" data-open-from="${fromSrc}">
            <div class="track-art-sm" style="background:${esc(t.bg || "#1E222E")}">${renderTrackThumb(t, 18)}${playing ? eqOverlayHtml() : ""}</div>
            <div style="min-width:0">
              <div class="track-row-title">${esc(t.title)}</div>
              <div class="track-row-sub">${esc(subText || "YouTube Music")}</div>
            </div>
            <div class="track-row-sub">${playing ? (state.musicPaused ? "En pausa" : "Reproduciendo") : "Canción"}</div>
            <div class="track-row-sub" style="text-align:right">${esc(t.dur || "—")}</div>
            <button class="card-fav-btn ${saved ? "fav" : ""}" data-save-music="${esc(t.id)}" title="${saved ? "Quitar de Mi música" : "Guardar en Mi música"}">${saved ? "♥" : "♡"}</button>
          </div>`;
      };

      const renderShelfSection = (shelf, shelfIdx) => `
        <section class="shelf-block">
          <div class="shelf-head">
            <div>
              <div class="shelf-title">${esc(shelf.title)}</div>
              ${shelf.subtitle ? `<div style="font-size:11.5px;color:var(--muted);margin-top:2px">${esc(shelf.subtitle)}</div>` : ""}
            </div>
            <div class="shelf-arrows">
              <button class="shelf-arrow" data-shelf-scroll="${shelfIdx}" data-dir="-1" aria-label="Anterior">‹</button>
              <button class="shelf-arrow" data-shelf-scroll="${shelfIdx}" data-dir="1" aria-label="Siguiente">›</button>
            </div>
          </div>
          <div class="shelf-row" id="shelf-row-${shelfIdx}">
            ${(shelf.items || [])
              .map((item, colIdx) => {
                const delay = Math.min(480, colIdx * 45 + shelfIdx * 25);
                const isPl = item.kind === "playlist" || (!item.id && (item.browseId || item.playlistId));
                const saved = !isPl && state.myMusic && state.myMusic.has(item.id);
                const playing = !isPl && state.playingMusic && state.playingMusic.id === item.id;
                const openAttrs = isPl
                  ? `data-open-kind="ytm-playlist" data-ytm-browse="${esc(item.browseId || "")}" data-ytm-playlist="${esc(item.playlistId || "")}"`
                  : `data-open-id="${esc(item.id)}" data-open-kind="music"`;
                const subMeta = [item.author, item.dur].filter(Boolean).join(" • ");
                return `
                  <div class="music-tile ${playing ? "playing" : ""} ${cardAnimClass(animate)}" ${delayStyle(delay, animate)} ${openAttrs}>
                    <div class="music-cover" style="background:${esc(item.bg || "#1E222E")}">
                      <div class="music-cover-rings"></div>
                      ${renderTrackThumb(item, 42)}
                      ${isPl ? `<span class="music-playlist-badge">Lista</span>` : ""}
                      <div class="music-play-fab">▶</div>
                    </div>
                    <div class="music-tile-foot">
                      <div class="music-tile-txt">
                        <div class="music-title">${esc(item.title)}</div>
                        <div class="music-artist">${esc(subMeta || "YouTube Music")}</div>
                      </div>
                      ${!isPl ? `<button class="tile-more-btn" data-save-music="${esc(item.id)}" title="${saved ? "Quitar de Mi música" : "Guardar en Mi música"}">${saved ? "♥" : "♡"}</button>` : ""}
                    </div>
                  </div>`;
              })
              .join("")}
          </div>
        </section>`;

      if (state.ytmPlaylistView) {
        const pv = state.ytmPlaylistView;
        if (pv.loading) {
          return `
            <div style="margin-bottom:14px"><button class="subtab-pill" data-action="close-ytm-playlist">← Volver a YouTube Music</button></div>
            <div style="padding:48px;text-align:center;color:var(--muted)"><div class="spinner-ring" style="margin:0 auto 14px"></div><div>Cargando álbum o playlist...</div></div>`;
        }
        if (pv.error) {
          return `
            <div style="margin-bottom:14px"><button class="subtab-pill" data-action="close-ytm-playlist">← Volver a YouTube Music</button></div>
            <div style="padding:40px;text-align:center;color:var(--muted)"><div>${esc(pv.error)}</div></div>`;
        }
        const d = pv.data || { title: "Playlist", subtitle: "", artwork: "", tracks: [] };
        const plTracks = d.tracks || [];
        return `
          <div style="display:flex;align-items:center;gap:14px;margin-bottom:20px">
            <button class="subtab-pill" data-action="close-ytm-playlist">← Volver</button>
            ${d.artwork ? `<img src="${esc(d.artwork)}" style="width:54px;height:54px;border-radius:10px;object-fit:cover;border:1px solid var(--border)" alt="" onerror="this.remove()" />` : ""}
            <div style="min-width:0;flex:1">
              <div style="font-size:19px;font-weight:700">${esc(d.title)}</div>
              <div style="font-size:12px;color:var(--muted)">${esc(d.subtitle || `${plTracks.length} pistas`)}</div>
            </div>
            ${plTracks.length ? `<button class="subtab-pill active" data-action="play-ytm-playlist">▶ Reproducir todo</button>` : ""}
          </div>
          <div class="list-rows">
            ${plTracks.length ? plTracks.map((t, i) => renderTrackRow(t, i, "playlist")).join("") : `<div style="padding:36px;text-align:center;color:var(--muted)">No se encontraron canciones en esta colección.</div>`}
          </div>`;
      }

      const q = (state.searchQuery || "").trim();
      if (q) {
        const sr = state.ytmSearch || { loading: false, error: "", tracks: [], collections: [] };
        const tracks = sr.tracks || [];
        const collections = sr.collections || [];
        if (sr.loading && !tracks.length && !collections.length) {
          return `
            <div class="section-head"><div class="section-title">Buscando en YT Music "${esc(q)}"...</div></div>
            <div style="padding:46px;text-align:center;color:var(--muted)"><div class="spinner-ring" style="margin:0 auto 14px"></div><div>Buscando canciones, álbumes y listas...</div></div>`;
        }
        if (sr.error && !tracks.length && !collections.length) {
          return `
            <div class="section-head"><div class="section-title">Resultados en YT Music</div></div>
            <div style="padding:40px;text-align:center;color:var(--muted)">
              <div style="margin-bottom:12px">${esc(sr.error)}</div>
              <button class="subtab-pill active" data-action="submit-ytm-search">Reintentar búsqueda</button>
            </div>`;
        }
        return `
          <div class="section-head">
            <div class="section-title">Resultados en YT Music para "${esc(q)}"</div>
            <button class="subtab-pill" data-action="clear-search">Limpiar</button>
          </div>
          ${collections.length ? renderShelfSection({ title: "Álbumes y playlists", subtitle: "", items: collections.slice(0, 12) }, 99) : ""}
          <div class="list-rows">
            ${tracks.length ? tracks.map((t, idx) => renderTrackRow(t, idx)).join("") : `<div style="padding:36px;text-align:center;color:var(--muted)">No se encontraron canciones para "${esc(q)}".</div>`}
          </div>`;
      }

      if (state.subtab === "Mi música") {
        const lib = state.ytmLibrary || { loading: false, shelves: [], tracks: [] };
        const savedList = Array.isArray(state.musicSavedItems) ? state.musicSavedItems : [];
        const libShelves = lib.shelves || [];
        return `
          <div class="section-head">
            <div class="section-title">Mi música</div>
            ${state.ytAccount && state.ytAccount.authenticated ? `<button class="subtab-pill" data-action="reload-ytm-library">↻ Sincronizar cuenta</button>` : ""}
          </div>
          ${savedList.length ? `<div class="list-rows" style="margin-bottom:22px">${savedList.map((t, idx) => renderTrackRow(t, idx)).join("")}</div>` : ""}
          ${lib.loading && !libShelves.length ? `<div style="padding:30px;text-align:center;color:var(--muted)"><div class="spinner-ring" style="margin:0 auto 12px"></div><div>Cargando tu biblioteca de YouTube Music...</div></div>` : ""}
          ${libShelves.map((s, idx) => renderShelfSection(s, 200 + idx)).join("")}
          ${!savedList.length && !lib.loading && !libShelves.length ? `
            <div style="padding:38px;text-align:center;color:var(--muted)">
              ${state.ytAccount && state.ytAccount.authenticated
                ? "Tu biblioteca de YouTube Music está vacía o no tiene pistas guardadas aún."
                : "Guarda canciones con ♡ o inicia sesión con Google arriba a la derecha para ver tus Me gusta y playlists de YouTube Music."}
            </div>` : ""}`;
      }

      if (state.subtab === "Historial") {
        const histAcc = state.ytmHistory || { loading: false, shelves: [] };
        const localHist = Array.isArray(state.historyMusic) ? state.historyMusic : [];
        const accShelves = histAcc.shelves || [];
        return `
          <div class="section-head">
            <div class="section-title">Historial musical</div>
            ${state.ytAccount && state.ytAccount.authenticated ? `<button class="subtab-pill" data-action="reload-ytm-history">↻ Actualizar</button>` : ""}
          </div>
          ${localHist.length ? `<div class="list-rows" style="margin-bottom:22px">${localHist.map((t, idx) => renderTrackRow(t, idx)).join("")}</div>` : ""}
          ${histAcc.loading && !accShelves.length ? `<div style="padding:26px;text-align:center;color:var(--muted)"><div class="spinner-ring" style="margin:0 auto 10px"></div><div>Cargando historial de tu cuenta...</div></div>` : ""}
          ${accShelves.map((s, idx) => renderShelfSection(s, 300 + idx)).join("")}
          ${!localHist.length && !histAcc.loading && !accShelves.length ? `<div style="padding:38px;text-align:center;color:var(--muted)">Tu historial musical aparecerá aquí conforme escuches canciones.</div>` : ""}`;
      }

      const home = state.ytmHome || { loading: false, error: "", shelves: [] };
      const shelves = home.shelves || [];
      const musicResume = state.subtab === "Inicio" ? renderResumeBanner(state, ["music"]) : "";

      if (home.loading && !shelves.length) {
        return `${musicResume}<div style="padding:52px;text-align:center;color:var(--muted)"><div class="spinner-ring" style="margin:0 auto 14px"></div><div>Conectando con YouTube Music...</div></div>`;
      }
      if (home.error && !shelves.length) {
        return `${musicResume}
          <div style="padding:48px;text-align:center;color:var(--muted)">
            <div style="margin-bottom:12px">No se pudo cargar YouTube Music: ${esc(home.error)}</div>
            <button class="subtab-pill active" data-action="reload-ytm">↻ Reintentar</button>
          </div>`;
      }

      return musicResume + shelves.map((shelf, shelfIdx) => renderShelfSection(shelf, shelfIdx)).join("");
    },

    renderPlayerView(state, animate) {
      if (state.playerKind === "music" && state.playingMusic) {
        const track = state.playingMusic;
        const queue = Array.isArray(state.musicQueue) ? state.musicQueue : [];
        const saved = state.myMusic && state.myMusic.has(track.id);
        const bigImg = track.thumbUrl
          ? `<img class="music-art-img" src="${esc(track.thumbUrl)}" alt="" onerror="this.remove()" />`
          : "";
        const statusLabel = state.musicLoading
          ? "Cargando audio..."
          : state.musicError
            ? "Error de audio"
            : state.ytmAudioMeta
              ? `${state.ytmAudioMeta.bitrate || 128} kbps · Radio infinita`
              : "Radio infinita";
        const coverEnter = Boolean(animate || state.musicCoverAnimateOnce);
        const queueAnim = Boolean(animate || state.musicQueueAnimateOnce);
        return `
          <div class="player-shell ${animate ? "music-anim" : ""}">
            <div style="height:44px;padding:0 18px;display:flex;align-items:center;justify-content:space-between;flex-shrink:0">
              <button class="subtab-pill" data-action="minimize-music" title="Minimizar reproductor [R]">← Volver [R]</button>
              <span class="dc-status-pill" id="music-status-pill">${esc(statusLabel)}</span>
            </div>
            <div class="music-stage-split">
              <div class="music-cover-panel" style="--cover-tint:${esc(track.bg || "#2B1835")}">
                <div class="music-ambient-bg">
                  ${track.thumbUrl ? `<img class="music-ambient-img" src="${esc(track.thumbUrl)}" alt="" aria-hidden="true" onerror="this.remove()" />` : ""}
                </div>
                <div class="vol-hud" id="music-vol-hud"></div>
                <div class="music-cover-content">
                  <div class="music-big-cover ${coverEnter ? "cover-enter" : ""} ${state.musicPaused ? "is-paused" : ""}" data-action="toggle-music-play" style="background:${esc(track.bg || "#2B1835")}">
                    <div class="music-cover-rings"></div>
                    ${bigImg}
                    ${SP.platformIconSvg("ytmusic", "rgba(255,255,255,0.45)", 96)}
                  </div>
                  <div style="font-size:21px;font-weight:700;margin-top:20px;text-align:center;max-width:560px">${esc(track.title)}</div>
                  <div style="font-size:13px;color:var(--muted);margin-top:4px;text-align:center">${esc([track.author, track.album].filter(Boolean).join(" · "))}</div>
                  ${state.musicError ? `<div style="font-size:12px;color:#FF6B81;margin-top:8px;text-align:center">${esc(state.musicError)} <button class="subtab-pill" style="margin-left:8px" data-open-id="${esc(track.id)}" data-open-kind="music" data-open-from="queue">Reintentar</button></div>` : ""}
                  <div style="display:flex;gap:10px;margin-top:16px;align-items:center">
                    <button class="subtab-pill" data-action="prev-music" title="Anterior">⏮</button>
                    <button class="subtab-pill active" data-action="toggle-music-play" title="Pausar / Reanudar">${state.musicPaused ? "▶ Reanudar" : "⏸ Pausar"}</button>
                    <button class="subtab-pill" data-action="next-music" title="Siguiente">⏭</button>
                    <button class="subtab-pill ${saved ? "active" : ""}" data-save-music="${esc(track.id)}">${saved ? "♥ En Mi música" : "♡ Mi música"}</button>
                  </div>
                </div>
              </div>
              <div class="music-queue-panel">
                <div class="music-queue-head">A CONTINUACIÓN</div>
                <div class="music-queue-sub">${state.ytmRadioLoading ? "Generando radio infinita..." : `Reproduciendo desde YouTube Music · ${queue.length} canciones`}</div>
                <div class="music-queue-scroll">
                  ${queue.length
                    ? queue
                      .map((item, idx) => {
                        const active = item.id === track.id;
                        const isSaved = state.myMusic && state.myMusic.has(item.id);
                        const qImg = item.thumbUrl
                          ? `<img class="music-art-img" src="${esc(item.thumbUrl)}" alt="" loading="lazy" decoding="async" onerror="this.remove()" />`
                          : "";
                        const eqHtml = active
                          ? `<span class="eq-overlay ${state.musicPaused ? "paused" : ""}" aria-hidden="true"><span class="eq-bars"><i></i><i></i><i></i><i></i></span></span>`
                          : "";
                        return `
                          <div class="queue-row ${active ? "playing" : ""} ${cardAnimClass(queueAnim)}" ${delayStyle(Math.min(540, idx * 45), queueAnim)} data-open-id="${esc(item.id)}" data-open-kind="music" data-open-from="queue">
                            <div class="track-art-sm" style="width:36px;height:36px;background:${esc(item.bg || "#1E222E")}">${qImg}${SP.platformIconSvg("ytmusic", "rgba(255,255,255,0.45)", 16)}${eqHtml}</div>
                            <div style="min-width:0">
                              <div class="track-row-title">${esc(item.title)}</div>
                              <div class="track-row-sub">${esc(item.author)}</div>
                            </div>
                            <div class="queue-row-actions">
                              <span>${esc(item.dur || "—")}</span>
                              <button class="card-fav-btn ${isSaved ? "fav" : ""}" data-save-music="${esc(item.id)}" title="${isSaved ? "Quitar de favoritos" : "Agregar a favoritos"}">${isSaved ? "♥" : "♡"}</button>
                              <button class="card-fav-btn" data-remove-queue="${esc(item.id)}" title="Quitar de la cola">×</button>
                            </div>
                          </div>`;
                      })
                      .join("")
                    : `<div style="padding:24px;text-align:center;color:var(--muted)">Sin canciones siguientes en la cola.</div>`}
                </div>
              </div>
            </div>
          </div>`;
      }

      const v = state.playingVideo || { title: "Reproducción", author: "SwiftPlay", dur: "0:00", kind: "video" };
      const isStreamLive = state.playerKind === "twitch" || state.playerKind === "kick";
      const isYt = !isStreamLive && state.playerKind !== "music";
      const svcClass = isStreamLive ? state.playerKind : "youtube";
      const isLive = Boolean(v.live || isStreamLive);
      const variants = isStreamLive
        ? ((state.liveStream && state.liveStream.variants) || [])
        : ((state.ytMedia && state.ytMedia.variants) || []);
      const curQualLabel = isStreamLive
        ? ((state.liveStream && state.liveStream.selected_label) || "Auto")
        : ((state.ytMedia && state.ytMedia.selected_label) || "Auto");
      const streamFav = isStreamLive && state.favorites[state.playerKind] && state.favorites[state.playerKind].has(String(v.login || v.id || "").toLowerCase());
      const curTimeStr = formatSec(state.ytCurTime);
      const durTimeStr = state.ytDurSec > 0 ? formatSec(state.ytDurSec) : (v.dur || "0:00");
      const seekVal = state.ytDurSec > 0 ? Math.min(1000, Math.round((state.ytCurTime / state.ytDurSec) * 1000)) : 0;
      const seekPctCss = `${(seekVal / 10).toFixed(1)}%`;
      const curVol = state.muted ? 0 : state.volume;
      const volPctCss = `${Math.max(0, Math.min(100, curVol))}%`;
      const sideOpen = isStreamLive ? state.liveChatOpen : state.ytInfoOpen;
      const ytMeta = state.ytWatchMeta;
      const ytTab = state.ytInfoTab || "comments";
      const commentCount = ytMeta && Array.isArray(ytMeta.comments) ? ytMeta.comments.length : 0;

      return `
        <div class="player-shell svc-${esc(svcClass)}">
          <div class="video-live-layout ${sideOpen ? "chat-open" : ""}" id="video-live-layout">
            <div class="video-main-col">
              <div class="video-stage" id="video-stage">
                <div class="video-hover-chrome" data-tauri-drag-region>
                  ${winControlsHtml()}
                </div>
                <div class="vol-hud" id="video-vol-hud">🔊 ${curVol}%</div>
                <video id="sp-live-video" class="sp-video-el" playsinline preload="auto"></video>
                ${state.playerLoading
          ? `<div class="video-stage-overlay clickable"><div class="spinner-ring"></div><div class="video-stage-label">${isYt ? "Preparando reproducción en YouTube..." : `Conectando con ${esc(v.author)}...`}</div></div>`
          : state.playerError
            ? `<div class="video-stage-overlay clickable">
                 <div style="font-size:15px;font-weight:700;color:#FFF">No se pudo reproducir ${isYt ? "el video" : "el directo"}</div>
                 <div style="font-size:12.5px;color:rgba(255,255,255,0.72);margin-top:6px;max-width:420px;text-align:center">${esc(state.playerError)}</div>
                 <button class="subtab-pill active" style="margin-top:14px" data-action="retry-live-stream">Reintentar</button>
               </div>`
            : (state.ytEnded && !isLive && ytMeta && Array.isArray(ytMeta.related) && ytMeta.related.length)
              ? `<div class="yt-end-overlay">
                   <div class="yt-end-head">
                     <div class="yt-end-title">Siguiente en YouTube</div>
                     <div style="display:flex;gap:8px;align-items:center">
                       <button class="subtab-pill active" data-action="replay-yt-video">↻ Volver a ver</button>
                       <button class="subtab-pill" data-action="dismiss-yt-ended" title="Ocultar">✕</button>
                     </div>
                   </div>
                   <div class="yt-end-grid">
                     ${ytMeta.related.slice(0, 4).map((rel) => `
                       <article class="yt-end-card" data-open-id="${esc(rel.id)}" data-open-kind="video">
                         <div class="yt-end-thumb">
                           ${rel.thumb_url ? `<img src="${esc(rel.thumb_url)}" alt="" onerror="this.remove()" />` : ""}
                           ${rel.duration ? `<span class="thumb-badge">${esc(rel.duration)}</span>` : ""}
                         </div>
                         <div class="yt-end-vtitle">${esc(rel.title)}</div>
                         <div class="yt-end-author">${esc(rel.author || "YouTube")}</div>
                       </article>`).join("")}
                   </div>
                 </div>`
              : ""
        }
              </div>
              <div class="video-controls-bar">
                <div class="fs-capsule-head">
                  <span style="white-space:nowrap;overflow:hidden;text-overflow:ellipsis">${esc(v.title)} — <span style="color:var(--muted);font-weight:500">${esc(v.author)}</span></span>
                  <span id="yt-fs-time" style="color:${isLive ? "var(--svc-color, #FF0033)" : "var(--muted)"};flex-shrink:0">${isLive ? "● EN VIVO" : `${curTimeStr} / ${esc(durTimeStr)}`}</span>
                </div>
                ${!isLive
          ? `<div class="vbar-seek-row">
               <span class="vbar-seek-time cur" id="yt-cur-time">${curTimeStr}</span>
               <input class="seek-slider" type="range" min="0" max="1000" value="${seekVal}" style="--range-pct:${seekPctCss}" data-seek="video" />
               <span class="vbar-seek-time" id="yt-dur-time">${esc(durTimeStr)}</span>
             </div>`
          : ""
        }
                <div class="fs-row-main">
                  <div class="vbar-left">
                    <button class="subtab-pill vbar-back-btn" data-action="toggle-theater" title="Volver [T]">← Volver</button>
                    <div class="vbar-title" title="${esc(v.title)}">${esc(v.title)}</div>
                    <button class="vbar-author vbar-author-btn" data-open-channel-login="${esc(v.channelId || v.login || v.author)}" data-channel-name="${esc(v.author)}" title="Ver canal de ${esc(v.author)}">· ${esc(v.author)}</button>
                    ${isStreamLive
          ? `<button class="card-fav-btn ${streamFav ? "fav" : ""}" data-fav-id="${esc(v.login || v.id)}" data-fav-kind="${state.playerKind}" title="Favorito">${streamFav ? "★" : "☆"}</button>`
          : (v.channelId && String(v.channelId).startsWith("UC")
            ? (() => {
              const ytChFav = Array.isArray(state.ytFavorites) && state.ytFavorites.some((f) => f.id === v.channelId);
              return `<button class="card-fav-btn ${ytChFav ? "fav" : ""}" data-yt-fav-id="${esc(v.channelId)}" data-yt-fav-name="${esc(v.author)}" data-yt-fav-av="${esc(v.avatarUrl || "")}" title="${ytChFav ? "Quitar canal de favoritos" : "Seguir canal en Favoritos"}">${ytChFav ? "★" : "☆"}</button>`;
            })()
            : "")}
                  </div>
                  <div class="vbar-center">
                    <button class="bar-play-btn" id="video-play-btn" data-action="toggle-video-play">${playPauseSvg(state.paused)}</button>
                    ${isLive
          ? `<button class="live-edge-pill ${esc(isYt ? "youtube" : state.playerKind)}" data-action="seek-live-edge" title="Sincronizar con el directo"><span class="live-dot"></span> EN VIVO · ⟲</button>`
          : ""}
                  </div>
                  <div class="vbar-right">
                    ${!isLive
          ? `<select class="wp-select" data-yt-speed title="Velocidad de reproducción" style="padding:0 6px;height:26px">
               ${[0.75, 1, 1.25, 1.5, 2].map((sp) => `<option value="${sp}" ${Number(state.ytSpeed || 1) === sp ? "selected" : ""}>${sp}x</option>`).join("")}
             </select>`
          : ""}
                    ${variants.length
          ? `<select class="wp-select" data-live-quality title="Calidad del video">
               ${variants.map((vr) => `<option value="${esc(vr.proxy_url)}" data-label="${esc(vr.label)}" data-has-audio="${vr.has_audio ? "1" : "0"}" data-is-hls="${vr.is_hls ? "1" : "0"}" ${vr.label === curQualLabel ? "selected" : ""}>${esc(vr.label)}</option>`).join("")}
             </select>`
          : (isLive ? "" : `<span class="subtab-pill">${esc(curQualLabel)}</span>`)}
                    <div class="vol-wrap" title="Rueda del ratón: 1% → 3% → 5% dinámico">
                      <button class="dc-icon-btn" id="video-mute-btn" data-action="toggle-video-mute">${state.muted || state.volume === 0 ? "🔇" : "🔊"}</button>
                      <input class="vol-slider" type="range" min="0" max="100" value="${curVol}" style="--range-pct:${volPctCss}" data-vol="video" />
                      <span class="vol-pct" id="video-vol-pct">${curVol}%</span>
                    </div>
                    ${isStreamLive
          ? `<button class="icon-ghost-btn ${state.liveChatOpen ? "active" : ""}" data-action="toggle-live-chat" title="Chat en vivo [C]">
               <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"/></svg>
             </button>`
          : `<button class="subtab-pill ${state.ytInfoOpen ? "active" : ""}" style="height:28px;padding:0 10px;font-size:11.5px" data-action="toggle-yt-info" title="Comentarios y descripción [C]">💬 ${ytMeta ? commentCount : "Info"}</button>`}
                    ${!state.fullscreen ? `<button class="icon-ghost-btn" data-action="toggle-theater" title="Mini-reproductor [T / I]">
                      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="4" width="18" height="14" rx="2"/><rect x="12" y="10" width="7" height="5" rx="1" fill="currentColor" stroke="none"/></svg>
                    </button>` : ""}
                    <button class="icon-ghost-btn ${state.fullscreen ? "active" : ""}" id="fs-toggle-btn" data-action="toggle-fullscreen" title="${state.fullscreen ? "Salir de pantalla completa [F / Esc]" : "Pantalla completa [F]"}">
                      ${state.fullscreen
          ? `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M8 3v3a2 2 0 0 1-2 2H3m18 0h-3a2 2 0 0 1-2-2V3m0 18v-3a2 2 0 0 1 2-2h3M3 16h3a2 2 0 0 1 2 2v3"/></svg>`
          : `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M8 3H5a2 2 0 0 0-2 2v3m18 0V5a2 2 0 0 0-2-2h-3m0 18h3a2 2 0 0 0 2-2v-3M3 16v3a2 2 0 0 0 2 2h3"/></svg>`}
                    </button>
                  </div>
                </div>
              </div>
            </div>
            ${isStreamLive
          ? `<aside class="live-chat-panel" id="live-chat-panel">
               <div class="live-chat-head">
                 <div style="min-width:0">
                   <div>Chat de ${esc(v.author)}</div>
                   <div class="live-chat-status" id="live-chat-status">${esc(state.liveChatStatus || "Solo lectura")}</div>
                 </div>
                 <button class="subtab-pill" data-action="toggle-live-chat" style="height:26px;padding:0 9px" title="Cerrar chat [C]">✕</button>
               </div>
               <div class="live-chat-messages" id="live-chat-messages"></div>
               <div class="live-chat-foot">Chat en modo lectura (sin cuenta) · [C]</div>
             </aside>`
          : `<aside class="live-chat-panel yt-info-panel" id="live-chat-panel">
               <div class="live-chat-head">
                 <div style="min-width:0">
                   <div>${esc(v.author)}</div>
                   <div class="live-chat-status">${esc([ytMeta && ytMeta.subscribers_text, ytMeta && ytMeta.likes_text ? `👍 ${ytMeta.likes_text}` : ""].filter(Boolean).join(" · ") || "Información y comentarios")}</div>
                 </div>
                 <button class="subtab-pill" data-action="toggle-yt-info" style="height:26px;padding:0 9px" title="Cerrar panel [C]">✕</button>
               </div>
               <div class="yt-info-tabs">
                 <button class="yt-info-tab ${ytTab === "comments" ? "active" : ""}" data-yt-infotab="comments">Comentarios${ytMeta ? ` (${commentCount})` : ""}</button>
                 <button class="yt-info-tab ${ytTab === "desc" ? "active" : ""}" data-yt-infotab="desc">Descripción</button>
                 <button class="yt-info-tab ${ytTab === "related" ? "active" : ""}" data-yt-infotab="related">Siguiente</button>
               </div>
               <div class="yt-info-scroll">
                 ${ytMeta ? (
            ytTab === "desc"
              ? (ytMeta.description
                ? `<div class="yt-desc-box">${esc(ytMeta.description)}</div>`
                : `<div style="padding:28px 12px;text-align:center;color:var(--muted)">Este video no tiene descripción.</div>`)
              : ytTab === "related"
                ? (ytMeta.related && ytMeta.related.length
                  ? ytMeta.related.map((rel) => `
                        <div class="channel-row-card" data-svc="youtube" style="padding:8px 10px" data-open-id="${esc(rel.id)}" data-open-kind="video">
                          <img src="${esc(rel.thumb_url)}" style="width:92px;height:52px;border-radius:7px;object-fit:cover;flex-shrink:0" onerror="this.remove()" />
                          <div class="channel-row-meta">
                            <div class="channel-row-name" style="font-size:12.5px">${esc(rel.title)}</div>
                            <div class="channel-row-sub">${esc(rel.author)}${rel.is_live ? " · EN VIVO" : rel.duration ? ` · ${esc(rel.duration)}` : ""}</div>
                          </div>
                        </div>`).join("")
                  : `<div style="padding:28px 12px;text-align:center;color:var(--muted)">No hay videos relacionados disponibles.</div>`)
                : (ytMeta.comments && ytMeta.comments.length
                  ? ytMeta.comments.map((cm) => `
                        <div class="yt-comment-item">
                          <div class="avatar-circle" style="width:28px;height:28px;font-size:10.5px">${esc(initial(cm.author))}${cm.avatar_url ? `<img class="avatar-img" src="${esc(cm.avatar_url)}" alt="" onerror="this.remove()" />` : ""}</div>
                          <div class="yt-comment-body">
                            <div class="yt-comment-head"><span>${esc(cm.author)}</span><span style="font-weight:400;color:var(--muted);font-size:11px">${esc(cm.published)}</span></div>
                            <div class="yt-comment-text">${esc(cm.text)}</div>
                            ${cm.likes ? `<div class="yt-comment-likes">👍 ${esc(cm.likes)}</div>` : ""}
                          </div>
                        </div>`).join("")
                  : `<div style="padding:28px 12px;text-align:center;color:var(--muted)">Sin comentarios disponibles en este video.</div>`)
          ) : `<div style="padding:36px 12px;display:flex;flex-direction:column;align-items:center;gap:10px;color:var(--muted)"><div class="spinner-ring" style="width:22px;height:22px"></div><div>Cargando detalles y comentarios...</div></div>`}
               </div>
             </aside>`}
          </div>
        </div>`;
    },

    renderDiscord(state) {
      if (state.discordLoading || (state.discordMounted && !state.discordHibernated)) {
        return `
          <div class="dc-root" id="dc-host-slot">
            <div class="dc-setup-wrap">
              <div class="dc-setup-card" style="text-align:center;align-items:center;gap:12px">
                <div class="spinner-ring"></div>
                <div style="font-size:15px;font-weight:700">Conectando con Discord Web...</div>
                <div style="font-size:12.5px;color:var(--muted);max-width:380px">
                  Compartiendo motor Chromium con SwiftPlay v2. Puedes usar voz E2EE, pantalla compartida, servidores y DMs reales.
                </div>
              </div>
            </div>
          </div>`;
      }
      const isHib = Boolean(state.discordHibernated);
      return `
        <div class="dc-root" id="dc-host-slot">
          <div class="dc-setup-wrap">
            <div class="dc-setup-card" style="text-align:center;align-items:center;gap:14px">
              ${SP.platformIconSvg("discord", "#5865F2", 38)}
              <div style="font-size:17px;font-weight:700">${isHib ? "Discord hibernado · 0 MB" : "Discord Web real · 0 MB"}</div>
              <div style="font-size:13px;line-height:1.55;color:var(--muted);max-width:430px">
                Comparte el motor Chromium de SwiftPlay para consumir menos RAM. Mientras estés en otras pestañas queda oculto manteniendo tu voz y alertas activas, o puedes hibernarlo cuando quieras a 0 MB.
              </div>
              ${state.discordError ? `<div style="font-size:12px;color:#FF6B81;max-width:420px">${esc(state.discordError)}</div>` : ""}
              <button class="subtab-pill active" data-action="discord-open" style="padding:8px 18px;font-size:13px">▶ Abrir Discord</button>
            </div>
          </div>
        </div>`;
    },

    renderGemini(state) {
      if (state.geminiMounted) {
        return `<div class="dc-root" id="gm-host-slot"></div>`;
      }
      if (state.geminiLoading) {
        return `
          <div class="dc-root" id="gm-host-slot">
            <div class="dc-setup-wrap">
              <div class="dc-setup-card" style="text-align:center;align-items:center;gap:12px">
                <div class="spinner-ring"></div>
                <div style="font-size:15px;font-weight:700">Cargando Gemini Web...</div>
                <div style="font-size:12.5px;color:var(--muted);max-width:380px">
                  Reutiliza el motor Chromium de SwiftPlay v2 para ahorrar RAM y conserva tu sesión de Google cuando lo cierras.
                </div>
              </div>
            </div>
          </div>`;
      }
      return `
        <div class="dc-root" id="gm-host-slot">
          <div class="dc-setup-wrap">
            <div class="dc-setup-card" style="text-align:center;align-items:center;gap:14px">
              ${SP.platformIconSvg("gemini", "#4E8CFF", 38)}
              <div style="font-size:17px;font-weight:700">Gemini Web apagado · 0 MB</div>
              <div style="font-size:13px;line-height:1.55;color:var(--muted);max-width:430px">
                Permanece apagado a 0 MB hasta que entras aquí. Cuando termines de usarlo puedes cerrarlo arriba para liberar toda su RAM sin perder tu sesión de Google.
              </div>
              ${state.geminiError ? `<div style="font-size:12px;color:#FF6B81;max-width:420px">${esc(state.geminiError)}</div>` : ""}
              <button class="subtab-pill active" data-action="gemini-open" style="padding:8px 18px;font-size:13px">▶ Abrir Gemini</button>
            </div>
          </div>
        </div>`;
    },

    renderWeb(state) {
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
                    <div class="web-card web-card-fav" data-action="web-open-url" data-url="${esc(b.url)}" title="${esc(b.url)}">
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
          : `<div class="web-empty">Aún no tienes favoritos. Abre una web y presiona <strong>★</strong> arriba para fijarla aquí.</div>`;

        const bgTabsHtml = bgTabs.length
          ? `<div class="web-section">
              <div class="web-section-head">
                <span class="web-section-title">Pestañas en pausa</span>
                <span class="web-section-count">${bgTabs.length}</span>
              </div>
              <div class="web-favs-row">
                ${bgTabs
                  .map((t) => {
                    const host = hostOf(t.url);
                    const title = tabLabel(t);
                    const letter = title.charAt(0).toUpperCase();
                    return `
                      <div class="web-card web-card-fav" data-action="web-resume" data-slot="${t.slot}" title="${esc(t.url)}">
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
            <div class="web-stage-status">
              ${activeTab.mounted
                ? `<button class="web-resume-pill" type="button" data-action="web-resume" data-slot="${activeTab.slot}">▶ Volver a ${esc(tabLabel(activeTab))}</button>`
                : `<span class="dc-status-pill">Apagado · 0 MB</span>`}
            </div>

            <div class="web-home-center">
              <form class="web-home-search" id="web-home-form">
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

              <div class="web-divider"></div>

              <div class="web-section">
                <div class="web-section-head">
                  <span class="web-section-title">★ Favoritos (${bookmarks.length})</span>
                </div>
                ${bmHtml}
              </div>

              ${bgTabsHtml}
            </div>
          </div>`;
      }

      return `<div class="web-shell">${tabstripHtml}${stageHtml}</div>`;
    },

    renderWatchParty(state) {
      const wp = state.watchparty;
      return `
        <div class="wp-v1-wrap">
          <div class="wp-hdr">
            <div style="display:flex;align-items:center;gap:8px">
              <span style="font-size:12px;color:var(--muted)">Tu código SwiftPlay:</span>
              <span class="wp-code-pill">${esc(wp.myCode)}</span>
              <button class="subtab-pill" data-wp-act="copy-code">${wp.copied ? "Copiado ✓" : "Copiar"}</button>
            </div>
            <form class="wp-add-row" style="flex:1;min-width:260px" data-wp-add-form="1">
              <input class="wp-add-input" id="wp-add-code" placeholder="Código de amigo (ej: FINZ-7K2M)" autocomplete="off" />
              <button class="subtab-pill active" type="submit">+ Agregar amigo</button>
            </form>
          </div>

          <div class="wp-friends-list">
            ${wp.friends
          .map((f) => {
            const exp = state.wpExpanded.has(f.code);
            const statusLabel = f.status === "active" ? "Activo" : f.status === "idle" ? "Inactivo" : "Desconectado";
            const statusColor = f.status === "active" ? "var(--talk)" : f.status === "idle" ? "#FACC15" : "var(--muted)";
            const slots = [
              { key: "youtube", name: "YouTube", color: "#FF0033", data: f.youtube, deck: "video" },
              { key: "twitch", name: "Twitch", color: "#9146FF", data: f.twitch, deck: "video" },
              { key: "kick", name: "Kick", color: "#53FC18", data: f.kick, deck: "video" },
              { key: "ytmusic", name: "YT Music", color: "#FF2E54", data: f.ytmusic, deck: "music" },
            ];
            return `
                  <article class="wp-friend-card">
                    <div class="wp-friend-hdr" data-wp-toggle="${esc(f.code)}">
                      <div style="display:flex;align-items:center;gap:11px;min-width:0">
                        <div class="wp-friend-ava ${f.status === "active" ? "" : f.status === "idle" ? "idle" : "off"}">${esc(initial(f.name))}</div>
                        <div style="min-width:0">
                          <div style="display:flex;align-items:center;gap:7px;flex-wrap:wrap">
                            <span style="font-size:14px;font-weight:700">${esc(f.name)}</span>
                            <span class="wp-plat-tag">${esc(f.code)}</span>
                            <span style="font-size:11px;font-weight:700;color:${statusColor}">● ${statusLabel}</span>
                          </div>
                          <div style="font-size:12px;color:var(--muted);margin-top:2px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis">${esc(f.summary)}</div>
                        </div>
                      </div>
                      <div style="display:flex;align-items:center;gap:6px;flex-shrink:0">
                        ${f.youtube ? `<span class="wp-plat-tag">YT</span>` : ""}
                        ${f.twitch ? `<span class="wp-plat-tag">Twitch</span>` : ""}
                        ${f.kick ? `<span class="wp-plat-tag">Kick</span>` : ""}
                        ${f.ytmusic ? `<span class="wp-plat-tag">Music</span>` : ""}
                        <button class="dc-icon-btn" type="button" title="Expandir o colapsar">${exp ? "▾" : "▸"}</button>
                        <button class="dc-icon-btn" type="button" data-wp-remove="${esc(f.code)}" title="Quitar amigo">×</button>
                      </div>
                    </div>

                    ${exp
                ? `<div class="wp-sub-grid">
                             ${slots
                  .map((s) => {
                    const hasItem = Boolean(s.data);
                    const joined = hasItem && wp.joinedKey === `${f.code}:${s.key}`;
                    return `
                                   <div class="wp-subcard ${joined ? "joined" : ""} ${hasItem ? "" : "empty"}" ${hasItem ? `data-wp-join="${esc(f.code)}:${s.key}"` : ""}>
                                     <div class="wp-sub-thumb" style="background:${hasItem ? esc(s.data.bg) : "var(--base)"}">
                                       ${SP.platformIconSvg(s.key, s.color, 30)}
                                     </div>
                                     <div class="wp-sub-info">
                                       <div class="wp-sub-badge">${SP.platformIconSvg(s.key, s.color, 13)} ${s.name}</div>
                                       <div class="wp-sub-title">${hasItem ? esc(s.data.title) : `Sin actividad en ${s.name}`}</div>
                                       <div class="wp-sub-foot">
                                         <span style="font-size:11.5px;color:var(--muted);white-space:nowrap;overflow:hidden;text-overflow:ellipsis">${hasItem ? esc(s.data.sub) : "En espera"}</span>
                                         ${joined ? `<span style="font-size:11px;font-weight:700;color:var(--accent)">● Viendo juntos</span>` : ""}
                                       </div>
                                     </div>
                                   </div>`;
                  })
                  .join("")}
                           </div>`
                : ""
              }
                  </article>`;
          })
          .join("")}
          </div>
        </div>`;
    },
  };
})();