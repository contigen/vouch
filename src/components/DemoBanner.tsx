import { cacheLife } from 'next/cache'
import { fetchConfig } from '@/lib/program-client'
import { getConnection } from '@/lib/solana-server'

/**
 * Reads `demo_mode` from the on-chain Program_Config. Cached for 60 seconds so page renders
 * do not hit the public Devnet RPC (it returns 429 under load). An RPC failure returns false
 * quietly; that result is cached for the same short window.
 */
async function getDemoMode(): Promise<boolean> {
  'use cache'
  cacheLife({ stale: 60, revalidate: 60, expire: 300 })
  try {
    const config = await fetchConfig(getConnection())
    return config?.demoMode === true
  } catch {
    return false
  }
}

/**
 * Persistent banner shown while the on-chain Program_Config `demo_mode` is true (R12.6).
 * The value comes from chain, never from a request parameter, cookie, or header, so a
 * visitor cannot turn the banner on or off.
 */
export async function DemoBanner() {
  const demoMode = await getDemoMode()
  if (!demoMode) return null
  return (
    <div
      role='status'
      data-testid='demo-banner'
      className='sticky top-0 z-50 w-full bg-amber-400 px-4 py-2 text-center text-sm font-medium text-black'
    >
      Demo mode is active. Bonds can be refunded early.
    </div>
  )
}
