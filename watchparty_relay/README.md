# SwiftPlay WatchParty Relay v3 (Cloudflare Worker + Durable Object)

Relay WebSocket y sistema de cuentas con nombre de usuario único para WatchParty (compatible con el plan gratuito de Cloudflare usando SQLite integrado en Durable Objects, sin dependencias externas).

## Endpoints HTTP disponibles

- `GET /health` o `GET /`: estado del servicio y métricas (`version: 3`, `auth_supported: true`, `friend_requests_supported: true`, `rev_monotonic: true`, `room_reconnect_grace: true`).
- `GET /api/check-username?u=<usuario>`: valida formato (3–20 caracteres `[a-zA-Z0-9_-]`) y disponibilidad en tiempo real.
- `POST /api/register`: `{ "username": "...", "password": "..." }` → crea cuenta única (hash PBKDF2-SHA256 + sal aleatoria) y devuelve `{ ok, username, code, token, friends, friends_detail }`.
- `POST /api/login`: `{ "username": "...", "password": "..." }` → valida credenciales, emite nuevo `token` de sesión y devuelve `{ ok, username, code, token, friends, friends_detail }`.
- `POST /api/logout`: `{ "username": "...", "token": "..." }` → revoca el token actual.
- `GET /ws`: conexión WebSocket persistente con `?user=<usuario>&token=<token>` (también retrocompatible con `?code=<código>&secret=<secreto>`).

## Mensajes WebSocket de solicitudes mutuas y sala

- Solicitudes de amistad mutuas (validando existencia real de la cuenta destino): `send_friend_request`, `respond_friend_request`, `cancel_friend_request`, `remove_friend`.
- Salas y sincronización en tiempo real (`rev` monotónico por `Math.max(Date.now(), prev + 1)` y ventana de gracia de `25 s` ante reconexión del anfitrión): `join_party`, `leave_party`, `party_sync`, `party_members`, `party_state`.

## Opciones de despliegue

### Opción A — Sin Node.js / Wrangler (Cloudflare Dashboard)
1. Entra a **Cloudflare Dashboard → Workers & Pages → `swiftplay-watchparty`**.
2. Pulsa **Edit code**.
3. Selecciona todo el contenido actual del editor (`Ctrl+A` → `Supr`) para evitar residuos de versiones previas, copia todo [`src/index.js`](src/index.js) y pégalo limpio.
4. Pulsa **Deploy**.

### Opción B — Con CLI (`wrangler`)
```powershell
cd watchparty_relay
npx wrangler login
npx wrangler deploy
```

Una vez desplegado, pega tu URL (`https://swiftplay-watchparty.<tu-usuario>.workers.dev`) en **SwiftPlay v2 → Ajustes → Discord y WP** o directamente en **YT Music → Escuchar juntos**.
