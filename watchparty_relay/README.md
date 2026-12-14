# SwiftPlay WatchParty Relay v2 (Cloudflare Worker + Durable Object)

Relay WebSocket y sistema de cuentas con nombre de usuario único para WatchParty (compatible con el plan gratuito de Cloudflare usando SQLite integrado en Durable Objects, sin dependencias externas).

## Endpoints disponibles

- `GET /health` o `GET /`: estado del servicio y métricas (`version: 2`, `auth_supported: true`).
- `GET /api/check-username?u=<usuario>`: valida formato (3–20 caracteres `[a-zA-Z0-9_-]`) y disponibilidad en tiempo real.
- `POST /api/register`: `{ "username": "...", "password": "..." }` → crea cuenta única (hash PBKDF2-SHA256 + sal aleatoria) y devuelve `{ ok, username, code, token, friends }`.
- `POST /api/login`: `{ "username": "...", "password": "..." }` → valida credenciales, emite nuevo `token` de sesión y devuelve `{ ok, username, code, token, friends }`.
- `POST /api/logout`: `{ "username": "...", "token": "..." }` → revoca el token actual.
- `GET /ws`: conexión WebSocket persistente con `?user=<usuario>&token=<token>` (también retrocompatible con `?code=<código>&secret=<secreto>`).

## Opciones de despliegue

### Opción A — Sin Node.js / Wrangler (Cloudflare Dashboard)
1. Entra a **Cloudflare Dashboard → Workers & Pages → `swiftplay-watchparty`**.
2. Pulsa **Edit code**.
3. Copia todo el contenido de [`src/index.js`](src/index.js) y pégalo reemplazando el código actual del editor.
4. Pulsa **Deploy**.

### Opción B — Con CLI (`wrangler`)
```powershell
cd watchparty_relay
npx wrangler login
npx wrangler deploy
```

Una vez desplegado, pega tu URL (`https://swiftplay-watchparty.<tu-usuario>.workers.dev`) en **SwiftPlay v2 → Ajustes → Discord y WP** o directamente en **YT Music → Escuchar juntos**.
