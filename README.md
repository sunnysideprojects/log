# @sunnysideprojects/log

Structured logging for sunnysideprojects apps. Every app writes the same flat schema, so all apps can share one Axiom dataset (Axiom's free plan allows 3 datasets with 256 fields each).

- **Browser, PWA, extension**: batches to a relay (Cloudflare Worker) that holds the Axiom token. Uses `sendBeacon` when the page is hidden and keeps an offline queue in IndexedDB.
- **Server, edge, scripts**: sends straight to Axiom's ingest API.
- **Every event**: fields are whitelisted, strings are redacted (emails, VN phone numbers, CCCD, cards, JWTs, tokens in query strings), and errors get a fingerprint that stays the same across deploys.

No runtime dependencies.

## Install

```sh
npm i @sunnysideprojects/log
```

## Browser / PWA

```ts
import { createLogger } from '@sunnysideprojects/log'
import { relayTransport, consoleTransport, browserContext, installBrowserCapture } from '@sunnysideprojects/log/browser'

export const log = createLogger({
  app: 'giu-coc',
  env: import.meta.env.PROD ? 'prod' : 'dev',
  version: __APP_VERSION__, // semver + git sha, injected at build time
  platform: 'pwa',
  minLevel: import.meta.env.PROD ? 'info' : 'debug',
  getContext: browserContext, // session_id, device_id, online
  transport: import.meta.env.PROD
    ? relayTransport({ url: import.meta.env.VITE_LOG_RELAY_URL, appKey: 'giu-coc_pk_7Hq2' })
    : consoleTransport(),
})

installBrowserCapture(log) // uncaught errors, unhandled rejections, app.started

log.info('handover.created', 'Created a handover record', { attrs: { photos: 12 } })
try {
  await upload()
} catch (e) {
  log.error('handover.photo.upload_failed', e, { attrs: { retry: 3 } })
}
```

## Server / edge

```ts
import { createLogger } from '@sunnysideprojects/log'
import { axiomTransport } from '@sunnysideprojects/log/server'

const log = createLogger({
  app: 'giu-coc',
  env: 'prod',
  version: process.env.APP_VERSION!,
  platform: 'edge',
  transport: axiomTransport({ token: process.env.AXIOM_INGEST_TOKEN!, dataset: 'logs' }),
})

const rlog = log.child({ request_id: crypto.randomUUID(), route: '/create-room' })
rlog.info('room.created')
await log.flush() // in serverless: inside waitUntil(...) before the function is frozen
```

## API

| Call | Notes |
| --- | --- |
| `log.debug/info/warn/error/fatal(event, payload?, extra?)` | `payload` is a message string or an `Error`. `extra` adds schema fields, e.g. `{ route, duration_ms, attrs }`. |
| `log.child(context)` | Same transport, extra fields on every event. |
| `log.flush()` | Sends what is buffered. |
| `hashUserId(id, salt)` | Pseudonymous `user_id`. Use one salt per app. |
| `sanitizeEvent(obj)` | Field whitelist, size caps and redaction. Used by the relay too. |

Config: `minLevel` (default `info`), `sample` (keep rate per level, decided per session when a `session_id` is present), `dedupeMs` (same error sent once per window, default 60 s), `getContext` (read on every event).

## Event naming

`domain.object.action`, lowercase, past tense when done: `auth.login.succeeded`, `room.created`. Never put values in the name (`room.123.deleted`); put them in `attrs`. Reserved: `app.started`, `app.error.unhandled`, `app.error.rejection`, `log.dropped`.

## Never log

Passwords, tokens, cookies, form contents, request/response bodies, emails, phone numbers, names, addresses, ID numbers. Redaction is a safety net, not permission.

## Releasing

1. First version only: `npm login`, then `npm publish` from your machine (the package must exist before npm will accept a trusted publisher).
2. On npmjs.com, open the package settings, add a Trusted Publisher (GitHub Actions, repo `sunnysideprojects/log`, workflow `publish.yml`).
3. After that: `npm version patch && git push --follow-tags`. The `Publish` workflow publishes with provenance and needs no token.

## License

MIT
