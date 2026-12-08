/** Normalise Pakistani numbers (0300…, 92300…, +92300…, 0092300…, 300…) to a key like 923001234567. */
export function normalizePhone(raw: unknown): string | null {
  if (raw === null || raw === undefined) return null
  let d = String(raw).replace(/[^\d]/g, '')
  if (!d) return null
  if (d.startsWith('0092')) d = d.slice(2)
  if (d.startsWith('92') && d.length === 12) return d
  if (d.startsWith('0') && d.length === 11) return '92' + d.slice(1)
  if (d.length === 10 && d.startsWith('3')) return '92' + d
  return null
}

export function formatPhone(key: string | null | undefined): string {
  if (!key) return ''
  const m = /^92(\d{3})(\d{7})$/.exec(key)
  return m ? `+92 ${m[1]} ${m[2]}` : key
}

/** Format a free-typed number for display/storage as +92 3XX XXXXXXX when valid, else return it unchanged. */
export function prettyPhone(raw: string): string {
  const k = normalizePhone(raw)
  return k ? formatPhone(k) : raw
}
