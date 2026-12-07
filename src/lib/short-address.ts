/** Shortens a wallet address to its first and last four characters. Short values stay whole. */
export function shortAddress(value: string): string {
  return value.length > 12 ? `${value.slice(0, 4)}…${value.slice(-4)}` : value
}
