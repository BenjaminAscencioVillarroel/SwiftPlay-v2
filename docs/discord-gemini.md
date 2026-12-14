# Módulos: Discord, Gemini y Coordinación de Overlays (`discord-gemini`)

Documentación técnica de los WebViews hijos de Discord y Gemini, sus controles de ciclo de vida e hibernación (`0 MB`), y el árbitro de visibilidad que impide superposiciones y llamadas duplicadas.

---

## 1. Dónde está el código

| Capa | Archivo | Responsabilidad |
|---|---|---|
| Backend Discord | [`src-tauri/src/webviews/discord.rs`](../src-tauri/src/webviews/discord.rs) | WebView hijo Discord (`DISCORD_LABEL`), tema oscuro, filtro de notificaciones (`discord-notify`), badge no leídos (`discord-status`) y reenvío de atajos (`discord-key`). |
| Backend Gemini | [`src-tauri/src/webviews/gemini.rs`](../src-tauri/src/webviews/gemini.rs) | WebView hijo Gemini (`GEMINI_LABEL`), montaje asíncrono (`gemini-opened`) y ciclo de hibernación/recarga. |
| Árbitro Win32 | [`src-tauri/src/core/webview_host.rs`](../src-tauri/src/core/webview_host.rs) | Z-order de ventanas hijas `WRY_WEBVIEW` (`ensure_child_zorder`, `sync_zorder_for_app`) y control de memoria (`set_webview_memory_low`). |
| Árbitro Ventana | [`src-tauri/src/lib.rs`](../src-tauri/src/lib.rs) | Comandos de ventana `win_start_dragging`, `win_toggle_maximize`, `win_minimize` usando `app.get_window("main")` (funciona incluso con WebViews hijos montados). |
| Árbitro UI | [`ui/core/overlay_manager.js`](../ui/core/overlay_manager.js) | Coordina `discord`, `gemini` y `web`: `hideOthers(exceptId)`, `syncAll`, `open`, `syncOne` y caché de rectángulos `sigCache`. |
| Controlador Discord | [`ui/modules/discord/controller.js`](../ui/modules/discord/controller.js) | `createDiscordController`: registro en `OverlayManager`, `autoConnectDiscordBackground`, `handleDiscordAction` (`discord-open`/`hibernate`/`reload`). |
| Controlador Gemini | [`ui/modules/gemini/controller.js`](../ui/modules/gemini/controller.js) | `createGeminiController`: listener `gemini-opened`, registro en `OverlayManager`, `handleGeminiAction` (`gemini-open`/`hibernate`/`reload`). |
| Vistas HTML | [`ui/modules/discord/view.js`](../ui/modules/discord/view.js), [`ui/modules/gemini/view.js`](../ui/modules/gemini/view.js) | Estados de carga/hibernado/error para ambos módulos. |

---

## 2. Coordinación sin duplicados (`OverlayManager`)

1. **Antes de renderizar otra plataforma (`switchPlatform`):** `overlayManager.hideOthers(p)` oculta de inmediato cualquier WebView hijo montado distinto de `p` sin volver a re-mostrar nada innecesariamente.
2. **Después del render (`renderContent` / `rAF`):** `syncAll(false)` calcula `sig = 1|x|y|w|h|extra` por cada overlay activo; si la geometría y visibilidad coinciden con `sigCache`, no reenvía `*_set_bounds`.
3. **Aislamiento estricto:** `discord/controller.js` no conoce a `gemini` ni `web`, y `gemini/controller.js` no conoce a `discord` ni `web`; solo hablan con `OverlayManager`.
4. **Regla de controles de ventana Tauri 2:** con WebViews hijos montados, `get_webview_window("main")` devuelve `None`; por eso el arrastre/maximizado usa `get_window("main")` desde `src-tauri/src/lib.rs`.

---

## 3. Comandos Tauri y eventos

### Comandos
* **Discord (`webviews::discord::*`):** `discord_open`, `discord_set_bounds`, `discord_hibernate`, `discord_reload`, `discord_is_mounted`, `dc_js_log`, `update_discord_notify_config`.
* **Gemini (`webviews::gemini::*`):** `gemini_open`, `gemini_set_bounds`, `gemini_hibernate`, `gemini_reload`, `gemini_is_mounted`.
* **Ventana (`lib.rs`):** `win_start_dragging`, `win_toggle_maximize`, `win_minimize`.

### Eventos emitidos al Frontend
* `discord-status`: `{ detail, mounted, unread_count, has_unread, error }`
* `discord-key`: `{ key }` (atajos interceptados dentro de WebViews hijos)
* `discord-notify`: `{ title, body, icon_url, guild, channel }`
* `gemini-opened`: `{ ok, error }`

---

## 4. Logs de diagnóstico

En `%LOCALAPPDATA%\SwiftPlay-v2\swiftplay_debug.log`:
* `[DISCORD]`: `open_start`, `open_ok`, `open_err`, `autoconnect`, `action_open`/`hibernate`/`reload`, `[JS]`, `[UI]`.
* `[GEMINI]`: `open_start`, `opened_ok`, `opened_err`, `open_err`, `action_open`/`hibernate`/`reload`.
* `[OVERLAY:discord]` / `[OVERLAY:gemini]`: `hide`, `open ...`, `show ...` (debe registrarse una sola transición por cambio de pestaña).
* `[WIN]`: errores de `start_dragging`, `toggle_maximize` o `minimize`.
