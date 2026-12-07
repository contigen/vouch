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
      className={className ?? 'underline'}
    >
      {ATTRIBUTION_TEXT}
    </a>
  )
}
