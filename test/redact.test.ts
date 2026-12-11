import { describe, expect, it } from 'vitest'
import { redactStr } from '../src/redact'

describe('redactStr', () => {
  it.each([
    ['liên hệ nhat@example.com', 'liên hệ [email]'],
    ['gọi 0912 345 678 nhé', 'gọi [phone] nhé'],
    ['+84912345678', '[phone]'],
    ['CCCD 079123456789', 'CCCD [id12]'],
    ['card 4111 1111 1111 1111', 'card [card]'],
    ['Bearer eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxIn0.abc_DEF-123', 'Bearer [jwt]'],
    ['/callback?code=abc123&state=x', '/callback?code=[redacted]&state=x'],
    ['/x?access_token=s3cr3t', '/x?access_token=[redacted]'],
    ['token xaat-12345678-abcd-efgh', 'token [secret]'],
  ])('%s', (input, expected) => {
    expect(redactStr(input)).toBe(expected)
  })

  it('keeps timestamps, versions, ips and small numbers', () => {
    for (const s of ['2026-12-11T09:12:03.120Z', '1765443123456', '1.4.2+a1b2c3d', 'room 123 deleted', '10.0.0.1']) {
      expect(redactStr(s)).toBe(s)
    }
  })
})
