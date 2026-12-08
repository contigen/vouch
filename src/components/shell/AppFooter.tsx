import Link from 'next/link'
import { Attribution } from '@/components/Attribution'
import { Badge } from '@/components/glaze/ui/badge'

/** Global footer on every page (R17.5, R22.1, R23.8, R26.9). No analytics. Static server component. */
export function AppFooter() {
  return (
    <footer
      data-testid='global-footer'
      className='mt-auto border-t border-line-faint bg-page'
    >
      <div className='mx-auto flex w-full max-w-256 flex-wrap items-center justify-between gap-x-4 gap-y-2 px-5 py-4 type-caption text-text-2'>
        <div className='flex flex-wrap items-center gap-x-3 gap-y-1'>
          <Attribution />
          <span aria-hidden='true' className='text-text-3'>
            ·
          </span>
          <Link
            href='/widget'
            className='rounded-tag text-text-2 transition-colors duration-(--dur-state) hover:text-text-1 hover:underline hover:decoration-1 hover:underline-offset-2'
          >
            Widget
          </Link>
          <span aria-hidden='true' className='text-text-3'>
            ·
          </span>
          <Link
            href='/privacy'
            className='rounded-tag text-text-2 transition-colors duration-(--dur-state) hover:text-text-1 hover:underline hover:decoration-1 hover:underline-offset-2'
          >
            Privacy
          </Link>
        </div>
        <div className='flex items-center gap-3'>
          <span
            aria-hidden='true'
            className='hidden type-caption text-text-3 md:inline'
          >
            connect → verify → claim → cashback
          </span>
          <Badge data-testid='devnet-indicator'>Devnet test funds</Badge>
        </div>
      </div>
    </footer>
  )
}
