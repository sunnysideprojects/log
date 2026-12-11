import { fnv1a } from './hash'

export interface SerializedError {
  err_type: string
  err_msg: string
  err_stack?: string
  err_fp: string
}

export function serializeError(err: Error): SerializedError {
  const name = err.name || 'Error'
  const message = String(err.message ?? '')
  const stack = typeof err.stack === 'string' ? err.stack : ''
  return {
    err_type: name,
    err_msg: message,
    err_stack: stack || undefined,
    err_fp: fingerprint(name, message, stack),
  }
}

/**
 * 8-hex fingerprint that stays the same for one bug across deploys:
 * numbers and ids in the message, hashed chunk names, origins and line/column are ignored.
 */
export function fingerprint(name: string, message: string, stack: string): string {
  return fnv1a(`${name}|${normalizeMessage(message)}|${normalizeFrame(topFrame(stack))}`)
}

/** First stack frame, in V8 (`at fn (file:1:2)`) or Firefox/Safari (`fn@file:1:2`) format. */
export function topFrame(stack: string): string {
  for (const raw of stack.split('\n')) {
    const line = raw.trim()
    if (line.startsWith('at ') || /@\S+:\d+:\d+$/.test(line)) return line
  }
  return ''
}

export function normalizeFrame(frame: string): string {
  return frame
    .replace(/^at\s+/, '')
    .replace(/https?:\/\/[^/\s)]+/g, '') // origin: prod and preview share fingerprints
    .replace(/\?[^\s):]*/g, '') // query string on the file URL
    .replace(/[-.][\w-]{8,}(?=\.m?[jt]sx?\b)/g, '') // index-a1B2c3D4.js -> index.js
    .replace(/(?::\d+){1,2}\)?$/, '') // :12:345)
    .replace(/^(\S+) \((.*)$/, '$1@$2') // V8 `fn (file` -> `fn@file`, same as Firefox
    .trim()
}

export function normalizeMessage(message: string): string {
  return message
    .replace(/[0-9a-f]{8,}/gi, 'H')
    .replace(/\d+/g, 'N')
    .slice(0, 200)
}
