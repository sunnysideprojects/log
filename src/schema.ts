export const SCHEMA_VERSION = 1

export type Level = 'debug' | 'info' | 'warn' | 'error' | 'fatal'
export type Env = 'prod' | 'preview' | 'dev'
export type Platform = 'web' | 'pwa' | 'ext' | 'macos' | 'windows' | 'server' | 'edge' | 'script'
export type Source = 'client' | 'server'
export type AttrValue = string | number | boolean | null
export type Attrs = Record<string, AttrValue>

/** One log line. Flat on purpose: the shared Axiom dataset is capped at 256 fields. */
export interface LogEvent {
  _time: string
  level: Level
  /** `domain.object.action`, e.g. `room.photo.upload_failed`. */
  event: string
  msg?: string
  app: string
  env: Env
  version: string
  platform: Platform
  source: Source
  schema: number
  session_id?: string
  device_id?: string
  /** Pseudonymous: use `hashUserId`, never a raw id or email. */
  user_id?: string
  request_id?: string
  trace_id?: string
  /** Route pattern (`/rooms/:id`), never a real URL. */
  route?: string
  duration_ms?: number
  http_method?: string
  http_status?: number
  err_type?: string
  err_msg?: string
  err_stack?: string
  err_fp?: string
  ua_browser?: string
  ua_os?: string
  ua_device?: string
  country?: string
  online?: boolean
  sample_rate: number
  via?: 'relay' | 'direct'
  /** App-specific values. Stored as an Axiom map field, so keys do not count toward the field limit. */
  attrs?: Attrs
}

/** Every field allowed to reach Axiom. Anything else is dropped by `sanitizeEvent`. */
export const EVENT_FIELDS = [
  '_time', 'level', 'event', 'msg', 'app', 'env', 'version', 'platform', 'source', 'schema',
  'session_id', 'device_id', 'user_id', 'request_id', 'trace_id', 'route', 'duration_ms',
  'http_method', 'http_status', 'err_type', 'err_msg', 'err_stack', 'err_fp',
  'ua_browser', 'ua_os', 'ua_device', 'country', 'online', 'sample_rate', 'via', 'attrs',
] as const satisfies readonly (keyof LogEvent)[]

export const LEVEL_RANK: Record<Level, number> = { debug: 10, info: 20, warn: 30, error: 40, fatal: 50 }

/** Context a caller may attach. Fields the logger owns are left out. */
export type Context = Partial<Omit<LogEvent, '_time' | 'level' | 'event' | 'schema' | 'sample_rate'>>

export interface Transport {
  send(event: LogEvent): void
  flush(): Promise<void>
}
