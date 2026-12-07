import type { ReactNode } from 'react'
import { LABEL_COPY } from '@/lib/copy'
import { plainStatusInfo, type PlainStatusIcon } from '@/lib/plain-status'
import type { Verdict } from '@/lib/policy'

function Icon({ name }: { name: PlainStatusIcon }) {
  const common = {
    width: 20,
    height: 20,
    viewBox: '0 0 24 24',
    fill: 'none',
    stroke: 'currentColor',
    strokeWidth: 2,
    strokeLinecap: 'round' as const,
    strokeLinejoin: 'round' as const,
    'aria-hidden': true,
    focusable: false,
  }
  if (name === 'check-circle') {
    return (
      <svg {...common}>
        <circle cx='12' cy='12' r='9' />
        <path d='m8 12 3 3 5-6' />
      </svg>
    )
  }
  if (name === 'compass') {
    return (
      <svg {...common}>
        <circle cx='12' cy='12' r='9' />
        <path d='m15.5 8.5-2 5-5 2 2-5z' />
      </svg>
    )
  }
  return (
    <svg {...common}>
      <path d='M12 3 5 6v5c0 4.5 3 8 7 10 4-2 7-5.5 7-10V6z' />
    </svg>
  )
}

export interface ScoreBadgeProps {
  verdict: Verdict
  /** Optional score, shown as a number next to the statement. */
  score?: number
  /** Hide the limitation notice (it is shown for any result other than Verified Human). */
  hideLimitation?: boolean
  className?: string
}

/** Verdict with icon and text (never colour alone), the Vouch-calculated statement and the limitation notice. */
export function ScoreBadge({
  verdict,
  score,
  hideLimitation,
  className,
}: ScoreBadgeProps) {
  const info = plainStatusInfo(verdict)
  return (
    <div className={className} data-verdict={verdict}>
      <p className='flex items-center gap-2 font-medium'>
        <Icon name={info.icon} />
        <span>{info.text}</span>
      </p>
      {score !== undefined && (
        <p className='text-sm'>
          {LABEL_COPY.scoreLabel}:{' '}
          <span className='font-semibold'>{score}</span>
        </p>
      )}
      <p className='text-sm'>{LABEL_COPY.scoreAttribution}</p>
      {verdict !== 'VERIFIED_HUMAN' && !hideLimitation && (
        <p className='text-sm'>{LABEL_COPY.limitation}</p>
      )}
    </div>
  )
}

export type NetworkKind = 'history' | 'testFunds'

/** Label that tells mainnet history from devnet test funds where the difference matters (R26.5, R31.5). */
export function NetworkLabel({
  kind,
  children,
}: {
  kind: NetworkKind
  children?: ReactNode
}) {
  const label =
    kind === 'history' ? LABEL_COPY.networkHistory : LABEL_COPY.networkTestFunds
  const hint =
    kind === 'history'
      ? LABEL_COPY.networkHistoryHint
      : LABEL_COPY.networkTestFundsHint
  return (
    <span className='inline-flex items-center gap-2 text-sm' title={hint}>
      <span className='rounded border px-2 py-0.5 font-medium'>{label}</span>
      {children}
    </span>
  )
}
