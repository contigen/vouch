'use client'

import { useWallet } from '@solana/wallet-adapter-react'
import {
  CreatorStrip,
  type CreatorStripProps,
} from '@/components/primary/CreatorStrip'

export interface CreatorGateProps extends CreatorStripProps {
  creator: string
  sessionIsCreator: boolean
}

/**
 * Renders the creator strip when the connected browser wallet matches the drop creator,
 * falling back to the server SIWS session when no browser wallet is connected yet.
 */
export function CreatorGate({
  creator,
  sessionIsCreator,
  ...strip
}: CreatorGateProps) {
  const { publicKey } = useWallet()
  const isCreator = publicKey
    ? publicKey.toBase58() === creator
    : sessionIsCreator
  if (!isCreator) return null
  return <CreatorStrip {...strip} />
}
