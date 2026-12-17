# Módulo: YouTube Video, Twitch, Kick, Live Chat y Mini-PiP (`youtube-video-live`)

Documentación técnica de los feeds de video/directos, reproducción HLS/VOD compartida, chat en vivo sincronizado y Mini-PiP flotante en SwiftPlay v2.

---

## 1. Dónde está el código

| Capa | Archivo | Responsabilidad |
|---|---|---|
| Backend YouTube Video | [`src-tauri/src/youtube/video.rs`](../src-tauri/src/youtube/video.rs) | Feed principal (`yt_get_home_feed`), búsqueda (`yt_search`), canales (`yt_get_channel_page`), metadatos/comentarios (`yt_get_watch_meta`), resolución VOD/Live (`yt_resolve_stream`), prefetch y worker Python `yt-dlp`. |
| Backend Twitch | [`src-tauri/src/platforms/twitch.rs`](../src-tauri/src/platforms/twitch.rs) | Streams por idioma/búsqueda, estado de favoritos y resolución HLS. |
| Backend Kick | [`src-tauri/src/platforms/kick.rs`](../src-tauri/src/platforms/kick.rs) | Streams, búsqueda, estado de canales, categorías (`kick_get_categories`, `kick_get_category_streams`) y resolución HLS. |
| Proxy HTTP / HLS | [`src-tauri/src/media/hls_proxy.rs`](../src-tauri/src/media/hls_proxy.rs) | Proxy HTTP local, cliente `shared_http()` y reescritura de playlists M3U8 para `<video>`/`hls.js`. |
| Chat en vivo | [`src-tauri/src/media/live_chat.rs`](../src-tauri/src/media/live_chat.rs) | Clientes IRC (Twitch) y Pusher (Kick) emitiendo mensajes y emotes a la UI. |
| Auth YouTube | [`src-tauri/src/youtube/auth.rs`](../src-tauri/src/youtube/auth.rs) | Sesión Google/YT y cookies usadas en feeds autenticados o fallback `yt-dlp`. |
| Vista Feeds | [`ui/modules/youtube/video_view.js`](../ui/modules/youtube/video_view.js) | `renderVideoOrLive(state, animate)` para YouTube Video, Twitch y Kick (incluyendo canales y categorías Kick). |
| Feed YouTube UI | [`ui/modules/youtube/video_feed.js`](../ui/modules/youtube/video_feed.js) | `createYoutubeFeedController`: `ensureYoutubeHome`, `loadMoreYoutubeHome`, `searchYoutube`. |
| Feeds Twitch/Kick UI | [`ui/modules/live/feeds_controller.js`](../ui/modules/live/feeds_controller.js) | `normalizeLiveItem`, `ensureLiveFeedFor`, `ensureLiveFeed`, `ensureKickCategories`, `openKickCategory`. |
| Chat en vivo UI | [`ui/modules/live/chat_controller.js`](../ui/modules/live/chat_controller.js) | `createLiveChatController`: conexión/cierre de chat, caché por canal y cola de sincronización con latencia HLS (`chatSyncPending`). |
| Mini-PiP UI | [`ui/decks/pip_controller.js`](../ui/decks/pip_controller.js) | `createPipController`: esquinas, tamaño, arrastre/redimensionado (`initMiniPipDrag`), visibilidad y botón peek para reabrir. |
| Vista Reproductor | [`ui/decks/player_view.js`](../ui/decks/player_view.js) | `renderPlayerView(state, animate)` compartido para video/directo + panel de chat lateral. |
| Motor VideoDeck | [`ui/app.js`](../ui/app.js) | `resolveAndPlayYoutube`, `resolveAndPlayLive`, `attachHlsToVideo`, `attachYtVodToVideo`, `destroyLiveVideo`, progreso VOD (`saveYtPlaybackProgress`) y controles fullscreen/teatro. |

---

## 2. Flujo de reproducción y Mini-PiP

1. **YouTube Video (`resolveAndPlayYoutube`):** invoca `yt_resolve_stream` (y en paralelo `yt_get_watch_meta`). Si el stream es HLS llama a `attachHlsToVideo(hlsUrl, audHls, resumeAt)`; si es VOD MP4/WebM separado llama a `attachYtVodToVideo` sincronizando `<video id="sp-live-video">` con `<audio id="sp-yt-audio">`.
2. **Twitch / Kick (`resolveAndPlayLive`):** invoca `twitch_resolve_stream` o `kick_resolve_stream`, monta `attachHlsToVideo(res.proxy_url)` y, si `state.liveChatOpen` está activo, conecta el chat vía `hydrateAndConnectLiveChat`. Los directos de Twitch y Kick ocultan la barra de progreso/seek en modo teatro/fullscreen (solo YouTube VOD/Live la muestra), y `Alt+Rueda` ajusta el volumen global de forma adaptativa (`1% → 3% → 5%`) con HUD sobre el reproductor o Mini-PiP activo.
3. **Mini-PiP (`pip_controller.js`):** al salir del reproductor mientras `state.playingVideo` sigue vivo, el `<video>` permanece en `#sp-mini-pip-stage`; un clic alterna pausa, doble clic abre teatro, y el vértice superior izquierdo redimensiona guardando `pipWidth` y `pipCorner` en estado persistente.
4. **Live Chat (`chat_controller.js`):** cachea los últimos 80 mensajes por `chatKey` (`twitch:<login>` o `kick:<login>`), retrasa el pintado según `hlsInstance.latency` cuando `chatSyncEnabled` está activo y limpia al salir o cambiar de medio (`closeActiveLiveChat`).

---

## 3. Comandos Tauri y eventos

### Comandos (`youtube::video::*`, `youtube::auth::*`, `platforms::*`, `media::*`)
* **YouTube:** `yt_get_home_feed`, `yt_search`, `yt_get_channel_page`, `yt_get_watch_meta`, `yt_resolve_stream`, `yt_prefetch_stream`, `yt_check_favorites_uploads`.
* **Auth Google/YT:** `yt_get_account_status`, `yt_login_browser`, `yt_cancel_login`, `yt_logout`.
* **Twitch:** `twitch_get_streams`, `twitch_get_channels_status`, `twitch_search_channels`, `twitch_resolve_stream`.
* **Kick:** `kick_get_streams`, `kick_get_channels_status`, `kick_search_channels`, `kick_get_categories`, `kick_get_category_streams`, `kick_resolve_stream`.
* **Media / Chat:** `hls_proxy_stop`, `open_live_chat`, `close_live_chat`.

### Eventos emitidos al Frontend
* `live-chat-status`: `{ status, detail }`
* `live-chat-msg`: `{ id, author, color, text, segments }`

---

## 4. Logs de diagnóstico

En `%LOCALAPPDATA%\SwiftPlay-v2\swiftplay_debug.log` busca `[YT]`, `[LIVE]` y `[LIVE_CHAT]`:
* `[YT]`: `resolve_start id=... quality=...`, `resolve_ok ...`, `resolve_err ...`, `home_err ...`, `load_more_err ...`, `search_err ...`.
* `[LIVE]`: `resolve_start kind=... login=...`, `resolve_ok ...`, `resolve_err ...`, `feed_err ...`, `kick_cats_err ...`, `kick_cat_streams_err ...`.
* `[LIVE_CHAT]`: `open key=... room=...`, `open_err ...`, `close`, `toggle_close`, `close_err ...`.
