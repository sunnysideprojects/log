import type { LogEvent, Transport } from '../schema'

export interface AxiomTransportOptions {
  /** Ingest-only API token. Server-side only: never ship it in a client bundle. */
  token: string
  /** `logs` for prod, `logs-dev` for everything else. */
  dataset: string
  /**
   * Edge deployment base URL. Default `https://us-east-1.aws.edge.axiom.co`
   * (EU orgs: `https://eu-central-1.aws.edge.axiom.co`). New Axiom orgs must ingest here, not on api.axiom.co.
   */
  url?: string
  /** Flush when this many events are buffered. Default 50. */
  batchSize?: number
  /** Flush at most this long after the first buffered event. Default 2000 ms. */
  intervalMs?: number
  fetch?: typeof fetch
}

const MAX_PER_REQUEST = 1000
export const DEFAULT_EDGE_URL = 'https://us-east-1.aws.edge.axiom.co'

/**
 * Sends straight to Axiom's ingest API. For servers, edge functions and scripts.
 * In serverless, call `log.flush()` inside `waitUntil` before the function is frozen.
 */
export function axiomTransport(options: AxiomTransportOptions): Transport {
  const base = (options.url ?? DEFAULT_EDGE_URL).replace(/\/+$/, '')
  const endpoint = `${base}/v1/ingest/${encodeURIComponent(options.dataset)}`
  const doFetch: typeof fetch = options.fetch ?? ((input, init) => fetch(input, init))
  const batchSize = options.batchSize ?? 50
  const intervalMs = options.intervalMs ?? 2000

  let buffer: LogEvent[] = []
  let timer: ReturnType<typeof setTimeout> | undefined
  let inflight: Promise<void> = Promise.resolve()

  async function post(batch: LogEvent[]): Promise<void> {
    for (let i = 0; i < batch.length; i += MAX_PER_REQUEST) {
      const chunk = batch.slice(i, i + MAX_PER_REQUEST).map(e => ({ ...e, via: 'direct' as const }))
      try {
        const res = await doFetch(endpoint, {
          method: 'POST',
          headers: { Authorization: `Bearer ${options.token}`, 'Content-Type': 'application/json' },
          body: JSON.stringify(chunk),
        })
        if (!res.ok) console.error('[log] axiom ingest failed', res.status, await res.text().catch(() => ''))
      } catch (err) {
        // Never throw: a logging outage must not fail the request being logged.
        console.error('[log] axiom unreachable', err)
      }
    }
  }

  function flush(): Promise<void> {
    if (timer !== undefined) {
      clearTimeout(timer)
      timer = undefined
    }
    if (buffer.length) {
      const batch = buffer
      buffer = []
      inflight = inflight.then(() => post(batch))
    }
    return inflight
  }

  return {
    send(e) {
      buffer.push(e)
      if (buffer.length >= batchSize) {
        void flush()
      } else if (timer === undefined) {
        timer = setTimeout(() => void flush(), intervalMs)
        // Do not keep a Node script alive just for logs; scripts should await log.flush() before exit.
        const t = timer as unknown as { unref?: () => void }
        t.unref?.()
      }
    },
    flush,
  }
}
