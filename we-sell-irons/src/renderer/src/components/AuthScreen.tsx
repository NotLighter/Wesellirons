import { useState } from 'react'
import { errMsg } from '../lib/format'

export interface AuthStatus {
  configured: boolean
  authenticated: boolean
  userId: string
}

export function parseAuthStatus(value: unknown): AuthStatus {
  if (!value || typeof value !== 'object') throw new Error('The local sign-in service returned an invalid response.')
  const result = value as Record<string, unknown>
  if (typeof result.configured !== 'boolean' || typeof result.authenticated !== 'boolean' || typeof result.userId !== 'string') {
    throw new Error('The local sign-in service returned an invalid response.')
  }
  return { configured: result.configured, authenticated: result.authenticated, userId: result.userId }
}

export default function AuthScreen({ status, onAuthenticated }: { status: AuthStatus; onAuthenticated: (status: AuthStatus) => void }) {
  const [userId, setUserId] = useState(status.userId)
  const [password, setPassword] = useState('')
  const [confirmPassword, setConfirmPassword] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)

  const submit = async () => {
    setError('')
    if (!status.configured && password !== confirmPassword) { setError('Passwords do not match.'); return }
    setBusy(true)
    try {
      const channel = status.configured ? 'auth:login' : 'auth:create'
      const result = await window.api.invoke(channel, userId, password)
      onAuthenticated(parseAuthStatus(result))
    } catch (reason) { setError(errMsg(reason)) }
    finally { setBusy(false) }
  }

  return (
    <div className="h-full min-h-screen bg-slate-100 flex items-center justify-center p-4">
      <div className="card w-full max-w-sm p-6 space-y-4">
        <div>
          <h1 className="text-xl font-semibold">We Sell Irons</h1>
          <p className="text-sm text-slate-500 mt-1">{status.configured ? 'Sign in to continue.' : 'Create the local owner account to secure this app.'}</p>
        </div>
        <div><label className="lbl">User ID</label><input className="inp" autoComplete="username" value={userId} onChange={(e) => setUserId(e.target.value)} /></div>
        <div><label className="lbl">Password</label><input className="inp" type="password" autoComplete={status.configured ? 'current-password' : 'new-password'} value={password} onChange={(e) => setPassword(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && status.configured && submit()} /></div>
        {!status.configured && <div><label className="lbl">Confirm password</label><input className="inp" type="password" autoComplete="new-password" value={confirmPassword} onChange={(e) => setConfirmPassword(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && submit()} /></div>}
        {!status.configured && <p className="text-xs text-slate-500">Use at least 8 characters. Your password is stored as a salted hash on this computer.</p>}
        {error && <div className="text-sm text-red-600">{error}</div>}
        <button className="btn btn-dark w-full" disabled={busy || !userId.trim() || !password} onClick={submit}>{busy ? 'Please wait…' : status.configured ? 'Sign in' : 'Create account'}</button>
      </div>
    </div>
  )
}
