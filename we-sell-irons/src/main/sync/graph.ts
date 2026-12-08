const G = 'https://graph.microsoft.com/v1.0'

export class GraphError extends Error {
  constructor(public status: number, msg: string) { super(msg) }
}

async function gfetch(token: string, url: string, init: RequestInit = {}): Promise<any> {
  const res = await fetch(url.startsWith('http') ? url : G + url, {
    ...init,
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json', ...(init.headers as Record<string, string> | undefined) }
  })
  if (!res.ok) throw new GraphError(res.status, `Graph ${res.status}: ${(await res.text()).slice(0, 300)}`)
  return res.status === 204 ? null : res.json()
}

/** Graph "shares" encoding of a sharing URL: u! + base64url(url) */
export const encodeShare = (url: string) => 'u!' + Buffer.from(url).toString('base64').replace(/=+$/, '').replace(/\//g, '_').replace(/\+/g, '-')

export async function resolveWorkbook(token: string, shareUrl: string, signal?: AbortSignal) {
  const d = await gfetch(token, `/shares/${encodeShare(shareUrl)}/driveItem?$select=id,name,parentReference`, { signal })
  return { driveId: d.parentReference.driveId as string, itemId: d.id as string, name: d.name as string }
}

export const colLetter = (n: number): string => { let s = ''; for (n++; n > 0; n = Math.floor((n - 1) / 26)) s = String.fromCharCode(65 + ((n - 1) % 26)) + s; return s }
export const colIndex = (l: string) => l.toUpperCase().split('').reduce((a, c) => a * 26 + c.charCodeAt(0) - 64, 0) - 1
export const parseSkip = (s: string) => new Set((s || '').split(/[,\s]+/).filter(Boolean).map(colIndex))

export class Workbook {
  private base: string
  constructor(private token: string, driveId: string, itemId: string, private signal?: AbortSignal) {
    this.base = `/drives/${driveId}/items/${itemId}/workbook`
  }
  private ws = (name: string) => `${this.base}/worksheets('${encodeURIComponent(name)}')`
  private request = (url: string, init: RequestInit = {}) => gfetch(this.token, url, { ...init, signal: this.signal })

  async ensureSheet(name: string, headers: string[]) {
    try {
      await this.request(this.ws(name))
    } catch (e) {
      if (!(e instanceof GraphError) || e.status !== 404) throw e
      await this.request(`${this.base}/worksheets/add`, { method: 'POST', body: JSON.stringify({ name }) })
    }
    const used = await this.usedRange(name)
    if (used.values.length <= 1 && used.values[0]?.every((c: any) => c === '' || c === null)) {
      await this.writeRange(name, 1, 0, [headers]) // only writes headers on a brand-new sheet
    } else if (used.rowIndex === 0 && used.values[0]) {
      const current = used.values[0].map((value: unknown) => String(value ?? '').trim())
      const missing = headers.filter((header) => !current.includes(header))
      if (missing.length) await this.writeRange(name, 1, used.columnIndex + current.length, [missing])
    }
  }

  /** Values of the used range, plus the 0-based row/column where it starts. */
  async usedRange(name: string): Promise<{ values: any[][]; rowIndex: number; columnIndex: number }> {
    const r = await this.request(`${this.ws(name)}/usedRange(valuesOnly=true)?$select=values,rowIndex,columnIndex`)
    return { values: r.values ?? [], rowIndex: r.rowIndex ?? 0, columnIndex: r.columnIndex ?? 0 }
  }

  async writeRange(name: string, row1: number, col0: number, values: (string | number)[][]) {
    const addr = `${colLetter(col0)}${row1}:${colLetter(col0 + values[0].length - 1)}${row1 + values.length - 1}`
    await this.request(`${this.ws(name)}/range(address='${addr}')`, { method: 'PATCH', body: JSON.stringify({ values }) })
  }

  /** Write one row but skip protected columns (e.g. your own formula columns) so formulas are never overwritten. */
  async writeRow(name: string, row1: number, values: (string | number)[], skip: Set<number>) {
    let start = -1
    const flush = async (end: number) => {
      if (start >= 0) { await this.writeRange(name, row1, start, [values.slice(start, end)]); start = -1 }
    }
    for (let c = 0; c < values.length; c++) {
      if (skip.has(c)) await flush(c)
      else if (start < 0) start = c
    }
    await flush(values.length)
  }
}
