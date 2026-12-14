# Documentación de SwiftPlay v2

Guía técnica por módulo para que cualquier desarrollador o asistente de IA ubique rápido dónde vive cada funcionalidad, qué archivos toca, qué comandos Tauri/eventos usa y dónde revisar los logs.

---

## Arquitectura general

### Backend (`src-tauri/src/`)
* `lib.rs` — Arranque de Tauri, bandeja del sistema, instancia única, updater/rebuild en segundo plano, logger unificado y tabla `invoke_handler!`.
* `core/` — `storage.rs` (estado persistido), `hotkeys.rs` (atajos globales), `sys_metrics.rs` (CPU/GPU/RAM y trim de memoria), `webview_host.rs` (Z-order Win32 `WRY_WEBVIEW` y nivel bajo de memoria).
* `media/` — `hls_proxy.rs` (proxy HTTP local + `shared_http()` + reescritura M3U8), `live_chat.rs` (IRC Twitch y Pusher Kick).
* `youtube/` — `auth.rs` (sesión/cookies Google), `video.rs` (feeds, búsqueda, canal, stream VOD/live y worker Python `yt-dlp`), `music.rs` (YT Music home, búsqueda, librería, historial, radio, artista, playlist, letras y resolvedor de audio).
* `platforms/` — `twitch.rs` y `kick.rs`.
* `webviews/` — `discord.rs`, `gemini.rs` y `browser.rs` (WebViews hijos aislados; se coordinan con `core::webview_host` sin importarse entre sí).
* `social/` — `watchparty.rs` (WebSocket Cloudflare Worker) y `tickets.rs` (sincronización de `TICKETS.md`).

### Frontend (`ui/`, ES Modules nativos sin bundler)
* `index.html` — Contenedor HTML base, splash de arranque, mini-PiP, `<audio>` decks y entrada `main.js`.
* `main.js` — Carga `core/data.js`, `core/views_registry.js`, inicializa `window.__SP_CORE__` y arranca `app.js`.
* `core/` — `data.js` (temas y plataformas), `events.js` (EventBus), `tauri.js` (`tauriInvoke`/`tauriListen`/`uiTrace`), `logger.js`, `module_boundary.js` (`safeCall`/`safeRender`), `overlay_manager.js` (árbitro único para Discord/Gemini/Web), `view_helpers.js`, `views_registry.js`.
* `decks/` — `player_view.js` (vista del reproductor expandido) y `pip_controller.js` (Mini-PiP arrastrable/redimensionable).
* `modules/` — Vistas y controladores por módulo (`youtube/{video_view,video_feed,music_view}.js`, `live/{feeds_controller,chat_controller}.js`, `web/{view,controller}.js`, `discord/{view,controller}.js`, `gemini/{view,controller}.js`, `watchparty/`, `tickets/`).

---

## Reglas clave de aislamiento
1. **Un solo árbitro de WebViews hijos:** en UI manda [`ui/core/overlay_manager.js`](../ui/core/overlay_manager.js); en Rust manda [`src-tauri/src/core/webview_host.rs`](../src-tauri/src/core/webview_host.rs). `discord`, `gemini` y `web` no deben importarse entre sí.
2. **Contención de errores:** usa `safeRender` / `safeCall` de [`ui/core/module_boundary.js`](../ui/core/module_boundary.js) para que un fallo visual en una pestaña no tumbe los reproductores de audio/video.
3. **Comandos Tauri estables:** conservar los nombres de `#[tauri::command]` registrados en `src-tauri/src/lib.rs`.
4. **Ventana principal con WebViews hijos:** en Tauri 2, cuando existen WebViews hijos montados (`discord`/`gemini`/`web`), usar `app.get_window("main")` (como en `win_start_dragging`/`win_toggle_maximize`/`win_minimize`) en lugar de `app.get_webview_window("main")`.

---

## Logs y diagnóstico en vivo
* **Archivo:** `%LOCALAPPDATA%\SwiftPlay-v2\swiftplay_debug.log` (rotación automática al superar `524,288` bytes).
* **Desde Rust:** `crate::append_app_log("MODULO", "mensaje")`.
* **Desde UI:** `logInfo("MODULO", "mensaje")`, `logWarn`, `logError` en [`ui/core/logger.js`](../ui/core/logger.js) (reenvían al comando Tauri `app_log`).
* **Feedback de compilación:** el header muestra `version: v0.1.0 · <sha> · <HH:MM>` desde `build.rs` + `get_app_build_info`.

---

## Comandos de verificación (Windows PowerShell)
* Chequeo Rust:
  ```powershell
  $tdir = Join-Path $env:LOCALAPPDATA "SwiftPlay-v2\cargo_target"
  cargo check --manifest-path src-tauri\Cargo.toml --target-dir $tdir
  ```
* Suite unitaria offline:
  ```powershell
  cargo test --manifest-path src-tauri\Cargo.toml --target-dir $tdir --lib -- --skip test_youtube_home_search_and_vod_resolve --skip test_youtube_live_stream_resolve --skip test_ytm_home_search_radio_and_audio_resolve --skip test_twitch_and_kick_live_resolve --skip test_kick_categories_and_category_streams
  ```
* Compilación `--release`:
  ```powershell
  cargo build --release --manifest-path src-tauri\Cargo.toml --target-dir $tdir
  ```

---

## Guías por módulo
* [YT Music & AudioDeck](youtube-music.md)
* [Navegador Web (3 pestañas)](web.md)
* [YouTube Video, Twitch, Kick, Live Chat & Mini-PiP](youtube-video-live.md)
* [Discord, Gemini & OverlayManager](discord-gemini.md)
* *(Se irán agregando los módulos restantes conforme avance la reconstrucción: WatchParty, Tickets y Ajustes).*
