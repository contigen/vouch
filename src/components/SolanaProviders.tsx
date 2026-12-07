'use client'

import { useEffect, useMemo, useRef, type ReactNode } from 'react'
import {
  ConnectionProvider,
  WalletProvider,
  useWallet,
} from '@solana/wallet-adapter-react'
import { WalletModalProvider } from '@solana/wallet-adapter-react-ui'
import '@solana/wallet-adapter-react-ui/styles.css'

import { signOutAction } from '@/app/actions'
import { proxyEndpoint } from '@/lib/rpc-proxy'

/** Public Devnet websocket. Subscriptions are unused (the client polls); this stops web3.js deriving a ws URL from the proxy. */
const WS_ENDPOINT = 'wss://api.devnet.solana.com'
const CONNECTION_CONFIG = { commitment: 'confirmed', disableRetryOnRateLimit: true, wsEndpoint: WS_ENDPOINT } as const

/** Signs the user out when a previously connected wallet disconnects (R1.8). */
function DisconnectSignOut() {
  const { connected } = useWallet()
  const wasConnected = useRef(false)
  useEffect(() => {
    if (connected) {
      wasConnected.current = true
    } else if (wasConnected.current) {
      wasConnected.current = false
      void signOutAction()
    }
  }, [connected])
  return null
}
/**
 * Wraps the app in the Solana wallet context. The wallet list is empty on purpose:
 * Wallet Standard wallets register themselves and are detected automatically.
 */
export function SolanaProviders({ children }: { children: ReactNode }) {
  // Same-origin proxy: the upstream URL and API key stay on the server. web3.js needs an absolute URL.
  const endpoint = proxyEndpoint(typeof window === 'undefined' ? 'http://localhost:3000' : window.location.origin)
  const wallets = useMemo(() => [], [])
  return (
    <ConnectionProvider endpoint={endpoint} config={CONNECTION_CONFIG}>
      <WalletProvider wallets={wallets} autoConnect>
        <WalletModalProvider>
          <DisconnectSignOut />
          {children}
        </WalletModalProvider>
      </WalletProvider>
    </ConnectionProvider>
  )
}
