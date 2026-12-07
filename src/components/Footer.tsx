import Link from 'next/link'
import { Attribution } from '@/components/Attribution'

/** Global footer on every page (R17.5, R22.1, R23.8, R26.9). No analytics. */
export function Footer() {
  return (
    <footer
      data-testid='global-footer'
      className='mt-auto flex flex-wrap items-center justify-center gap-x-4 gap-y-1 border-t border-neutral-200 px-4 py-4 text-xs text-neutral-700'
    >
      <Attribution />
      <Link href='/privacy' className='underline'>
        Privacy
      </Link>
      <span data-testid='devnet-indicator'>Devnet test funds</span>
    </footer>
  )
}
