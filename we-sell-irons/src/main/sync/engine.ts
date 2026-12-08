import { BrowserWindow, net } from 'electron'
import { summarize } from '../../shared/calc'
import { EXPENSE_HEADERS, ORDER_HEADERS, PAYOUT_HEADERS, expenseToRow, orderToRow, payoutToRow, pullHash, pullSubset, recordToOrderPatch } from '../../shared/mapping'
import type { SyncStatus } from '../../shared/types'
import * as db from '../db'
import { getToken } from './auth'
import { GraphError, Workbook, parseSkip, resolveWorkbook } from './graph'

export interface SyncConfig {
  clientId: string; shareUrl: string; enabled: boolean
  ordersSheet: string; expensesSheet: string; payoutsSheet: string
  ordersSkipCols: string; expensesSkipCols: string; payoutsSkipCols: string
}

const rec = (headers: string[], row: any[]) => Object.fromEntries(headers.map((h, i) => [h, row[i]]))
const blank = (n: number) => Array.from({ length: n }, () => '')

class SyncEngine {
  private win: BrowserWindow | null = null
  private running = false
  private stopped = true
  private activeRequest: AbortController | null = null
  private timer: NodeJS.Timeout | null = null
  private startupTick: NodeJS.Timeout | null = null
  private kickTimer: NodeJS.Timeout | null = null
  private item: { driveId: string; itemId: string; url: string } | null = null
  private ensured = new Set<string>()
  private status: SyncStatus = { state: 'disabled', pending: 0, lastSync: null, error: null, account: null }

  start(win: BrowserWindow) {
    this.win = win
    this.stopped = false
    if (this.timer) return
    this.timer = setInterval(() => void this.tick(), 30_000)
    this.startupTick = setTimeout(() => {
      this.startupTick = null
      void this.tick()
    }, 2000)
  }
  stop() {
    this.stopped = true
    if (this.timer) clearInterval(this.timer)
    if (this.startupTick) clearTimeout(this.startupTick)
    if (this.kickTimer) clearTimeout(this.kickTimer)
    this.timer = null
    this.startupTick = null
    this.kickTimer = null
  }
  async stopAndWait() {
    this.stop()
    this.activeRequest?.abort()
    while (this.running) await new Promise((resolve) => setTimeout(resolve, 25))
  }
  kick() {
    if (this.stopped) return
    if (this.kickTimer) clearTimeout(this.kickTimer)
    this.kickTimer = setTimeout(() => {
      this.kickTimer = null
      void this.tick()
    }, 400)
  }
  getStatus(): SyncStatus { return { ...this.status, pending: db.queueCount() } }

  private set(p: Partial<SyncStatus>) {
    this.status = { ...this.status, ...p, pending: db.queueCount() }
    this.win?.webContents.send('sync:status', this.status)
  }

  resyncAll() {
    db.listOrders().forEach((o) => db.enqueue('order', o.id))
    db.listExpenses().forEach((e) => db.enqueue('expense', e.id!))
    db.listPayouts().forEach((p) => db.enqueue('payout', p.id!))
    this.kick()
  }

  async tick() {
    if (this.stopped || this.running) return
    const cfg = db.getSetting<SyncConfig>('sync_config')
    if (!cfg.enabled || !cfg.clientId || !cfg.shareUrl) return this.set({ state: 'disabled', error: null })
    if (!net.isOnline()) return this.set({ state: 'offline' })
    this.running = true
    const controller = new AbortController()
    this.activeRequest = controller
    try {
      const tok = await getToken(cfg.clientId)
      if (controller.signal.aborted) return
      if (!tok) return this.set({ state: 'signedout', account: null })
      this.set({ state: 'syncing', account: tok.account, error: null })
      if (!this.item || this.item.url !== cfg.shareUrl) {
        this.item = { ...(await resolveWorkbook(tok.token, cfg.shareUrl, controller.signal)), url: cfg.shareUrl }
        this.ensured.clear()
      }
      const wb = new Workbook(tok.token, this.item.driveId, this.item.itemId, controller.signal)
      const sheets = [
        [cfg.ordersSheet, ORDER_HEADERS], [cfg.expensesSheet, EXPENSE_HEADERS], [cfg.payoutsSheet, PAYOUT_HEADERS]
      ] as [string, string[]][]
      for (const [name, headers] of sheets) {
        if (!this.ensured.has(name)) { await wb.ensureSheet(name, headers); this.ensured.add(name) }
      }
      await this.pullOrders(wb, cfg)
      const failed = await this.push(wb, cfg)
      this.set({ state: failed ? 'error' : 'synced', lastSync: new Date().toISOString(), error: failed })
    } catch (e: any) {
      if (controller.signal.aborted) return this.set({ state: 'disabled', error: null })
      const offline = e instanceof TypeError || /fetch failed|ENOTFOUND|ECONNRESET|ETIMEDOUT/i.test(String(e?.cause ?? e?.message))
      if (e instanceof GraphError && e.status === 401) this.set({ state: 'signedout' })
      else this.set({ state: offline ? 'offline' : 'error', error: offline ? null : String(e?.message ?? e) })
    } finally {
      this.running = false
      this.activeRequest = null
    }
  }

  /** Excel → local. New rows are imported; for existing orders only status/payment fields follow Excel, and only if Excel changed since our last sync. */
  private async pullOrders(wb: Workbook, cfg: SyncConfig) {
    const { values, rowIndex } = await wb.usedRange(cfg.ordersSheet)
    if (rowIndex !== 0 || values.length < 2) return
    const headers = values[0].map(String)
    for (const row of values.slice(1)) {
      const patch = recordToOrderPatch(rec(headers, row))
      if (!patch.id) continue
      const local = db.getOrder(patch.id)
      const h = pullHash(patch)
      if (!local) {
        db.upsertOrderFromPatch(patch)
        db.setHash('order', patch.id, h)
      } else if (!db.hasPending('order', patch.id)) {
        const stored = db.getHash('order', patch.id)
        if (stored === undefined) db.setHash('order', patch.id, h)
        else if (stored !== h) {
          db.saveOrder({ id: patch.id, ...pullSubset(patch) }, { enqueue: false })
          db.setHash('order', patch.id, h)
        }
      }
    }
  }

  /** Local → Excel, one queued item at a time. Returns an error summary if anything failed. */
  private async push(wb: Workbook, cfg: SyncConfig): Promise<string | null> {
    const queue = db.queueList()
    if (!queue.length) return null
    const orders = db.listOrders()
    const sum = summarize(orders, db.listAds(), db.listExpenses(), db.listPayouts(), db.getSetting('shares'), db.getSetting('marketing_mode'))
    const byId = new Map(sum.rows.map((r) => [r.order.id, r]))
    const cache = new Map<string, { rows: Map<string, number>; next: number }>()
    const rowsOf = async (sheet: string) => {
      if (!cache.has(sheet)) {
        const { values, rowIndex } = await wb.usedRange(sheet)
        const rows = new Map<string, number>()
        values.forEach((v, i) => { if (rowIndex + i > 0 && v[0] !== '' && v[0] != null) rows.set(String(v[0]), rowIndex + i + 1) })
        cache.set(sheet, { rows, next: rowIndex + values.length + 1 })
      }
      return cache.get(sheet)!
    }
    let lastErr: string | null = null
    for (const q of queue) {
      try {
        const [sheet, skipStr, headers, rowFn] =
          q.entity === 'order'
            ? [cfg.ordersSheet, cfg.ordersSkipCols, ORDER_HEADERS, () => { const o = db.getOrder(q.entity_id); const r = byId.get(q.entity_id); return o && r ? orderToRow(o, r.marketing, r.profit) : null }]
            : q.entity === 'expense'
              ? [cfg.expensesSheet, cfg.expensesSkipCols, EXPENSE_HEADERS, () => { const e = db.listExpenses().find((x) => x.id === q.entity_id); return e ? expenseToRow(e) : null }]
              : [cfg.payoutsSheet, cfg.payoutsSkipCols, PAYOUT_HEADERS, () => { const p = db.listPayouts().find((x) => x.id === q.entity_id); return p ? payoutToRow(p) : null }]
        const skip = parseSkip(skipStr as string)
        const sh = await rowsOf(sheet as string)
        const existing = sh.rows.get(String(q.entity_id))
        const row = q.op === 'delete' ? null : (rowFn as () => (string | number)[] | null)()
        if (!row) {
          if (existing) await wb.writeRow(sheet as string, existing, blank((headers as string[]).length), skip) // clears values, never deletes the row (keeps formulas below intact)
          sh.rows.delete(String(q.entity_id))
        } else {
          const target = existing ?? sh.next++
          await wb.writeRow(sheet as string, target, row, skip)
          sh.rows.set(String(q.entity_id), target)
          if (q.entity === 'order') db.setHash('order', q.entity_id, pullHash(recordToOrderPatch(rec(ORDER_HEADERS, row))))
        }
        db.queueDone(q.id)
      } catch (e: any) {
        if (e instanceof TypeError) throw e // network drop → stay queued, report offline
        if (e instanceof GraphError && (e.status === 401 || e.status === 429)) throw e
        db.queueFail(q.id, String(e.message))
        lastErr = String(e.message)
      }
    }
    return lastErr
  }
}

export const syncEngine = new SyncEngine()
