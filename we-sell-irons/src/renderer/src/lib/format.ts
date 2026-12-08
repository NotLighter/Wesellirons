export const pkr = (n: number | null | undefined) => 'PKR ' + Math.round(n || 0).toLocaleString('en-PK')
export const today = () => new Date().toISOString().slice(0, 10)
export const fmtTime = (iso: string) => new Date(iso).toLocaleString('en-GB', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' })
export const toNum = (v: string) => (v === '' ? 0 : Number(v) || 0)
export function errMsg(e: unknown) {
  return String((e as any)?.message ?? e).replace(/^Error invoking remote method '[^']+': (Error: )?/, '')
}
