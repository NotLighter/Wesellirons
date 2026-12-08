import { randomBytes, scrypt, timingSafeEqual } from 'crypto'
import { getSetting, setSetting } from './db'

interface LocalAccount {
  userId: string
  salt: string
  hash: string
}

const derive = (password: string, salt: string) => new Promise<Buffer>((resolve, reject) => {
  scrypt(password, salt, 64, (error, key) => error ? reject(error) : resolve(key))
})

const account = () => getSetting<LocalAccount | null>('local_auth') ?? null

export function getLocalAuthStatus() {
  const saved = account()
  return { configured: !!saved, userId: saved?.userId ?? '' }
}

export async function createLocalAccount(userId: string, password: string) {
  const normalizedId = typeof userId === 'string' ? userId.trim() : ''
  if (account()) throw new Error('An account already exists. Sign in with that account.')
  if (!normalizedId || normalizedId.length > 40) throw new Error('User ID must be between 1 and 40 characters.')
  if (typeof password !== 'string' || password.length < 8 || password.length > 256) throw new Error('Password must be between 8 and 256 characters.')

  const salt = randomBytes(16).toString('hex')
  const hash = (await derive(password, salt)).toString('hex')
  setSetting('local_auth', { userId: normalizedId, salt, hash } satisfies LocalAccount)
}

export async function verifyLocalAccount(userId: string, password: string) {
  const saved = account()
  if (!saved || typeof userId !== 'string' || typeof password !== 'string' || password.length > 256) return false
  if (saved.userId.toLowerCase() !== userId.trim().toLowerCase()) return false
  const expected = Buffer.from(saved.hash, 'hex')
  const actual = await derive(password, saved.salt)
  return expected.length === actual.length && timingSafeEqual(expected, actual)
}
