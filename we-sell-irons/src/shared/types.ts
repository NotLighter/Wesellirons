export type Lifecycle = 'Pending Dispatch' | 'Dispatched' | 'Delivered' | 'Returned'
export const LIFECYCLES: Lifecycle[] = ['Pending Dispatch', 'Dispatched', 'Delivered', 'Returned']

export interface Product {
  id?: number
  name: string
  price: number
  cost: number
  bag_cost: number
  weight_kg: number
  active: number
}

export interface OrderItem {
  product_id: number | null
  product_name: string
  qty: number
  unit_price: number
  unit_cost: number
  bag_cost: number
  unit_weight_kg: number
}

export type DeliveryService = '' | 'Overnight' | 'Logistics' | 'Custom'

export interface Order {
  id: number
  order_date: string
  customer_name: string
  phone: string
  city: string
  address: string
  courier: string
  notes: string
  product_id: number | null
  product_name: string
  qty: number
  items?: OrderItem[]
  unit_price: number
  unit_cost: number
  bag_cost: number
  delivery_charge: number
  delivery_service: DeliveryService
  custom_delivery_fee: number
  shipping_cost: number // actual courier fee we pay
  discount_type: 'amount' | 'percent'
  discount_value: number
  total_payable: number
  advance_paid: number
  payment_method: string
  advance_receipt_path: string
  lifecycle: Lifecycle
  payment_done: number
  payment_date: string | null
  courier_remitted: number
  remittance_amount: number // cash the courier actually transferred to us
  remittance_date: string | null
  fee_deducted: number // 1 = courier kept its fee out of the remittance
  crm_contact_id: number | null
  created_at: string
  updated_at: string
}

export interface Expense { id?: number; date: string; amount: number; reason: string; paid_by: string }
export interface AdSpend { id?: number; date: string; amount: number; note: string }
export interface Payout { id?: number; date: string; shareholder: string; amount: number; note: string }
export const RECORDED_COST_PAYOUT_CATEGORIES = ['Product cost', 'Packaging cost', 'Delivery fee (customer)'] as const
export const COST_PAYOUT_CATEGORIES = [...RECORDED_COST_PAYOUT_CATEGORIES, 'Ad cost'] as const
export type CostPayoutCategory = typeof COST_PAYOUT_CATEGORIES[number]
export type Shares = Record<string, number>
export type MarketingMode = 'pool' | 'daily'

export interface Contact {
  id: number
  phone_key: string
  name: string
  phone: string
  extra: Record<string, string>
  tags: string[]
  status: 'active' | 'discarded'
  discard_reason: string | null
  batch: string | null
  created_at: string
  updated_at: string
  last_note?: string | null
}
export interface Note { id: number; contact_id: number; note: string; created_at: string }

export interface ImportResult { added: number; updated: number; blockedDiscarded: number; skippedInvalid: number }

export type SyncState = 'synced' | 'syncing' | 'offline' | 'error' | 'signedout' | 'disabled'
export interface SyncStatus {
  state: SyncState
  pending: number
  lastSync: string | null
  error: string | null
  account: string | null
}

export const TAGS: { name: string; color: string }[] = [
  { name: 'Called', color: '#334155' },
  { name: 'No Answer', color: '#b45309' },
  { name: 'Call Back', color: '#1d4ed8' },
  { name: 'Confirmed', color: '#15803d' },
  { name: 'Hot Lead', color: '#dc2626' },
  { name: 'Wrong Number', color: '#7c3aed' },
  { name: 'RTO Risk', color: '#be185d' }
]
export const DISCARD_REASONS = ['Not Interested', 'Invalid/Fake Number', 'Duplicate', 'Other']
