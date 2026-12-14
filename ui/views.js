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

        const isKickCat = kind === "kick" && item.meta && !["kick", "offline", "desconectado", "en directo"].includes(String(item.meta).trim().toLowerCase());
        const metaSubHtml = item.meta
          ? (isKickCat
            ? ` · <span class="link-kick-cat" data-kick-cat="${esc(item.gameSlug || "")}" data-kick-cat-name="${esc(item.meta)}" title="Ver más transmisiones de ${esc(item.meta)}">${esc(item.meta)}</span>`
            : ` · ${esc(item.meta)}`)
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
                <span class="link-author" data-channel="${esc(chanKey)}" data-channel-name="${esc(item.author)}">${esc(item.author)}</span>${metaSubHtml}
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
        const chCanCat = p === "kick" && chObj && chObj.live && chObj.meta && !["kick", "offline", "desconectado"].includes(String(chObj.meta).trim().toLowerCase());
        const chMetaLabel = chCanCat
          ? `<span class="link-kick-cat" data-kick-cat="${esc(chObj.gameSlug || "")}" data-kick-cat-name="${esc(chObj.meta)}" title="Ver más transmisiones de ${esc(chObj.meta)}">${esc(chObj.meta)}</span>`
          : esc(chObj ? chObj.meta : "");
        return `
          <div class="channel-banner">
            <div class="channel-banner-left">
              <div class="channel-avatar-lg" style="position:relative;overflow:hidden">${esc(initial(chObj ? chObj.author : state.channelView))}${avatarHtml}</div>
              <div>
                <div class="section-title">${esc(chObj ? chObj.author : state.channelView)}</div>
                <div class="section-sub">${chObj && chObj.live ? `● EN VIVO · ${chMetaLabel} · ${fmtViewers(chObj.viewers) || 0} espectadores` : (fStr || "Canal desconectado en este momento")}${chObj && chObj.bio ? ` · ${esc(chObj.bio)}` : ""}</div>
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

      const renderKickCategoryCard = (cat, idx = 0) => {
        const delay = Math.min(480, idx * 35);
        const vStr = fmtViewers(cat.viewers);
        const tags = Array.isArray(cat.tags) ? cat.tags.slice(0, 2) : [];
        return `
          <article class="kick-cat-card ${cardAnimClass(animate)}" ${delayStyle(delay, animate)} data-kick-cat="${esc(cat.slug)}" data-kick-cat-name="${esc(cat.name)}">
            <div class="kick-cat-poster">
              ${SP.platformIconSvg("kick", "#53FC18", 34)}
              ${cat.banner_url ? `<img class="kick-cat-img" src="${esc(cat.banner_url)}" alt="" loading="lazy" decoding="async" onerror="this.remove()" />` : ""}
              ${vStr ? `<span class="kick-cat-viewers">● ${esc(vStr)}</span>` : ""}
            </div>
            <div class="kick-cat-title" title="${esc(cat.name)}">${esc(cat.name)}</div>
            <div class="kick-cat-sub">${esc(tags.length ? tags.join(" · ") : (cat.parent_name || "Categoría Kick"))}</div>
          </article>`;
      };

      const isFavFn = (id) => state.favorites[p].has(String(id).toLowerCase());

      if (p === "kick" && state.kickCategoryView) {
        const cv = state.kickCategoryView;
        const catInfo = cv.category || {};
        const catTitle = cv.name || catInfo.name || cv.slug || "Categoría";
        const catBanner = catInfo.banner_url || "";
        const catTags = Array.isArray(catInfo.tags) ? catInfo.tags : [];
        const totalViewers = fmtViewers(catInfo.viewers);
        const curLang = cv.lang || "ES";
        const catStreams = Array.isArray(cv.streams) ? cv.streams : [];
        const cPageIdx = cv.page || 0;
        const cPageCount = Math.max(1, Math.ceil(catStreams.length / 24));
        const cSafePage = Math.min(cPageIdx, cPageCount - 1);
        const cSlice = catStreams.slice(cSafePage * 24, (cSafePage + 1) * 24);
        const backBtnLabel = cv.fromPlayer && state.playingVideo && state.playingVideo.kind === "kick"
          ? "← Volver a la transmisión"
          : "← Volver";

        return `
          <div class="kick-cat-banner">
            <div class="kick-cat-banner-left">
              <div class="kick-cat-banner-art">
                ${SP.platformIconSvg("kick", "#53FC18", 28)}
                ${catBanner ? `<img class="kick-cat-img" src="${esc(catBanner)}" alt="" onerror="this.remove()" />` : ""}
              </div>
              <div style="min-width:0">
                <div class="kick-cat-eyebrow">CATEGORÍA EN KICK</div>
                <div class="section-title">${esc(catTitle)}</div>
                <div class="section-sub">
                  ${totalViewers ? `<span style="color:#53FC18;font-weight:700">● ${esc(totalViewers)} espectadores globales</span> · ` : ""}
                  ${catStreams.length ? `${catStreams.length} directos cargados (${curLang === "ES" ? "Español" : "Global"})` : (cv.loading ? "Buscando directos..." : "Sin directos en este filtro")}
                  ${catTags.length ? ` · ${esc(catTags.join(" · "))}` : ""}
                </div>
              </div>
            </div>
            <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap">
              <button class="subtab-pill ${curLang === "ES" ? "active" : ""}" data-kick-cat-lang="ES">Español</button>
              <button class="subtab-pill ${curLang === "ALL" ? "active" : ""}" data-kick-cat-lang="ALL">Global</button>
              <button class="tool-btn" data-action="reload-kick-cat" title="Actualizar directos de la categoría">↻ Actualizar</button>
              ${cPageCount > 1 ? renderPager(cPageCount, cSafePage, "data-kick-cat-page") : ""}
              <button class="subtab-pill" data-action="close-kick-cat">${backBtnLabel}</button>
            </div>
          </div>
          ${cv.loading
            ? `<div style="padding:64px 16px;display:flex;flex-direction:column;align-items:center;gap:12px;color:var(--muted)"><div class="spinner-ring"></div><div>Cargando transmisiones en "${esc(catTitle)}"...</div></div>`
            : cv.error
              ? `<div style="padding:52px 16px;text-align:center;color:var(--muted)"><div style="margin-bottom:12px">${esc(cv.error)}</div><button class="subtab-pill active" data-action="reload-kick-cat">Reintentar</button></div>`
              : (!cSlice.length && curLang === "ES"
                ? `<div style="padding:52px 16px;text-align:center;color:var(--muted);display:flex;flex-direction:column;align-items:center;gap:12px">
                     <div>No hay directos en español en "${esc(catTitle)}" en este momento.</div>
                     <button class="subtab-pill active" data-kick-cat-lang="ALL">Ver transmisiones Globales en ${esc(catTitle)} →</button>
                   </div>`
                : renderCardGrid(cSlice, "kick", state, animate, isFavFn, `No hay directos activos en "${catTitle}" ahora mismo.`))}
        `;
      }

      if (p === "kick" && state.subtab === "Categorías") {
        const kc = state.kickCategories || { loading: false, error: "", items: [] };
        const cats = kc.items || [];
        const catHeading = q
          ? `Categorías en Kick para "${state.searchQuery}"`
          : "Explorar categorías en Kick";
        return `
          <div class="section-head">
            <div>
              <div class="section-title">${esc(catHeading)}</div>
              <div class="section-sub">Selecciona una categoría para ver quién está transmitiendo en vivo</div>
            </div>
            <div style="display:flex;align-items:center;gap:8px">
              ${q ? `<button class="subtab-pill" data-action="clear-search">Limpiar filtro</button>` : ""}
              <button class="tool-btn" data-action="reload-kick-cats" title="Actualizar categorías">↻ Actualizar</button>
            </div>
          </div>
          ${kc.loading && !cats.length
            ? `<div style="padding:64px 16px;display:flex;flex-direction:column;align-items:center;gap:12px;color:var(--muted)"><div class="spinner-ring"></div><div>Cargando categorías populares de Kick...</div></div>`
            : kc.error && !cats.length
              ? `<div style="padding:52px 16px;text-align:center;color:var(--muted)"><div style="margin-bottom:12px">${esc(kc.error)}</div><button class="subtab-pill active" data-action="reload-kick-cats">Reintentar</button></div>`
              : cats.length
                ? `<div class="kick-cats-grid">${cats.map((c, i) => renderKickCategoryCard(c, i)).join("")}</div>`
                : `<div style="padding:48px 16px;text-align:center;color:var(--muted)">No se encontraron categorías para "${esc(state.searchQuery)}".</div>`}
        `;
      }

      const liveFeed = state.liveFeeds && state.liveFeeds[p] ? state.liveFeeds[p] : { loading: false, error: "", items: [] };
      const allLiveItems = liveFeed.items || [];
      const pageIdx = state.pages[p] || 0;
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
        const matchedCats = p === "kick" && Array.isArray(liveFeed.categories) ? liveFeed.categories.slice(0, 6) : [];
        return `
          ${matchedCats.length ? `
            <div class="section-head">
              <div><div class="section-title">Categorías</div></div>
            </div>
            <div class="kick-cats-grid compact" style="margin-bottom:22px">${matchedCats.map((c, i) => renderKickCategoryCard(c, i)).join("")}</div>
          ` : ""}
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
        const authorName = t.author || "YouTube Music";
        const canOpenArtist = authorName && authorName.toLowerCase() !== "youtube music";
        const authorHtml = canOpenArtist
          ? `<span class="ytm-inline-artist" data-open-ytm-artist="${esc(t.artistId || "")}" data-ytm-artist-name="${esc(authorName)}" data-ytm-artist-vid="${esc(t.id)}" title="Ver perfil de ${esc(authorName)}">${esc(authorName)}</span>`
          : esc(authorName);
        return `
          <div class="track-row ${playing ? "playing" : ""} ${cardAnimClass(animate)}" ${delayStyle(idx * 45, animate)} data-open-id="${esc(t.id)}" data-open-kind="music" data-open-from="${fromSrc}">
            <div class="track-art-sm" style="background:${esc(t.bg || "#1E222E")}">${renderTrackThumb(t, 18)}${playing ? eqOverlayHtml() : ""}</div>
            <div style="min-width:0">
              <div class="track-row-title">${esc(t.title)}</div>
              <div class="track-row-sub">${authorHtml}${t.album ? ` · ${esc(t.album)}` : ""}</div>
            </div>
            <div class="track-row-sub">${playing ? (state.musicPaused ? "En pausa" : "Reproduciendo") : "Canción"}</div>
            <div class="track-row-sub" style="text-align:right">${esc(t.dur || "—")}</div>
            <button class="card-fav-btn ${saved ? "fav" : ""}" data-save-music="${esc(t.id)}" title="${saved ? "Quitar de Mi música" : "Guardar en Mi música"}">${saved ? "♥" : "♡"}</button>
          </div>`;
      };

      const renderArtistStripCard = (a) => {
        const av = a.thumbUrl
          ? `<img class="avatar-img" src="${esc(a.thumbUrl)}" alt="" loading="lazy" decoding="async" onerror="this.remove()" />`
          : "";
        return `
          <div class="channel-row-card" data-svc="music" data-open-ytm-artist="${esc(a.browseId || a.artistId || "")}" data-ytm-artist-name="${esc(a.title)}">
            <div class="channel-row-avatar">${esc(initial(a.title))}${av}</div>
            <div class="channel-row-meta">
              <div class="channel-row-name">${esc(a.title)}</div>
              <div class="channel-row-sub">${esc(a.author || "Artista en YouTube Music")}</div>
            </div>
            <span class="subtab-pill" style="padding:4px 9px;font-size:11px;flex-shrink:0">Perfil →</span>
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
                const isArtist = item.kind === "artist";
                const isPl = !isArtist && (item.kind === "playlist" || (!item.id && (item.browseId || item.playlistId)));
                const saved = !isPl && !isArtist && state.myMusic && state.myMusic.has(item.id);
                const playing = !isPl && !isArtist && state.playingMusic && state.playingMusic.id === item.id;
                const openAttrs = isArtist
                  ? `data-open-ytm-artist="${esc(item.browseId || item.artistId || "")}" data-ytm-artist-name="${esc(item.title)}"`
                  : isPl
                    ? `data-open-kind="ytm-playlist" data-ytm-browse="${esc(item.browseId || "")}" data-ytm-playlist="${esc(item.playlistId || "")}"`
                    : `data-open-id="${esc(item.id)}" data-open-kind="music"`;
                const subMeta = [item.author, item.dur].filter(Boolean).join(" • ");
                return `
                  <div class="music-tile ${playing ? "playing" : ""} ${cardAnimClass(animate)}" ${delayStyle(delay, animate)} ${openAttrs}>
                    <div class="music-cover ${isArtist ? "is-artist" : ""}" style="background:${esc(item.bg || "#1E222E")}">
                      <div class="music-cover-rings"></div>
                      ${renderTrackThumb(item, 42)}
                      ${isArtist ? `<span class="music-playlist-badge">Artista</span>` : isPl ? `<span class="music-playlist-badge">Lista</span>` : ""}
                      <div class="music-play-fab">${isArtist ? "→" : "▶"}</div>
                    </div>
                    <div class="music-tile-foot">
                      <div class="music-tile-txt">
                        <div class="music-title">${esc(item.title)}</div>
                        <div class="music-artist">${esc(subMeta || "YouTube Music")}</div>
                      </div>
                      ${!isPl && !isArtist ? `<button class="tile-more-btn" data-save-music="${esc(item.id)}" title="${saved ? "Quitar de Mi música" : "Guardar en Mi música"}">${saved ? "♥" : "♡"}</button>` : ""}
                    </div>
                  </div>`;
              })
              .join("")}
          </div>
        </section>`;

      if (state.ytmPlaylistView) {
        const pv = state.ytmPlaylistView;
        const backLabel = state.ytmArtistView ? "← Volver al artista" : "← Volver";
        if (pv.loading) {
          return `
            <div style="margin-bottom:14px"><button class="subtab-pill" data-action="close-ytm-playlist">${backLabel}</button></div>
            <div style="padding:48px;text-align:center;color:var(--muted)"><div class="spinner-ring" style="margin:0 auto 14px"></div><div>Cargando álbum o playlist...</div></div>`;
        }
        if (pv.error) {
          return `
            <div style="margin-bottom:14px"><button class="subtab-pill" data-action="close-ytm-playlist">${backLabel}</button></div>
            <div style="padding:40px;text-align:center;color:var(--muted)"><div>${esc(pv.error)}</div></div>`;
        }
        const d = pv.data || { title: "Playlist", subtitle: "", artwork: "", tracks: [] };
        const plTracks = d.tracks || [];
        return `
          <div style="display:flex;align-items:center;gap:14px;margin-bottom:20px">
            <button class="subtab-pill" data-action="close-ytm-playlist">${backLabel}</button>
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

      if (state.ytmArtistView) {
        const av = state.ytmArtistView;
        const backText = av.fromPlayer && state.playingMusic ? "← Volver al reproductor" : "← Volver";
        if (av.loading) {
          return `
            <div style="margin-bottom:14px"><button class="subtab-pill" data-action="close-ytm-artist">${backText}</button></div>
            <div style="padding:52px;text-align:center;color:var(--muted)">
              <div class="spinner-ring" style="margin:0 auto 14px"></div>
              <div>Cargando perfil y canciones de ${esc(av.hintName || "artista")}...</div>
            </div>`;
        }
        if (av.error) {
          return `
            <div style="margin-bottom:14px"><button class="subtab-pill" data-action="close-ytm-artist">${backText}</button></div>
            <div style="padding:42px;text-align:center;color:var(--muted)">
              <div style="margin-bottom:12px">${esc(av.error)}</div>
              <button class="subtab-pill active" data-open-ytm-artist="${esc(av.browseId || "")}" data-ytm-artist-name="${esc(av.hintName || "")}" data-ytm-artist-vid="${esc(av.videoId || "")}">Reintentar</button>
            </div>`;
        }
        const d = av.data || { name: av.hintName || "Artista", subtitle: "", description: "", avatar: "", banner: "", tracks: [], albums: [], singles: [] };
        const aTracks = d.tracks || [];
        const aAlbums = d.albums || [];
        const aSingles = d.singles || [];
        const heroImg = d.banner || d.avatar || (aTracks[0] && aTracks[0].thumbUrl) || "";
        return `
          <div class="ytm-artist-hero">
            ${heroImg ? `<div class="ytm-artist-hero-bg"><img src="${esc(heroImg)}" alt="" aria-hidden="true" onerror="this.remove()" /></div>` : ""}
            <div class="ytm-artist-hero-inner">
              <div class="ytm-artist-avatar">${esc(initial(d.name))}${d.avatar ? `<img class="avatar-img" src="${esc(d.avatar)}" alt="" onerror="this.remove()" />` : ""}</div>
              <div class="ytm-artist-meta">
                <div class="ytm-artist-badge">PERFIL DEL ARTISTA</div>
                <div class="ytm-artist-name">${esc(d.name)}</div>
                <div class="ytm-artist-sub">${esc(d.subtitle || `${aTracks.length} canciones disponibles`)}</div>
                ${d.description ? `<div class="ytm-artist-desc">${esc(d.description)}</div>` : ""}
              </div>
              <div class="ytm-artist-actions">
                ${aTracks.length ? `
                  <button class="subtab-pill active" data-action="play-ytm-artist">▶ Reproducir todo</button>
                  <button class="subtab-pill" data-action="shuffle-ytm-artist">🔀 Aleatorio</button>
                ` : ""}
                <button class="subtab-pill" data-action="close-ytm-artist">${backText}</button>
              </div>
            </div>
          </div>
          <div class="section-head">
            <div>
              <div class="section-title">Canciones de ${esc(d.name)}</div>
              <div class="section-sub">${aTracks.length} pistas disponibles</div>
            </div>
          </div>
          <div class="list-rows" style="margin-bottom:24px">
            ${aTracks.length ? aTracks.map((t, i) => renderTrackRow(t, i, "artist")).join("") : `<div style="padding:32px;text-align:center;color:var(--muted)">No se encontraron canciones para este artista.</div>`}
          </div>
          ${aAlbums.length ? renderShelfSection({ title: "Álbumes", subtitle: d.name, items: aAlbums }, 410) : ""}
          ${aSingles.length ? renderShelfSection({ title: "Sencillos y EP", subtitle: d.name, items: aSingles }, 411) : ""}
        `;
      }

      const q = (state.searchQuery || "").trim();
      if (q) {
        const sr = state.ytmSearch || { loading: false, error: "", tracks: [], collections: [], artists: [] };
        const tracks = sr.tracks || [];
        const collections = sr.collections || [];
        const artists = sr.artists || [];
        if (sr.loading && !tracks.length && !collections.length && !artists.length) {
          return `
            <div class="section-head"><div class="section-title">Buscando en YT Music "${esc(q)}"...</div></div>
            <div style="padding:46px;text-align:center;color:var(--muted)"><div class="spinner-ring" style="margin:0 auto 14px"></div><div>Buscando canciones, artistas y álbumes...</div></div>`;
        }
        if (sr.error && !tracks.length && !collections.length && !artists.length) {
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
          ${artists.length ? `
            <div class="section-head" style="margin-bottom:10px"><div><div class="section-title" style="font-size:15.5px">Artistas</div></div></div>
            <div class="channels-strip">${artists.slice(0, 8).map(renderArtistStripCard).join("")}</div>
          ` : ""}
          ${collections.length ? renderShelfSection({ title: "Álbumes y playlists", subtitle: "", items: collections.slice(0, 14) }, 99) : ""}
          <div class="section-head" style="margin-bottom:10px"><div><div class="section-title" style="font-size:15.5px">Canciones (${tracks.length})</div></div></div>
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

      if (state.subtab === "Escuchar juntos") {
        return this.renderMusicWatchPartyPanel(state, false);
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
        const rightTab = state.ytmRightTab === "lyrics"
          ? "lyrics"
          : state.ytmRightTab === "watchparty"
            ? "watchparty"
            : "queue";
        const wp = state.watchparty || {};
        const wpReadOnly = Boolean(
          wp.partyHostCode && wp.partyHostCode !== wp.myCode && !wp.partyAllowGuestControl
        );
        const lyr = state.ytmLyrics || { videoId: "", loading: false, error: "", synced: false, lines: [], plain: "", source: "", activeIdx: -1 };
        const lyrForCurrent = lyr.videoId === track.id;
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
        const canArtist = Boolean(track.author && track.author.toLowerCase() !== "youtube music");

        let rightBodyHtml = "";
        let rightSubText = "";
        if (rightTab === "watchparty") {
          const inParty = Boolean(wp.partyHostCode);
          const curWpName = (wp.displayName && wp.displayName.trim()) || (state.ytAccount && state.ytAccount.authenticated && state.ytAccount.name) || wp.myCode || "SwiftPlay";
          rightSubText = inParty
            ? (wp.partyHostCode === wp.myCode
              ? `Anfitrión · ${(wp.partyMembers || []).length || 1} en sala`
              : `En sala de ${wp.partyHostName || wp.partyHostCode} · ${wpReadOnly ? "Solo escuchar" : "Control compartido"}`)
            : (wp.connected ? `Conectado como ${curWpName} (${wp.myCode || "SwiftPlay"})` : "Sincroniza canciones y playlist en vivo");
          rightBodyHtml = this.renderMusicWatchPartyPanel(state, true);
        } else if (rightTab === "lyrics") {
          rightSubText = (!lyrForCurrent || lyr.loading)
            ? "Buscando letra de la canción..."
            : lyr.synced
              ? `${lyr.source || "Letra sincronizada"} · Toca un verso para saltar`
              : (lyr.source || "Letra de la canción");
          if (!lyrForCurrent || lyr.loading) {
            rightBodyHtml = `
              <div class="music-lyrics-empty">
                <div class="spinner-ring" style="margin:0 auto 12px"></div>
                <div>Cargando letra de "${esc(track.title)}"...</div>
              </div>`;
          } else if (lyr.error) {
            rightBodyHtml = `
              <div class="music-lyrics-empty">
                <div style="margin-bottom:10px">${esc(lyr.error)}</div>
                <button type="button" class="subtab-pill active" data-action="reload-ytm-lyrics">Reintentar letra</button>
              </div>`;
          } else if (lyr.synced && Array.isArray(lyr.lines) && lyr.lines.length) {
            const actIdx = Number.isInteger(lyr.activeIdx) ? lyr.activeIdx : -1;
            rightBodyHtml = `
              <div class="music-lyrics-scroll" id="ytm-lyrics-scroll">
                ${lyr.lines
                  .map((ln, idx) => {
                    const cls = idx === actIdx ? "active" : (actIdx > idx ? "past" : "");
                    return `<button type="button" class="ytm-lyric-line synced ${cls}" data-lyric-idx="${idx}" data-lyric-ms="${Number(ln.start_ms || 0)}">${esc(ln.text)}</button>`;
                  })
                  .join("")}
                ${lyr.source ? `<div class="ytm-lyrics-source">${esc(lyr.source)}</div>` : ""}
              </div>`;
          } else if (lyr.plain) {
            rightBodyHtml = `
              <div class="music-lyrics-scroll" id="ytm-lyrics-scroll">
                <div class="ytm-lyrics-plain">${esc(lyr.plain)}</div>
                ${lyr.source ? `<div class="ytm-lyrics-source">${esc(lyr.source)}</div>` : ""}
              </div>`;
          } else {
            rightBodyHtml = `
              <div class="music-lyrics-empty">
                <div style="font-weight:600;color:var(--text);margin-bottom:4px">Letra no disponible</div>
                <div style="margin-bottom:12px">No encontramos letra registrada para esta pista.</div>
                <button type="button" class="subtab-pill" data-action="reload-ytm-lyrics">↻ Buscar de nuevo</button>
              </div>`;
          }
        } else {
          rightSubText = state.ytmRadioLoading
            ? "Generando radio infinita..."
            : `Reproduciendo desde YouTube Music · ${queue.length} canciones`;
          rightBodyHtml = `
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
                    const qCanArtist = item.author && item.author.toLowerCase() !== "youtube music";
                    return `
                      <div class="queue-row ${active ? "playing" : ""} ${wpReadOnly ? "wp-locked" : ""} ${cardAnimClass(queueAnim)}" ${delayStyle(Math.min(540, idx * 45), queueAnim)} ${wpReadOnly ? `title="Modo Solo escuchar activo"` : `data-open-id="${esc(item.id)}" data-open-kind="music" data-open-from="queue"`}>
                        <div class="track-art-sm" style="width:36px;height:36px;background:${esc(item.bg || "#1E222E")}">${qImg}${SP.platformIconSvg("ytmusic", "rgba(255,255,255,0.45)", 16)}${eqHtml}</div>
                        <div style="min-width:0">
                          <div class="track-row-title">${esc(item.title)}</div>
                          <div class="track-row-sub">${qCanArtist ? `<span class="ytm-inline-artist" data-open-ytm-artist="${esc(item.artistId || "")}" data-ytm-artist-name="${esc(item.author)}" data-ytm-artist-vid="${esc(item.id)}" title="Ver perfil de ${esc(item.author)}">${esc(item.author)}</span>` : esc(item.author)}</div>
                        </div>
                        <div class="queue-row-actions">
                          <span>${esc(item.dur || "—")}</span>
                          <button class="card-fav-btn ${isSaved ? "fav" : ""}" data-save-music="${esc(item.id)}" title="${isSaved ? "Quitar de favoritos" : "Agregar a favoritos"}">${isSaved ? "♥" : "♡"}</button>
                          <button class="card-fav-btn" data-remove-queue="${esc(item.id)}" title="Quitar de la cola" ${wpReadOnly ? "disabled" : ""}>×</button>
                        </div>
                      </div>`;
                  })
                  .join("")
                : `<div style="padding:24px;text-align:center;color:var(--muted)">Sin canciones siguientes en la cola.</div>`}
            </div>`;
        }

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
                  <div class="music-big-cover ${coverEnter ? "cover-enter" : ""} ${state.musicPaused ? "is-paused" : ""}" title="Clic: pausar/reanudar · Doble clic: minimizar" style="background:${esc(track.bg || "#2B1835")}">
                    <div class="music-cover-rings"></div>
                    ${bigImg}
                    ${SP.platformIconSvg("ytmusic", "rgba(255,255,255,0.45)", 96)}
                  </div>
                  <div style="font-size:21px;font-weight:700;margin-top:20px;text-align:center;max-width:560px">${esc(track.title)}</div>
                  <div style="font-size:13px;color:var(--muted);margin-top:5px;text-align:center;display:flex;align-items:center;justify-content:center;gap:6px;flex-wrap:wrap">
                    ${canArtist
                      ? `<button type="button" class="ytm-artist-pill-link" data-open-ytm-artist="${esc(track.artistId || "")}" data-ytm-artist-name="${esc(track.author)}" data-ytm-artist-vid="${esc(track.id)}" title="Ver perfil y canciones de ${esc(track.author)}">${esc(track.author)} ↗</button>`
                      : `<span>${esc(track.author)}</span>`}
                    ${track.album ? `<span>· ${esc(track.album)}</span>` : ""}
                  </div>
                  ${state.musicError ? `<div style="font-size:12px;color:#FF6B81;margin-top:8px;text-align:center">${esc(state.musicError)} <button class="subtab-pill" style="margin-left:8px" data-open-id="${esc(track.id)}" data-open-kind="music" data-open-from="queue">Reintentar</button></div>` : ""}
                  <div style="display:flex;gap:8px;margin-top:16px;align-items:center;flex-wrap:wrap;justify-content:center">
                    <button class="subtab-pill" data-action="prev-music" title="${wpReadOnly ? "Solo escuchar" : "Anterior"}" ${wpReadOnly ? "disabled" : ""}>⏮</button>
                    <button class="subtab-pill active" data-action="toggle-music-play" title="${wpReadOnly ? "Solo escuchar" : "Pausar / Reanudar"}" ${wpReadOnly ? "disabled" : ""}>${state.musicPaused ? "▶ Reanudar" : "⏸ Pausar"}</button>
                    <button class="subtab-pill" data-action="next-music" title="${wpReadOnly ? "Solo escuchar" : "Siguiente"}" ${wpReadOnly ? "disabled" : ""}>⏭</button>
                    <button class="subtab-pill ${saved ? "active" : ""}" data-save-music="${esc(track.id)}">${saved ? "♥ En Mi música" : "♡ Mi música"}</button>
                    ${canArtist ? `<button class="subtab-pill" data-open-ytm-artist="${esc(track.artistId || "")}" data-ytm-artist-name="${esc(track.author)}" data-ytm-artist-vid="${esc(track.id)}" title="Ver todas las canciones de ${esc(track.author)}">👤 Artista</button>` : ""}
                    <button class="subtab-pill ${rightTab === "lyrics" ? "active" : ""}" data-action="toggle-ytm-lyrics" title="Mostrar u ocultar letra de la canción">🎤 Letras</button>
                  </div>
                  ${wpReadOnly ? `<div class="wp-readonly-badge">Modo Solo escuchar · controlado por ${esc(wp.partyHostName || wp.partyHostCode)}</div>` : ""}
                </div>
              </div>
              <div class="music-queue-panel">
                <div class="music-panel-tabs" role="tablist" aria-label="Panel lateral de música">
                  <button type="button" role="tab" class="music-panel-tab" aria-selected="${rightTab === "queue" ? "true" : "false"}" data-ytm-rtab="queue">A continuación (${queue.length})</button>
                  <button type="button" role="tab" class="music-panel-tab" aria-selected="${rightTab === "lyrics" ? "true" : "false"}" data-ytm-rtab="lyrics">🎤 Letras</button>
                  <button type="button" role="tab" class="music-panel-tab" aria-selected="${rightTab === "watchparty" ? "true" : "false"}" data-ytm-rtab="watchparty">
                    ${SP.platformIconSvg("watchparty", wp.partyHostCode ? "var(--accent)" : "currentColor", 14)}
                    <span>Escuchar juntos</span>
                    ${wp.partyHostCode ? `<span class="wp-tab-dot"></span>` : ""}
                  </button>
                </div>
                <div class="music-queue-sub">${esc(rightSubText)}</div>
                ${rightBodyHtml}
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
      const nowUnixSec = Date.now() / 1000;
      const liveStartUnix = Number(state.liveStartedAtUnix || 0);
      const liveBehindSec = Math.max(0, Number(state.liveBehindSec || 0));
      const liveAtEdge = Boolean(state.liveAtEdge !== false && liveBehindSec <= 10);
      const liveElapsedSec = liveStartUnix > 0
        ? Math.max(0, Math.floor(nowUnixSec - liveStartUnix - (liveAtEdge ? 0 : liveBehindSec)))
        : Math.max(0, Math.floor(Number(state.ytCurTime || 0)));
      const liveCurStr = formatSec(liveElapsedSec);
      const livePctVal = Number.isFinite(state.liveSeekPct) ? Math.max(0, Math.min(1000, Math.round(state.liveSeekPct))) : 1000;
      const livePctCss = `${(livePctVal / 10).toFixed(1)}%`;
      const liveRightLabel = liveAtEdge ? "EN VIVO" : `-${formatSec(liveBehindSec)}`;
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
                  <span id="yt-fs-time" style="color:${isLive ? "var(--svc-color, #FF0033)" : "var(--muted)"};flex-shrink:0">${isLive ? (liveAtEdge ? `● EN VIVO · ${liveCurStr}` : `● -${formatSec(liveBehindSec)} · ${liveCurStr}`) : `${curTimeStr} / ${esc(durTimeStr)}`}</span>
                </div>
                ${isLive
          ? `<div class="vbar-seek-row is-live">
               <span class="vbar-seek-time cur" id="yt-cur-time" title="Tiempo transcurrido del directo">${liveCurStr}</span>
               <input class="seek-slider live-seek-slider" type="range" min="0" max="1000" value="${livePctVal}" style="--range-pct:${livePctCss}" data-seek="video" aria-label="Barra de tiempo del directo" />
               <button type="button" class="vbar-live-time-btn ${liveAtEdge ? "at-edge" : "is-behind"}" id="yt-dur-time" data-action="seek-live-edge" title="${liveAtEdge ? "Reproduciendo en vivo" : "Volver al punto en vivo"}">${esc(liveRightLabel)}</button>
             </div>`
          : `<div class="vbar-seek-row">
               <span class="vbar-seek-time cur" id="yt-cur-time">${curTimeStr}</span>
               <input class="seek-slider" type="range" min="0" max="1000" value="${seekVal}" style="--range-pct:${seekPctCss}" data-seek="video" aria-label="Barra de progreso del video" />
               <span class="vbar-seek-time" id="yt-dur-time">${esc(durTimeStr)}</span>
             </div>`
        }
                <div class="fs-row-main">
                  <div class="vbar-left">
                    <button class="subtab-pill vbar-back-btn" data-action="toggle-theater" title="Volver [T]">← Volver</button>
                    <div class="vbar-title" title="${esc(v.title)}">${esc(v.title)}</div>
                    <button class="vbar-author vbar-author-btn" data-open-channel-login="${esc(v.channelId || v.login || v.author)}" data-channel-name="${esc(v.author)}" title="Ver canal de ${esc(v.author)}">· ${esc(v.author)}</button>
                    ${state.playerKind === "kick" && v.meta && !["kick", "offline", "desconectado"].includes(String(v.meta).trim().toLowerCase())
          ? `<button type="button" class="kick-player-cat-pill" data-kick-cat="${esc(v.gameSlug || "")}" data-kick-cat-name="${esc(v.meta)}" title="Ver más transmisiones en ${esc(v.meta)}">${esc(v.meta)}</button>`
          : ""}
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
          ? `<button class="live-edge-pill ${esc(isYt ? "youtube" : state.playerKind)} ${liveAtEdge ? "" : "is-behind"}" id="live-edge-pill-btn" data-action="seek-live-edge" title="Sincronizar con el punto en vivo"><span class="live-dot"></span> <span id="live-edge-pill-txt">${liveAtEdge ? "EN VIVO · ⟲" : `Ir a EN VIVO (-${formatSec(liveBehindSec)})`}</span></button>`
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
                 <div style="display:flex;align-items:center;gap:5px;flex-shrink:0">
                   <button class="subtab-pill ${state.chatSyncEnabled ? "active" : ""}" data-action="toggle-chat-sync" style="height:26px;padding:0 9px;font-size:11px" title="Sincronizar chat con el retraso del video (evita spoilers)">Sync</button>
                   <button class="subtab-pill" data-action="toggle-live-chat" style="height:26px;padding:0 9px" title="Cerrar chat [C]">✕</button>
                 </div>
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
                ${state.discordMounted && !state.discordLoading ? `<button class="subtab-pill" data-action="discord-reload" style="margin-top:4px">↻ Reintentar carga</button>` : ""}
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

    renderMusicWatchPartyPanel(state, compact = false) {
      const wp = state.watchparty || {};
      const myCode = wp.myCode || "SP-0000";
      const fallbackName = (state.ytAccount && state.ytAccount.authenticated && state.ytAccount.name) || myCode;
      const currentName = (wp.displayName && wp.displayName.trim()) || fallbackName;
      const hasRelay = Boolean((wp.relayUrl || "").trim());
      const showSetup = !hasRelay || Boolean(wp.showRelaySetup);
      const statusLabel = wp.connected
        ? "Conectado"
        : wp.connecting
          ? "Conectando..."
          : "Desconectado";
      const statusColor = wp.connected
        ? "var(--talk)"
        : wp.connecting
          ? "#FACC15"
          : "var(--muted)";

      const savedFriends = Array.isArray(wp.friends) ? wp.friends : [];
      const liveMap = new Map(
        (Array.isArray(wp.friendsLive) ? wp.friendsLive : [])
          .filter((f) => f && f.code)
          .map((f) => [String(f.code).trim().toUpperCase(), f])
      );
      const mergedFriends = savedFriends.map((sf) => {
        const code = String(sf.code || "").trim().toUpperCase();
        const live = liveMap.get(code);
        return {
          code,
          name: (live && live.name) || sf.name || code,
          status: (live && live.status) || "offline",
          music: live ? live.music : null,
          allowGuestControl: live ? live.allow_guest_control !== false : true,
          guests: (live && live.music_guests) || 0,
        };
      });

      const inParty = Boolean(wp.partyHostCode);
      const isHost = inParty && wp.partyHostCode === myCode;
      const readOnly = inParty && !isHost && !wp.partyAllowGuestControl;
      const members = Array.isArray(wp.partyMembers) ? wp.partyMembers : [];

      return `
        <div class="wp-music-panel ${compact ? "is-compact" : ""}">
          <div class="wp-music-head">
            <div style="display:flex;align-items:center;gap:9px;min-width:0;flex-wrap:wrap">
              <div class="wp-music-ico">${SP.platformIconSvg("watchparty", "var(--accent)", 18)}</div>
              <div>
                <div style="font-size:${compact ? "13.5px" : "15px"};font-weight:800;display:flex;align-items:center;gap:8px">
                  <span>Escuchar juntos</span>
                  <span style="font-size:11px;font-weight:700;color:${statusColor}">● ${statusLabel}</span>
                </div>
                <div style="font-size:11.5px;color:var(--muted)">
                  <strong style="color:var(--text)">${esc(currentName)}</strong> · Código: <strong style="color:var(--text)">${esc(myCode)}</strong>
                </div>
              </div>
            </div>
            <div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap">
              <button class="subtab-pill" type="button" data-wp-act="copy-code">${wp.copied ? "Copiado ✓" : "Copiar"}</button>
              ${hasRelay
                ? `<button class="subtab-pill" type="button" data-wp-act="toggle-power">${wp.connected || wp.connecting ? "Desconectar" : "Conectar"}</button>`
                : ""}
              <button class="subtab-pill ${showSetup ? "active" : ""}" type="button" data-wp-act="toggle-relay-setup" title="Configurar URL del servidor WatchParty">Servidor</button>
            </div>
          </div>

          <form class="wp-name-card" data-wp-name-form="1">
            <div class="wp-name-card-head">
              <span style="font-size:12px;font-weight:700;color:var(--text)">Tu nombre visible</span>
              <span style="font-size:11px;color:var(--muted)">Así te verán tus amigos en WatchParty</span>
            </div>
            <div class="wp-add-row">
              <input
                class="wp-add-input"
                id="wp-name-input"
                data-wp-name-field="1"
                type="text"
                maxlength="32"
                value="${esc(wp.displayName || "")}"
                placeholder="Elige tu nombre (por defecto: ${esc(fallbackName)})"
                autocomplete="off"
              />
              <button class="subtab-pill ${wp.nameSaved ? "active" : ""}" type="submit">${wp.nameSaved ? "Guardado ✓" : "Guardar"}</button>
            </div>
          </form>

          ${wp.error ? `<div class="wp-err-line">${esc(wp.error)}</div>` : ""}

          ${showSetup ? `
            <form class="wp-setup-card" data-wp-relay-form="1">
              <div style="font-size:12.5px;font-weight:700;color:var(--text)">Servidor WatchParty (primera vez)</div>
              <div style="font-size:11.5px;color:var(--muted);line-height:1.45">
                Pega una sola vez la URL de tu Cloudflare Worker (se guarda localmente en tu PC y no queda en el código).
              </div>
              <div style="display:flex;gap:8px;align-items:center;flex-wrap:wrap">
                <input
                  class="wp-add-input"
                  id="wp-relay-input"
                  type="text"
                  value="${esc(wp.relayUrl || "")}"
                  placeholder="https://tu-worker.workers.dev"
                  autocomplete="off"
                />
                <button class="subtab-pill active" type="submit">Guardar y conectar</button>
                ${hasRelay ? `<button class="subtab-pill" type="button" data-wp-act="toggle-relay-setup">Cancelar</button>` : ""}
              </div>
            </form>
          ` : ""}

          <label class="wp-perm-row">
            <div>
              <div style="font-size:12.5px;font-weight:700;color:var(--text)">Permitir que invitados controlen mi sala</div>
              <div style="font-size:11px;color:var(--muted)">Si lo desactivas, tus amigos quedan en modo Solo escuchar</div>
            </div>
            <input type="checkbox" ${wp.allowGuestControl ? "checked" : ""} data-wp-chk="ctrl" style="accent-color:var(--accent);width:17px;height:17px;cursor:pointer" />
          </label>

          ${inParty ? `
            <div class="wp-party-banner ${readOnly ? "is-readonly" : ""}">
              <div style="min-width:0;flex:1">
                <div style="font-size:12.5px;font-weight:800;color:var(--text)">
                  ${isHost
                    ? "Tu sala activa de YT Music"
                    : `Escuchando con ${esc(wp.partyHostName || wp.partyHostCode)}`}
                </div>
                <div style="font-size:11.5px;color:var(--muted);margin-top:2px">
                  ${isHost
                    ? `${members.length || 1} en sala · ${wp.allowGuestControl ? "Control compartido" : "Invitados solo escuchan"}`
                    : `${readOnly ? "Solo escuchar (controles bloqueados)" : "Control compartido activo"}`}
                  ${members.length ? ` · ${members.map((m) => esc(m.name || m.code)).join(", ")}` : ""}
                </div>
              </div>
              ${!isHost ? `<button class="subtab-pill" type="button" data-wp-act="leave-party">Salir</button>` : ""}
            </div>
          ` : ""}

          <form class="wp-add-row" data-wp-add-form="1">
            <input class="wp-add-input" id="wp-add-code" placeholder="Agregar amigo por código (ej: PABLO-4K8P)" autocomplete="off" />
            <button class="subtab-pill active" type="submit">+ Agregar</button>
          </form>

          <div class="wp-friends-list">
            ${mergedFriends.length
              ? mergedFriends
                .map((f) => {
                  const isJoined = inParty && wp.partyHostCode === f.code;
                  const online = f.status !== "offline";
                  const fColor = f.status === "active" ? "var(--talk)" : f.status === "idle" ? "#FACC15" : "var(--muted)";
                  const fStatusText = f.status === "active" ? "Activo" : f.status === "idle" ? "Inactivo" : "Desconectado";
                  const trackTxt = f.music && f.music.title
                    ? `${f.music.title}${f.music.author ? ` · ${f.music.author}` : ""}`
                    : (online ? "Sin reproducción actual" : "Sin conexión");
                  return `
                    <div class="wp-friend-row ${isJoined ? "joined" : ""}">
                      <div class="wp-friend-ava ${f.status === "active" ? "" : f.status === "idle" ? "idle" : "off"}">${esc(initial(f.name))}</div>
                      <div style="min-width:0;flex:1">
                        <div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap">
                          <span style="font-size:13px;font-weight:700;color:var(--text)">${esc(f.name)}</span>
                          <span class="wp-plat-tag">${esc(f.code)}</span>
                          <span style="font-size:10.5px;font-weight:700;color:${fColor}">● ${fStatusText}</span>
                        </div>
                        <div style="font-size:11.5px;color:var(--muted);white-space:nowrap;overflow:hidden;text-overflow:ellipsis;margin-top:2px">${esc(trackTxt)}</div>
                      </div>
                      <div style="display:flex;align-items:center;gap:6px;flex-shrink:0">
                        ${isJoined
                          ? `<button class="subtab-pill" type="button" data-wp-act="leave-party">Salir</button>`
                          : `<button class="subtab-pill ${online ? "active" : ""}" type="button" data-wp-join="${esc(f.code)}" ${online && wp.connected ? "" : "disabled"} title="${online ? (f.allowGuestControl ? "Unirse con control compartido" : "Unirse en modo Solo escuchar") : "Tu amigo debe estar conectado"}">${f.allowGuestControl ? "Unirse" : "Solo escuchar"}</button>`}
                        <button class="dc-icon-btn" type="button" data-wp-remove="${esc(f.code)}" title="Quitar amigo">×</button>
                      </div>
                    </div>`;
                })
                .join("")
              : `<div class="web-empty">Agrega el código de un amigo para ver qué escucha en YT Music y unirte en 1 clic.</div>`}
          </div>
        </div>`;
    },

    renderTickets(state) {
      const tk = state.tickets || { items: [], filePath: "TICKETS.md", filter: "pending", search: "", editingId: "", draft: {}, copiedPrompt: false, loading: false, error: "" };
      const allItems = Array.isArray(tk.items) ? tk.items : [];
      const pendingCount = allItems.filter((x) => x.status !== "resolved").length;
      const resolvedCount = allItems.filter((x) => x.status === "resolved").length;
      const curFilter = tk.filter || "pending";
      const q = String(tk.search || "").trim().toLowerCase();
      const filtered = allItems.filter((item) => {
        if (curFilter === "pending" && item.status === "resolved") return false;
        if (curFilter === "resolved" && item.status !== "resolved") return false;
        if (!q) return true;
        return (
          String(item.title || "").toLowerCase().includes(q) ||
          String(item.description || "").toLowerCase().includes(q) ||
          String(item.platform || "").toLowerCase().includes(q) ||
          String(item.id || "").toLowerCase().includes(q)
        );
      });

      const draft = tk.draft || {};
      const isEditing = Boolean(tk.editingId);
      const selPlat = draft.platform || "General";
      const selKind = draft.kind || "bug";
      const selPrio = draft.priority || "normal";
      const platOptions = ["General", "YouTube", "YT Music", "Kick", "Twitch", "Discord", "Gemini", "Web", "WatchParty"];
      const kindMap = {
        bug: { label: "🐛 Fallo / Arreglar", cls: "is-bug" },
        feature: { label: "✨ Mejora / Agregar", cls: "is-feature" },
        optimization: { label: "⚡ Optimización", cls: "is-opt" },
      };
      const prioMap = {
        high: { label: "Alta", cls: "prio-high" },
        normal: { label: "Normal", cls: "prio-normal" },
        low: { label: "Baja", cls: "prio-low" },
      };

      return `
        <div class="tickets-wrap">
          <div class="tickets-banner">
            <div class="tickets-banner-info">
              <div class="tickets-banner-title">📋 Tickets de Equipo · Sincronizados por GitHub</div>
              <div class="tickets-banner-sub">Se sincroniza en la rama <code>tickets</code> de GitHub y en <code>${esc(tk.filePath || "SwiftPlay-v2/TICKETS.md")}</code>. Cuando abras Antigravity, solo dile: <b>"lee el apartado de tickets"</b>.</div>
              <div class="tickets-sync-line ${tk.remoteSynced ? "is-ok" : ""}">
                <span>${tk.loading ? "⏳ Sincronizando con GitHub..." : (tk.remoteSynced ? "☁️" : "💾")} ${esc(tk.remoteStatus || "Listo")}</span>
                ${tk.authorName ? `<span class="tk-author-self">Tu usuario: <b>${esc(tk.authorName)}</b></span>` : ""}
              </div>
            </div>
            <div class="tickets-banner-actions">
              <button type="button" class="subtab-pill active" data-action="tickets-copy-prompt" title="Copiar instrucción lista para pegar en Antigravity">${tk.copiedPrompt ? "✓ Instrucción copiada" : "📋 Copiar instrucción"}</button>
              <button type="button" class="subtab-pill ${tk.loading ? "" : "active"}" data-action="tickets-reload" ${tk.loading ? "disabled" : ""} title="Traer tickets del equipo y subir los tuyos a GitHub">${tk.loading ? "⏳ Sincronizando..." : "↻ Sincronizar con GitHub"}</button>
              ${resolvedCount > 0 ? `<button type="button" class="subtab-pill" data-action="tickets-clear-resolved" title="Eliminar tickets ya resueltos">🧹 Limpiar resueltos (${resolvedCount})</button>` : ""}
            </div>
          </div>

          ${tk.error ? `<div class="tickets-error-msg" role="alert">${esc(tk.error)}</div>` : ""}

          <div class="tickets-grid">
            <section class="tickets-form-card">
              <h2 class="tickets-card-heading" id="tickets-form-heading">${isEditing ? `✎ Editando #${esc(tk.editingId)}` : "+ Nuevo ticket o nota"}</h2>
              <form id="tickets-form" action="#tickets" method="POST" aria-labelledby="tickets-form-heading">
                <div class="tk-field">
                  <label for="tk-title-input">Título o resumen corto <span aria-hidden="true">*</span></label>
                  <input
                    type="text"
                    id="tk-title-input"
                    name="title"
                    class="tk-input"
                    required
                    maxlength="140"
                    value="${esc(draft.title || "")}"
                    placeholder="Ej: Al cambiar calidad en Kick parpadea el audio"
                    autocomplete="off"
                  />
                </div>

                <div class="tk-row-2">
                  <div class="tk-field">
                    <label for="tk-plat-select">Apartado / Plataforma</label>
                    <select id="tk-plat-select" name="platform" class="tk-select">
                      ${platOptions.map((p) => `<option value="${esc(p)}" ${selPlat === p ? "selected" : ""}>${esc(p)}</option>`).join("")}
                    </select>
                  </div>
                  <div class="tk-field">
                    <label for="tk-prio-select">Prioridad</label>
                    <select id="tk-prio-select" name="priority" class="tk-select">
                      <option value="high" ${selPrio === "high" ? "selected" : ""}>🔴 Alta</option>
                      <option value="normal" ${selPrio === "normal" ? "selected" : ""}>🟡 Normal</option>
                      <option value="low" ${selPrio === "low" ? "selected" : ""}>🟢 Baja</option>
                    </select>
                  </div>
                </div>

                <fieldset class="tk-fieldset">
                  <legend>Tipo de ticket</legend>
                  <div class="tk-radio-row">
                    <label class="tk-radio-pill ${selKind === "bug" ? "selected" : ""}" for="tk-kind-bug">
                      <input type="radio" id="tk-kind-bug" name="kind" value="bug" ${selKind === "bug" ? "checked" : ""} />
                      <span>🐛 Fallo / Arreglar</span>
                    </label>
                    <label class="tk-radio-pill ${selKind === "feature" ? "selected" : ""}" for="tk-kind-feature">
                      <input type="radio" id="tk-kind-feature" name="kind" value="feature" ${selKind === "feature" ? "checked" : ""} />
                      <span>✨ Agregar / Mejora</span>
                    </label>
                    <label class="tk-radio-pill ${selKind === "optimization" ? "selected" : ""}" for="tk-kind-opt">
                      <input type="radio" id="tk-kind-opt" name="kind" value="optimization" ${selKind === "optimization" ? "checked" : ""} />
                      <span>⚡ Optimización</span>
                    </label>
                  </div>
                </fieldset>

                <div class="tk-field">
                  <label for="tk-desc-input">Qué falló o qué quieres que haga Antigravity</label>
                  <textarea
                    id="tk-desc-input"
                    name="description"
                    class="tk-textarea"
                    rows="5"
                    maxlength="2400"
                    placeholder="Explica con tus palabras qué pasó, cuándo ocurre o cómo te gustaría que funcione..."
                  >${esc(draft.description || "")}</textarea>
                </div>

                <div class="tk-form-btns">
                  <button type="submit" class="subtab-pill active tk-submit-btn">${isEditing ? "💾 Guardar cambios" : "+ Guardar ticket"}</button>
                  ${isEditing ? `<button type="button" class="subtab-pill" data-action="tickets-cancel-edit">Cancelar</button>` : ""}
                </div>
              </form>
            </section>

            <section class="tickets-list-card">
              <div class="tickets-list-toolbar">
                <div class="tickets-tabs" role="tablist" aria-label="Filtrar tickets por estado">
                  <button type="button" role="tab" class="tickets-tab" aria-selected="${curFilter === "pending" ? "true" : "false"}" data-ticket-filter="pending">Pendientes (${pendingCount})</button>
                  <button type="button" role="tab" class="tickets-tab" aria-selected="${curFilter === "resolved" ? "true" : "false"}" data-ticket-filter="resolved">Resueltos (${resolvedCount})</button>
                  <button type="button" role="tab" class="tickets-tab" aria-selected="${curFilter === "all" ? "true" : "false"}" data-ticket-filter="all">Todos (${allItems.length})</button>
                </div>
                <search class="tickets-search-box">
                  <label for="tk-filter-search" class="visually-hidden">Filtrar tickets</label>
                  <input
                    type="search"
                    id="tk-filter-search"
                    name="q"
                    class="tk-search-input"
                    value="${esc(tk.search || "")}"
                    placeholder="Filtrar tickets..."
                    autocomplete="off"
                    autocorrect="off"
                    spellcheck="false"
                  />
                </search>
              </div>

              <div class="tickets-items-scroll" role="status" aria-live="polite">
                ${filtered.length
                  ? filtered.map((t) => {
                      const isRes = t.status === "resolved";
                      const kInfo = kindMap[t.kind] || kindMap.bug;
                      const pInfo = prioMap[t.priority] || prioMap.normal;
                      return `
                        <article class="ticket-item-card ${isRes ? "is-resolved" : ""}">
                          <div class="ticket-item-top">
                            <div class="ticket-badges">
                              <span class="tk-id-badge">#${esc(t.id)}</span>
                              ${t.author ? `<span class="tk-author-badge" title="Creado por ${esc(t.author)}">👤 ${esc(t.author)}</span>` : ""}
                              <span class="tk-plat-badge">${esc(t.platform || "General")}</span>
                              <span class="tk-kind-badge ${kInfo.cls}">${kInfo.label}</span>
                              <span class="tk-prio-badge ${pInfo.cls}">Prioridad: ${pInfo.label}</span>
                            </div>
                            <span class="tk-date-txt">${esc(isRes && t.resolved_at ? `Resuelto · ${t.resolved_at}` : (t.created_at || ""))}</span>
                          </div>
                          <div class="ticket-item-title">${esc(t.title)}</div>
                          ${t.description ? `<div class="ticket-item-desc">${esc(t.description)}</div>` : ""}
                          <div class="ticket-item-actions">
                            <button type="button" class="subtab-pill ${isRes ? "" : "active"}" data-ticket-toggle="${esc(t.id)}">${isRes ? "↺ Reabrir como pendiente" : "✓ Marcar resuelto"}</button>
                            <button type="button" class="subtab-pill" data-ticket-edit="${esc(t.id)}">✎ Editar</button>
                            <button type="button" class="subtab-pill tk-del-btn" data-ticket-delete="${esc(t.id)}" title="Eliminar ticket">🗑 Eliminar</button>
                          </div>
                        </article>`;
                    }).join("")
                  : `<div class="tickets-empty-state">
                       <div style="font-size:26px;margin-bottom:6px">${curFilter === "resolved" ? "✅" : "📋"}</div>
                       <div style="font-size:14px;font-weight:700;color:var(--text)">${curFilter === "resolved" ? "Aún no hay tickets resueltos" : q ? "Ningún ticket coincide con tu búsqueda" : "No tienes tickets pendientes"}</div>
                       <div style="font-size:12.5px;color:var(--muted);max-width:390px;margin:4px auto 0">Anota a la izquierda cualquier fallo o mejora mientras usas SwiftPlay; quedará guardado en <code>TICKETS.md</code> para que Antigravity lo lea directamente.</div>
                     </div>`}
              </div>
            </section>
          </div>
        </div>`;
    },
  };
})();