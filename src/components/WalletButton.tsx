'use client'
import { useSyncExternalStore } from 'react'
import { WalletMultiButton } from '@solana/wallet-adapter-react-ui'

const subscribe = () => () => {}

/**
 * WalletMultiButton renders different markup on the server ("Select Wallet") and the
 * client (wallet icon). Render it only after hydration to avoid a mismatch.
 */
export function WalletButton() {
  const mounted = useSyncExternalStore(
    subscribe,
    () => true,
    () => false,
  )
  if (!mounted) {
    return (
      <div
        aria-hidden='true'
        className='h-12 w-40 rounded bg-neutral-200 dark:bg-neutral-800'
      />
    )
  }
  return <WalletMultiButton />
}
