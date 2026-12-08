import type { ReactNode } from 'react'
import { Alert, AlertDescription, AlertTitle } from '@/components/glaze/ui/alert'
import { Badge } from '@/components/glaze/ui/badge'
import { Status } from '@/components/glaze/ui/status'
import { Icon, Information } from '@/components/glaze/icon'
import { cn } from '@/lib/glaze/utils'
import { LABEL_COPY } from '@/lib/copy'
import { plainStatusInfo } from '@/lib/plain-status'
import type { Verdict } from '@/lib/policy'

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
    <div
      className={cn('flex flex-col gap-1', className)}
      data-verdict={verdict}
    >
      <p className='type-label'>
        {verdict === 'NEW_EXPLORER' ? (
          <span className='inline-flex items-baseline gap-1'>
            <Icon icon={Information} aria-hidden />
            <span>{info.text}</span>
          </span>
        ) : (
          <Status status={verdict === 'VERIFIED_HUMAN' ? 'ok' : 'warn'}>
            {info.text}
          </Status>
        )}
      </p>
      {score !== undefined && (
        <p className='type-body-sm'>
          {LABEL_COPY.scoreLabel}: <span className='font-semibold'>{score}</span>
        </p>
      )}
      <p className='type-caption text-text-2'>{LABEL_COPY.scoreAttribution}</p>
      {verdict !== 'VERIFIED_HUMAN' && !hideLimitation && (
        <Alert announce={false} className='mt-1' data-testid='limitation-note'>
          <AlertTitle>A low score is not a judgment of you</AlertTitle>
          <AlertDescription>{LABEL_COPY.limitation}</AlertDescription>
        </Alert>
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
    <span className='inline-flex items-center gap-2 type-body-sm' title={hint}>
      <Badge variant='outline'>{label}</Badge>
      {children}
    </span>
  )
}
