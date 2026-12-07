import { Suspense } from 'react'
import type { Metadata } from 'next'
import { Alert, AlertTitle } from '@/components/glaze/ui/alert'
import { WidgetEmbed } from '@/components/primary/WidgetEmbed'
import { prisma } from '@/lib/prisma'
import { normalizeOrigin, originAllowed } from '@/lib/widget'

export const metadata: Metadata = {
  title: 'Vouch reputation',
  robots: { index: false, follow: false },
}

type SearchParams = Promise<Record<string, string | string[] | undefined>>

function first(v: string | string[] | undefined): string {
  return (Array.isArray(v) ? v[0] : v) ?? ''
}

/**
 * Reads the request, so it sits inside Suspense (Cache Components). It fails closed: an
 * unknown site, a missing host origin, or a host origin that is not registered for the site
 * renders no wallet controls. The per-site `frame-ancestors` header is set in src/proxy.ts.
 */
async function EmbedContent({ searchParams }: { searchParams: SearchParams }) {
  const params = await searchParams
  const siteKey = first(params.site)
  const hostOrigin = normalizeOrigin(first(params.origin))

  const site =
    siteKey && siteKey.length <= 64
      ? await prisma.reputationSite
          .findUnique({
            where: { siteKey },
            select: { siteKey: true, allowedOrigins: true },
          })
          .catch(() => null)
      : null

  if (!site || !hostOrigin || !originAllowed(hostOrigin, site.allowedOrigins)) {
    return (
      <div className='mx-auto w-full max-w-sm p-2'>
        <Alert status='warn'>
          <AlertTitle>This widget is not set up for this site.</AlertTitle>
        </Alert>
      </div>
    )
  }
  return <WidgetEmbed siteKey={site.siteKey} hostOrigin={hostOrigin} />
}

export default function WidgetEmbedPage(props: { searchParams: SearchParams }) {
  return (
    <main className='flex flex-1 items-start justify-center text-text-1'>
      <Suspense fallback={null}>
        <EmbedContent searchParams={props.searchParams} />
      </Suspense>
    </main>
  )
}
