import type { Metadata } from 'next'
import { AgentsConnect } from '@/components/primary/AgentsConnect'

export const metadata: Metadata = {
  title: 'Use with AI | Vouch',
  description:
    'Use Vouch inside Claude, ChatGPT, Antigravity, or Cursor to browse anti-bot drops, check wallet authenticity, and verify Vouch Passes.',
}

/**
 * Static consumer route for connecting preferred AI assistants to Vouch's
 * MCP App views and real-time MCP Events feed.
 */
export default function AiPage() {
  const defaultOrigin =
    process.env.NEXT_PUBLIC_APP_URL ??
    (process.env.VERCEL_PROJECT_PRODUCTION_URL
      ? `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}`
      : 'http://localhost:3000')

  return (
    <main className='mx-auto flex w-full max-w-256 flex-1 flex-col gap-10 px-5 py-12'>
      <header className='flex flex-col gap-3 border-b border-line-faint pb-6'>
        <div className='flex flex-wrap items-baseline justify-between gap-2'>
          <h1 className='type-title text-text-1'>Use Vouch in your AI</h1>
          <span className='mono type-caption text-text-3'>
            connect → ask → verify → claim
          </span>
        </div>
        <p className='type-body max-w-measure text-text-2'>
          Connect Claude, ChatGPT, Antigravity, or Cursor to check wallet
          reputation, browse live drops, and inspect Vouch Passes right inside
          your chat, with zero sign-up or API keys.
        </p>
      </header>
      <AgentsConnect defaultOrigin={defaultOrigin} />
    </main>
  )
}
