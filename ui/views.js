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

  function renderCardGrid(items, kind, state, animate, isFavFn) {
    if (!items.length) {
      return `<div style="padding:48px 16px;text-align:center;color:var(--muted);font-size:14px;">No hay elementos para mostrar aquí todavía.</div>`;
    }
    return `<div class="grid-4">${items
      .map((item, idx) => {
        const col = idx % 4;
        const row = Math.floor(idx / 4);
        const delay = row * 80 + col * 40;
        const isLive = Boolean(item.live || kind === "twitch" || kind === "kick");
        const fav = isFavFn ? isFavFn(item.id) : false;
        const badgeHtml = isLive
          ? `<span class="thumb-badge live">● EN VIVO</span>${item.viewers ? `<span class="thumb-viewers">${esc(item.viewers)}</span>` : ""
          }`
          : `<span class="thumb-badge">${esc(item.dur || "10:00")}</span>`;

        const starBtn =
          kind === "twitch" || kind === "kick"
            ? `<button class="card-fav-btn ${fav ? "fav" : ""}" data-fav-id="${esc(item.id)}" data-fav-kind="${kind}" title="Favorito">★</button>`
            : "";

        return `
        <article class="media-card ${cardAnimClass(animate)}" ${delayStyle(delay, animate)} data-open-id="${esc(item.id)}" data-open-kind="${kind}">
          <div class="media-thumb">
            <div class="thumb-art" style="background:${esc(item.bg || "var(--surface1)")}">
              ${SP.platformIconSvg(kind === "video" ? "youtube" : kind, "#FFFFFF", 40)}
            </div>
            ${badgeHtml}
          </div>
          <div class="media-meta">
            <div class="avatar-circle" data-channel="${esc(item.author)}" title="Ver canal">${esc(initial(item.author))}</div>
            <div class="media-info">
              <div class="media-title">${esc(item.title)}</div>
              <div class="media-sub">
                <span class="link-author" data-channel="${esc(item.author)}">${esc(item.author)}</span> · ${esc(item.meta || "")}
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

  SP.views = {
    winControlsHtml,

    renderVideoOrLive(state, animate) {
      const p = state.platform;
      const q = (state.searchQuery || "").trim().toLowerCase();

      if (state.channelView) {
        const allItems =
          p === "youtube"
            ? SP.VIDEO_PAGES_24.flat()
            : p === "twitch"
              ? SP.TWITCH_PAGES_24.flat()
              : SP.KICK_PAGES_24.flat();
        const chItems = allItems.filter((x) => x.author === state.channelView);
        return `
          <div class="channel-banner">
            <div class="channel-banner-left">
              <div class="channel-avatar-lg">${esc(initial(state.channelView))}</div>
              <div>
                <div class="section-title">${esc(state.channelView)}</div>
                <div class="section-sub">Vista previa de canal · ${chItems.length} publicaciones</div>
              </div>
            </div>
            <button class="subtab-pill" data-action="close-channel">← Volver</button>
          </div>
          ${renderCardGrid(chItems, p === "youtube" ? "video" : p, state, animate)}
        `;
      }

      if (p === "youtube") {
        if (state.subtab === "Historial") {
          const filtered = q
            ? state.historyVideos.filter((v) => v.title.toLowerCase().includes(q) || v.author.toLowerCase().includes(q))
            : state.historyVideos;
          return `
            <div class="section-head">
              <div><div class="section-title">Historial de videos</div><div class="section-sub">Videos reproducidos recientemente</div></div>
            </div>
            ${renderCardGrid(filtered, "video", state, animate)}
          `;
        }
        const pageIdx = state.pages.youtube || 0;
        const pool = q
          ? SP.VIDEO_PAGES_24.flat().filter((v) => v.title.toLowerCase().includes(q) || v.author.toLowerCase().includes(q))
          : SP.VIDEO_PAGES_24[pageIdx];
        return `
          <div class="section-head">
            <div><div class="section-title">${q ? `Resultados para "${esc(state.searchQuery)}"` : "Inicio"}</div></div>
            ${q ? "" : renderPager(SP.VIDEO_PAGES_24.length, pageIdx, "data-set-page")}
          </div>
          ${renderCardGrid(pool, "video", state, animate)}
        `;
      }

      const pages = p === "twitch" ? SP.TWITCH_PAGES_24 : SP.KICK_PAGES_24;
      const pageIdx = state.pages[p] || 0;
      const isFavFn = (id) => state.favorites[p].has(id);
      let pool = pages[pageIdx];
      let titleLabel = `Directos en ${p === "twitch" ? "Twitch" : "Kick"} — ${state.subtab}`;

      if (q) {
        pool = pages.flat().filter((x) => x.title.toLowerCase().includes(q) || x.author.toLowerCase().includes(q));
        titleLabel = `Búsqueda en ${p === "twitch" ? "Twitch" : "Kick"}`;
      } else if (state.subtab === "Favoritos") {
        pool = pages.flat().filter((x) => state.favorites[p].has(x.id));
      } else if (state.subtab === "Español") {
        pool = pages[0];
      }

      return `
        <div class="section-head">
          <div><div class="section-title">${esc(titleLabel)}</div></div>
          ${q || state.subtab === "Favoritos" ? "" : renderPager(pages.length, pageIdx, "data-set-page")}
        </div>
        ${renderCardGrid(pool, p, state, animate, isFavFn)}
      `;
    },

    renderMusic(state, animate) {
      const q = (state.searchQuery || "").trim().toLowerCase();
      const allTracks = SP.MUSIC_SHELVES_16.flatMap((s) => s.items);

      if (q || state.subtab === "Mi música" || state.subtab === "Historial") {
        const list = q
          ? allTracks.filter((t) => t.title.toLowerCase().includes(q) || t.author.toLowerCase().includes(q))
          : state.subtab === "Mi música"
            ? allTracks.filter((t) => state.myMusic.has(t.id))
            : state.historyMusic;

        const heading = q
          ? `Resultados en YT Music para "${esc(state.searchQuery)}"`
          : state.subtab === "Mi música"
            ? "Mi música guardada"
            : "Historial musical";

        return `
          <div class="section-head"><div class="section-title">${heading}</div></div>
          <div class="list-rows">
            ${list.length
            ? list
              .map((t, idx) => {
                const playing = state.playingMusic && state.playingMusic.id === t.id;
                const saved = state.myMusic.has(t.id);
                return `
                        <div class="track-row ${playing ? "playing" : ""} ${cardAnimClass(animate)}" ${delayStyle(idx * 65, animate)} data-open-id="${esc(t.id)}" data-open-kind="music">
                          <div class="track-art-sm" style="background:${esc(t.bg)}">${SP.platformIconSvg("ytmusic", "#FFFFFF", 19)}</div>
                          <div style="min-width:0">
                            <div class="track-row-title">${esc(t.title)}</div>
                            <div class="track-row-sub">${esc(t.author)}</div>
                          </div>
                          <div class="track-row-sub">${playing ? "Reproduciendo" : "YT Music"}</div>
                          <div class="track-row-sub" style="text-align:right">${esc(t.dur)}</div>
                          <button class="card-fav-btn ${saved ? "fav" : ""}" data-save-music="${esc(t.id)}" title="Guardar en Mi música">${saved ? "♥" : "♡"}</button>
                        </div>`;
              })
              .join("")
            : `<div style="padding:36px;text-align:center;color:var(--muted);">No hay canciones en esta lista todavía.</div>`
          }
          </div>
        `;
      }

      return SP.MUSIC_SHELVES_16.map((shelf, shelfIdx) => {
        return `
          <section class="shelf-block">
            <div class="shelf-head">
              <div class="shelf-title">${esc(shelf.title)}</div>
              <div class="shelf-arrows">
                <button class="shelf-arrow" data-shelf-scroll="${shelfIdx}" data-dir="-1" aria-label="Anterior">‹</button>
                <button class="shelf-arrow" data-shelf-scroll="${shelfIdx}" data-dir="1" aria-label="Siguiente">›</button>
              </div>
            </div>
            <div class="shelf-row" id="shelf-row-${shelfIdx}">
              ${shelf.items
            .map((item, colIdx) => {
              const delay = colIdx * 55 + shelfIdx * 30;
              const saved = state.myMusic.has(item.id);
              return `
                    <div class="music-tile ${cardAnimClass(animate)}" ${delayStyle(delay, animate)} data-open-id="${esc(item.id)}" data-open-kind="music">
                      <div class="music-cover" style="background:${esc(item.bg)}">
                        <div class="music-cover-rings"></div>
                        ${SP.platformIconSvg("ytmusic", "#FFFFFF", 44)}
                        <div class="music-play-fab">▶</div>
                      </div>
                      <div class="music-tile-foot">
                        <div class="music-tile-txt">
                          <div class="music-title">${esc(item.title)}</div>
                          <div class="music-artist">${esc(item.author)} • ${esc(item.dur)}</div>
                        </div>
                        <button class="tile-more-btn" data-save-music="${esc(item.id)}" title="${saved ? "Quitar de Mi música" : "Guardar en Mi música"}">${saved ? "♥" : "⋮"}</button>
                      </div>
                    </div>`;
            })
            .join("")}
            </div>
          </section>`;
      }).join("");
    },

    renderPlayerView(state, animate) {
      if (state.playerKind === "music" && state.playingMusic) {
        const track = state.playingMusic;
        const queue = state.musicQueue || SP.MUSIC_SHELVES_16.flatMap((s) => s.items).slice(0, 16);
        const saved = state.myMusic.has(track.id);
        return `
          <div class="player-shell">
            <div style="height:44px;padding:0 18px;display:flex;align-items:center;justify-content:space-between;flex-shrink:0">
              <button class="subtab-pill" data-action="close-player">← Volver</button>
              <span class="dc-status-pill">Radio infinita</span>
            </div>
            <div class="music-stage-split">
              <div class="music-cover-panel" style="--cover-tint:${esc(track.bg)}">
                <div class="music-big-cover" style="background:${esc(track.bg)}">
                  <div class="music-cover-rings"></div>
                  ${SP.platformIconSvg("ytmusic", "#FFFFFF", 96)}
                </div>
                <div style="font-size:21px;font-weight:700;margin-top:20px;text-align:center">${esc(track.title)}</div>
                <div style="font-size:13px;color:var(--muted);margin-top:4px">${esc(track.author)}</div>
                <div style="display:flex;gap:10px;margin-top:16px;align-items:center">
                  <button class="subtab-pill ${saved ? "active" : ""}" data-save-music="${esc(track.id)}">${saved ? "♥ En Mi música" : "♡ Mi música"}</button>
                  <button class="subtab-pill" data-action="mock-download">↓ Descargar</button>
                </div>
              </div>
              <div class="music-queue-panel">
                <div class="music-queue-head">A CONTINUACIÓN</div>
                <div class="music-queue-sub">Reproduciendo desde Radio infinita · ${queue.length} canciones</div>
                <div class="music-queue-scroll">
                  ${queue
            .map((item, idx) => {
              const active = item.id === track.id;
              const isSaved = state.myMusic.has(item.id);
              return `
                        <div class="queue-row ${active ? "playing" : ""} ${cardAnimClass(animate)}" ${delayStyle(idx * 55, animate)} data-open-id="${esc(item.id)}" data-open-kind="music">
                          <div class="track-art-sm" style="width:36px;height:36px;background:${esc(item.bg)}">${SP.platformIconSvg("ytmusic", "#FFFFFF", 16)}</div>
                          <div style="min-width:0">
                            <div class="track-row-title">${esc(item.title)}</div>
                            <div class="track-row-sub">${esc(item.author)}</div>
                          </div>
                          <div class="queue-row-actions">
                            <span>${esc(item.dur)}</span>
                            <button class="card-fav-btn ${isSaved ? "fav" : ""}" data-save-music="${esc(item.id)}" title="${isSaved ? "Quitar de favoritos" : "Agregar a favoritos"}">${isSaved ? "♥" : "♡"}</button>
                            <button class="card-fav-btn" data-remove-queue="${esc(item.id)}" title="Quitar de la cola">×</button>
                          </div>
                        </div>`;
            })
            .join("")}
                </div>
              </div>
            </div>
          </div>`;
      }

      const v = state.playingVideo || { title: "Reproducción", author: "SwiftPlay", dur: "10:00", kind: "video" };
      const isLive = Boolean(v.live || state.playerKind === "twitch" || state.playerKind === "kick");
      return `
        <div class="player-shell">
          <div class="player-topbar" data-tauri-drag-region>
            <button class="subtab-pill" data-action="close-player">← Volver</button>
            <div style="font-size:13.5px;font-weight:700">${esc(v.title)}</div>
            <div style="font-size:12px;color:var(--muted)">· ${esc(v.author)}</div>
            <div class="drag-spacer" data-tauri-drag-region></div>
            <div style="display:flex;gap:8px">
              <button class="subtab-pill ${state.theater ? "active" : ""}" data-action="toggle-theater">Modo teatro [T]</button>
              <button class="subtab-pill ${state.fullscreen ? "active" : ""}" data-action="toggle-fullscreen">Pantalla completa [F]</button>
            </div>
            ${winControlsHtml()}
          </div>
          <div class="video-stage">
            <div class="vol-hud" id="video-vol-hud">🔊 ${state.muted ? 0 : state.volume}%</div>
            ${state.playerLoading
          ? `<div class="spinner-ring"></div><div class="video-stage-label">Cargando reproducción...</div>`
          : `<div style="text-align:center">
                     ${SP.platformIconSvg(v.kind === "video" ? "youtube" : v.kind, "#FFFFFF", 54)}
                     <div style="font-size:15px;font-weight:600;color:#FFF;margin-top:12px">${esc(v.title)}</div>
                     <div style="font-size:12.5px;color:rgba(255,255,255,0.65);margin-top:4px">${state.paused ? "Pausado" : isLive ? "Directo activo · Baja latencia" : "Video listo"}</div>
                   </div>`
        }
          </div>
          <div class="video-controls-bar">
            <div class="fs-capsule-head">
              <span style="white-space:nowrap;overflow:hidden;text-overflow:ellipsis">${esc(v.title)} — <span style="color:var(--muted);font-weight:500">${esc(v.author)}</span></span>
              <span style="color:${isLive ? "var(--live)" : "var(--muted)"};flex-shrink:0">${isLive ? "● EN VIVO" : `02:14 / ${esc(v.dur || "14:22")}`}</span>
            </div>
            ${!isLive
          ? `<input class="seek-slider fs-capsule-seek" type="range" min="0" max="100" value="${state.videoProgress}" data-seek="video" />`
          : ""
        }
            <div class="fs-row-main">
              <button class="bar-play-btn" data-action="toggle-play">${state.paused ? "▶" : "⏸"}</button>
              <div class="vol-wrap" title="Rueda del ratón: 1% → 3% → 5% dinámico">
                <button class="dc-icon-btn" data-action="toggle-mute">${state.muted || state.volume === 0 ? "🔇" : "🔊"}</button>
                <input class="vol-slider" type="range" min="0" max="100" value="${state.muted ? 0 : state.volume}" data-vol="master" />
                <span class="vol-pct" id="video-vol-pct">${state.muted ? 0 : state.volume}%</span>
              </div>
              ${isLive
          ? `<span class="fs-inline-seek" style="font-size:11.5px;font-weight:700;color:var(--live);display:flex;align-items:center;gap:5px">● EN VIVO</span>
                     <div style="flex:1"></div>`
          : `<span class="fs-inline-seek" style="font-size:12px;color:var(--muted);min-width:38px">02:14</span>
                     <input class="seek-slider fs-inline-seek" type="range" min="0" max="100" value="${state.videoProgress}" data-seek="video" />
                     <span class="fs-inline-seek" style="font-size:12px;color:var(--muted)">${esc(v.dur || "14:22")}</span>`
        }
              <div style="margin-left:auto;display:flex;align-items:center;gap:8px">
                ${!isLive ? `<span class="subtab-pill">1x</span>` : ""}
                <span class="subtab-pill">1080p</span>
                ${state.fullscreen ? `<button class="subtab-pill" data-action="toggle-fullscreen">Salir [F]</button>` : ""}
              </div>
            </div>
          </div>
        </div>`;
    },

    renderDiscord() {
      return `
        <div class="dc-root">
          <div class="dc-setup-wrap">
            <div class="dc-setup-card" style="text-align:center;align-items:center;gap:12px">
              ${SP.platformIconSvg("discord", "#5865F2", 34)}
              <div style="font-size:17px;font-weight:700">Discord — En construcción</div>
              <div style="font-size:13px;line-height:1.55;color:var(--muted);max-width:420px">
                Módulo inactivo por ahora (0 MB de consumo). Primero completaremos YouTube, YouTube Music, Twitch y Kick antes de retomar Discord con Bot oficial.
              </div>
              <span class="dc-status-pill" style="border-color:var(--border);background:var(--surface2);color:var(--muted)">Inactivo</span>
            </div>
          </div>
        </div>`;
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

    renderChats(state) {
      const peers = Object.keys(state.chats);
      const active = state.chatPeer || peers[0];
      const msgs = state.chats[active] || [];
      const q = (state.searchQuery || "").trim().toLowerCase();
      const shownMsgs = q ? msgs.filter((m) => m.text.toLowerCase().includes(q) || m.author.toLowerCase().includes(q)) : msgs;
      const friendObj = state.watchparty.friends.find((f) => f.name === active);
      const liveActivity = friendObj
        ? friendObj.youtube || friendObj.twitch || friendObj.kick || friendObj.ytmusic
        : { title: "Digital Love", sub: "Daft Punk · 4:58", bg: "#0F766E" };
      const liveKind = friendObj
        ? friendObj.youtube
          ? "youtube"
          : friendObj.twitch
            ? "twitch"
            : friendObj.kick
              ? "kick"
              : "ytmusic"
        : "ytmusic";

      return `
        <div class="chats-layout">
          <aside class="chats-list">
            <div class="dc-cat-btn" style="padding-left:6px;cursor:default">AMIGOS DE SWIFTPLAY</div>
            ${peers
          .map((p) => {
            const last = state.chats[p][state.chats[p].length - 1];
            return `
                  <button class="chat-peer ${p === active ? "active" : ""}" data-chat-peer="${esc(p)}">
                    <div class="avatar-circle">${esc(initial(p))}</div>
                    <div style="min-width:0">
                      <div style="font-size:13px;font-weight:700">${esc(p)}</div>
                      <div style="font-size:11.5px;color:var(--muted);white-space:nowrap;overflow:hidden;text-overflow:ellipsis">${esc(last ? last.text : "")}</div>
                    </div>
                  </button>`;
          })
          .join("")}
          </aside>

          <section class="chat-thread">
            <div class="dc-main-head">
              <div style="display:flex;align-items:center;gap:10px">
                <div class="avatar-circle">${esc(initial(active))}</div>
                <div>
                  <div style="font-size:14px;font-weight:700">${esc(active)}</div>
                  <div style="font-size:11px;color:var(--talk)">En línea · Chat SwiftPlay a SwiftPlay</div>
                </div>
              </div>
              <button class="subtab-pill" data-action="share-now-playing">Compartir lo que estoy viendo</button>
            </div>
            <div class="dc-chat-list" id="dm-chat-list">
              ${shownMsgs
          .map(
            (m) => `
                  <div class="dc-msg">
                    <div class="avatar-circle">${esc(initial(m.author))}</div>
                    <div>
                      <div class="dc-msg-author">${esc(m.author)} <span class="dc-msg-time">${esc(m.time)}</span></div>
                      <div class="dc-msg-text">${esc(m.text)}</div>
                    </div>
                  </div>`
          )
          .join("")}
            </div>
            <form class="dc-input-wrap" data-dm-form="1">
              <input class="dc-input" id="dm-msg-input" placeholder="Escribir mensaje en SwiftPlay a ${esc(active)}..." autocomplete="off" />
              <button class="subtab-pill active" type="submit">Enviar</button>
            </form>
          </section>

          <aside class="chat-companion">
            <div class="comp-card">
              <div style="display:flex;align-items:center;gap:10px">
                <div class="avatar-circle">${esc(initial(active))}</div>
                <div>
                  <div style="font-size:13.5px;font-weight:700">${esc(active)}</div>
                  <div style="font-size:11px;color:var(--muted)">${friendObj ? esc(friendObj.code) : "FINZ-9902"} · SwiftPlay</div>
                </div>
              </div>
            </div>

            <div class="comp-card">
              <div style="font-size:11px;font-weight:700;color:var(--muted);letter-spacing:0.05em">EN VIVO AHORA</div>
              <div style="display:flex;align-items:center;gap:10px">
                <div class="track-art-sm" style="background:${esc(liveActivity ? liveActivity.bg : "var(--surface2)")}">${SP.platformIconSvg(liveKind, "#FFFFFF", 18)}</div>
                <div style="min-width:0">
                  <div style="font-size:12.5px;font-weight:600;white-space:nowrap;overflow:hidden;text-overflow:ellipsis">${esc(liveActivity ? liveActivity.title : "Sin actividad")}</div>
                  <div style="font-size:11px;color:var(--muted);white-space:nowrap;overflow:hidden;text-overflow:ellipsis">${esc(liveActivity ? liveActivity.sub : "")}</div>
                </div>
              </div>
              <button class="subtab-pill active" data-action="join-chat-peer-live">Ver juntos ahora</button>
            </div>

            <div class="comp-card">
              <div style="font-size:11px;font-weight:700;color:var(--muted);letter-spacing:0.05em">COMPARTIDOS EN ESTE CHAT</div>
              <button class="comp-shared-item" data-open-id="yt1" data-open-kind="video">
                ${SP.platformIconSvg("youtube", "#FF0033", 16)}
                <span style="font-size:12px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis">Cómo optimizar tu PC</span>
              </button>
              <button class="comp-shared-item" data-open-id="m1" data-open-kind="music">
                ${SP.platformIconSvg("ytmusic", "#FF2E54", 16)}
                <span style="font-size:12px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis">Alone (slowed and reverb)</span>
              </button>
            </div>
          </aside>
        </div>`;
    },
  };
})();