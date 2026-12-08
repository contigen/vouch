import type { Metadata } from 'next'
import Link from 'next/link'
import { Attribution } from '@/components/Attribution'
import { Button } from '@/components/glaze/ui/button'
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/glaze/ui/table'

export const metadata: Metadata = { title: 'Privacy | Vouch' }

const RETENTION: ReadonlyArray<{ what: string; howLong: string }> = [
  { what: 'Check results', howLong: '30 days, then deleted' },
  {
    what: 'Results from the test simulator',
    howLong: '24 hours, then deleted',
  },
  { what: 'Request counters used to limit abuse', howLong: 'At most 24 hours' },
]

/** Static page: no request data, no database reads, so it prerenders at build time (R23.8). */
export default function PrivacyPage() {
  return (
    <main className='mx-auto flex w-full max-w-3xl flex-1 flex-col gap-8 px-4 py-8'>
      <header className='flex max-w-measure flex-col gap-3'>
        <h1 className='type-title'>Privacy</h1>
        <p className='type-body text-text-2'>
          Vouch checks whether a wallet looks like a real person. This page
          explains what that check reads, what we keep, and for how long.
        </p>
      </header>

      <section
        aria-labelledby='privacy-read'
        className='flex max-w-measure flex-col gap-2'
      >
        <h2 id='privacy-read' className='type-heading'>
          What we read
        </h2>
        <p className='type-body'>
          We read the wallet&apos;s public Solana history, using CoinGecko data.
          We only do this after you say yes.
        </p>
      </section>

      <section
        aria-labelledby='privacy-store'
        className='flex max-w-measure flex-col gap-2'
      >
        <h2 id='privacy-store' className='type-heading'>
          What we store
        </h2>
        <p className='type-body'>For each check we store:</p>
        <ul className='type-body flex list-disc flex-col gap-1 ps-6'>
          <li>the wallet address and the drop it was for</li>
          <li>your score and result</li>
          <li>the steps behind the score, so it can be worked out again</li>
          <li>fingerprints and times of the data we read</li>
        </ul>
        <p className='type-body'>
          We keep the raw data we read only for about 10 minutes, so a repeat
          check can reuse it. After that it is removed. We do not store your IP
          address, except in request counters.
        </p>
      </section>

      <section aria-labelledby='privacy-keep' className='flex flex-col gap-3'>
        <h2 id='privacy-keep' className='type-heading'>
          How long we keep it
        </h2>
        <Table aria-label='How long we keep each kind of data'>
          <TableHeader>
            <TableRow>
              <TableHead>What</TableHead>
              <TableHead>How long</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {RETENTION.map(row => (
              <TableRow key={row.what}>
                <TableCell className='whitespace-normal'>{row.what}</TableCell>
                <TableCell className='whitespace-normal'>{row.howLong}</TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </section>

      <section
        aria-labelledby='privacy-delete'
        className='flex max-w-measure flex-col gap-3'
      >
        <h2 id='privacy-delete' className='type-heading'>
          Deleting your data
        </h2>
        <p className='type-body'>
          Sign in and choose &quot;Delete my verification data&quot; on your
          Passport page. This deletes your stored check results, referral codes
          and sign-in codes within 60 seconds.
        </p>
        <div>
          <Button
            render={<Link href='/passport' />}
            nativeButton={false}
            variant='secondary'
            size='sm'
          >
            Delete my data in your passport
          </Button>
        </div>
      </section>

      <section
        aria-labelledby='privacy-onchain'
        className='flex max-w-measure flex-col gap-2'
      >
        <h2 id='privacy-onchain' className='type-heading'>
          What cannot be deleted
        </h2>
        <p className='type-body'>
          On-chain receipts and bonds are public and cannot be deleted. Anyone
          can see them on the blockchain.
        </p>
      </section>

      <section
        aria-labelledby='privacy-sharing'
        className='flex max-w-measure flex-col gap-2'
      >
        <h2 id='privacy-sharing' className='type-heading'>
          Sharing
        </h2>
        <p className='type-body'>
          We do not sell or share your wallet analysis. We do not use it for
          advertising or profiling. The only result used is the verdict for the
          drop you asked about. We do not load third-party analytics that
          receive wallet addresses.
        </p>
      </section>

      <p className='type-body-sm text-text-2'>
        <Attribution />
      </p>
    </main>
  )
}
