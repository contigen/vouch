type Level = 'info' | 'warn' | 'error' | 'alert'
type Fields = Record<string, unknown>

const DROP = /^(headers?|body|response|cookies?|authorization|password|secret.*|.*secret.*|.*key|.*token|.*privatekey)$/i
const WALLET = /wallet|address|payer|creator|owner/i

/** First 4 and last 4 characters. Short values are fully masked. */
export function truncateWallet(value: string): string {
  return value.length <= 8 ? '****' : `${value.slice(0, 4)}...${value.slice(-4)}`
}

function clean(value: unknown, key: string, depth: number): unknown {
  if (DROP.test(key)) return undefined
  if (typeof value === 'string') return WALLET.test(key) ? truncateWallet(value) : value
  if (value instanceof Error) return { name: value.name, message: value.message }
  if (Array.isArray(value)) {
    return depth > 3 ? undefined : value.map((v) => clean(v, key, depth + 1))
  }
  if (value && typeof value === 'object') {
    if (depth > 3) return undefined
    const out: Fields = {}
    for (const [k, v] of Object.entries(value as Fields)) {
      const c = clean(v, k, depth + 1)
      if (c !== undefined) out[k] = c
    }
    return out
  }
  return value
}

const SECRET_ENV = [
  'COINGECKO_API_KEY',
  'ALCHEMY_API_KEY',
  'ATTESTER_SECRET_KEY',
  'GATED_SECRET_KEY',
  'AUTH_SECRET',
  'HEALTH_TOKEN',
  'CRON_SECRET',
  'DATABASE_URL',
] as const

/** Replaces any configured secret value, raw or URL-encoded, so an error message cannot carry one. */
function redactSecrets(line: string): string {
  let out = line
  for (const name of SECRET_ENV) {
    const value = process.env[name]?.trim()
    if (!value || value.length < 8) continue
    for (const form of new Set([value, encodeURIComponent(value), JSON.stringify(value).slice(1, -1)])) {
      out = out.split(form).join('[redacted]')
    }
  }
  return out
}

function emit(level: Level, message: string, fields: Fields = {}): void {
  const safe = clean(fields, '', 0) as Fields
  const line = redactSecrets(JSON.stringify({ level, time: new Date().toISOString(), message, ...safe }))
  if (level === 'info') console.log(line)
  else if (level === 'warn') console.warn(line)
  else console.error(line)
}

export const log = {
  info: (message: string, fields?: Fields) => emit('info', message, fields),
  warn: (message: string, fields?: Fields) => emit('warn', message, fields),
  error: (message: string, fields?: Fields) => emit('error', message, fields),
  alert: (message: string, fields?: Fields) => emit('alert', message, fields),
}
