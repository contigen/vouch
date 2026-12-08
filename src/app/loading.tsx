import { Status } from '@/components/glaze/ui/status'

/** Minimal root route transition screen with the Vouch mark and calm running status. */
export default function RootLoading() {
  return (
    <main className='flex min-h-dvh flex-1 flex-col items-center justify-center bg-page px-5 py-12 text-text-1'>
      <div
        role='status'
        className='flex flex-col items-center gap-4'
      >
        <svg
          aria-hidden='true'
          width='28'
          height='28'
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
          Loading Vouch
        </Status>
      </div>
    </main>
  )
}
