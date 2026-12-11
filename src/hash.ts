/** 32-bit FNV-1a as 8 hex chars. Sync and dependency-free; for fingerprints and sampling, not security. */
export function fnv1a(input: string): string {
  let h = 0x811c9dc5
  for (let i = 0; i < input.length; i++) {
    h ^= input.charCodeAt(i)
    h = Math.imul(h, 0x01000193)
  }
  return (h >>> 0).toString(16).padStart(8, '0')
}

/** Maps a string to a stable number in [0, 1). */
export function unitInterval(input: string): number {
  return parseInt(fnv1a(input), 16) / 0x1_0000_0000
}
