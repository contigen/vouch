'use client'

import { Button } from '@/components/glaze/ui/button'
import {
  Card,
  CardAction,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardMeta,
  CardTitle,
} from '@/components/glaze/ui/card'
import { Chart, type StatusBarBucket } from '@/components/glaze/ui/chart'
import {
  Item,
  ItemContent,
  ItemDescription,
  ItemGroup,
  ItemTitle,
} from '@/components/glaze/ui/item'
import { Status, type StatusValue } from '@/components/glaze/ui/status'

export interface HeroProtectionCardProps {
  humans: number
  bots: number
  dropsCount: number
  remaining: number
  maxSupply: number
}

const TIERS: ReadonlyArray<{
  name: string
  note: string
  status: StatusValue
  label: string
}> = [
  {
    name: 'Verified human',
    note: 'Wallet history looks like a real person',
    status: 'ok',
    label: 'Listed price',
  },
  {
    name: 'New wallet',
    note: 'Refundable deposit or a referral code',
    status: 'waiting',
    label: 'Deposit',
  },
  {
    name: 'Looks automated',
    note: 'Higher price funds verified cashback',
    status: 'fail',
    label: 'Higher price',
  },
]

const BAR_SLOTS = 24

function buildBuckets(
  humans: number,
  bots: number,
  remaining: number,
  maxSupply: number,
): StatusBarBucket[] {
  const checked = humans + bots
  const total = Math.max(maxSupply, checked, 1)
  const humanSlots =
    humans > 0 ? Math.max(1, Math.round((humans / total) * BAR_SLOTS)) : 0
  const botSlots =
    bots > 0
      ? Math.max(1, Math.min(BAR_SLOTS - humanSlots, Math.round((bots / total) * BAR_SLOTS)))
      : 0
  const openSlots = Math.max(0, BAR_SLOTS - humanSlots - botSlots)

  const buckets: StatusBarBucket[] = []
  for (let i = 0; i < humanSlots; i++) {
    buckets.push({
      label: `Verified human`,
      count: humans,
      status: 'ok',
      description: `${humans} verified ${humans === 1 ? 'human' : 'humans'} across live drops`,
    })
  }
  for (let i = 0; i < botSlots; i++) {
    buckets.push({
      label: `Bot blocked`,
      count: bots,
      status: 'fail',
      issues: bots,
      description: `${bots} automated ${bots === 1 ? 'wallet' : 'wallets'} flagged across live drops`,
    })
  }
  for (let i = 0; i < openSlots; i++) {
    buckets.push({
      label: `Open supply`,
      count: 0,
      description: `${remaining} of ${maxSupply} spots still open`,
    })
  }
  return buckets.slice(0, BAR_SLOTS)
}

/**
 * Hero showcase card modeled on Glaze's Simulations pattern: live check totals,
 * a capsule status bar derived from real drop counts, and the three gate rules.
 */
export function HeroProtectionCard({
  humans,
  bots,
  dropsCount,
  remaining,
  maxSupply,
}: HeroProtectionCardProps) {
  const checked = humans + bots
  const buckets = buildBuckets(humans, bots, remaining, maxSupply)
  const dropsLabel = `${dropsCount} live ${dropsCount === 1 ? 'drop' : 'drops'}`

  return (
    <Card aria-label='Drop protection overview' className='w-full'>
      <CardHeader>
        <CardTitle>Drop protection</CardTitle>
        <CardDescription>Live gate across {dropsLabel}</CardDescription>
        <CardAction>
          <Status status='ok' size='sm'>
            Live
          </Status>
        </CardAction>
      </CardHeader>
      <CardContent>
        <div className='flex flex-wrap items-baseline justify-between gap-2'>
          <p className='flex items-baseline gap-2'>
            <span className='type-heading data'>
              {checked > 0 ? checked : remaining}
            </span>
            <span className='type-body-sm text-text-2'>
              {checked > 0
                ? checked === 1
                  ? 'wallet gated'
                  : 'wallets gated'
                : `of ${maxSupply} spots open`}
            </span>
          </p>
          {checked > 0 && (
            <span className='type-caption data text-text-2'>
              {humans} verified · {bots} blocked
            </span>
          )}
        </div>
        <Chart
          type='status'
          frame='none'
          label='Live drop activity'
          data={buckets}
          noun={['wallet', 'wallets']}
          range={[`${humans} verified`, `${bots} blocked`]}
        />
      </CardContent>
      <CardContent flush>
        <ItemGroup variant='plain' aria-label='How wallets are gated'>
          {TIERS.map(tier => (
            <Item key={tier.name}>
              <ItemContent>
                <ItemTitle>{tier.name}</ItemTitle>
                <ItemDescription>{tier.note}</ItemDescription>
              </ItemContent>
              <Status status={tier.status} size='sm' className='shrink-0'>
                {tier.label}
              </Status>
            </Item>
          ))}
        </ItemGroup>
      </CardContent>
      <CardFooter>
        <CardMeta>Free 20-second check</CardMeta>
        <Button
          size='sm'
          variant='secondary'
          render={<a href='#bot-test' />}
          nativeButton={false}
        >
          Try bot test
        </Button>
      </CardFooter>
    </Card>
  )
}
