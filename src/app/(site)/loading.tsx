import { Card, CardContent } from '@/components/glaze/ui/card'
import { Skeleton, SkeletonText } from '@/components/glaze/ui/skeleton'
import { Status } from '@/components/glaze/ui/status'

/**
 * Architectural loading state for primary site routes: calm top hairline status
 * paired with quiet ledger skeleton rows matching the Glaze x Flux page geometry.
 */
export default function SiteLoading() {
  return (
    <main className='mx-auto flex w-full max-w-256 flex-1 flex-col gap-10 px-5 py-10'>
      <div
        role='status'
        className='flex items-center justify-between border-b border-line-faint pb-4'
      >
        <div className='flex items-center gap-2.5'>
          <svg
            aria-hidden='true'
            width='16'
            height='16'
            viewBox='0 0 18 18'
            fill='none'
            className='text-text-1'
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
          <Status status='running' size='sm'>
            Loading page
          </Status>
        </div>
        <span aria-hidden='true' className='type-caption text-text-3'>
          connect → verify → claim → cashback
        </span>
      </div>

      <div aria-hidden='true' className='flex flex-col gap-4'>
        <SkeletonText type='heading' className='max-w-md' />
        <SkeletonText type='body' lines={2} className='max-w-measure' />
      </div>

      <Card aria-hidden='true'>
        <CardContent flush>
          {[0, 1, 2].map(i => (
            <div
              key={i}
              className='rule-row flex items-center justify-between gap-4 px-4 py-4'
            >
              <div className='flex flex-1 flex-col gap-2'>
                <Skeleton className='h-4 w-48 rounded-tag' />
                <Skeleton className='h-3 w-72 rounded-tag' />
              </div>
              <Skeleton className='h-6 w-20 rounded-pill' />
            </div>
          ))}
        </CardContent>
      </Card>
    </main>
  )
}
