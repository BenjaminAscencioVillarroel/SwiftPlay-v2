import { esc, initial, delayStyle, cardAnimClass, winControlsHtml, formatSec, playPauseSvg } from "../core/view_helpers.js";
import { renderMusicWatchPartyPanel } from "../modules/watchparty/view.js";

export function renderPlayerView(state, animate) {
  const SP = window.SP;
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
    const partyMembers = (wp.partyHostCode && Array.isArray(wp.partyMembers)) ? wp.partyMembers : [];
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
      const wpAuth = Boolean(wp.username && wp.token);
      const myWpCode = (wp.username ? wp.username.trim().toUpperCase() : String(wp.myCode || "").trim().toUpperCase());
      const inParty = Boolean(wp.partyHostCode);
      const curWpName = (wp.username && wp.username.trim()) || (wp.displayName && wp.displayName.trim()) || myWpCode || "SwiftPlay";
      rightSubText = !wpAuth
        ? "Inicia sesión o crea tu usuario para escuchar juntos"
        : inParty
          ? (wp.partyHostCode === myWpCode
            ? `Anfitrión · ${(wp.partyMembers || []).length || 1} en sala`
            : `En sala de ${wp.partyHostName || wp.partyHostCode} · ${wpReadOnly ? "Solo escuchar" : "Control compartido"}`)
          : (wp.connected ? `Conectado como @${curWpName}` : "Sincroniza canciones y playlist en vivo");
      rightBodyHtml = renderMusicWatchPartyPanel(state, true);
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
        <div class="music-queue-scroll" id="music-queue-scroll">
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
                const dragHandle = !wpReadOnly
                  ? `<span class="queue-drag-handle" title="Arrastrar para reordenar" aria-hidden="true"><svg width="12" height="12" viewBox="0 0 12 12" fill="currentColor" aria-hidden="true"><circle cx="3.5" cy="2.5" r="1"/><circle cx="8.5" cy="2.5" r="1"/><circle cx="3.5" cy="6" r="1"/><circle cx="8.5" cy="6" r="1"/><circle cx="3.5" cy="9.5" r="1"/><circle cx="8.5" cy="9.5" r="1"/></svg></span>`
                  : "";
                return `
                  <div class="queue-row ${active ? "playing" : ""} ${wpReadOnly ? "wp-locked" : ""} ${cardAnimClass(queueAnim)}" ${delayStyle(Math.min(540, idx * 45), queueAnim)} data-queue-idx="${idx}" data-queue-id="${esc(item.id)}" ${wpReadOnly ? `title="Modo Solo escuchar activo"` : `data-open-id="${esc(item.id)}" data-open-kind="music" data-open-from="queue"`}>
                    ${dragHandle}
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
        <div class="music-stage-split">
          <div class="music-cover-panel" style="--cover-tint:${esc(track.bg || "#2B1835")}">
            <div class="music-ambient-bg">
              ${track.thumbUrl ? `<img class="music-ambient-img" src="${esc(track.thumbUrl)}" alt="" aria-hidden="true" onerror="this.remove()" />` : ""}
            </div>
            <div class="music-cover-top">
              <button type="button" class="music-back-arrow" data-action="minimize-music" aria-label="Volver [R]" title="Minimizar reproductor [R]">
                <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><line x1="19" y1="12" x2="5" y2="12"/><polyline points="12 19 5 12 12 5"/></svg>
              </button>
              <div class="music-cover-top-right">
                <span class="dc-status-pill music-status-float" id="music-status-pill">${esc(statusLabel)}</span>
                ${wp.partyHostCode && partyMembers.length ? `
                  <button type="button" class="music-wp-room-list" data-ytm-rtab="watchparty" title="Abrir Escuchar juntos">
                    <div class="music-wp-room-head">
                      <span class="wp-tab-dot"></span>
                      <span>En sala (${partyMembers.length})</span>
                    </div>
                    <div class="music-wp-room-members">
                      ${partyMembers.map((m) => `
                        <div class="music-wp-room-member">
                          <span class="music-wp-room-ava">${esc(initial(m.name || m.code))}</span>
                          <span class="music-wp-room-name">${esc(m.name || m.code)}</span>
                          ${m.is_host ? `<span class="music-wp-room-host">Host</span>` : ""}
                        </div>
                      `).join("")}
                    </div>
                  </button>
                ` : ""}
              </div>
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
                <button class="subtab-pill ${state.musicRepeatOne ? "active" : ""}" data-action="toggle-music-repeat" title="${wpReadOnly ? "Solo escuchar" : (state.musicRepeatOne ? "Desactivar bucle" : "Repetir esta canción en bucle")}" aria-pressed="${state.musicRepeatOne ? "true" : "false"}" style="display:inline-flex;align-items:center;gap:5px" ${wpReadOnly ? "disabled" : ""}>
                  <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polyline points="17 1 21 5 17 9"/><path d="M3 11V9a4 4 0 0 1 4-4h14"/><polyline points="7 23 3 19 7 15"/><path d="M21 13v2a4 4 0 0 1-4 4H3"/></svg>
                  <span>Bucle</span>
                </button>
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
            <div class="video-hover-chrome" data-sp-drag>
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
            ${isStreamLive
      ? ""
      : isLive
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
}
