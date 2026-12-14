# Módulo: YouTube Music (`youtube-music`)

Documentación técnica de la navegación, colas, letras y reproducción de audio de YouTube Music dentro de SwiftPlay v2.

---

## 1. Dónde está el código

| Capa | Archivo | Responsabilidad |
|---|---|---|
| Backend YTM | [`src-tauri/src/youtube/music.rs`](../src-tauri/src/youtube/music.rs) | Home, búsqueda, librería, historial, radio/mix, playlist, artista, letras, caché y resolvedor de audio (`YTM_AUDIO_CACHE`). |
| Auth / Cookies | [`src-tauri/src/youtube/auth.rs`](../src-tauri/src/youtube/auth.rs) | Sesión autenticada de Google/YT, `is_authenticated()`, `build_innertube_headers` y cookies temporales. |
| Fallback `yt-dlp` | [`src-tauri/src/youtube/video.rs`](../src-tauri/src/youtube/video.rs) | Worker Python persistente (`YTDLP_WORKER_PY`), fallback CLI y selección de formatos audio-only (`has_playable_formats(..., true)`). |
| Proxy HTTP / HLS | [`src-tauri/src/media/hls_proxy.rs`](../src-tauri/src/media/hls_proxy.rs) | Servidor HTTP local que entrega los streams de audio y manifiestos HLS al `<audio>` sin problemas de CORS/headers. |
| Vista Home/Librería | [`ui/modules/youtube/music_view.js`](../ui/modules/youtube/music_view.js) | Renderiza `renderMusic(state, animate)` (Inicio, Mi música, Historial, Artista, Playlist, Escuchar juntos). |
| Vista Reproductor | [`ui/decks/player_view.js`](../ui/decks/player_view.js) | Renderiza `renderPlayerView(state, animate)` (carátula, controles, cola, letras y panel compacto de WatchParty). |
| Orquestación / AudioDeck | [`ui/app.js`](../ui/app.js) | `resolveAndPlayMusic`, `invokeYtmResolveAudio`, `attachMusicAudio`, `destroyMusicAudio`, `ensureYtmLyrics` y barra slim inferior. |

---

## 2. Flujo de reproducción (`resolveAndPlayMusic`)

1. La UI llama a `resolveAndPlayMusic(track, opts)` en `ui/app.js`, incrementa `musicAudioReqSeq` (descarta respuestas obsoletas si el usuario salta de canción rápido) y limpia el `<audio id="sp-music-audio">` actual.
2. Si la canción está al final de la cola, dispara en paralelo `ytm_get_radio` para poblar la cola siguiente.
3. Llama a `invokeYtmResolveAudio(videoId, forceRefresh)`:
   - Si existe `window.__TAURI__.event.listen`, invoca `ytm_resolve_audio_bg` y espera el evento `"ytm-audio-resolved"` por `req_id` (timeout UI de 22 s).
   - En fallback sin listener usa `tauriInvoke("ytm_resolve_audio")`.
4. En [`src-tauri/src/youtube/music.rs`](../src-tauri/src/youtube/music.rs), `ytm_resolve_audio` resuelve en este orden:
   1. **Caché en memoria (`YTM_AUDIO_CACHE`)** válida por 1500 s (si no viene `force_refresh`) y deduplicación de peticiones concurrentes (`audio_inflight()`).
   2. **`resolve_visionos_hls_audio`**: player `VISIONOS` vía Innertube (`4s` timeout) si no está en pausa por bot-check (`is_visionos_gated()`).
   3. **`resolve_authenticated_safari_hls_audio`**: si `is_authenticated()`, player `WEB` con UA Safari + headers autenticados para extraer `hlsManifestUrl`.
   4. **`resolve_ytdlp_audio`** (`12s` timeout dentro de ventana total de `18s`): ejecuta worker `yt-dlp` con `audio_only = true` (`plans = [(), ("tv", "web_safari")]`), priorizando solo-audio (`vcodec == "none"` / itags `233`/`234`) y usando muxed solo como último respaldo (`mux_best_h`).
5. Al volver `YtmAudioStream`, `attachMusicAudio(stream, startPos)` conecta el proxy local al elemento `<audio>` y actualiza barra slim / reproductor expandido.

---

## 3. Comandos Tauri y eventos

### Comandos (`youtube::music::*`)
* `ytm_get_home` — Portada y recomendaciones de YT Music.
* `ytm_search` — Búsqueda de canciones, álbumes, artistas y playlists.
* `ytm_get_library` / `ytm_get_history` — Biblioteca e historial de cuenta autenticada.
* `ytm_get_radio` — Cola automática a partir de `video_id` / `playlist_id`.
* `ytm_get_playlist` / `ytm_get_artist` — Detalle de playlist y ficha de artista.
* `ytm_get_lyrics` — Letras (`fetch_innertube_lyrics`, caché `YTM_LYRICS_CACHE`).
* `ytm_resolve_audio` / `ytm_resolve_audio_bg` — Resolución síncrona o por evento del flujo de audio.

### Eventos emitidos al Frontend
* `ytm-audio-resolved`: `{ req_id, ok, stream | error }`.

---

## 3.1 Detalles de UI, flechas y animaciones

* **Portada expandida (`player_view.js` / `decks.css`):** la esquina superior izquierda muestra solo una flecha flotante de regreso (sin doble header); el fondo usa la carátula con `blur(18px)`; y la esquina superior derecha alinea la pill `128 kbps · Radio infinita` con la tarjeta flotante **`En sala (N)`** (`.music-wp-room-list`) exactamente al mismo ancho (`align-items: stretch; width: 100%;`).
* **Gestión interactiva de cola (`player_view.js` / `app.js` / `music_view.js`):**
  * `initMusicQueueDrag()` en `ui/app.js` permite arrastrar cualquier fila de `#music-queue-scroll` mediante Pointer Events (`.queue-drag-handle`), con vista fantasma, auto-scroll y sincronización inmediata hacia WatchParty (`pushWpPartyAction("queue")`); `stepMusic(1)` y `ended` siguen el nuevo orden de `state.musicQueue`.
  * `enqueueMusicNext(trackId)` (`[data-queue-next]`) en tarjetas y filas de búsqueda/librería/historial/playlist inserta la pista justo después de la canción activa (o inicia reproducción sin perder la vista si no había música sonando).
  * El botón **Bucle** (`state.musicRepeatOne` vía acción `toggle-music-repeat`, disponible en el reproductor y en `#bar-slim`) repite indefinidamente la pista actual al finalizar (`ended`), reiniciando el progreso y sincronizando con WatchParty.
* **Flechas contextuales en shelves (`music_view.js` / `app.js` / `feeds.css`):** las flechas SVG se renderizan junto al título (`.shelf-title-row`) solo si hay más de 1 elemento, y `syncShelfArrows()`/`syncShelfBlockArrows()` activan `.can-scroll` únicamente cuando `scrollWidth - clientWidth > 6`.
* **Carga limpia de `Mi música` e `Historial`:** al entrar por subpestaña, `ensureYtmLibrary(false, true)` / `ensureYtmHistory(false, true)` marcan `loading = true` antes de `renderAll(true)` (`skipInitialRender`), y al llegar las shelves nuevas se activa una única vez `state.ytmAnimateShelvesOnly = true` para animar solo los estantes nuevos sin reanimar ni parpadear las filas locales ya visibles.

---

## 4. Logs y pruebas

* En `%LOCALAPPDATA%\SwiftPlay-v2\swiftplay_debug.log` busca `[YTM]`:
  * UI: `resolve_start id=... force=...`, `resolve_ok id=... ms=... ok=...`, `resolve_err ...`
  * Rust: `VISIONOS_ERR`, `SAFARI_ERR`, `YTDLP_ERR`, `YTDLP_TIMEOUT`, `OUTER_TIMEOUT_18S`.
* Prueba rápida de resolución real (3 canciones):
  ```powershell
  $tdir = Join-Path $env:LOCALAPPDATA "SwiftPlay-v2\cargo_target"
  cargo test --manifest-path src-tauri\Cargo.toml --target-dir $tdir --lib youtube::music::tests::debug_probe_ytm_switch -- --ignored --nocapture
  ```
