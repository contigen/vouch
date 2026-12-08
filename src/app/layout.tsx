import type { Metadata } from 'next'
import { Geist, Geist_Mono } from 'next/font/google'
import '@/components/glaze/styles.css'
import 'sileo/styles.css'
import './globals.css'
import { GlazePortalProvider } from '@/lib/glaze/portal'
import { VouchToaster } from '@/components/shell/VouchToaster'
import { SolanaProviders } from '@/components/SolanaProviders'
import { ThemeScript } from '@/components/shell/ThemeScript'

const geistSans = Geist({
  variable: '--font-geist-sans',
  subsets: ['latin'],
})

const geistMono = Geist_Mono({
  variable: '--font-geist-mono',
  subsets: ['latin'],
})

function appOrigin(): URL {
  const raw =
    process.env.NEXT_PUBLIC_APP_URL ??
    (process.env.VERCEL_PROJECT_PRODUCTION_URL
      ? `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}`
      : 'http://localhost:3000')
  return new URL(raw)
}

export const metadata: Metadata = {
  metadataBase: appOrigin(),
  title: 'Vouch',
  description:
    'Human-verified drops on Solana Devnet. Onchain & market data powered by CoinGecko API',
}

export default function RootLayout({ children }: LayoutProps<'/'>) {
  return (
    <html
      lang='en'
      className={`${geistSans.variable} ${geistMono.variable} h-full antialiased`}
      suppressHydrationWarning
    >
      <head>
        <link
          rel='preload'
          href='/fonts/glaze/PPNeueMontreal-Regular.otf'
          as='font'
          type='font/otf'
          crossOrigin='anonymous'
        />
        <ThemeScript />
      </head>
      <body className='glaze min-h-full flex flex-col' suppressHydrationWarning>
        <GlazePortalProvider>
          <SolanaProviders>{children}</SolanaProviders>
          <VouchToaster />
        </GlazePortalProvider>
      </body>
    </html>
  )
}
