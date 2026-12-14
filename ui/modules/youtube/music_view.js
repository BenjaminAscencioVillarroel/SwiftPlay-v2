import { esc, initial, delayStyle, cardAnimClass, renderResumeBanner } from "../../core/view_helpers.js";
import { renderMusicWatchPartyPanel } from "../watchparty/view.js";

export function renderMusic(state, animate) {
  const SP = window.SP;
  const animateRows = animate && !state.ytmAnimateShelvesOnly;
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
      <div class="track-row ${playing ? "playing" : ""} ${cardAnimClass(animateRows)}" ${delayStyle(idx * 45, animateRows)} data-open-id="${esc(t.id)}" data-open-kind="music" data-open-from="${fromSrc}">
        <div class="track-art-sm" style="background:${esc(t.bg || "#1E222E")}">${renderTrackThumb(t, 18)}${playing ? eqOverlayHtml() : ""}</div>
        <div style="min-width:0">
          <div class="track-row-title">${esc(t.title)}</div>
          <div class="track-row-sub">${authorHtml}${t.album ? ` · ${esc(t.album)}` : ""}</div>
        </div>
        <div class="track-row-sub">${playing ? (state.musicPaused ? "En pausa" : "Reproduciendo") : "Canción"}</div>
        <div class="track-row-sub" style="text-align:right">${esc(t.dur || "—")}</div>
        <div class="track-row-actions">
          <button class="card-fav-btn" data-queue-next="${esc(t.id)}" title="Reproducir a continuación" aria-label="Reproducir a continuación">
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 6h12"/><path d="M3 12h10"/><path d="M3 18h7"/><path d="M16 15v6"/><path d="M13 18h6"/></svg>
          </button>
          <button class="card-fav-btn ${saved ? "fav" : ""}" data-save-music="${esc(t.id)}" title="${saved ? "Quitar de Mi música" : "Guardar en Mi música"}">${saved ? "♥" : "♡"}</button>
        </div>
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

  const renderShelfSection = (shelf, shelfIdx) => {
    const items = Array.isArray(shelf.items) ? shelf.items : [];
    const arrowsHtml = items.length > 1 ? `
        <div class="shelf-arrows">
          <button class="shelf-arrow is-disabled" data-shelf-scroll="${shelfIdx}" data-dir="-1" aria-label="Anterior" tabindex="-1">
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polyline points="15 18 9 12 15 6"/></svg>
          </button>
          <button class="shelf-arrow" data-shelf-scroll="${shelfIdx}" data-dir="1" aria-label="Siguiente">
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polyline points="9 18 15 12 9 6"/></svg>
          </button>
        </div>` : "";
    return `
    <section class="shelf-block">
      <div class="shelf-head">
        <div class="shelf-head-main">
          <div class="shelf-title-row">
            <div class="shelf-title">${esc(shelf.title)}</div>
            ${arrowsHtml}
          </div>
          ${shelf.subtitle ? `<div class="shelf-subtitle">${esc(shelf.subtitle)}</div>` : ""}
        </div>
      </div>
      <div class="shelf-row" id="shelf-row-${shelfIdx}">
        ${items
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
                  ${!isPl && !isArtist ? `<div class="music-tile-actions">
                    <button class="tile-more-btn" data-queue-next="${esc(item.id)}" title="Reproducir a continuación" aria-label="Reproducir a continuación">
                      <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 6h12"/><path d="M3 12h10"/><path d="M3 18h7"/><path d="M16 15v6"/><path d="M13 18h6"/></svg>
                    </button>
                    <button class="tile-more-btn" data-save-music="${esc(item.id)}" title="${saved ? "Quitar de Mi música" : "Guardar en Mi música"}">${saved ? "♥" : "♡"}</button>
                  </div>` : ""}
                </div>
              </div>`;
          })
          .join("")}
      </div>
    </section>`;
  };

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
    return renderMusicWatchPartyPanel(state, false);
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
}
