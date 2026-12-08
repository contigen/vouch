import { Suspense, ViewTransition } from 'react'
import { AppHeader } from '@/components/shell/AppHeader'
import { DemoBanner } from '@/components/shell/DemoBanner'
import { AppFooter } from '@/components/shell/AppFooter'

/**
 * Site shell for every page except the embeddable widget: header, optional demo banner,
 * page, footer. The banner reads chain state, so it stays inside Suspense. Header and footer
 * are static.
 */
export default function SiteLayout({ children }: LayoutProps<'/'>) {
  return (
    <>
      <AppHeader />
      <Suspense fallback={null}>
        <DemoBanner />
      </Suspense>
      <ViewTransition>
        <div className='flex flex-1 flex-col'>{children}</div>
      </ViewTransition>
      <AppFooter />
    </>
  )
}
