import { EVENT_FIELDS, type AttrValue, type Attrs } from './schema'
import { redactStr } from './redact'

export const LIMITS = {
  string: 1024,
  stack: 4096,
  attrKeys: 32,
  attrKeyLength: 64,
} as const

const ALLOWED = new Set<string>(EVENT_FIELDS)

/**
 * Whitelists fields, caps sizes and redacts every string.
 * Runs in the logger and again in the relay, so untrusted input gets the same treatment.
 */
export function sanitizeEvent(input: object): Record<string, unknown> {
  const out: Record<string, unknown> = {}
  for (const [key, value] of Object.entries(input)) {
    if (!ALLOWED.has(key) || value === undefined || value === null) continue
    if (key === 'attrs') {
      const attrs = sanitizeAttrs(value)
      if (attrs) out.attrs = attrs
    } else if (typeof value === 'string') {
      out[key] = redactStr(value).slice(0, key === 'err_stack' ? LIMITS.stack : LIMITS.string)
    } else if ((typeof value === 'number' && Number.isFinite(value)) || typeof value === 'boolean') {
      out[key] = value
    }
  }
  return out
}

export function sanitizeAttrs(value: unknown): Attrs | undefined {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return undefined
  const out: Attrs = {}
  for (const [key, raw] of Object.entries(value).slice(0, LIMITS.attrKeys)) {
    out[key.slice(0, LIMITS.attrKeyLength)] = sanitizeAttr(raw)
  }
  return Object.keys(out).length ? out : undefined
}

function sanitizeAttr(raw: unknown): AttrValue {
  if (raw === null || typeof raw === 'boolean') return raw
  if (typeof raw === 'number') return Number.isFinite(raw) ? raw : null
  if (typeof raw === 'string') return redactStr(raw).slice(0, LIMITS.string)
  if (raw === undefined) return null
  let text: string
  try {
    text = JSON.stringify(raw) ?? String(raw)
  } catch {
    text = String(raw)
  }
  return redactStr(text).slice(0, LIMITS.string)
}
