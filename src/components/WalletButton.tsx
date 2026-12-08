'use client'
import { useState, useSyncExternalStore } from 'react'
import { useWallet } from '@solana/wallet-adapter-react'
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
import { WALLET_COPY } from '@/lib/copy'
import { shortAddress } from '@/lib/short-address'

const subscribe = () => () => {}

/**
 * The wallet control. Disconnected: a "Connect wallet" button that opens the picker.
 * Connected: a menu with the short address, "Your passport" and "Disconnect". The widget
 * hides the passport link because it runs inside a host page.
 *
 * Wallet state differs between the server and the client, so the control renders only
 * after hydration to avoid a mismatch.
 */
export function WalletButton({ showPassport = true }: { showPassport?: boolean }) {
  const mounted = useSyncExternalStore(
    subscribe,
    () => true,
    () => false,
  )
  const { publicKey, connected, disconnect } = useWallet()
  const [open, setOpen] = useState(false)

  if (!mounted) {
    return <Skeleton aria-hidden='true' className='h-(--control) w-32 rounded-pill' />
  }

  if (connected && publicKey) {
    const address = publicKey.toBase58()
    return (
      <DropdownMenu>
        <DropdownMenuTrigger render={<Button variant='secondary' />}>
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
          <DropdownMenuItem onClick={() => void disconnect()}>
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
      <WalletPicker open={open} onOpenChange={setOpen} />
    </>
  )
}
