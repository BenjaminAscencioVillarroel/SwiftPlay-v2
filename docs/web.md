# Módulo: Navegador Web (`web`)

Documentación técnica del navegador integrado de 3 pestañas, favoritos, historial y coordinación de WebViews hijos dentro de SwiftPlay v2.

---

## 1. Dónde está el código

| Capa | Archivo | Responsabilidad |
|---|---|---|
| Backend WebView | [`src-tauri/src/webviews/browser.rs`](../src-tauri/src/webviews/browser.rs) | Administra las 3 instancias (`WEB_LABELS = ["web-tab-0", "web-tab-1", "web-tab-2"]`), `ACTIVE_WEB_TAB`, `apply_active_web_tab`, navegación, memoria baja y puente `swiftplay.local`. |
| Árbitro Win32 | [`src-tauri/src/core/webview_host.rs`](../src-tauri/src/core/webview_host.rs) | `sync_zorder_for_app` / `ensure_child_zorder` (Z-order `WRY_WEBVIEW`) y `set_webview_memory_low`. |
| Árbitro UI | [`ui/core/overlay_manager.js`](../ui/core/overlay_manager.js) | Decide cuándo mostrar/ocultar `discord`, `gemini` y `web` garantizando que nunca quede una pestaña montada visible encima de otra o sobre la vista home (`isMounted` vs `isActiveMounted`). |
| Controlador UI | [`ui/modules/web/controller.js`](../ui/modules/web/controller.js) | `createWebTab`, `createWebController`, registro `"web"` en `overlayManager`, resolución de URL/Google Search, favoritos, historial (máximo 15 entradas) y acciones `web-*`. |
| Vista HTML | [`ui/modules/web/view.js`](../ui/modules/web/view.js) | `renderWeb(state, animate)` (barra superior de 3 pestañas, home con animaciones escalonadas `.cascade-item` para buscador/favoritos/pestañas en pausa y contenedor `#web-host-slot`). |
| Listeners globales | [`ui/app.js`](../ui/app.js) | Escucha los eventos Tauri `web-loading`, `web-nav` y `web-meta` y delega clics `web-*` a `webCtrl.handleWebAction(...)`. |

---

## 2. Cómo funciona el cambio de pestañas (máx. 3 slots)

### Estado en UI (`state`)
* `state.webTabs`: arreglo de 1 a 3 pestañas (`{ slot, url, title, input, mounted, loading, error, viewHome }`).
* `state.activeWebTabSlot`: slot activo (`0`, `1` o `2`).
* `state.webBookmarks`: hasta 40 marcadores persistidos.
* `state.webHistory`: últimas 15 URLs visitadas (excluye búsquedas de Google y `accounts.google.*`).

### Regla de visibilidad (UI + Rust)
1. **Un solo slot visible a la vez:** en Rust, `apply_active_web_tab(app, Some((tab_id, rect)))` muestra y ajusta bounds solo al `web-tab-{id}` activo (con memoria normal y `window.__SP_WEB_HIDDEN = false`), y oculta el resto (`wv.hide()`, `sp-web-hidden`, memoria baja). Con `None` oculta las 3 pestañas y devuelve el foco a `"main"`.
2. **Cambio entre pestaña cargada y `"Nueva pestaña"` (`viewHome: true`):**
   - `OverlayManager` compara tanto `isMounted()` (si hay *alguna* pestaña Web montada) como `isActiveMounted()` (si la pestaña *activa* está montada) y `shouldShow()` (`state.platform === "web" && !activeTab.viewHome && ...`).
   - Si la pestaña activa está en `viewHome: true` o aún no está montada mientras otro slot sí lo está, `syncAll()` invoca `onHide()` → `web_hide_all` de inmediato.
   - Al abrir una nueva URL en un slot no montado (`open()`), si otra pestaña estaba montada, oculta la anterior (`hide-before-open`) antes de llamar a `web_open`.
3. **Eventos desde WebView (`WEB_INIT_SCRIPT` / Tauri):**
   - `web_open` intercepta navegaciones a `https://swiftplay.local/web-meta?...` para emitir `web-meta` (URL + título real en SPAs vía `pushState`/`popstate`/`load`).
   - `on_page_load` emite `web-loading` y `on_navigation` emite `web-nav`.

---

## 3. Comandos Tauri y eventos

### Comandos (`webviews::browser::*`)
* **Comandos de navegación y ciclo de vida (`webviews::browser::*`):** `web_back(tab_id)` / `web_forward(tab_id)` / `web_reload(tab_id)` reactivan la memoria normal del WebView2 hijo y ejecutan navegación nativa `ICoreWebView2::{GoBack, GoForward, Reload}` (con fallback JS); en UI `.web-top-bar` y `.web-tabstrip` despachan en `mousedown` para evitar clics perdidos por re-renders entre `mousedown` y `click`.
* `web_open(tab_id, url, x, y, width, height, visible)`
* `web_navigate(tab_id, url)`
* `web_set_bounds(tab_id, x, y, width, height, visible)`
* `web_hide_all()`
* `web_back(tab_id)` / `web_forward(tab_id)` / `web_reload(tab_id)`
* `web_close_tab(tab_id)`
* `web_hibernate()` (cierra los 3 WebViews hijos y libera memoria)
* `web_is_mounted(tab_id)`

### Eventos emitidos al Frontend
* `web-loading`: `{ tabId, loading }`
* `web-nav`: `{ tabId, url }`
* `web-meta`: `{ tabId, url, title }`

---

## 4. Logs de diagnóstico

En `%LOCALAPPDATA%\SwiftPlay-v2\swiftplay_debug.log` busca `[WEB]` y `[OVERLAY:web]`:
* UI: `open_url slot=...`, `web_open slot=...`, `tab_select slot=... mounted=... viewHome=...`, `tab_new slot=...`, `tab_close slot=...`, `tab_home slot=...`, `tab_resume slot=...`, `hibernate`.
* `OverlayManager`: `hide`, `hide-before-open`, `open ...`, `show ...`.
* Rust (`browser.rs`): `mounted tab=... visible=...`, `tab_show tab=... prev=...`, `hide_all prev=...`, `close_tab tab=...`, `hibernate`.
