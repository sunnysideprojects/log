import type { Context } from './schema'
import type { Logger } from './core'

export { relayTransport, type RelayTransportOptions } from './transports/relay'
export { consoleTransport } from './transports/console'

const DEVICE_KEY = 'ssp_log_device_id'
const SESSION_KEY = 'ssp_log_session_id'

let deviceId: string | undefined
let sessionId: string | undefined

/**
 * `getContext` for browsers, PWAs and extensions: a random device_id kept in
 * localStorage, a session_id per tab or app launch, and the current online state.
 * No fingerprinting.
 */
export function browserContext(): Context {
  deviceId ??= storedId(() => localStorage, DEVICE_KEY, 'd')
  sessionId ??= storedId(() => sessionStorage, SESSION_KEY, 's')
  return {
    device_id: deviceId,
    session_id: sessionId,
    online: typeof navigator !== 'undefined' ? navigator.onLine : undefined,
  }
}

export interface CaptureOptions {
  /** Log `app.started` right away. Default true. */
  started?: boolean
}

/** Logs uncaught errors and unhandled rejections. Returns a function that removes the listeners. */
export function installBrowserCapture(log: Logger, options: CaptureOptions = {}): () => void {
  if (typeof addEventListener !== 'function') return () => {}

  const onError = (e: Event) => {
    const ev = e as ErrorEvent
    const err = ev.error instanceof Error ? ev.error : new Error(ev.message || 'Script error')
    log.fatal('app.error.unhandled', err)
  }
  const onRejection = (e: Event) => {
    const reason = (e as PromiseRejectionEvent).reason
    const err =
      reason instanceof Error
        ? reason
        : new Error(typeof reason === 'string' ? reason : `Unhandled rejection (${typeof reason})`)
    log.error('app.error.rejection', err)
  }

  addEventListener('error', onError)
  addEventListener('unhandledrejection', onRejection)

  if (options.started !== false) {
    const standalone = typeof matchMedia === 'function' && matchMedia('(display-mode: standalone)').matches
    log.info('app.started', undefined, { attrs: { standalone } })
  }

  return () => {
    removeEventListener('error', onError)
    removeEventListener('unhandledrejection', onRejection)
  }
}

function storedId(storage: () => Storage, key: string, prefix: string): string {
  try {
    const s = storage()
    const existing = s.getItem(key)
    if (existing) return existing
    const id = randomId(prefix)
    s.setItem(key, id)
    return id
  } catch {
    return randomId(prefix) // no storage (extension service worker, private mode)
  }
}

function randomId(prefix: string): string {
  const raw =
    typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
      ? crypto.randomUUID().replace(/-/g, '')
      : Math.random().toString(16).slice(2) + Date.now().toString(16)
  return `${prefix}_${raw.slice(0, 16)}`
}
