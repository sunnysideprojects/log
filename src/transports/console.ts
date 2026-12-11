import type { Level, LogEvent, Transport } from '../schema'

const METHOD: Record<Level, 'debug' | 'info' | 'warn' | 'error'> = {
  debug: 'debug',
  info: 'info',
  warn: 'warn',
  error: 'error',
  fatal: 'error',
}

/** Readable output for local development. */
export function consoleTransport(): Transport {
  return {
    send(e: LogEvent) {
      const { _time, level, event, msg, app, ...rest } = e
      const head = `[${app}] ${level.toUpperCase()} ${event}${msg ? ` - ${msg}` : ''}`
      console[METHOD[level]](head, { _time, ...rest })
    },
    flush: async () => {},
  }
}
