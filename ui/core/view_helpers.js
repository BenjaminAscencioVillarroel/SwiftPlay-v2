export function esc(str) {
  return String(str || "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

export function initial(name) {
  const clean = (name || "?").trim();
  return clean ? clean[0].toUpperCase() : "?";
}

export function delayStyle(ms, animate) {
  return animate ? `style="--delay:${ms}ms"` : "";
}

export function cardAnimClass(animate) {
  return animate ? "cascade-item" : "";
}

export function winControlsHtml(opts = {}) {
  const includeUpdate = Boolean(opts && opts.includeUpdate);
  let updateBtnHtml = "";
  if (includeUpdate) {
    const building = Boolean(opts.updateBuilding);
    const ready = Boolean(opts.updateReady);
    const source = String(opts.updateSource || "");
    const progress = Number(opts.updateProgress || 0);
    const phase = String(opts.updatePhase || "Compilando...");
    const cls = building ? "is-building" : ready ? "update-ready" : "";
    const ttl = building
      ? `${phase} (${progress}%)`
      : ready
        ? (source === "git"
          ? "Nuevos cambios en GitHub · Haz clic para actualizar en 2do plano"
          : "Actualización lista · Haz clic para reiniciar")
        : "Compilar actualización en segundo plano";
    updateBtnHtml = `<button class="win-btn win-update-btn ${cls}" data-action="update-restart" aria-label="Actualizar y reiniciar" title="${esc(ttl)}">
      <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="23 4 23 10 17 10"/><path d="M20.49 15a9 9 0 1 1-2.12-9.36L23 10"/></svg>
    </button>`;
  }
  return `<div class="win-controls">
    ${updateBtnHtml}
    <button class="win-btn" data-win="min" title="Minimizar">—</button>
    <button class="win-btn" data-win="max" title="Maximizar o restaurar">▢</button>
    <button class="win-btn close" data-win="close" title="Cerrar">✕</button>
  </div>`;
}

export function fmtViewers(v) {
  if (typeof v === "string") return v;
  const n = Number(v || 0);
  if (!Number.isFinite(n) || n <= 0) return "";
  if (n >= 10000) return `${(n / 1000).toFixed(1).replace(/\.0$/, "")}K`;
  if (n >= 1000) return `${(n / 1000).toFixed(1).replace(/\.0$/, "")}K`;
  return String(n);
}

export function renderCardGrid(items, kind, state, animate, isFavFn, emptyMsg) {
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
            ${window.SP.platformIconSvg(kind === "video" ? "youtube" : kind, "#FFFFFF", 40)}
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

export function renderPager(pageCount, currentPage, pageAttr) {
  let html = `<div class="pager-bar">`;
  for (let i = 0; i < pageCount; i++) {
    html += `<button class="page-btn ${i === currentPage ? "active" : ""}" ${pageAttr}="${i}">${i + 1}</button>`;
  }
  html += `</div>`;
  return html;
}

export function renderResumeBanner(state, allowedKinds) {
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
        ${window.SP.platformIconSvg(res.kind === "video" ? "youtube" : res.kind === "music" ? "ytmusic" : res.kind, platLiveColor(res.kind), 24)}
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

export function fmtFollowers(n) {
  const v = Number(n || 0);
  if (!Number.isFinite(v) || v <= 0) return "";
  if (v >= 1000000) return `${(v / 1000000).toFixed(1).replace(/\.0$/, "")}M seguidores`;
  if (v >= 1000) return `${(v / 1000).toFixed(1).replace(/\.0$/, "")}K seguidores`;
  return `${v} seguidores`;
}

export function platLiveColor(p) {
  if (p === "kick") return "#53FC18";
  if (p === "twitch") return "#9146FF";
  if (p === "youtube" || p === "video") return "#FF0033";
  return "var(--live)";
}

export function formatSec(sec) {
  const s = Math.max(0, Math.floor(Number(sec || 0)));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const rem = s % 60;
  const pad = (x) => String(x).padStart(2, "0");
  return h > 0 ? `${h}:${pad(m)}:${pad(rem)}` : `${m}:${pad(rem)}`;
}

export function renderYtChannelCard(ch, state) {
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

export function renderChannelBannerCard(ch, p, isFavFn) {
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

export function playPauseSvg(paused) {
  return paused
    ? `<svg width="14" height="14" viewBox="0 0 16 16" fill="currentColor" style="display:block;transform:translateX(1px)"><polygon points="3.5,2 13.5,8 3.5,14"/></svg>`
    : `<svg width="14" height="14" viewBox="0 0 16 16" fill="currentColor" style="display:block"><rect x="3" y="2.5" width="3.5" height="11" rx="1"/><rect x="9.5" y="2.5" width="3.5" height="11" rx="1"/></svg>`;
}
