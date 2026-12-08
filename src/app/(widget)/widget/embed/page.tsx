import { Suspense } from 'react'
import type { Metadata } from 'next'
import {
  Alert,
  AlertDescription,
  AlertTitle,
} from '@/components/glaze/ui/alert'
import {
  Card,
  CardAction,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardMeta,
  CardTitle,
} from '@/components/glaze/ui/card'
import { Skeleton, SkeletonText } from '@/components/glaze/ui/skeleton'
import { Status } from '@/components/glaze/ui/status'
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

function VouchMark() {
  return (
    <svg
      aria-hidden='true'
      width='16'
      height='16'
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
      <div className='mx-auto w-full max-w-sm p-3'>
        <Card role='group' aria-labelledby='widget-unconfigured-title'>
          <CardHeader>
            <CardTitle
              id='widget-unconfigured-title'
              className='flex items-center gap-1.5'
            >
              <VouchMark />
              <span>Vouch</span>
            </CardTitle>
            <CardDescription>Reputation check</CardDescription>
            <CardAction>
              <Status status='warn' size='sm'>
                Not active
              </Status>
            </CardAction>
          </CardHeader>
          <CardContent>
            <Alert status='warn' announce={false}>
              <AlertTitle>This widget is not set up for this site.</AlertTitle>
              <AlertDescription>
                The site key or page origin is missing or not registered.
              </AlertDescription>
            </Alert>
          </CardContent>
          <CardContent flush>
            <p className='px-3 py-2.5 type-caption text-text-2'>
              Register your site key and allowed origin with Vouch before
              embedding this widget.
            </p>
          </CardContent>
          <CardFooter>
            <CardMeta>Vouch reputation widget</CardMeta>
          </CardFooter>
        </Card>
      </div>
    )
  }
  return <WidgetEmbed siteKey={site.siteKey} hostOrigin={hostOrigin} />
}

function WidgetEmbedFallback() {
  return (
    <div role='status' className='mx-auto w-full max-w-sm p-3'>
      <span className='sr-only'>Loading Vouch widget</span>
      <Card aria-hidden='true'>
        <CardHeader>
          <SkeletonText type='label' />
          <SkeletonText type='body' />
        </CardHeader>
        <CardContent className='flex flex-col gap-2.5'>
          <Skeleton className='h-9 w-full rounded-pill' />
          <Skeleton className='h-10 w-full rounded-pill' />
        </CardContent>
      </Card>
    </div>
  )
}

export default function WidgetEmbedPage(props: { searchParams: SearchParams }) {
  return (
    <main className='flex min-h-dvh flex-1 items-center justify-center bg-page p-2 text-text-1'>
      <Suspense fallback={<WidgetEmbedFallback />}>
        <EmbedContent searchParams={props.searchParams} />
      </Suspense>
    </main>
  )
}
