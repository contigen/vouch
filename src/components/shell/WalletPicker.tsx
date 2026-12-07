'use client'
import { useEffect, useState } from 'react'
import { useWallet } from '@solana/wallet-adapter-react'
import { WalletReadyState } from '@solana/wallet-adapter-base'
import { Button } from '@/components/glaze/ui/button'
import {
  Dialog,
  DialogBody,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/glaze/ui/dialog'
import {
  Empty,
  EmptyDescription,
  EmptyHeader,
  EmptyTitle,
} from '@/components/glaze/ui/empty-state'
import {
  Item,
  ItemActions,
  ItemContent,
  ItemGroup,
  ItemMedia,
  ItemTitle,
} from '@/components/glaze/ui/item'
import { WALLET_COPY } from '@/lib/copy'

export interface WalletPickerProps {
  open: boolean
  onOpenChange(open: boolean): void
  /** Called after select and connect resolve; the caller decides what comes next. */
  onConnected?(): void
}

/** True for wallets a visitor can use now: installed, or loadable on demand. */
export function isUsableWallet(readyState: WalletReadyState): boolean {
  return (
    readyState === WalletReadyState.Installed ||
    readyState === WalletReadyState.Loadable
  )
}

/**
 * Lists the detected wallets and connects the chosen one. It uses only
 * `@solana/wallet-adapter-react`: `select` picks the wallet, then `connect` runs once the
 * provider has switched to it (the embed has autoConnect off, so connect is explicit).
 */
export function WalletPicker({
  open,
  onOpenChange,
  onConnected,
}: WalletPickerProps) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent size='sm'>
        <DialogHeader>
          <DialogTitle>{WALLET_COPY.pickerTitle}</DialogTitle>
          <DialogDescription>{WALLET_COPY.pickerDescription}</DialogDescription>
        </DialogHeader>
        {/* The body mounts with the popup, so a new open starts with no pick and no error. */}
        <PickerBody onOpenChange={onOpenChange} onConnected={onConnected} />
        <DialogFooter>
          <DialogClose>{WALLET_COPY.cancel}</DialogClose>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

function PickerBody({
  onOpenChange,
  onConnected,
}: Pick<WalletPickerProps, 'onOpenChange' | 'onConnected'>) {
  const { wallets = [], wallet, select, connect, connected } = useWallet()
  const [picked, setPicked] = useState<string | null>(null)
  const [failed, setFailed] = useState(false)
  const usable = wallets.filter(w => isUsableWallet(w.readyState))
  const switched = picked !== null && wallet?.adapter.name === picked

  useEffect(() => {
    if (!switched) return
    if (connected) {
      onConnected?.()
      onOpenChange(false)
      return
    }
    connect().catch(() => setFailed(true))
    // Re-run only when the pick takes effect or the wallet connects.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [switched, connected])

  const choose = (name: string) => {
    setFailed(false)
    setPicked(name)
    select(name as Parameters<typeof select>[0])
  }

  return (
    <DialogBody>
      {usable.length === 0 ? (
        <Empty variant='plain' size='sm'>
          <EmptyHeader>
            <EmptyTitle>{WALLET_COPY.emptyTitle}</EmptyTitle>
            <EmptyDescription>{WALLET_COPY.emptyBody}</EmptyDescription>
          </EmptyHeader>
        </Empty>
      ) : (
        <ItemGroup aria-label={WALLET_COPY.pickerTitle}>
          {usable.map(w => (
            <Item key={w.adapter.name} data-testid='wallet-option'>
              <ItemMedia variant='icon'>
                {/* Wallet icons are data URIs, allowed by img-src. */}
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={w.adapter.icon} alt='' width={24} height={24} />
              </ItemMedia>
              <ItemContent>
                <ItemTitle>{w.adapter.name}</ItemTitle>
              </ItemContent>
              <ItemActions>
                <Button
                  size='sm'
                  variant='secondary'
                  pending={picked === w.adapter.name && !failed}
                  pendingLabel={WALLET_COPY.connectItem}
                  aria-label={`${WALLET_COPY.connectItem} ${w.adapter.name}`}
                  onClick={() => choose(w.adapter.name)}
                >
                  {WALLET_COPY.connectItem}
                </Button>
              </ItemActions>
            </Item>
          ))}
        </ItemGroup>
      )}
      {failed && (
        <p role='alert' className='type-body-sm text-fail-text'>
          {WALLET_COPY.connectFailed}
        </p>
      )}
    </DialogBody>
  )
}
