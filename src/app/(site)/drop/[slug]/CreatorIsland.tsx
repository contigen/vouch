import { connection } from 'next/server'
import { auth } from '@/auth'
import {
  CreatorStrip,
  type CreatorStripProps,
} from '@/components/primary/CreatorStrip'

/**
 * The creator strip for the drop page. It reads the session, so the page renders it inside its own
 * Suspense boundary and never inside the cached drop functions. Everyone but the creator gets nothing.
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
    return null
  }
  if (!wallet || wallet !== creator) return null
  return <CreatorStrip {...strip} />
}
