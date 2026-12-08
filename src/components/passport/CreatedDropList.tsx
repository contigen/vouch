import { Badge } from '@/components/glaze/ui/badge'
import {
  Item,
  ItemContent,
  ItemDescription,
  ItemGroup,
  ItemLink,
  ItemMeta,
  ItemTitle,
} from '@/components/glaze/ui/item'

export interface CreatedDropItem {
  slug: string
  title: string
  type: 'WAITLIST' | 'EVENT_PASS'
  status: 'PUBLISHED' | 'CLOSED'
  maxSupply: number
  /** Creation time in milliseconds since the Unix epoch. */
  createdAtMs: number
}

function formatCreated(ms: number): string {
  return new Intl.DateTimeFormat('en-US', {
    dateStyle: 'medium',
    timeZone: 'UTC',
  }).format(new Date(ms))
}

/** Read-only list of the drops this wallet created. Each row opens the drop page, where the creator controls live. */
export function CreatedDropList({ drops }: { drops: CreatedDropItem[] }) {
  if (drops.length === 0) return null
  return (
    <section aria-labelledby='created-drops-heading' className='flex flex-col gap-2'>
      <h2 id='created-drops-heading' className='type-heading-sm'>
        Drops you created
      </h2>
      <ItemGroup aria-label='Drops you created'>
        {drops.map(d => (
          <Item key={d.slug}>
            <ItemContent>
              <ItemTitle>
                <ItemLink href={`/drop/${d.slug}`}>{d.title}</ItemLink>
              </ItemTitle>
              <ItemDescription>
                {d.type === 'EVENT_PASS' ? 'Event pass' : 'Waitlist'}, {d.maxSupply}{' '}
                {d.maxSupply === 1 ? 'spot' : 'spots'}. Created{' '}
                <time dateTime={new Date(d.createdAtMs).toISOString()}>
                  {formatCreated(d.createdAtMs)}
                </time>
                .
              </ItemDescription>
            </ItemContent>
            <ItemMeta>
              <Badge variant={d.status === 'CLOSED' ? 'outline' : undefined}>
                {d.status === 'CLOSED' ? 'Closed' : 'Live'}
              </Badge>
            </ItemMeta>
          </Item>
        ))}
      </ItemGroup>
    </section>
  )
}
