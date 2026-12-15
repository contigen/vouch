'use client'
import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react'
import { useRouter } from 'next/navigation'
import { signOut } from 'next-auth/react'
import { useWallet } from '@solana/wallet-adapter-react'
import { sileo } from 'sileo'
import { Button } from '@/components/glaze/ui/button'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLinkItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/glaze/ui/dropdown-menu'
import { Skeleton } from '@/components/glaze/ui/skeleton'
import { WalletFace } from '@/components/WalletFace'
import { WalletPicker } from '@/components/shell/WalletPicker'
import { sessionWallet, signInWithWallet } from '@/lib/claim-client'
import { WALLET_COPY } from '@/lib/copy'
import { shortAddress } from '@/lib/short-address'

const subscribe = () => () => {}

/**
 * The wallet control. Disconnected: a "Connect wallet" button that opens the picker and
 * immediately completes Sign-In With Solana so connecting signs the user in as one flow.
 * Connected: a menu with the short address, "Your passport" and "Disconnect" (which signs
 * out of the session too). The widget hides the passport link and skips app sessions.
 */
export function WalletButton({ showPassport = true }: { showPassport?: boolean }) {
  const router = useRouter()
  const mounted = useSyncExternalStore(
    subscribe,
    () => true,
    () => false,
  )
  const { publicKey, connected, signMessage, disconnect } = useWallet()
  const [open, setOpen] = useState(false)
  const [signingIn, setSigningIn] = useState(false)
  const pendingSignInRef = useRef(false)

  const finishSignIn = useCallback(
    async (address: string) => {
      setSigningIn(true)
      try {
        const current = await sessionWallet()
        if (current === address) {
          router.refresh()
          return
        }
        if (!signMessage) {
          await disconnect().catch(() => undefined)
          sileo.error({
            title: "This wallet can't sign messages yet. Try another wallet.",
          })
          return
        }
        const err = await signInWithWallet(address, signMessage)
        if (err) {
          await disconnect().catch(() => undefined)
          sileo.error({ title: err })
          return
        }
        router.refresh()
      } finally {
        setSigningIn(false)
      }
    },
    [signMessage, disconnect, router],
  )

  useEffect(() => {
    if (!pendingSignInRef.current || !showPassport || !connected || !publicKey)
      return
    pendingSignInRef.current = false
    const address = publicKey.toBase58()
    const timer = setTimeout(() => {
      void finishSignIn(address)
    }, 0)
    return () => clearTimeout(timer)
  }, [showPassport, connected, publicKey, finishSignIn])

  const handleConnected = () => {
    if (!showPassport) return
    if (connected && publicKey) {
      pendingSignInRef.current = false
      void finishSignIn(publicKey.toBase58())
    } else {
      pendingSignInRef.current = true
    }
  }

  const handleDisconnect = async () => {
    pendingSignInRef.current = false
    if (showPassport) {
      await signOut({ redirect: false }).catch(() => undefined)
    }
    await disconnect().catch(() => undefined)
    if (showPassport) router.refresh()
  }

  if (!mounted) {
    return <Skeleton aria-hidden='true' className='h-(--control) w-32 rounded-pill' />
  }

  if (connected && publicKey) {
    const address = publicKey.toBase58()
    return (
      <DropdownMenu>
        <DropdownMenuTrigger
          render={
            <Button
              variant='secondary'
              pending={signingIn}
              pendingLabel='Signing in'
            />
          }
        >
          <WalletFace address={address} size={18} />
          <span className='type-code'>{shortAddress(address)}</span>
        </DropdownMenuTrigger>
        <DropdownMenuContent align='end'>
          {showPassport && (
            <DropdownMenuLinkItem href='/passport'>
              {WALLET_COPY.passport}
            </DropdownMenuLinkItem>
          )}
          {showPassport && <DropdownMenuSeparator />}
          <DropdownMenuItem onClick={() => void handleDisconnect()}>
            {WALLET_COPY.disconnect}
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
    )
  }

  return (
    <>
      <Button variant='secondary' onClick={() => setOpen(true)}>
        {WALLET_COPY.connect}
      </Button>
      <WalletPicker
        open={open}
        onOpenChange={setOpen}
        onConnected={handleConnected}
      />
    </>
  )
}
