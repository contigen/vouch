import { connection } from 'next/server'
import { auth } from '@/auth'
import { type CreatorStripProps } from '@/components/primary/CreatorStrip'
import { CreatorGate } from './CreatorGate'

/**
 * The creator strip for the drop page. Reads the session outside cached drop functions and
 * delegates to CreatorGate so a connected creator wallet sees the card even before signing in.
 */
export async function CreatorIsland({
  creator,
  ...strip
}: CreatorStripProps & { creator: string }) {
  await connection()
  let wallet: string | undefined
  try {
    wallet = (await auth())?.user?.walletAddress
  } catch {
    wallet = undefined
  }
  return (
    <CreatorGate
      creator={creator}
      sessionIsCreator={Boolean(wallet && wallet === creator)}
      {...strip}
    />
  )
}
