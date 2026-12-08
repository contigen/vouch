/** Exact Attribution_Text (Requirement 22). No partnership or endorsement wording. */
export const ATTRIBUTION_TEXT = 'Onchain & market data powered by CoinGecko API'
export const ATTRIBUTION_URL =
  'https://www.coingecko.com/en/api?utm_source=vouch&utm_medium=referral'

export function Attribution({ className }: { className?: string }) {
  return (
    <a
      href={ATTRIBUTION_URL}
      target='_blank'
      rel='noopener noreferrer'
      className={
        className ??
        'rounded-tag text-text-2 transition-colors duration-(--dur-state) hover:text-text-1 hover:underline hover:decoration-1 hover:underline-offset-2'
      }
    >
      {ATTRIBUTION_TEXT}
    </a>
  )
}
