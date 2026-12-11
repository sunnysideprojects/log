import { describe, expect, it } from 'vitest'
import { fingerprint, normalizeFrame, serializeError, topFrame } from '../src/error'

const MESSAGE = "Cannot read properties of undefined (reading 'id')"
const chromeStack = (origin: string, file: string, line: number) =>
  `TypeError: ${MESSAGE}\n` +
  `    at handleClick (${origin}/assets/${file}:${line}:17)\n` +
  `    at HTMLButtonElement.dispatch (${origin}/assets/vendor.js:1:1)`

describe('fingerprint', () => {
  it('is stable across builds: hashed chunk names, line numbers and origins are ignored', () => {
    const a = fingerprint('TypeError', MESSAGE, chromeStack('https://app.example', 'index-a1B2c3D4.js', 12))
    const b = fingerprint('TypeError', MESSAGE, chromeStack('https://preview.app.example', 'index-Zz9_x8wQ.js', 40))
    expect(a).toBe(b)
  })

  it('reads V8 and Firefox/Safari frames the same way', () => {
    const v8 = normalizeFrame(topFrame('    at handleClick (https://app.example/assets/index-a1B2c3D4.js:12:17)'))
    const gecko = normalizeFrame(topFrame('handleClick@https://app.example/assets/index-Q9w8E7r6.js:12:17'))
    expect(v8).toBe('handleClick@/assets/index.js')
    expect(gecko).toBe(v8)
  })

  it('separates different errors', () => {
    const stack = chromeStack('https://app.example', 'index-a1B2c3D4.js', 12)
    expect(fingerprint('TypeError', 'x is not a function', stack)).not.toBe(
      fingerprint('RangeError', 'x is not a function', stack),
    )
  })

  it('ignores numbers and ids in messages', () => {
    expect(fingerprint('Error', 'Room 123 not found', '')).toBe(fingerprint('Error', 'Room 98765 not found', ''))
  })
})

describe('serializeError', () => {
  it('maps an Error to err_* fields', () => {
    const s = serializeError(new TypeError('boom'))
    expect(s.err_type).toBe('TypeError')
    expect(s.err_msg).toBe('boom')
    expect(s.err_stack).toContain('boom')
    expect(s.err_fp).toMatch(/^[0-9a-f]{8}$/)
  })
})
