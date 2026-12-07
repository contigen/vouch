import { cacheLife } from 'next/cache'
import { Alert, AlertDescription } from '@/components/glaze/ui/alert'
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
    <div className='sticky top-0 z-(--z-sticky) w-full bg-page'>
      <div className='mx-auto w-full max-w-3xl px-4 pt-3'>
        <Alert status='warn' role='status' data-testid='demo-banner'>
          <AlertDescription>
            Demo mode is active. Bonds can be refunded early.
          </AlertDescription>
        </Alert>
      </div>
    </div>
  )
}
