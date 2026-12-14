import { esc, initial, delayStyle, cardAnimClass, fmtViewers, renderCardGrid, renderPager, renderResumeBanner, fmtFollowers, renderYtChannelCard, renderChannelBannerCard } from "../../core/view_helpers.js";

export function renderVideoOrLive(state, animate) {
  const SP = window.SP;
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
}
