'use client'

import { Facehash } from 'facehash'
import { cn } from '@/lib/glaze/utils'

export interface WalletFaceProps {
  /** Deterministic seed (wallet address or public id). */
  address: string
  /** Pixel size of the avatar. */
  size?: number
  /** Enable subtle periodic blinking on featured identity views (Passport). */
  blink?: boolean
  className?: string
}

/**
 * Deterministic monochrome identity portrait for a wallet address, built on Facehash
 * using Glaze surface and ink tokens so it adapts cleanly across light and dark themes.
 */
export function WalletFace({
  address,
  size = 20,
  blink = false,
  className,
}: WalletFaceProps) {
  return (
    <span
      aria-hidden='true'
      className={cn(
        'inline-flex shrink-0 overflow-hidden rounded-pill border border-line',
        className,
      )}
    >
      <Facehash
        name={address}
        size={size}
        variant='solid'
        colorClasses={['bg-field text-text-1']}
        intensity3d='subtle'
        showInitial={false}
        enableBlink={blink}
        interactive={false}
      />
    </span>
  )
}
