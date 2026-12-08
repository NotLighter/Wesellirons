import Database from 'better-sqlite3'
import { app } from 'electron'
import path from 'path'
import { computeTotals, summarize } from '../shared/calc'
import { normalizePhone, formatPhone } from '../shared/phone'
import { RECORDED_COST_PAYOUT_CATEGORIES, type AdSpend, type Contact, type Expense, type ImportResult, type MarketingMode, type Note, type Order, type Payout, type Product } from '../shared/types'

let db: Database.Database
export const getDb = () => db
const today = () => new Date().toISOString().slice(0, 10)
const now = () => new Date().toISOString()

const SCHEMA = `
CREATE TABLE IF NOT EXISTS products(
  id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT NOT NULL, price REAL DEFAULT 0, cost REAL DEFAULT 0,
  bag_cost REAL DEFAULT 0, delivery_charge REAL DEFAULT 0, weight_kg REAL DEFAULT 0, active INTEGER DEFAULT 1);
CREATE TABLE IF NOT EXISTS orders(
  id INTEGER PRIMARY KEY, order_date TEXT, customer_name TEXT, phone TEXT, city TEXT, address TEXT, courier TEXT, notes TEXT,
  product_id INTEGER, product_name TEXT, qty INTEGER DEFAULT 1, unit_price REAL DEFAULT 0, unit_cost REAL DEFAULT 0,
  bag_cost REAL DEFAULT 0, delivery_charge REAL DEFAULT 0, delivery_service TEXT DEFAULT '', custom_delivery_fee REAL DEFAULT 0, shipping_cost REAL DEFAULT 0,
  discount_type TEXT DEFAULT 'amount', discount_value REAL DEFAULT 0, total_payable REAL DEFAULT 0, advance_paid REAL DEFAULT 0,
  items_json TEXT DEFAULT '[]', payment_method TEXT DEFAULT '', advance_receipt_path TEXT DEFAULT '',
  lifecycle TEXT DEFAULT 'Pending Dispatch', payment_done INTEGER DEFAULT 0, payment_date TEXT,
  courier_remitted INTEGER DEFAULT 0, remittance_amount REAL DEFAULT 0, remittance_date TEXT, fee_deducted INTEGER DEFAULT 1,
  crm_contact_id INTEGER, created_at TEXT, updated_at TEXT);
CREATE TABLE IF NOT EXISTS expenses(
  id INTEGER PRIMARY KEY AUTOINCREMENT, date TEXT, amount REAL, reason TEXT, paid_by TEXT);
CREATE TABLE IF NOT EXISTS ad_spend(
  id INTEGER PRIMARY KEY AUTOINCREMENT, date TEXT, amount REAL, note TEXT, budget_cycle INTEGER DEFAULT 0);
CREATE TABLE IF NOT EXISTS shareholder_payouts(
  id INTEGER PRIMARY KEY AUTOINCREMENT, shareholder TEXT, amount REAL, date TEXT, note TEXT);
CREATE TABLE IF NOT EXISTS crm_contacts(
  id INTEGER PRIMARY KEY AUTOINCREMENT, phone_key TEXT UNIQUE NOT NULL, name TEXT, phone TEXT,
  extra TEXT DEFAULT '{}', tags TEXT DEFAULT '[]', status TEXT DEFAULT 'active', discard_reason TEXT,
  batch TEXT, created_at TEXT, updated_at TEXT);
CREATE TABLE IF NOT EXISTS crm_notes(
  id INTEGER PRIMARY KEY AUTOINCREMENT, contact_id INTEGER NOT NULL, note TEXT, created_at TEXT);
CREATE TABLE IF NOT EXISTS settings(key TEXT PRIMARY KEY, value TEXT);
CREATE TABLE IF NOT EXISTS sync_queue(
  id INTEGER PRIMARY KEY AUTOINCREMENT, entity TEXT NOT NULL, entity_id INTEGER NOT NULL, op TEXT NOT NULL,
  attempts INTEGER DEFAULT 0, last_error TEXT, created_at TEXT);
CREATE TABLE IF NOT EXISTS sync_state(entity TEXT, entity_id INTEGER, hash TEXT, PRIMARY KEY(entity, entity_id));
CREATE INDEX IF NOT EXISTS idx_contacts_status ON crm_contacts(status);
CREATE INDEX IF NOT EXISTS idx_notes_contact ON crm_notes(contact_id);
`

const DEFAULT_SETTINGS: Record<string, unknown> = {
  shares: { Daniyal: 40, Muneeb: 40, 'Good (Company Reserve)': 20 },
  marketing_mode: 'pool',
  ad_budget: 0,
  ad_budget_cycle: 1,
  receipt_format: 'thermal',
  printer: '',
  silent_print: false,
  next_order_start: 1001,
  business: { name: 'We Sell Irons', phone: '', address: '', footer: 'Thank you for shopping with us!' },
  sync_config: {
    clientId: '',
    shareUrl: 'https://1drv.ms/x/c/6ecc062037b7207b/IQAkqKLnv3duSJ_FEz6n-SMGASy6Gte-dY9DsohyU89Jg50?e=vPuf2p',
    ordersSheet: 'Orders', expensesSheet: 'Expenses', payoutsSheet: 'Payouts',
    ordersSkipCols: '', expensesSkipCols: '', payoutsSkipCols: '', enabled: true
  }
}

export function initDb(file?: string) {
  db = new Database(file ?? path.join(app.getPath('userData'), 'wesellirons.db'))
  db.pragma('journal_mode = WAL')
  db.pragma('foreign_keys = ON')
  db.exec(SCHEMA)
  const productColumns = new Set((db.prepare('PRAGMA table_info(products)').all() as { name: string }[]).map((column) => column.name))
  if (!productColumns.has('weight_kg')) db.exec('ALTER TABLE products ADD COLUMN weight_kg REAL DEFAULT 0')
  const adColumns = new Set((db.prepare('PRAGMA table_info(ad_spend)').all() as { name: string }[]).map((column) => column.name))
  if (!adColumns.has('budget_cycle')) db.exec('ALTER TABLE ad_spend ADD COLUMN budget_cycle INTEGER DEFAULT 0')
  const orderColumns = new Set((db.prepare('PRAGMA table_info(orders)').all() as { name: string }[]).map((column) => column.name))
  for (const [name, definition] of [
    ['items_json', "TEXT DEFAULT '[]'"],
    ['payment_method', "TEXT DEFAULT ''"],
    ['advance_receipt_path', "TEXT DEFAULT ''"],
    ['delivery_service', "TEXT DEFAULT ''"],
    ['custom_delivery_fee', 'REAL DEFAULT 0']
  ]) {
    if (!orderColumns.has(name)) db.exec(`ALTER TABLE orders ADD COLUMN ${name} ${definition}`)
  }
  for (const [k, v] of Object.entries(DEFAULT_SETTINGS)) {
    db.prepare('INSERT OR IGNORE INTO settings(key,value) VALUES(?,?)').run(k, JSON.stringify(v))
  }
  if (!db.prepare('SELECT 1 FROM products LIMIT 1').get()) {
    const ins = db.prepare('INSERT INTO products(name,price,cost,bag_cost,delivery_charge,weight_kg) VALUES(?,?,?,?,?,?)')
    ins.run('Elemento Iron - Chrome Plate', 0, 0, 0, 0, 0)
    ins.run('Elemento Iron - Grey Plate', 0, 0, 0, 0, 0)
  }
  return db
}

/* ---------- settings ---------- */
export function getSetting<T = any>(key: string): T {
  const row = db.prepare('SELECT value FROM settings WHERE key=?').get(key) as { value: string } | undefined
  return row ? JSON.parse(row.value) : (DEFAULT_SETTINGS[key] as T)
}
export function setSetting(key: string, value: unknown) {
  db.prepare('INSERT INTO settings(key,value) VALUES(?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value').run(key, JSON.stringify(value))
}

export function resetToFactory() {
  const savedAccount = db.prepare('SELECT value FROM settings WHERE key=?').get('local_auth') as { value: string } | undefined
  db.transaction(() => {
    db.exec('DELETE FROM products; DELETE FROM orders; DELETE FROM expenses; DELETE FROM ad_spend; DELETE FROM shareholder_payouts; DELETE FROM crm_contacts; DELETE FROM crm_notes; DELETE FROM sync_queue; DELETE FROM sync_state; DELETE FROM settings;')
    db.prepare("DELETE FROM sqlite_sequence WHERE name IN ('products','expenses','ad_spend','shareholder_payouts','crm_contacts','crm_notes','sync_queue')").run()
    for (const [key, value] of Object.entries(DEFAULT_SETTINGS)) {
      db.prepare('INSERT INTO settings(key,value) VALUES(?,?)').run(key, JSON.stringify(value))
    }
    if (savedAccount) db.prepare('INSERT INTO settings(key,value) VALUES(?,?)').run('local_auth', savedAccount.value)
    const insertProduct = db.prepare('INSERT INTO products(name,price,cost,bag_cost,delivery_charge,weight_kg) VALUES(?,?,?,?,?,?)')
    insertProduct.run('Elemento Iron - Chrome Plate', 0, 0, 0, 0, 0)
    insertProduct.run('Elemento Iron - Grey Plate', 0, 0, 0, 0, 0)
  })()
}

/* ---------- sync queue ---------- */
export type Entity = 'order' | 'expense' | 'payout'
export function enqueue(entity: Entity, id: number, op: 'upsert' | 'delete' = 'upsert') {
  db.prepare('DELETE FROM sync_queue WHERE entity=? AND entity_id=?').run(entity, id)
  db.prepare('INSERT INTO sync_queue(entity,entity_id,op,created_at) VALUES(?,?,?,?)').run(entity, id, op, now())
}
export const queueList = () => db.prepare('SELECT * FROM sync_queue ORDER BY id').all() as { id: number; entity: Entity; entity_id: number; op: string; attempts: number }[]
export const queueCount = () => (db.prepare('SELECT COUNT(*) c FROM sync_queue').get() as { c: number }).c
export const queueDone = (id: number) => db.prepare('DELETE FROM sync_queue WHERE id=?').run(id)
export const queueFail = (id: number, err: string) => db.prepare('UPDATE sync_queue SET attempts=attempts+1,last_error=? WHERE id=?').run(err, id)
export const hasPending = (entity: Entity, id: number) => !!db.prepare('SELECT 1 FROM sync_queue WHERE entity=? AND entity_id=?').get(entity, id)
export const getHash = (entity: string, id: number) => (db.prepare('SELECT hash FROM sync_state WHERE entity=? AND entity_id=?').get(entity, id) as { hash: string } | undefined)?.hash
export const setHash = (entity: string, id: number, hash: string) =>
  db.prepare('INSERT INTO sync_state VALUES(?,?,?) ON CONFLICT(entity,entity_id) DO UPDATE SET hash=excluded.hash').run(entity, id, hash)

/* ---------- products ---------- */
export const listProducts = () => db.prepare('SELECT * FROM products ORDER BY name').all() as Product[]
export function saveProduct(p: Product) {
  if (!Number.isFinite(p.weight_kg) || p.weight_kg < 0) throw new Error('Product weight must be a non-negative number')
  if (p.id) {
    db.prepare('UPDATE products SET name=@name,price=@price,cost=@cost,bag_cost=@bag_cost,weight_kg=@weight_kg,active=@active WHERE id=@id').run(p)
    return p.id
  }
  return Number(db.prepare('INSERT INTO products(name,price,cost,bag_cost,weight_kg,active) VALUES(@name,@price,@cost,@bag_cost,@weight_kg,@active)').run(p).lastInsertRowid)
}
export const deleteProduct = (id: number) => db.prepare('DELETE FROM products WHERE id=?').run(id)

/* ---------- orders ---------- */
const ORDER_COLS = ['id', 'order_date', 'customer_name', 'phone', 'city', 'address', 'courier', 'notes', 'product_id', 'product_name', 'qty', 'unit_price', 'unit_cost',
  'bag_cost', 'delivery_charge', 'delivery_service', 'custom_delivery_fee', 'shipping_cost', 'discount_type', 'discount_value', 'total_payable', 'advance_paid', 'items_json', 'payment_method', 'advance_receipt_path', 'lifecycle', 'payment_done', 'payment_date',
  'courier_remitted', 'remittance_amount', 'remittance_date', 'fee_deducted', 'crm_contact_id', 'created_at', 'updated_at'] as const

type OrderRow = Omit<Order, 'items'> & { items_json: string }
const hydrateOrder = (row: OrderRow): Order => {
  const { items_json, ...order } = row
  const items = JSON.parse(items_json || '[]') as Order['items']
  return {
    ...order,
    items: items?.map((item) => item.unit_weight_kg == null
      ? { ...item, unit_weight_kg: item.product_id
        ? Number((db.prepare('SELECT weight_kg FROM products WHERE id=?').get(item.product_id) as { weight_kg: number } | undefined)?.weight_kg || 0)
        : 0 }
      : item)
  }
}
export const listOrders = () => (db.prepare('SELECT * FROM orders ORDER BY id DESC').all() as OrderRow[]).map(hydrateOrder)
export const getOrder = (id: number) => {
  const row = db.prepare('SELECT * FROM orders WHERE id=?').get(id) as OrderRow | undefined
  return row ? hydrateOrder(row) : undefined
}
export function nextOrderId(): number {
  const m = (db.prepare('SELECT MAX(id) m FROM orders').get() as { m: number | null }).m
  return m ? m + 1 : Number(getSetting('next_order_start')) || 1001
}
export function ordersByPhoneKey(key: string) {
  return listOrders().filter((o) => normalizePhone(o.phone) === key)
}

export function saveOrder(input: Partial<Order>, opts: { enqueue?: boolean } = { enqueue: true }): Order {
  const prev = input.id ? getOrder(input.id) : undefined
  const o = {
    order_date: today(), customer_name: '', phone: '', city: '', address: '', courier: '', notes: '', product_id: null, product_name: '', qty: 1,
    unit_price: 0, unit_cost: 0, bag_cost: 0, delivery_charge: 0, delivery_service: '', custom_delivery_fee: 0, shipping_cost: 0, discount_type: 'amount', discount_value: 0, total_payable: 0,
    advance_paid: 0, items: [], payment_method: '', advance_receipt_path: '', lifecycle: 'Pending Dispatch', payment_done: 0, payment_date: null, courier_remitted: 0, remittance_amount: 0,
    remittance_date: null, fee_deducted: 1, crm_contact_id: null, ...(prev ?? {}), ...input
  } as Order
  if (o.items?.length) {
    const items = o.items.filter((item) => item.product_name && item.qty > 0).map((item) => ({
      ...item,
      unit_weight_kg: item.unit_weight_kg || (item.product_id
        ? Number((db.prepare('SELECT weight_kg FROM products WHERE id=?').get(item.product_id) as { weight_kg: number } | undefined)?.weight_kg || 0)
        : 0)
    }))
    const quantity = items.reduce((sum, item) => sum + item.qty, 0)
    const weightedPrice = items.reduce((sum, item) => sum + item.unit_price * item.qty, 0)
    const weightedCost = items.reduce((sum, item) => sum + item.unit_cost * item.qty, 0)
    o.items = items
    o.product_id = items[0]?.product_id ?? null
    o.product_name = items.map((item) => item.product_name).join(', ')
    o.qty = quantity
    o.unit_price = quantity ? weightedPrice / quantity : 0
    o.unit_cost = quantity ? weightedCost / quantity : 0
    o.bag_cost = items.reduce((sum, item) => sum + item.bag_cost, 0)
  }
  const phoneKey = normalizePhone(o.phone)
  if (phoneKey) o.phone = formatPhone(phoneKey)
  const totals = computeTotals(o)
  if (o.delivery_service) o.delivery_charge = totals.deliveryCharge
  o.total_payable = computeTotals(o).total
  // reciprocal payment state + stamped dates
  o.payment_done = o.payment_done ? 1 : 0
  o.payment_date = o.payment_done ? o.payment_date || today() : null
  o.courier_remitted = o.courier_remitted ? 1 : 0
  o.remittance_date = o.courier_remitted ? o.remittance_date || today() : null
  o.updated_at = now()
  o.created_at = prev?.created_at ?? o.created_at ?? now()
  if (!o.id) o.id = nextOrderId()
  const cols = ORDER_COLS.join(',')
  const vals = ORDER_COLS.map((c) => '@' + c).join(',')
  const upd = ORDER_COLS.filter((c) => c !== 'id').map((c) => `${c}=excluded.${c}`).join(',')
  const values: Record<string, unknown> = { ...o, items_json: JSON.stringify(o.items ?? []) }
  delete values.items
  db.prepare(`INSERT INTO orders(${cols}) VALUES(${vals}) ON CONFLICT(id) DO UPDATE SET ${upd}`).run(values)
  if (opts.enqueue !== false) enqueue('order', o.id)
  return o
}
/** Create/update an order from an Excel/CSV record (no sync enqueue). Derives unit price from the total when the file has none. */
export function upsertOrderFromPatch(patch: Partial<Order> & { id?: number }, doEnqueue = false): Order {
  const p = { ...patch }
  if (p.unit_price === undefined && p.total_payable !== undefined) {
    const qty = p.qty || 1
    p.qty = qty
    p.unit_price = Math.max(0, (p.total_payable - (p.delivery_charge || 0)) / qty)
  }
  return saveOrder(p, { enqueue: doEnqueue })
}

export function deleteOrder(id: number) {
  db.prepare('DELETE FROM orders WHERE id=?').run(id)
  enqueue('order', id, 'delete')
}

/* ---------- expenses / ads / payouts ---------- */
export const listExpenses = () => db.prepare('SELECT * FROM expenses ORDER BY date DESC, id DESC').all() as Expense[]
function currentFinancialSummary() {
  return summarize(
    listOrders(), listAds(), listExpenses(), listPayouts(),
    getSetting<Record<string, number>>('shares'), getSetting<MarketingMode>('marketing_mode')
  )
}
export function saveExpense(e: Expense, doEnqueue = true) {
  if (!e.date || typeof e.reason !== 'string' || !e.reason.trim() || !Number.isFinite(e.amount) || e.amount <= 0) {
    throw new Error('Expense date, reason, and a positive amount are required.')
  }
  return db.transaction(() => {
    const previous = e.id ? listExpenses().find((item) => item.id === e.id) : undefined
    const available = currentFinancialSummary().companyBalance + (previous?.amount || 0)
    if (e.amount > Math.max(0, available) + 0.001) {
      throw new Error(`Expense exceeds available company balance of PKR ${Math.max(0, available).toFixed(2)}.`)
    }
    let id = e.id
    if (id) db.prepare('UPDATE expenses SET date=@date,amount=@amount,reason=@reason,paid_by=@paid_by WHERE id=@id').run(e)
    else id = Number(db.prepare('INSERT INTO expenses(date,amount,reason,paid_by) VALUES(@date,@amount,@reason,@paid_by)').run(e).lastInsertRowid)
    if (doEnqueue) enqueue('expense', id!)
    return id!
  })()
}
export function deleteExpense(id: number) {
  db.transaction(() => {
    db.prepare('DELETE FROM expenses WHERE id=?').run(id)
    enqueue('expense', id, 'delete')
  })()
}

export const listAds = () => db.prepare('SELECT * FROM ad_spend ORDER BY date DESC, id DESC').all() as AdSpend[]
export function setAdBudget(amount: number) {
  if (!Number.isFinite(amount) || amount < 0) throw new Error('Ad budget must be a non-negative number.')
  return db.transaction(() => {
    const updated = Math.round(amount * 100) / 100
    setSetting('ad_budget', updated)
    setSetting('ad_budget_cycle', (Number(getSetting('ad_budget_cycle')) || 1) + 1)
    return updated
  })()
}
export function saveAd(a: AdSpend) {
  if (!a.date || !Number.isFinite(a.amount) || a.amount <= 0) throw new Error('Ad spend date and a positive amount are required.')
  return db.transaction(() => {
    const previous = a.id ? db.prepare('SELECT * FROM ad_spend WHERE id=?').get(a.id) as (AdSpend & { budget_cycle: number }) | undefined : undefined
    const cycle = Number(getSetting('ad_budget_cycle')) || 1
    const budget = Number(getSetting('ad_budget')) || 0
    const sameCycle = previous?.budget_cycle === cycle
    const available = budget + (sameCycle ? previous?.amount || 0 : 0)
    if ((!previous || sameCycle) && a.amount > available + 0.001) {
      throw new Error(`Ad spend exceeds the current ad budget of PKR ${Math.max(0, available).toFixed(2)}.`)
    }
    let id: number
    if (previous) {
      db.prepare('UPDATE ad_spend SET date=@date,amount=@amount,note=@note WHERE id=@id').run(a)
      id = a.id!
    } else {
      id = Number(db.prepare('INSERT INTO ad_spend(date,amount,note,budget_cycle) VALUES(@date,@amount,@note,@budget_cycle)').run({
        date: a.date, amount: a.amount, note: a.note, budget_cycle: cycle
      }).lastInsertRowid)
    }
    if (!previous || sameCycle) setSetting('ad_budget', Math.round(Math.max(0, available - a.amount) * 100) / 100)
    return id
  })()
}
export function deleteAd(id: number) {
  db.transaction(() => {
    const ad = db.prepare('SELECT * FROM ad_spend WHERE id=?').get(id) as (AdSpend & { budget_cycle: number }) | undefined
    if (!ad) return
    db.prepare('DELETE FROM ad_spend WHERE id=?').run(id)
    if (ad.budget_cycle === (Number(getSetting('ad_budget_cycle')) || 1)) {
      const current = Number(getSetting('ad_budget')) || 0
      setSetting('ad_budget', Math.round((current + ad.amount) * 100) / 100)
    }
  })()
}

export const listPayouts = () => db.prepare('SELECT * FROM shareholder_payouts ORDER BY date DESC, id DESC').all() as Payout[]
export function savePayout(p: Payout, doEnqueue = true) {
  if (!p.date || typeof p.shareholder !== 'string' || !p.shareholder.trim() || !Number.isFinite(p.amount) || p.amount <= 0) {
    throw new Error('Payout date, category, and a positive amount are required.')
  }
  return db.transaction(() => {
    const previous = p.id ? listPayouts().find((item) => item.id === p.id) : undefined
    const current = currentFinancialSummary()
    const matchingShareholder = current.shareholders.find((shareholder) => shareholder.name === p.shareholder)
    const isCostPayout = (RECORDED_COST_PAYOUT_CATEGORIES as readonly string[]).includes(p.shareholder)
    if (!matchingShareholder && !isCostPayout) throw new Error('Select a configured shareholder or cost category before recording a payout.')
    if (matchingShareholder) {
      const owed = matchingShareholder.balance
      const previousAmount = previous?.shareholder === p.shareholder ? previous.amount : 0
      if (p.amount > owed + previousAmount + 0.001) {
        throw new Error(`Payout exceeds ${p.shareholder}'s remaining balance of PKR ${Math.max(0, owed + previousAmount).toFixed(2)}.`)
      }
    }
    let id = p.id
    if (id) db.prepare('UPDATE shareholder_payouts SET date=@date,shareholder=@shareholder,amount=@amount,note=@note WHERE id=@id').run(p)
    else id = Number(db.prepare('INSERT INTO shareholder_payouts(date,shareholder,amount,note) VALUES(@date,@shareholder,@amount,@note)').run(p).lastInsertRowid)
    if (doEnqueue) enqueue('payout', id!)
    return id!
  })()
}
export function deletePayout(id: number) { db.prepare('DELETE FROM shareholder_payouts WHERE id=?').run(id); enqueue('payout', id, 'delete') }

/* ---------- CRM ---------- */
type ContactRow = Omit<Contact, 'extra' | 'tags'> & { extra: string; tags: string }
const hydrate = (r: ContactRow & { last_note?: string | null }): Contact => ({ ...r, extra: JSON.parse(r.extra || '{}'), tags: JSON.parse(r.tags || '[]') })

export function listContacts(f: { status?: 'active' | 'discarded'; search?: string; tag?: string; batch?: string }): Contact[] {
  const rows = db.prepare(`SELECT c.*, (SELECT note FROM crm_notes n WHERE n.contact_id=c.id ORDER BY n.id DESC LIMIT 1) AS last_note
    FROM crm_contacts c WHERE c.status=? ORDER BY c.updated_at DESC`).all(f.status ?? 'active') as (ContactRow & { last_note: string | null })[]
  let out = rows.map(hydrate)
  if (f.tag) out = out.filter((c) => c.tags.includes(f.tag!))
  if (f.batch) out = out.filter((c) => c.batch === f.batch)
  if (f.search?.trim()) {
    const q = f.search.trim().toLowerCase()
    const digits = q.replace(/\D/g, '')
    out = out.filter((c) => c.name?.toLowerCase().includes(q) || (digits && c.phone_key.includes(digits)) || Object.values(c.extra).some((v) => String(v).toLowerCase().includes(q)))
  }
  return out
}
export const listBatches = () => (db.prepare('SELECT DISTINCT batch FROM crm_contacts WHERE batch IS NOT NULL ORDER BY batch DESC').all() as { batch: string }[]).map((r) => r.batch)
export function getContact(id: number) {
  const row = db.prepare('SELECT * FROM crm_contacts WHERE id=?').get(id) as ContactRow | undefined
  if (!row) return null
  const c = hydrate(row)
  const notes = db.prepare('SELECT * FROM crm_notes WHERE contact_id=? ORDER BY id DESC').all(id) as Note[]
  return { contact: c, notes, orders: ordersByPhoneKey(c.phone_key) }
}

/** Add-or-update import. Existing contacts are merged (notes/tags untouched); discarded numbers are never re-activated. */
export function importContacts(rows: { name: string; phone: string; extra: Record<string, string> }[], batch: string): ImportResult {
  const res: ImportResult = { added: 0, updated: 0, blockedDiscarded: 0, skippedInvalid: 0 }
  const find = db.prepare('SELECT * FROM crm_contacts WHERE phone_key=?')
  const insert = db.prepare('INSERT INTO crm_contacts(phone_key,name,phone,extra,tags,status,batch,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?,?)')
  const update = db.prepare('UPDATE crm_contacts SET name=?,extra=?,updated_at=? WHERE id=?')
  db.transaction(() => {
    for (const r of rows) {
      const key = normalizePhone(r.phone)
      if (!key) { res.skippedInvalid++; continue }
      const ex = find.get(key) as ContactRow | undefined
      if (!ex) { insert.run(key, r.name || '', formatPhone(key), JSON.stringify(r.extra), '[]', 'active', batch, now(), now()); res.added++; continue }
      if (ex.status === 'discarded') { res.blockedDiscarded++; continue }
      const merged = { ...JSON.parse(ex.extra || '{}') }
      for (const [k, v] of Object.entries(r.extra)) if (v !== '' && v !== undefined) merged[k] = v
      update.run(r.name || ex.name, JSON.stringify(merged), now(), ex.id)
      res.updated++
    }
  })()
  return res
}
export function addNote(contactId: number, note: string) {
  db.prepare('INSERT INTO crm_notes(contact_id,note,created_at) VALUES(?,?,?)').run(contactId, note, now())
  db.prepare('UPDATE crm_contacts SET updated_at=? WHERE id=?').run(now(), contactId)
}
export const deleteNote = (id: number) => db.prepare('DELETE FROM crm_notes WHERE id=?').run(id)
export const setTags = (id: number, tags: string[]) => db.prepare('UPDATE crm_contacts SET tags=?,updated_at=? WHERE id=?').run(JSON.stringify(tags), now(), id)
export const discardContact = (id: number, reason: string) => db.prepare("UPDATE crm_contacts SET status='discarded',discard_reason=?,updated_at=? WHERE id=?").run(reason, now(), id)
export const restoreContact = (id: number) => db.prepare("UPDATE crm_contacts SET status='active',discard_reason=NULL,updated_at=? WHERE id=?").run(now(), id)
