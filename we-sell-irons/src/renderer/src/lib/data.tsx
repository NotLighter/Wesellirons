import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react'
import { summarize, type Summary } from '@shared/calc'
import type { AdSpend, Expense, MarketingMode, Order, Payout, Shares } from '@shared/types'

export const invoke = (ch: string, ...args: unknown[]) => window.api.invoke(ch, ...args)

const Ctx = createContext<{ rev: number; bump: () => void }>({ rev: 0, bump: () => {} })
export function DataProvider({ children }: { children: ReactNode }) {
  const [rev, setRev] = useState(0)
  const bump = useCallback(() => setRev((r) => r + 1), [])
  return <Ctx.Provider value={{ rev, bump }}>{children}</Ctx.Provider>
}
export const useBump = () => useContext(Ctx).bump

/** Run an IPC query; re-runs whenever any mutation calls bump(). */
export function useQuery<T>(channel: string, initial: T, ...args: unknown[]): T {
  const { rev } = useContext(Ctx)
  const [data, setData] = useState<T>(initial)
  const key = JSON.stringify(args)
  useEffect(() => {
    let live = true
    invoke(channel, ...args).then((d) => live && setData(d))
    return () => { live = false }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [channel, key, rev])
  return data
}

/** Mutation helper: call IPC then refresh every query. */
export function useMutate() {
  const bump = useBump()
  return useCallback(async (channel: string, ...args: unknown[]) => {
    const r = await invoke(channel, ...args)
    bump()
    return r
  }, [bump])
}

export function useSummary(): { summary: Summary; orders: Order[]; expenses: Expense[]; ads: AdSpend[]; payouts: Payout[]; shares: Shares; mode: MarketingMode } {
  const orders = useQuery<Order[]>('orders:list', [])
  const expenses = useQuery<Expense[]>('expenses:list', [])
  const ads = useQuery<AdSpend[]>('ads:list', [])
  const payouts = useQuery<Payout[]>('payouts:list', [])
  const shares = useQuery<Shares>('settings:get', {}, 'shares')
  const mode = useQuery<MarketingMode>('settings:get', 'pool', 'marketing_mode')
  const summary = useMemo(() => summarize(orders, ads, expenses, payouts, shares, mode), [orders, ads, expenses, payouts, shares, mode])
  return { summary, orders, expenses, ads, payouts, shares, mode }
}
