import { LEVEL_RANK, type LogEvent, type Transport } from '../schema'

export interface RelayTransportOptions {
  /** Relay endpoint, e.g. `https://log.example.dev/v1/ingest`. */
  url: string
  /** Public app key registered in the relay. Not a secret. */
  appKey: string
  /** Events per request. Default 20. */
  batchSize?: number
  /** Flush at most this long after the first queued event. Default 5000 ms. */
  intervalMs?: number
  /** Events kept while offline; the oldest are dropped first. Default 500. */
  maxQueue?: number
  /** Above this many events per page session only warn and up are sent. Default 300. */
  maxSessionEvents?: number
  /** Keep the offline queue in IndexedDB across reloads. Default true where available. */
  persist?: boolean
}

type PostResult = 'ok' | 'retry' | 'drop' | 'disabled'

// sendBeacon and fetch keepalive allow ~64 KB in flight; stay under it.
const MAX_BATCH_BYTES = 60_000
const encoder = new TextEncoder()

/**
 * Browser, PWA and extension transport. Batches to the relay as `text/plain`
 * (a CORS simple request, so no preflight), retries with backoff, flushes with
 * sendBeacon when the page is hidden and keeps an offline queue in IndexedDB.
 */
export function relayTransport(options: RelayTransportOptions): Transport {
  const sep = options.url.includes('?') ? '&' : '?'
  const target = `${options.url}${sep}k=${encodeURIComponent(options.appKey)}`
  const batchSize = options.batchSize ?? 20
  const intervalMs = options.intervalMs ?? 5000
  const maxQueue = options.maxQueue ?? 500
  const maxSessionEvents = options.maxSessionEvents ?? 300
  const store = (options.persist ?? true) && typeof indexedDB !== 'undefined' ? idbStore(`queue:${options.appKey}`) : undefined

  let queue: LogEvent[] = []
  let timer: ReturnType<typeof setTimeout> | undefined
  let sending: Promise<void> | undefined
  let failures = 0
  let disabled = false
  let accepted = 0
  let dropped = 0
  let template: LogEvent | undefined

  function enqueue(events: LogEvent[], front = false): void {
    queue = front ? [...events, ...queue] : [...queue, ...events]
    if (queue.length > maxQueue) {
      dropped += queue.length - maxQueue
      queue = queue.slice(queue.length - maxQueue)
    }
  }

  function schedule(delay = intervalMs): void {
    if (timer !== undefined || disabled) return
    timer = setTimeout(() => {
      timer = undefined
      void flush()
    }, delay)
  }

  function takeBatch(): LogEvent[] {
    if (dropped > 0 && template) {
      queue.push(droppedEvent(template, dropped))
      dropped = 0
    }
    const batch: LogEvent[] = []
    let bytes = 2
    while (queue.length && batch.length < batchSize) {
      const size = encoder.encode(JSON.stringify(queue[0])).length + 1
      if (batch.length && bytes + size > MAX_BATCH_BYTES) break
      batch.push(queue.shift() as LogEvent)
      bytes += size
    }
    return batch
  }

  async function post(body: string): Promise<PostResult> {
    try {
      const res = await fetch(target, {
        method: 'POST',
        body,
        headers: { 'Content-Type': 'text/plain' },
        keepalive: true,
      })
      if (res.ok) return 'ok'
      if (res.status === 403) return 'disabled'
      if (res.status === 400 || res.status === 413) return 'drop'
      return 'retry'
    } catch {
      return 'retry'
    }
  }

  async function persist(): Promise<void> {
    if (store) await store.set(queue.slice(-maxQueue)).catch(() => {})
  }

  function flush(): Promise<void> {
    if (timer !== undefined) {
      clearTimeout(timer)
      timer = undefined
    }
    if (sending) return sending
    if (disabled || queue.length === 0) return Promise.resolve()

    sending = (async () => {
      while (queue.length && !disabled) {
        const batch = takeBatch()
        const result = await post(JSON.stringify(batch))
        if (result === 'ok' || result === 'drop') {
          failures = 0
          continue
        }
        if (result === 'disabled') {
          // The relay turned this app off: stop for the rest of the session.
          disabled = true
          queue = []
          break
        }
        enqueue(batch, true)
        failures++
        schedule(Math.min(60_000, 1000 * 2 ** (failures - 1)))
        break
      }
      await persist()
    })().finally(() => {
      sending = undefined
    })
    return sending
  }

  function flushOnExit(): void {
    if (disabled || queue.length === 0) return
    const batch = takeBatch()
    let sent = false
    try {
      sent =
        typeof navigator !== 'undefined' &&
        typeof navigator.sendBeacon === 'function' &&
        navigator.sendBeacon(target, new Blob([JSON.stringify(batch)], { type: 'text/plain' }))
    } catch {
      sent = false
    }
    if (!sent) enqueue(batch, true)
    void persist() // best effort: whatever is left is sent on the next visit
  }

  if (typeof addEventListener === 'function') {
    addEventListener('pagehide', flushOnExit)
    addEventListener('visibilitychange', () => {
      if (typeof document !== 'undefined' && document.visibilityState === 'hidden') flushOnExit()
    })
    addEventListener('online', () => {
      failures = 0
      void flush()
    })
  }

  if (store) {
    void store
      .take()
      .then(saved => {
        if (saved?.length) {
          enqueue(saved, true)
          schedule(1000)
        }
      })
      .catch(() => {})
  }

  return {
    send(e) {
      if (disabled) return
      template ??= e
      accepted++
      if (accepted > maxSessionEvents && LEVEL_RANK[e.level] < LEVEL_RANK.warn) {
        dropped++
        return
      }
      enqueue([e])
      // While backing off, only the retry timer sends.
      if (queue.length >= batchSize && failures === 0) void flush()
      else schedule()
    },
    flush,
  }
}

function droppedEvent(t: LogEvent, count: number): LogEvent {
  return {
    _time: new Date().toISOString(),
    level: 'warn',
    event: 'log.dropped',
    app: t.app,
    env: t.env,
    version: t.version,
    platform: t.platform,
    source: t.source,
    schema: t.schema,
    session_id: t.session_id,
    device_id: t.device_id,
    sample_rate: 1,
    attrs: { count },
  }
}

function idbStore(key: string) {
  const open = () =>
    new Promise<IDBDatabase>((resolve, reject) => {
      const req = indexedDB.open('ssp-log', 1)
      req.onupgradeneeded = () => req.result.createObjectStore('kv')
      req.onsuccess = () => resolve(req.result)
      req.onerror = () => reject(req.error)
    })

  return {
    async set(value: LogEvent[]): Promise<void> {
      const db = await open()
      try {
        await new Promise<void>((resolve, reject) => {
          const tx = db.transaction('kv', 'readwrite')
          if (value.length) tx.objectStore('kv').put(value, key)
          else tx.objectStore('kv').delete(key)
          tx.oncomplete = () => resolve()
          tx.onerror = () => reject(tx.error)
        })
      } finally {
        db.close()
      }
    },
    /** Reads and clears in one transaction, so two tabs never resend the same queue. */
    async take(): Promise<LogEvent[] | undefined> {
      const db = await open()
      try {
        return await new Promise<LogEvent[] | undefined>((resolve, reject) => {
          const tx = db.transaction('kv', 'readwrite')
          const objects = tx.objectStore('kv')
          const req = objects.get(key)
          req.onsuccess = () => objects.delete(key)
          tx.oncomplete = () => resolve(req.result as LogEvent[] | undefined)
          tx.onerror = () => reject(tx.error)
        })
      } finally {
        db.close()
      }
    },
  }
}
