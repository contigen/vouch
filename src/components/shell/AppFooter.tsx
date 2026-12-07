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
      <div className='mx-auto flex w-full max-w-3xl flex-wrap items-center justify-center gap-x-4 gap-y-2 p-4 type-caption text-text-2'>
        <Attribution />
        <Link
          href='/privacy'
          className='rounded-tag underline decoration-1 underline-offset-2 hover:text-text-1'
        >
          Privacy
        </Link>
        <Badge data-testid='devnet-indicator'>Devnet test funds</Badge>
      </div>
    </footer>
  )
}
