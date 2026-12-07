/**
 * Stable serializer: object keys sorted, no whitespace, non-integer numbers
 * rounded to 6 decimals. BigInt values are written as decimal strings.
 * `undefined` object members are omitted; in arrays they become null.
 */
function round6(n: number): number {
  if (!Number.isFinite(n)) throw new TypeError('canonicalJson: non-finite number')
  if (Number.isInteger(n)) return n
  const r = Math.round((n + Number.EPSILON * Math.sign(n)) * 1e6) / 1e6
  return Object.is(r, -0) ? 0 : r
}

function encode(value: unknown): string {
  if (value === null) return 'null'
  switch (typeof value) {
    case 'number':
      return JSON.stringify(round6(value))
    case 'string':
      return JSON.stringify(value)
    case 'boolean':
      return value ? 'true' : 'false'
    case 'bigint':
      return JSON.stringify(value.toString())
    case 'object': {
      if (Array.isArray(value)) {
        return '[' + value.map((v) => (v === undefined ? 'null' : encode(v))).join(',') + ']'
      }
      if (value instanceof Date) return JSON.stringify(value.toISOString())
      const obj = value as Record<string, unknown>
      const parts: string[] = []
      for (const key of Object.keys(obj).sort()) {
        const v = obj[key]
        if (v === undefined || typeof v === 'function' || typeof v === 'symbol') continue
        parts.push(JSON.stringify(key) + ':' + encode(v))
      }
      return '{' + parts.join(',') + '}'
    }
    default:
      throw new TypeError(`canonicalJson: unsupported type ${typeof value}`)
  }
}

export function canonicalJson(value: unknown): string {
  return encode(value)
}
