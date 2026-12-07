/** Time helpers for the Passport countdown. All inputs are Unix seconds. */

/** Whole seconds left until `unlockTimestamp`. Never negative (R10.8). */
export function secondsRemaining(unlockTimestamp: number | bigint, nowSeconds: number | bigint): number {
  const diff = Number(unlockTimestamp) - Number(nowSeconds)
  return Number.isFinite(diff) ? Math.max(0, Math.floor(diff)) : 0
}

/** Plain-English remaining time such as "6 days 4 hours" or "12 minutes". Empty at zero. */
export function formatRemaining(totalSeconds: number): string {
  const s = Math.max(0, Math.floor(totalSeconds))
  if (s === 0) return ''
  const days = Math.floor(s / 86_400)
  const hours = Math.floor((s % 86_400) / 3_600)
  const minutes = Math.floor((s % 3_600) / 60)
  const unit = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`
  if (days > 0) return hours > 0 ? `${unit(days, 'day')} ${unit(hours, 'hour')}` : unit(days, 'day')
  if (hours > 0) return minutes > 0 ? `${unit(hours, 'hour')} ${unit(minutes, 'minute')}` : unit(hours, 'hour')
  if (minutes > 0) return unit(minutes, 'minute')
  return unit(s, 'second')
}
