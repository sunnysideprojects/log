// Order matters: specific tokens first, broad digit patterns last.
const PATTERNS: ReadonlyArray<readonly [RegExp, string]> = [
  [/[\w.+-]+@[\w-]+\.[\w.-]+/g, '[email]'],
  [/eyJ[\w-]+\.[\w-]+\.[\w-]+/g, '[jwt]'],
  [/\b(?:xaat|xapt|sk|pk_live|ghp|gho|github_pat)[-_][\w-]{10,}/gi, '[secret]'],
  [/([?&][\w-]*?(?:token|key|code|pass(?:word)?|secret|email|phone|otp)=)[^&#\s]*/gi, '$1[redacted]'],
  [/\b(?:\d{4}[ -]?){3}\d{4}\b/g, '[card]'], // 16 digits only, so 13-digit ms timestamps survive
  [/\b\d{12}\b/g, '[id12]'], // Vietnamese CCCD
  [/(?:\+84|\b0)(?:[\s.-]?\d){9}\b/g, '[phone]'], // Vietnamese mobile numbers
]

export function redactStr(input: string): string {
  let out = input
  for (const [pattern, replacement] of PATTERNS) out = out.replace(pattern, replacement)
  return out
}

/** Pseudonymous user id: `u_` + 16 hex chars of SHA-256(salt + id). Use one salt per app. */
export async function hashUserId(id: string, salt: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(salt + id))
  const hex = Array.from(new Uint8Array(digest).slice(0, 8), b => b.toString(16).padStart(2, '0')).join('')
  return `u_${hex}`
}
