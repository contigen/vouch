'use client'

import { useSyncExternalStore } from 'react'
import { Badge } from '@/components/glaze/ui/badge'
import { Button } from '@/components/glaze/ui/button'
import {
  Card,
  CardContent,
  CardFooter,
  CardHeader,
  CardTitle,
} from '@/components/glaze/ui/card'
import { CodeBlock } from '@/components/glaze/ui/code-block'
import {
  DataList,
  DataListItem,
  DataListLabel,
  DataListValue,
} from '@/components/glaze/ui/data-list'
import { dropShareLinks } from '@/lib/share-links'

export interface CreatorStripCounts {
  claimed: number
  humans: number
  bots: number
  maxSupply: number
}

export interface CreatorStripProps {
  slug: string
  title: string
  /** Counts read from the chain, or null when they could not be read. */
  counts: CreatorStripCounts | null
  closed: boolean
}

const COPY = {
  heading: 'Your drop',
  badge: 'You created this drop',
  claimed: 'Passes claimed',
  humans: 'Humans verified',
  bots: 'Bots blocked',
  noCounts: "We couldn't read the counts just now. Reload this page to try again.",
  dropLink: 'Drop link',
  blinkLink: 'Blink link',
  blinkHint: 'Share this Solana Blink link to claim in one click via Spool.',
  open: 'Close the drop or collect cashback',
  closedNote: 'This drop is closed.',
  jump: 'Go to cashback',
} as const

const noopSubscribe = () => () => {}
const getOrigin = () => window.location.origin
const getServerOrigin = () => ''

/**
 * What the creator needs on their own drop page: the counts, the two share links, and a way to the
 * close and cashback card. The drop page renders it only when the session wallet is the creator.
 */
export function CreatorStrip({ slug, title, counts, closed }: CreatorStripProps) {
  const origin = useSyncExternalStore(noopSubscribe, getOrigin, getServerOrigin)
  const links = origin ? dropShareLinks(origin, slug) : null

  return (
    <Card
      id='creator-strip'
      role='group'
      aria-labelledby='creator-strip-heading'
      className='w-full scroll-mt-6'
    >
      <CardHeader>
        <CardTitle>
          <h2 id='creator-strip-heading' className='type-label'>
            {COPY.heading}
          </h2>
        </CardTitle>
      </CardHeader>
      <CardContent className='gap-4'>
        <div className='flex flex-wrap items-center gap-2'>
          <Badge>{COPY.badge}</Badge>
          {closed ? <Badge variant='outline'>{COPY.closedNote}</Badge> : null}
        </div>
        {counts ? (
          <DataList aria-label={`Counts for ${title}`}>
            <DataListItem>
              <DataListLabel>{COPY.claimed}</DataListLabel>
              <DataListValue>
                {counts.claimed} of {counts.maxSupply}
              </DataListValue>
            </DataListItem>
            <DataListItem>
              <DataListLabel>{COPY.humans}</DataListLabel>
              <DataListValue>{counts.humans}</DataListValue>
            </DataListItem>
            <DataListItem>
              <DataListLabel>{COPY.bots}</DataListLabel>
              <DataListValue>{counts.bots}</DataListValue>
            </DataListItem>
          </DataList>
        ) : (
          <p className='type-body-sm text-text-2'>{COPY.noCounts}</p>
        )}
        {links ? (
          <div className='flex flex-col gap-3'>
            <CodeBlock
              code={links.dropUrl}
              filename={COPY.dropLink}
              defaultWrap
              wrapToggle={false}
              copyLabel='Copy drop link'
            />
            <div className='flex flex-col gap-1.5'>
              <CodeBlock
                code={links.blinkUrl}
                filename={COPY.blinkLink}
                defaultWrap
                wrapToggle={false}
                copyLabel='Copy blink link'
              />
              <p className='type-body-sm text-text-2'>{COPY.blinkHint}</p>
            </div>
          </div>
        ) : null}
      </CardContent>
      <CardFooter>
        <Button
          size='sm'
          variant='secondary'
          render={<a href='#cashback' />}
          nativeButton={false}
        >
          {closed ? COPY.jump : COPY.open}
        </Button>
      </CardFooter>
    </Card>
  )
}
