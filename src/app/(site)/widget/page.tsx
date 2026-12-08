import type { Metadata } from 'next'
import { WidgetPreview } from '@/components/primary/WidgetPreview'

export const metadata: Metadata = {
  title: 'Embeddable widget | Vouch',
  description:
    'Add Vouch human verification to any external website with a cookieless iframe and server-side token confirmation.',
}

export default function WidgetPage() {
  return (
    <main className='mx-auto flex w-full max-w-256 flex-1 flex-col gap-10 px-5 py-10'>
      <header className='flex flex-col gap-3 border-b border-line-faint pb-6'>
        <div className='flex flex-wrap items-baseline justify-between gap-2'>
          <h1 className='type-title text-text-1'>
            Embeddable reputation widget
          </h1>
          <p className='type-caption text-text-2'>
            register → embed → check → confirm
          </p>
        </div>
        <p className='type-body max-w-measure text-text-2'>
          Let visitors prove they are real people right on your site. No cookies
          required across sites, and your server confirms each one-use result.
        </p>
      </header>
      <WidgetPreview />
    </main>
  )
}
