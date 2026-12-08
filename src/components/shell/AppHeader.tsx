import { Suspense } from 'react'
import Link from 'next/link'
import { Button } from '@/components/glaze/ui/button'
import { WalletButton } from '@/components/WalletButton'
import { NavLinks } from './NavLinks'
import { ThemeToggle } from './ThemeToggle'

/** Main navigation. Passport was unreachable from the UI before the header existed. */
export const NAV_LINKS = [
  { href: '/', label: 'Drops' },
  { href: '/create', label: 'Create' },
  { href: '/passport', label: 'Passport' },
] as const

/** Minimal monochrome geometric Vouch mark (no tinted tile). */
function VouchMark() {
  return (
    <svg
      aria-hidden='true'
      width='18'
      height='18'
      viewBox='0 0 18 18'
      fill='none'
      className='shrink-0 text-text-1'
    >
      <path
        d='M3.25 4.25L7.9 13.75L14.75 4.25'
        stroke='currentColor'
        strokeWidth='1.75'
        strokeLinecap='round'
        strokeLinejoin='round'
      />
      <path
        d='M10.8 4.25L7.9 8.6'
        stroke='currentColor'
        strokeWidth='1.4'
        strokeLinecap='round'
        opacity='0.45'
      />
    </svg>
  )
}

/** Static fallback nav rendered during prerendering before client pathname hydrates. */
function StaticNavLinks() {
  return (
    <nav
      aria-label='Main'
      className='order-last flex w-full items-center gap-1 sm:order-none sm:w-auto'
    >
      {NAV_LINKS.map(link => (
        <Button
          key={link.href}
          variant='ghost'
          size='sm'
          render={<Link href={link.href} />}
          nativeButton={false}
        >
          {link.label}
        </Button>
      ))}
    </nav>
  )
}

/**
 * Header for every page except the embeddable widget. It is static: it never reads the
 * session on the server (Cache Components), and the wallet control decides on the client.
 * On a phone the links drop to their own row under the brand and the wallet control.
 */
export function AppHeader() {
  return (
    <header
      data-testid='app-header'
      className='sticky top-0 z-(--z-sticky) border-b border-line-faint bg-page'
    >
      <div className='mx-auto flex w-full max-w-256 flex-wrap items-center gap-x-3 gap-y-2 px-5 py-3'>
        <Link
          href='/'
          className='type-heading-sm me-auto inline-flex items-center gap-2 rounded-pill px-1 text-text-1'
        >
          <VouchMark />
          <span>Vouch</span>
        </Link>
        <Suspense fallback={<StaticNavLinks />}>
          <NavLinks links={NAV_LINKS} />
        </Suspense>
        <div className='flex items-center gap-1.5'>
          <ThemeToggle />
          <WalletButton />
        </div>
      </div>
    </header>
  )
}
