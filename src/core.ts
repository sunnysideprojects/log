import {
  LEVEL_RANK,
  SCHEMA_VERSION,
  type Context,
  type Env,
  type Level,
  type LogEvent,
  type Platform,
  type Source,
  type Transport,
} from './schema'
import { serializeError } from './error'
import { sanitizeEvent } from './sanitize'
import { unitInterval } from './hash'

export interface LoggerConfig {
  app: string
  env: Env
  version: string
  platform: Platform
  /** Defaults to `client` when `document` exists, else `server`. */
  source?: Source
  /** Default `info`. */
  minLevel?: Level
  /** Keep rate per level in [0, 1]. Default 1. Decided per session when a session_id exists. */
  sample?: Partial<Record<Level, number>>
  /** Context read on every event, e.g. `browserContext` for session_id, device_id, online. */
  getContext?: () => Context
  /** Identical errors (same err_fp) inside this window are sent once. Default 60_000; 0 disables. */
  dedupeMs?: number
  transport: Transport
}

export type LogFn = (event: string, payload?: unknown, extra?: Context) => void

export interface Logger {
  debug: LogFn
  info: LogFn
  warn: LogFn
  error: LogFn
  fatal: LogFn
  /** A logger whose events all carry `context`. Shares transport and dedupe state. */
  child(context: Context): Logger
  flush(): Promise<void>
}

export function createLogger(config: LoggerConfig): Logger {
  return build(config, {}, new Map())
}

function build(cfg: LoggerConfig, ctx: Context, seen: Map<string, number>): Logger {
  const source: Source = cfg.source ?? (typeof document === 'undefined' ? 'server' : 'client')
  const minRank = LEVEL_RANK[cfg.minLevel ?? 'info']
  const dedupeMs = cfg.dedupeMs ?? 60_000

  function emit(level: Level, event: string, payload?: unknown, extra?: Context): void {
    try {
      if (LEVEL_RANK[level] < minRank) return
      const dynamic = cfg.getContext?.() ?? {}
      const rate = clamp(cfg.sample?.[level] ?? 1)
      if (!keep(rate, extra?.session_id ?? ctx.session_id ?? dynamic.session_id)) return

      const e: LogEvent = {
        _time: new Date().toISOString(),
        level,
        event,
        app: cfg.app,
        env: cfg.env,
        version: cfg.version,
        platform: cfg.platform,
        source,
        ...dynamic,
        ...ctx,
        ...extra,
        schema: SCHEMA_VERSION,
        sample_rate: rate,
      }
      if (payload instanceof Error) Object.assign(e, serializeError(payload))
      else if (payload !== undefined && payload !== null) e.msg = typeof payload === 'string' ? payload : stringify(payload)

      if (e.err_fp && dedupeMs > 0) {
        const now = Date.now()
        const last = seen.get(e.err_fp)
        if (last !== undefined && now - last < dedupeMs) return
        seen.set(e.err_fp, now)
        if (seen.size > 500) {
          const oldest = seen.keys().next().value
          if (oldest !== undefined) seen.delete(oldest)
        }
      }

      cfg.transport.send(sanitizeEvent(e) as unknown as LogEvent)
    } catch {
      // Logging must never break the app.
    }
  }

  return {
    debug: (event, payload, extra) => emit('debug', event, payload, extra),
    info: (event, payload, extra) => emit('info', event, payload, extra),
    warn: (event, payload, extra) => emit('warn', event, payload, extra),
    error: (event, payload, extra) => emit('error', event, payload, extra),
    fatal: (event, payload, extra) => emit('fatal', event, payload, extra),
    child: context => build(cfg, { ...ctx, ...context }, seen),
    flush: () => cfg.transport.flush(),
  }
}

function clamp(rate: number): number {
  return Number.isFinite(rate) ? Math.min(1, Math.max(0, rate)) : 1
}

function keep(rate: number, key: string | undefined): boolean {
  if (rate >= 1) return true
  if (rate <= 0) return false
  return (key ? unitInterval(key) : Math.random()) < rate
}

function stringify(value: unknown): string {
  try {
    return JSON.stringify(value) ?? String(value)
  } catch {
    return String(value)
  }
}
