import { app, BrowserWindow, dialog, ipcMain, shell } from 'electron'
import fs from 'fs'
import { randomUUID } from 'crypto'
import path from 'path'
import * as db from './db'
import { listPrinters, printHtml, copyPng, saveDoc } from './print'
import { signIn, signOut } from './sync/auth'
import { syncEngine, type SyncConfig } from './sync/engine'
import { createLocalAccount, getLocalAuthStatus, verifyLocalAccount } from './localAuth'
import { recordToOrderPatch } from '../shared/mapping'
import { normalizePhone } from '../shared/phone'

export function registerIpc(win: BrowserWindow) {
  let authenticated = false
  const unauthenticatedChannels = new Set(['auth:status', 'auth:create', 'auth:login'])
  const h = (ch: string, fn: (...a: any[]) => any) => ipcMain.handle(ch, async (_e, ...a) => {
    if (!authenticated && !unauthenticatedChannels.has(ch)) throw new Error('Sign in to continue.')
    return fn(...a)
  })
  const kick = () => syncEngine.kick()

  h('auth:status', () => ({ ...getLocalAuthStatus(), authenticated }))
  h('auth:create', async (userId: string, password: string) => {
    await createLocalAccount(userId, password)
    authenticated = true
    syncEngine.start(win)
    return { ...getLocalAuthStatus(), authenticated }
  })
  h('auth:login', async (userId: string, password: string) => {
    if (!await verifyLocalAccount(userId, password)) throw new Error('User ID or password is incorrect.')
    authenticated = true
    syncEngine.start(win)
    return { ...getLocalAuthStatus(), authenticated }
  })
  h('auth:factoryReset', async (password: string) => {
    const status = getLocalAuthStatus()
    if (!await verifyLocalAccount(status.userId, password)) throw new Error('Password is incorrect; factory reset was cancelled.')
    await syncEngine.stopAndWait()
    try {
      const sync = db.getSetting<SyncConfig>('sync_config')
      if (sync.clientId) await signOut(sync.clientId)
      db.resetToFactory()
      fs.rmSync(path.join(app.getPath('userData'), 'receipts'), { recursive: true, force: true })
      return true
    } finally { syncEngine.start(win) }
  })

  // settings
  h('settings:get', (k: string) => {
    if (k === 'local_auth') throw new Error('Authentication credentials are not available through settings.')
    return db.getSetting(k)
  })
  h('settings:set', (k: string, v: unknown) => {
    if (k === 'local_auth') throw new Error('Authentication credentials can only be changed through account setup.')
    if (k === 'ad_budget' || k === 'ad_budget_cycle') throw new Error('Ad budgets can only be changed through the ad budget controls.')
    db.setSetting(k, v)
    if (k === 'sync_config') kick()
    return true
  })

  // products
  h('products:list', () => db.listProducts())
  h('products:save', (p) => db.saveProduct(p))
  h('products:delete', (id: number) => db.deleteProduct(id))

  // orders
  h('orders:list', () => db.listOrders())
  h('orders:nextId', () => db.nextOrderId())
  h('orders:save', (o) => { const r = db.saveOrder(o); kick(); return r })
  h('orders:patch', (id: number, patch) => { const r = db.saveOrder({ id, ...patch }); kick(); return r })
  h('orders:delete', (id: number) => { db.deleteOrder(id); kick(); return true })
  h('orders:importRecords', (records: Record<string, any>[]) => {
    let n = 0
    for (const r of records) { const p = recordToOrderPatch(r); if (p.id) { db.upsertOrderFromPatch(p, true); n++ } }
    kick()
    return n
  })

  // expenses / ads / payouts
  h('expenses:list', () => db.listExpenses())
  h('expenses:save', (e) => { const id = db.saveExpense(e); kick(); return id })
  h('expenses:delete', (id: number) => { db.deleteExpense(id); kick(); return true })
  h('ads:list', () => db.listAds())
  h('ads:budgetSet', (amount: number) => db.setAdBudget(amount))
  h('ads:save', (a) => db.saveAd(a))
  h('ads:delete', (id: number) => db.deleteAd(id))
  h('payouts:list', () => db.listPayouts())
  h('payouts:save', (p) => { const id = db.savePayout(p); kick(); return id })
  h('payouts:delete', (id: number) => { db.deletePayout(id); kick(); return true })

  // CRM
  h('crm:list', (f) => db.listContacts(f ?? {}))
  h('crm:batches', () => db.listBatches())
  h('crm:get', (id: number) => db.getContact(id))
  h('crm:import', (rows, batch: string) => db.importContacts(rows, batch))
  h('crm:addNote', (id: number, note: string) => db.addNote(id, note))
  h('crm:deleteNote', (id: number) => db.deleteNote(id))
  h('crm:setTags', (id: number, tags: string[]) => db.setTags(id, tags))
  h('crm:discard', (id: number, reason: string) => db.discardContact(id, reason))
  h('crm:restore', (id: number) => db.restoreContact(id))
  h('crm:call', async (phone: string) => {
    const number = normalizePhone(phone)
    if (!number) throw new Error('This contact does not have a valid phone number.')
    await shell.openExternal(`tel:+${number}`)
    return true
  })

  // documents (receipts / waybills)
  h('doc:print', (html: string, o) => printHtml(html, { ...o, silent: db.getSetting('silent_print'), printer: db.getSetting('printer') }))
  h('doc:copyPng', (html: string, o) => copyPng(html, o))
  h('doc:save', (html: string, o) => saveDoc(html, o))
  h('doc:printers', () => listPrinters(win))

  // generic file save/open for xlsx/csv export + import
  h('file:save', async (name: string, base64: string) => {
    const ext = name.split('.').pop() || 'xlsx'
    const { filePath, canceled } = await dialog.showSaveDialog({ defaultPath: name, filters: [{ name: ext.toUpperCase(), extensions: [ext] }] })
    if (canceled || !filePath) return null
    fs.writeFileSync(filePath, Buffer.from(base64, 'base64'))
    return filePath
  })
  h('file:open', async () => {
    const r = await dialog.showOpenDialog({ properties: ['openFile'], filters: [{ name: 'Spreadsheet', extensions: ['xlsx', 'xls', 'csv'] }] })
    if (r.canceled || !r.filePaths[0]) return null
    return { name: r.filePaths[0].split(/[\\/]/).pop(), base64: fs.readFileSync(r.filePaths[0]).toString('base64') }
  })
  h('file:pickReceipt', async () => {
    const r = await dialog.showOpenDialog({
      properties: ['openFile'],
      filters: [{ name: 'Payment receipt', extensions: ['pdf', 'png', 'jpg', 'jpeg', 'webp'] }]
    })
    if (r.canceled || !r.filePaths[0]) return null
    const extension = path.extname(r.filePaths[0]).toLowerCase()
    const directory = path.join(app.getPath('userData'), 'receipts')
    fs.mkdirSync(directory, { recursive: true })
    const destination = path.join(directory, `${randomUUID()}${extension}`)
    fs.copyFileSync(r.filePaths[0], destination)
    return destination
  })

  // sync
  h('sync:status', () => syncEngine.getStatus())
  h('sync:now', () => { void syncEngine.tick(); return true })
  h('sync:resyncAll', () => { syncEngine.resyncAll(); return true })
  h('sync:signIn', async () => {
    const cfg = db.getSetting<SyncConfig>('sync_config')
    if (!cfg.clientId) throw new Error('Enter your Azure Application (client) ID first.')
    const acct = await signIn(cfg.clientId)
    kick()
    return acct
  })
  h('sync:signOut', async () => { await signOut(db.getSetting<SyncConfig>('sync_config').clientId); kick(); return true })

}
