# SwiftPlay v2

Cliente de escritorio nativo para Windows construido con **Rust + Tauri 2 + ES Modules (HTML/CSS/JS sin bundler)**, diseñado para unificar **YouTube**, **YouTube Music**, **Twitch**, **Kick**, **Discord Web**, **Gemini Web**, **Navegador Web** y **WatchParty** en una sola aplicación rápida y contenida en memoria.

---

## Capacidades principales

- **YouTube (sin Shorts):** feed principal, búsqueda, páginas de canal, descripciones/comentarios, historial de reproducción, favoritos, progreso guardado y resolución VOD/Live con fallback a `yt-dlp`.
- **YouTube Music (`AudioDeck`):** inicio, búsqueda, **Mi música**, **Historial**, fichas de artista/álbum/playlist, **Radio infinita**, letras sincronizadas y barra reproductora inferior.
- **WatchParty (`Escuchar juntos`):** cuentas únicas con nombre de usuario en **Cloudflare Worker + Durable Object (SQLite)**, solicitudes de amistad mutuas, sincronización en vivo con compensación de latencia (`wpPendingAnchor`), permisos anfitrión/invitado (`Solo escuchar`), tarjeta flotante **`En sala (N)`** e instancia de pruebas aislada (`--wp-test`).
- **Twitch y Kick:** directos, búsqueda, estado de canales favoritos, categorías de Kick, proxy HTTP/HLS local y **Live Chat** en tiempo real (IRC Twitch / Pusher Kick) sincronizado con la latencia del stream.
- **Discord Web y Gemini Web bajo demanda:** WebViews hijos montados solo al abrirse e hibernables (`0 MB`), con autoconexión opcional, badge de no leídos y filtro de notificaciones para Discord.
- **Navegador Web integrado (máx. 3 pestañas):** marcadores, historial de 15 URLs con borrado y hibernación independiente.
- **Tickets colaborativos y Ajustes avanzados:** tablero sincronizado sobre [`TICKETS.md`](TICKETS.md), temas sólidos/personalizados, seguimiento de tema de Windows, velocidades de animación independientes (UI general y YT Music), Mini-PiP arrastrable/redimensionable y atajos globales Windows (teclado, Mouse4/Mouse5 y **`Alt+Rueda`** con aceleración adaptativa `1% → 3% → 5%` + HUD).
- **Shell nativo e integración Windows:** ventana sin bordes con menú superior compacto, monitor de CPU/GPU/RAM + ID de commit compilado en la barra lateral, bandeja del sistema, inicio automático opcional con Windows, updater en segundo plano desde el header y desinstalador completo.

---

## Estructura del proyecto

- [`src-tauri/src/`](src-tauri/src/lib.rs) — Backend nativo en Rust:
  - `core/` — `storage.rs` (`state.json`), `hotkeys.rs` (atajos globales + `Alt+Rueda`), `sys_metrics.rs` (CPU/GPU/RAM), `webview_host.rs` (Z-order Win32 y memoria baja).
  - `media/` — `hls_proxy.rs` (proxy HTTP/M3U8 local) y `live_chat.rs` (IRC Twitch + Pusher Kick).
  - `youtube/` — `auth.rs` (cookies/sesión Google), `video.rs` (YouTube + worker Python `yt-dlp`) y `music.rs` (YT Music, letras y audio).
  - `platforms/` — `twitch.rs` y `kick.rs`.
  - `webviews/` — `discord.rs`, `gemini.rs` y `browser.rs` (WebViews hijos aislados).
  - `social/` — `watchparty.rs` (cliente HTTP/WS) y `tickets.rs` (gestión de `TICKETS.md`).
- [`ui/`](ui/index.html) — Frontend ligero en ES Modules nativos (sin Node/Vite):
  - `main.js` y `app.js` (orquestación de estado y AudioDeck/VideoDeck).
  - `core/` (`data.js`, `events.js`, `logger.js`, `module_boundary.js`, `overlay_manager.js`, `tauri.js`, `view_helpers.js`, `views_registry.js`).
  - `decks/` (`player_view.js`, `pip_controller.js`) y `modules/` (`youtube/`, `live/`, `web/`, `discord/`, `gemini/`, `watchparty/`, `tickets/`, `settings/`).
  - `styles.css` + `styles/` (8 hojas CSS modulares).
- [`watchparty_relay/`](watchparty_relay/README.md) — Cloudflare Worker + Durable Object (`src/index.js` + `wrangler.toml`) para WatchParty.
- [`docs/`](docs/README.md) — Documentación técnica por módulo para desarrolladores y asistentes de IA.
- [`Actualizar_SwiftPlay_v2.bat`](Actualizar_SwiftPlay_v2.bat), [`install_windows_v2.ps1`](install_windows_v2.ps1) y [`Desinstalar_SwiftPlay_v2.bat`](Desinstalar_SwiftPlay_v2.bat) — Scripts de actualización, accesos directos/inicio automático y desinstalación limpia en Windows.

> Los datos de usuario (`state.json`, caché de compilación `cargo_target/`, perfil aislado `wp_test/` y logs `swiftplay_debug.log`) se almacenan fuera del repositorio en `%LOCALAPPDATA%\SwiftPlay-v2`.

---

## Documentación técnica (para humanos e IA)

Empieza por **[`docs/README.md`](docs/README.md)** para ver el mapa completo de archivos, reglas de aislamiento entre módulos, comandos Tauri, eventos, logs y guías específicas:

- [YouTube Music y AudioDeck](docs/youtube-music.md)
- [YouTube Video, Twitch, Kick, Live Chat y Mini-PiP](docs/youtube-video-live.md)
- [WatchParty (Escuchar juntos) e instancia `--wp-test`](docs/watchparty.md)
- [Navegador Web (3 pestañas)](docs/web.md)
- [Discord, Gemini y OverlayManager](docs/discord-gemini.md)
- [Tickets, Ajustes, Atajos y CSS](docs/tickets-settings.md)
- [WatchParty Relay (Cloudflare Worker)](watchparty_relay/README.md)
- [Posibles mejoras (solo ideas, no implementar sin orden explícita)](docs/posibles-mejoras.md)

---

## Requisitos en Windows

1. **Windows 10/11** con **Microsoft Edge WebView2** (incluido por defecto en Windows 11).
2. **Rust (`rustup`)** con toolchain `stable-x86_64-pc-windows-gnullvm` + **LLVM-MinGW** (`Actualizar_SwiftPlay_v2.bat` los instala con `winget` si faltan).
3. *(Opcional para fallback avanzado de streams)* Python / `yt-dlp` accesible en `.venv/` o `PATH`.

---

## Instalación, actualización y desinstalación

### Instalación o actualización todo-en-uno
```bat
Actualizar_SwiftPlay_v2.bat
```
El script aplica actualizaciones preparadas (`swiftplay-v2.next.exe`) si existen, sincroniza `git pull --ff-only` cuando el árbol está limpio, compila `--release` usando `%LOCALAPPDATA%\SwiftPlay-v2\cargo_target`, copia los binarios en `src-tauri\target\release\` y ejecuta [`install_windows_v2.ps1`](install_windows_v2.ps1).

### Desinstalación completa
```bat
Desinstalar_SwiftPlay_v2.bat
```
Cierra `swiftplay-v2.exe` y subprocesos, elimina entradas de inicio automático (`Run` / tareas programadas), borra accesos directos, limpia `%LOCALAPPDATA%\SwiftPlay-v2` y `%APPDATA%\SwiftPlay-v2`, y opcionalmente conserva o elimina la carpeta del repositorio.

---

## Compilación manual y tests offline (PowerShell)

```powershell
$tdir = Join-Path $env:LOCALAPPDATA "SwiftPlay-v2\cargo_target"

# Chequeo rápido de Rust
cargo check --manifest-path "src-tauri\Cargo.toml" --target-dir $tdir

# Tests unitarios offline (excluye 5 pruebas que requieren red/streams en vivo)
cargo test --manifest-path "src-tauri\Cargo.toml" --target-dir $tdir --lib -- --skip test_youtube_home_search_and_vod_resolve --skip test_youtube_live_stream_resolve --skip test_ytm_home_search_radio_and_audio_resolve --skip test_twitch_and_kick_live_resolve --skip test_kick_categories_and_category_streams

# Build release
cargo build --release --manifest-path "src-tauri\Cargo.toml" --target-dir $tdir
powershell -NoProfile -ExecutionPolicy Bypass -File "install_windows_v2.ps1"
```
