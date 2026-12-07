import type { Metadata } from 'next'
import { Geist, Geist_Mono } from 'next/font/google'
import './globals.css'
import { Suspense } from 'react'
import { SolanaProviders } from '@/components/SolanaProviders'
import { DemoBanner } from '@/components/DemoBanner'
import { Footer } from '@/components/Footer'

const geistSans = Geist({
  variable: '--font-geist-sans',
  subsets: ['latin'],
})

const geistMono = Geist_Mono({
  variable: '--font-geist-mono',
  subsets: ['latin'],
})

export const metadata: Metadata = {
  title: 'Vouch',
  description:
    'Human-verified drops on Solana Devnet. Onchain & market data powered by CoinGecko API',
}

export default function RootLayout({ children }: LayoutProps<'/'>) {
  return (
    <html
      lang='en'
      className={`${geistSans.variable} ${geistMono.variable} h-full antialiased`}
    >
      <body className='min-h-full flex flex-col' suppressHydrationWarning>
        <Suspense fallback={null}>
          <DemoBanner />
        </Suspense>
        <SolanaProviders>{children}</SolanaProviders>
        <Footer />
      </body>
    </html>
  )
}
