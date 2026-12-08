'use client'

import Link from 'next/link'
import { usePathname } from 'next/navigation'
import { Button } from '@/components/glaze/ui/button'

export interface NavLinkItem {
  readonly href: string
  readonly label: string
}

function isActive(pathname: string | null, href: string): boolean {
  if (!pathname) return false
  if (href === '/') return pathname === '/' || pathname.startsWith('/drop/')
  return pathname === href || pathname.startsWith(`${href}/`)
}

/** Main navigation bar links with a subtle Glaze flat pill on the current section. */
export function NavLinks({ links }: { links: ReadonlyArray<NavLinkItem> }) {
  const pathname = usePathname()
  return (
    <nav
      aria-label='Main'
      className='order-last flex w-full items-center gap-1 sm:order-none sm:w-auto'
    >
      {links.map(link => {
        const active = isActive(pathname, link.href)
        return (
          <Button
            key={link.href}
            variant={active ? 'secondary' : 'ghost'}
            size='sm'
            render={<Link href={link.href} />}
            nativeButton={false}
            aria-current={active ? 'page' : undefined}
          >
            {link.label}
          </Button>
        )
      })}
    </nav>
  )
}
