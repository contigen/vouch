import type { Metadata } from 'next'
import { Attribution } from '@/components/Attribution'

export const metadata: Metadata = { title: 'Privacy | Vouch' }

/** Static page: no request data, no database reads, so it prerenders at build time (R23.8). */
export default function PrivacyPage() {
  return (
    <main className='mx-auto w-full max-w-2xl flex-1 px-4 py-8'>
      <h1 className='text-2xl font-semibold'>Privacy</h1>
      <p className='mt-3'>
        Vouch checks whether a wallet looks like a real person. This page explains what that
        check reads, what we keep, and for how long.
      </p>

      <h2 className='mt-8 text-lg font-semibold'>What we read</h2>
      <p className='mt-2'>
        We read the wallet&apos;s public Solana history, using CoinGecko data. We only do this after
        you say yes.
      </p>

      <h2 className='mt-8 text-lg font-semibold'>What we store</h2>
      <p className='mt-2'>For each check we store:</p>
      <ul className='mt-2 list-disc space-y-1 pl-6'>
        <li>the wallet address and the drop it was for</li>
        <li>your score and result</li>
        <li>the steps behind the score, so it can be worked out again</li>
        <li>fingerprints and times of the data we read</li>
      </ul>
      <p className='mt-2'>
        We keep the raw data we read only for about 10 minutes, so a repeat check can reuse it.
        After that it is removed. We do not store your IP address, except in request counters.
      </p>

      <h2 className='mt-8 text-lg font-semibold'>How long we keep it</h2>
      <ul className='mt-2 list-disc space-y-1 pl-6'>
        <li>Check results: 30 days, then deleted.</li>
        <li>Results from the test simulator: 24 hours, then deleted.</li>
        <li>Request counters used to limit abuse: at most 24 hours.</li>
      </ul>

      <h2 className='mt-8 text-lg font-semibold'>Deleting your data</h2>
      <p className='mt-2'>
        Sign in and choose &quot;Delete my verification data&quot; on your Passport page. This
        deletes your stored check results, referral codes and sign-in codes within 60 seconds.
      </p>

      <h2 className='mt-8 text-lg font-semibold'>What cannot be deleted</h2>
      <p className='mt-2'>
        On-chain receipts and bonds are public and cannot be deleted. Anyone can see them on the
        blockchain.
      </p>

      <h2 className='mt-8 text-lg font-semibold'>Sharing</h2>
      <p className='mt-2'>
        We do not sell or share your wallet analysis. We do not use it for advertising or
        profiling. The only result used is the verdict for the drop you asked about. We do not load
        third-party analytics that receive wallet addresses.
      </p>

      <p className='mt-8 text-sm'>
        <Attribution />
      </p>
    </main>
  )
}
