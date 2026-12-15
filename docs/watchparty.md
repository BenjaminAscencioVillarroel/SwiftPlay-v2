# Módulo: WatchParty (`watchparty`)

Documentación técnica de **Escuchar juntos** en YT Music: cuentas únicas en Cloudflare Worker + Durable Object, cliente WebSocket/HTTP en Rust, controlador modular ES en el frontend e instancia de pruebas aislada (`--wp-test`).

---

## 1. Dónde está el código

| Capa | Archivo | Responsabilidad |
|---|---|---|
| Relay Cloudflare | [`watchparty_relay/src/index.js`](../watchparty_relay/src/index.js) | Worker + Durable Object `WatchPartyHub` (SQLite integrado): registro/login PBKDF2-SHA256, tokens de sesión, lista de amigos persistente en cuenta y WebSocket Hibernatable para presencia y salas (`join_party`, `party_sync`, `party_members`, `party_state`). |
| Config Relay | [`watchparty_relay/wrangler.toml`](../watchparty_relay/wrangler.toml) | Nombre `swiftplay-watchparty`, binding `WATCHPARTY_HUB` → `WatchPartyHub` (`new_sqlite_classes`). |
| Backend Auth + WS | [`src-tauri/src/social/watchparty.rs`](../src-tauri/src/social/watchparty.rs) | Comandos HTTP (`wp_register`, `wp_login`, `wp_logout`, `wp_check_username`, `wp_relay_health`), conexión WebSocket con reconexión (`wp_connect`, `wp_disconnect`) y emisión de eventos Tauri (`wp-*`). |
| Persistencia | [`src-tauri/src/core/storage.rs`](../src-tauri/src/core/storage.rs) | Guarda `watchparty_relay_url`, `watchparty_username`, `watchparty_token`, `watchparty_code`, `watchparty_secret`, `watchparty_display_name`, `watchparty_allow_guest_control` y `watchparty_friends` en `state.json` (respetando `active_profile_dir()`). |
| Instancia Test | [`src-tauri/src/lib.rs`](../src-tauri/src/lib.rs) | Flag `--wp-test`, `active_profile_dir()` (`wp_test/`), `WEBVIEW2_USER_DATA_FOLDER` aislado, logs `[MAIN]`/`[TEST]` en `swiftplay_debug.log` y comando `spawn_wp_test_instance`. |
| Controlador UI | [`ui/modules/watchparty/controller.js`](../ui/modules/watchparty/controller.js) | `createWatchPartyController`: estado/sincronización, formulario Registro/Login, gestión de amigos por usuario único, presencia y listeners Tauri `wp-*`. |
| Vista UI | [`ui/modules/watchparty/view.js`](../ui/modules/watchparty/view.js) | `renderMusicWatchPartyPanel(state, compact)`: cabecera `@usuario`, tarjeta de servidor, tabs `Crear cuenta` / `Iniciar sesión`, control de permisos, banner de sala y lista de amigos. |
| Estilos CSS | [`ui/styles/tickets_wp.css`](../ui/styles/tickets_wp.css) | `.wp-music-panel`, `.wp-auth-card`, `.wp-auth-tabs`, `.wp-user-pill`, `.wp-party-banner`, `.wp-friend-row`, `.wp-logout-btn`. |

---

## 2. Cuentas únicas y persistencia

1. **Formato de usuario:** `3` a `20` caracteres `[a-zA-Z0-9_-]`. Unicidad **case-insensitive** en el Durable Object bajo la clave `account:<username_lower>`.
2. **Registro (`POST /api/register`):** valida formato y contraseña (`6–72` chars), genera sal aleatoria de 16 bytes + hash `PBKDF2-SHA256` (`100_000` iteraciones) con Web Crypto nativo y emite un `token` aleatorio de 32 bytes en hex (`MAX_ACCOUNT_TOKENS = 5` sesiones activas simultáneas).
3. **Login (`POST /api/login`):** verifica el hash en tiempo constante, emite nuevo `token` y devuelve `{ username, code: username.toUpperCase(), token, friends, friends_detail }`.
4. **Persistencia local:** el frontend guarda `watchparty_username` y `watchparty_token` en `state.json` mediante `save_app_state`. Al abrir SwiftPlay v2, `wpCtrl.startBootSync()` conecta automáticamente a `/ws?user=<username>&token=<token>` sin volver a pedir contraseña.
5. **Expiración (`401`):** si el servidor rechaza el WebSocket con `401`, `watchparty.rs` detiene la reconexión y emite `wp-auth-expired`; el controlador limpia `wp.token` y muestra la vista de inicio de sesión con el usuario prellenado.
6. **Retrocompatibilidad:** `/ws` sigue aceptando `?code=...&secret=...` si una cuenta legacy no migrada se conecta antes de actualizar.

---

## 3. Protocolo Worker y Comandos Tauri

### Endpoints HTTP (`watchparty_relay/src/index.js`)
* `GET /health` o `GET /` → `{ ok, service, version: 3, auth_supported: true, friend_requests_supported: true, rev_monotonic: true, room_reconnect_grace: true, online, dm_supported, file_supported }`
* `GET /api/check-username?u=<usuario>` → `{ ok, valid, available, username }`
* `POST /api/register` → `{ username, password }`
* `POST /api/login` → `{ username, password }`
* `POST /api/logout` → `{ username, token }`

### Comandos Tauri (`src-tauri/src/social/watchparty.rs`)
* **Auth & Relay:** `wp_register`, `wp_login`, `wp_logout`, `wp_check_username`, `wp_relay_health`.
* **Solicitudes y Amigos (mutuos):** `wp_send_friend_request`, `wp_respond_friend_request`, `wp_cancel_friend_request`, `wp_remove_friend` (además de `wp_set_friends`/`wp_lookup_code` legacy).
* **Sesión WebSocket y Salas:** `wp_get_status`, `wp_connect`, `wp_disconnect`, `wp_update_presence`, `wp_join_music_party`, `wp_leave_music_party`, `wp_party_sync`.

### Eventos Tauri emitidos hacia la UI
* `wp-status` (`{ connected, connecting, code, error }`)
* `wp-auth-expired` (`{ username, code }`)
* `wp-friends` (`{ friends }`)
* `wp-friend-update` (`{ friend }`)
* `wp-friend-requests` (`{ incoming, outgoing }`)
* `wp-friend-request-result` (`{ ok, status, code, name, message, error }`)
* `wp-lookup-result` (`{ code, found, name, avatar_url, status }`)
* `wp-party-state` (`{ host_code, host_name, deck, reason, action, rev, state, updated_by, updated_by_name, allow_guest_control, members }`)
* `wp-party-members` (`{ host_code, deck, members, allow_guest_control }`)
* `wp-notice` (`{ message }`)

---

## 3.1 Solicitudes de amistad mutuas y sincronización de audio

* **Solicitudes mutuas (`send_friend_request` / `respond_friend_request` / `cancel_friend_request` / `remove_friend`):** el Worker valida primero que la cuenta destino exista en `account:<username_lower>`. Si no existe, rechaza con `"Ese usuario no existe en WatchParty."`. Al aceptar, ambos usuarios quedan agregados en `account.friends` y la lista del servidor es autoritativa; al eliminar un amigo, se remueve de ambos lados. Si ambos usuarios se envían solicitud mutuamente, se auto-aceptan.
* **Revisión monotónica (`_bumpRev`):** el Worker calcula `Math.max(Date.now(), prev + 1)` al incrementar `rev` de sala, evitando que la hibernación de Cloudflare Durable Object reinicie `_roomRev` a `0` y haga descartar eventos al invitado tras canciones largas.
* **Compensación de latencia por ancla temporal (`wpPendingAnchor`):** al recibir `party_state` con una canción nueva, `controller.js` guarda `{ videoId, basePos, receivedAtMs, dur, paused }`. Al terminar `resolveAndPlayMusic` (`invokeYtmResolveAudio`, 1–4 s después) y en `loadedmetadata`/`canplay`, `computeAnchorPos()` suma el tiempo transcurrido real para arrancar sin desfase inicial.
* **Ventana deslizante de 50 pistas (`buildMusicDeckPayload`):** en [`ui/app.js`](../ui/app.js), el payload de cola se recorta en una ventana de hasta 50 pistas alrededor de la pista actual (`rawIdx - 5` a `+50`) para que la radio infinita (#50/#51+) nunca pierda las canciones actuales o siguientes.
* **Volumen/mute sin spam de red:** `syncMusicElementState({ skipWpSync: true })` evita emitir `party_sync` cuando solo cambia el volumen o mute local.
* **Propagación de cola y protección contra downgrade por `presence`:** el invitado omite `ytm_get_radio` cuando entra vía `fromWpSync`; `resolveAndPlayMusic` omite `pushWpPresence` cuando `fromWpSync === true`; `applyRemotePartyState` limpia `wpPresenceTimer`; y `controller.js` rechaza degradar una cola >1 pista con un payload `action="presence"` de 1 canción. Cuando el anfitrión completa `ytm_get_radio`, emite `pushWpPartyAction("queue")` para propagar la lista completa.
* **Tarjeta flotante de sala (`En sala (N)`):** [`ui/decks/player_view.js`](../ui/decks/player_view.js) y [`ui/styles/decks.css`](../ui/styles/decks.css) renderizan `.music-wp-room-list` en `.music-cover-top-right` justo debajo de la pill `128 kbps · Radio infinita`, alineados exactamente al mismo ancho (`align-items: stretch; width: 100%;`), con clic rápido hacia la pestaña `Escuchar juntos`.
* **Reconexión resiliente y ventana de gracia de sala (`25 s`):**
  * En Cloudflare Worker (`HOST_RECONNECT_GRACE_MS = 25_000`), si el anfitrión sufre un corte breve TLS/WebSocket, `_cleanupSocket` no destruye ni expulsa inmediatamente la sala (conservando `_rooms` e ignorando cierres tardíos de sockets ya reemplazados) y programa `_pruneExpiredGraceRooms()` para cerrarla solo si no vuelve en 25 s. Al reconectar con `hello`, reincorpora al anfitrión y re-emite `party_members` + `party_state` (`action: "reconnect"`).
  * En Rust, `watchparty.rs` usa `ping` cada `18 s`, guarda `rt.config.music` en cada `wp_party_sync` y recuerda `active_party_host` en `WpRuntime` para reenviar `join_party` tras `hello`.
  * En UI (`controller.js`), si el invitado recibe `party_members` vacío o detecta que el host volvió online, intenta auto-rejoin (`wp_join_music_party`) y solo abandona la sala si tras `35 s` el host no regresa.

---

## 4. Instancia de pruebas aislada (`--wp-test`)

* Desde **Ajustes → Discord y WP**, el botón **Abrir copia test** invoca `spawn_wp_test_instance`.
* Copia/inicializa `%LOCALAPPDATA%\SwiftPlay-v2\wp_test\state.json` (heredando `watchparty_relay_url`, desactivando `discord_auto_connect` y sin inyectar amigos unilateralmente, respetando las solicitudes mutuas reales) y lanza `swiftplay-v2.exe --wp-test` con `WEBVIEW2_USER_DATA_FOLDER` separado en `wp_test\webview2`.
* Identificador visual en UI: badge amarillo **`Test`** (`.yt-test-badge`) dentro del chip de cuenta y título `SwiftPlay v2 [TEST WP]`.
* Si `wp_test` aún no tiene sesión guardada, la instancia `--wp-test` inicia sesión automáticamente con la cuenta compartida de pruebas `test` (`test123`), pudiendo cambiarla en cualquier momento con **Cerrar sesión**.
* Logs separados en el archivo `swiftplay_debug.log` de cada perfil (`[MAIN]` vs `[TEST]`), permitiendo probar host + invitado lado a lado sin tocar la instancia principal y cerrándose por completo (`std::process::exit(0)`) al salir.
