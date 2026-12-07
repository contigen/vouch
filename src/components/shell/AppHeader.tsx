import Link from 'next/link'
import { Button } from '@/components/glaze/ui/button'
import { WalletButton } from '@/components/WalletButton'

/** Main navigation. Passport was unreachable from the UI before the header existed. */
export const NAV_LINKS = [
  { href: '/', label: 'Drops' },
  { href: '/create', label: 'Create' },
  { href: '/passport', label: 'Passport' },
] as const

/**
 * Header for every page except the embeddable widget. It is static: it never reads the
 * session on the server (Cache Components), and the wallet control decides on the client.
 * On a phone the links drop to their own row under the brand and the wallet control.
 */
export function AppHeader() {
  return (
    <header
      data-testid='app-header'
      className='border-b border-line-faint bg-page'
    >
      <div className='mx-auto flex w-full max-w-3xl flex-wrap items-center gap-x-3 gap-y-2 p-4'>
        <Link
          href='/'
          className='type-heading me-auto rounded-pill px-1 font-semibold text-text-1'
        >
          Vouch
        </Link>
        <nav
          aria-label='Main'
          className='order-last flex w-full items-center gap-1 sm:order-none sm:w-auto'
        >
          {NAV_LINKS.map(link => (
            <Button
              key={link.href}
              variant='ghost'
              render={<Link href={link.href} />}
              nativeButton={false}
            >
              {link.label}
            </Button>
          ))}
        </nav>
        <WalletButton />
      </div>
    </header>
  )
}
