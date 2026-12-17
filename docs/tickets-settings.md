# Módulos: Tickets, Ajustes y Estilos CSS (`tickets-settings`)

Documentación técnica del tablero de tickets (`TICKETS.md`), los modales de ajustes/atajos/historial, los temas y atajos globales Windows, y la división modular de CSS en SwiftPlay v2.

---

## 1. Dónde está el código

| Capa | Archivo | Responsabilidad |
|---|---|---|
| Backend Tickets | [`src-tauri/src/social/tickets.rs`](../src-tauri/src/social/tickets.rs) | Lectura/escritura de `TICKETS.md`, `TicketItem.assignee`, detección de colaboradores Git (`git log --all --format="%an"`), merge con tombstone por `updated_at_ms` y sincronización en rama de tickets. |
| Backend Ajustes | [`src-tauri/src/core/storage.rs`](../src-tauri/src/core/storage.rs) | Persistencia del estado en `%LOCALAPPDATA%\SwiftPlay-v2\state.json` (incluyendo `anim_scale` para UI general y `anim_scale_music` para YT Music) y sanitización de servicios habilitados. |
| Backend Hotkeys | [`src-tauri/src/core/hotkeys.rs`](../src-tauri/src/core/hotkeys.rs) | Registro/baja de atajos globales en Windows (teclado + Mouse4/Mouse5 + `WM_MOUSEWHEEL` para `Alt+WheelUp`/`Alt+WheelDown`). |
| Controlador Tickets | [`ui/modules/tickets/controller.js`](../ui/modules/tickets/controller.js) | `platIdToTicketArea`, `formatNowTicketStamp`, `nextTicketId`, `ensureTicketsLoaded`, `persistTicketsList`, `handleTicketClick`. |
| Vista Tickets | [`ui/modules/tickets/view.js`](../ui/modules/tickets/view.js) | `renderTickets(state)` (borrador con selector `#tk-assignee-select` de colaboradores Git, filtros pendiente/resuelto, búsqueda por texto/autor/responsable y badge `🎯`). |
| Controlador Ajustes | [`ui/modules/settings/controller.js`](../ui/modules/settings/controller.js) | `createSettingsController`: `renderModal` (`"settings"` dividido en 5 pestañas, `"shortcuts"`, `"web-history"`), `applyGlobalHotkeysToBackend`, `syncDiscordNotifyCfgToBackend`, `formatCapturedKey`, `formatCapturedMouse`, `formatCapturedWheel`. |
| Manifiesto CSS | [`ui/styles.css`](../ui/styles.css) | Importa en orden estricto las 8 hojas de `ui/styles/`. |
| Hojas CSS modulares | [`ui/styles/`](../ui/styles/) | `base.css`, `shell.css`, `feeds.css`, `decks.css`, `discord.css`, `bars_modals_pip.css`, `web.css`, `tickets_wp.css`. |

---

## 2. Comandos Tauri y modales

### Comandos
* **Tickets (`social::tickets::*`):** `tickets_list`, `tickets_sync`, `tickets_save`.
* **Estado y atajos (`core::storage::*`, `core::hotkeys::*`):** `load_app_state`, `save_app_state`, `update_global_hotkeys`.
* **Notificaciones Discord (`webviews::discord::*`):** `update_discord_notify_config`.

### Modales administrados por `settings/controller.js`
* `"settings"` (organizado en 5 pestañas vía `state.settingsTab`):
  * **`appearance` (`Apariencia`)**: seguimiento de tema de Windows, velocidades de animación independientes (`animScale` → `--anim-scale` para Videos/Directos/Web/UI general y `animScaleMusic` → `--anim-scale-music` para YT Music, con `body.no-anim-general`/`body.no-anim-music` y botones `Probar`), temas sólidos (`SP.THEMES`) y colores personalizados.
  * **`services` (`Servicios`)**: activar/apagar los servicios de `SP.PLATFORMS` (`data-toggle-svc`) para ocultarlos de la rotación y liberar recursos.
  * **`playback` (`Reproducción`)**: calidad por defecto en directos, avisos de favoritos en directo y sonido/volumen de notificación.
  * **`social` (`Discord y WP`)**: autoconexión Discord, filtro de notificaciones Discord (`MDs`/`canales`), URL del servidor WatchParty, permisos de invitados y botón **Abrir copia test** (`spawn_wp_test_instance`).
  * **`hotkeys` (`Atajos`)**: grabador de atajos globales (teclado, Mouse4/Mouse5 y rueda de ratón como `Alt+WheelUp`/`Alt+WheelDown` para volumen adaptativo `1% → 3% → 5%` con HUD en el reproductor activo) y botón `Restaurar`.
* `"shortcuts"`: tabla de atajos internos y globales asignados.
* `"web-history"`: lista de las últimas 15 URLs de Web con borrado individual o total.
* Al abrir o cerrar cualquier modal, `renderModal()` llama a `overlayManager.syncAll(false)` para ocultar cualquier WebView hijo (`discord`, `gemini`, `web`) debajo del modal.

---

## 3. Mapa de CSS (`ui/styles/`)

| Hoja | Contenido principal |
|---|---|
| `base.css` | Tokens CSS, reset y reglas base de ventana/scrollbars. |
| `shell.css` | `#rail`, `#canvas-sheet`, `#top-bar` (menú izquierdo expandible `.top-brand-nav`, buscador centrado fijo `.search-wrap`, chip de cuenta y 4 controles de ventana con actualizar/reiniciar + progreso). |
| `feeds.css` | Grillas de videos/directos, tarjetas, badges, headers de canal y listas de YT Music. |
| `decks.css` | `.player-shell`, reproductor fullscreen/teatro y barra de controles. |
| `discord.css` | Vista y tarjetas del módulo Discord. |
| `bars_modals_pip.css` | WatchParty compacto, `#bar-slim`, `#modal-backdrop`/`#modal-box`, toasts, Mini-PiP y splash de arranque. |
| `web.css` | Barra superior de 3 pestañas, home del navegador y historial web. |
| `tickets_wp.css` | Tablero de Tickets y estilos del panel Escuchar juntos en YT Music. |

---

## 4. Logs

En `%LOCALAPPDATA%\SwiftPlay-v2\swiftplay_debug.log`:
* `[TICKETS]`: `loaded sync=... count=...`, `load_err ...`, `saved count=... deleted=...`, `save_err ...`.
* `[SETTINGS]`: `hotkeys_err ...`, `discord_notify_cfg_err ...`.
