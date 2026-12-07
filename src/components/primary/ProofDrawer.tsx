import type { ReactNode } from 'react'
import type { ProofSummary } from '@/lib/verify'
import { Attribution } from '@/components/Attribution'
import { Button, buttonVariants } from '@/components/glaze/ui/button'
import {
  DataList,
  DataListItem,
  DataListLabel,
  DataListValue,
} from '@/components/glaze/ui/data-list'
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from '@/components/glaze/ui/collapsible'
import {
  Sheet,
  SheetBody,
  SheetClose,
  SheetContent,
  SheetDescription,
  SheetFooter,
  SheetHeader,
  SheetTitle,
  SheetTrigger,
} from '@/components/glaze/ui/sheet'

/** Query parameters that may carry credentials are never rendered (R5.2). */
const SECRET_QUERY = /key|token|secret|auth/i
const NOT_AVAILABLE = 'Not available'

export const PROOF_DRAWER_TITLE = 'Inspect Verifiable CoinGecko Proof'

export function explorerUrl(signature: string): string {
  return `https://explorer.solana.com/tx/${encodeURIComponent(signature)}?cluster=devnet`
}

function utc(iso: string): string {
  const d = new Date(iso)
  return Number.isNaN(d.getTime())
    ? NOT_AVAILABLE
    : d
        .toISOString()
        .replace('T', ' ')
        .replace(/\.\d+Z$/, ' UTC')
}

function utcSeconds(seconds: number): string {
  return Number.isFinite(seconds)
    ? utc(new Date(seconds * 1000).toISOString())
    : NOT_AVAILABLE
}

function safeQuery(query: Record<string, string>): string {
  const parts = Object.entries(query)
    .filter(([k]) => !SECRET_QUERY.test(k))
    .map(([k, v]) => `${k}=${v}`)
  return parts.length ? parts.join('&') : 'none'
}

function fmt(v: number | string | null | undefined): string {
  return v === null || v === undefined || v === '' ? NOT_AVAILABLE : String(v)
}

function Row({
  label,
  value,
  mono = false,
}: {
  label: string
  value: string
  mono?: boolean
}) {
  return (
    <DataListItem>
      <DataListLabel>{label}</DataListLabel>
      <DataListValue mono={mono}>{value}</DataListValue>
    </DataListItem>
  )
}

export interface ProofDrawerProps {
  proof: ProofSummary
  /** True when an earlier proof was reused instead of a new CoinGecko run (R5.7). */
  reused?: boolean
  /** Devnet transaction signature, when one exists. */
  txSignature?: string | null
}

/** The CoinGecko calls behind the score: protocol terms, so they live under "Technical details". */
function TechnicalDetails({ proof }: { proof: ProofSummary }) {
  const audit = proof.auditTrail
  return (
    <div className='flex flex-col gap-3'>
      <DataList>
        <Row
          label='Liquid_Token count'
          value={fmt(audit.inputs?.holdings?.liquid?.length)}
        />
      </DataList>
      {proof.calls.length === 0 ? (
        <p className='text-text-2'>{NOT_AVAILABLE}</p>
      ) : (
        <ol className='flex flex-col gap-2'>
          {proof.calls.map(c => (
            <li key={c.seq} className='rounded-panel bg-field px-3'>
              <DataList>
                <Row label='Endpoint' value={fmt(c.endpointTemplate)} mono />
                <Row label='Path' value={fmt(c.path)} mono />
                <Row
                  label='Query parameters'
                  value={safeQuery(c.query ?? {})}
                  mono
                />
                <Row label='Requested at' value={utc(c.requestedAt)} />
                <Row label='HTTP status' value={fmt(c.httpStatus)} />
                <Row label='SHA-256' value={fmt(c.sha256)} mono />
              </DataList>
            </li>
          ))}
        </ol>
      )}
    </div>
  )
}

/**
 * The proof, as the sheet shows it. `inline` is the no-script copy: the technical details are open
 * and carry no Collapsible, because nothing could open it.
 */
function ProofBody({
  proof,
  reused,
  txSignature,
  inline = false,
}: ProofDrawerProps & { inline?: boolean }): ReactNode {
  const audit = proof.auditTrail
  const na = proof.notAvailable ?? []
  const pillars = [
    ['Pillar 1', audit.pillars.p1],
    ['Pillar 2', audit.pillars.p2],
    ['Pillar 3', audit.pillars.p3],
  ] as const
  const id = inline ? 'proof-inline' : 'proof'

  return (
    <>
      {reused ? (
        <p>Reused from a verification run at {utc(proof.requestedAt)}</p>
      ) : null}

      <section
        aria-labelledby={`${id}-cg-heading`}
        className='flex flex-col gap-1'
      >
        <h3 id={`${id}-cg-heading`} className='type-label text-text-1'>
          Provided by CoinGecko
        </h3>
        <DataList>
          <Row label='Run started' value={utc(proof.requestedAt)} />
          <Row label='Run finished' value={utc(proof.completedAt)} />
        </DataList>
      </section>

      <section
        aria-labelledby={`${id}-vouch-heading`}
        className='flex flex-col gap-1'
      >
        <h3 id={`${id}-vouch-heading`} className='type-label text-text-1'>
          Calculated by Vouch
        </h3>
        <DataList>
          <Row label='Scorer version' value={fmt(audit.scorerVersion)} />
          <Row label='Reference time' value={utcSeconds(audit.referenceTime)} />
          {pillars.map(([name, p]) => (
            <Row
              key={name}
              label={name}
              value={`${fmt(p?.applied)} (range ${p ? p.range.join(' to ') : NOT_AVAILABLE})`}
            />
          ))}
          <Row label='Score' value={fmt(proof.score)} />
          <Row label='Verdict' value={fmt(proof.plainStatus)} />
        </DataList>
        {na.length > 0 ? (
          <div className='mt-2 flex flex-col gap-1'>
            <h4 className='type-label text-text-1'>
              Metrics that could not be derived
            </h4>
            <ul className='flex flex-col gap-1 text-text-2'>
              {na.map(m => (
                <li key={m.metric} className='[overflow-wrap:anywhere]'>
                  {m.metric}: {NOT_AVAILABLE}
                </li>
              ))}
            </ul>
          </div>
        ) : null}
      </section>

      {inline ? (
        <section
          aria-labelledby={`${id}-tech-heading`}
          className='flex flex-col gap-1'
        >
          <h3 id={`${id}-tech-heading`} className='type-label text-text-1'>
            Technical details
          </h3>
          <TechnicalDetails proof={proof} />
        </section>
      ) : (
        <Collapsible>
          <CollapsibleTrigger>Technical details</CollapsibleTrigger>
          <CollapsibleContent>
            <div className='pt-2'>
              <TechnicalDetails proof={proof} />
            </div>
          </CollapsibleContent>
        </Collapsible>
      )}

      {txSignature ? (
        <p>
          <a
            href={explorerUrl(txSignature)}
            target='_blank'
            rel='noopener noreferrer'
            className={buttonVariants({ variant: 'secondary', size: 'sm' })}
          >
            View on Devnet Explorer
          </a>
        </p>
      ) : null}
      <p className='type-caption text-text-2'>
        <Attribution />
      </p>
    </>
  )
}

export function ProofDrawer({
  proof,
  reused = false,
  txSignature,
}: ProofDrawerProps) {
  return (
    <>
      <Sheet>
        <SheetTrigger render={<Button variant='secondary' size='sm' />}>
          {PROOF_DRAWER_TITLE}
        </SheetTrigger>
        <SheetContent>
          <SheetHeader>
            <SheetTitle>{PROOF_DRAWER_TITLE}</SheetTitle>
            <SheetDescription>
              How this score was worked out, and the data behind it.
            </SheetDescription>
          </SheetHeader>
          <SheetBody>
            <ProofBody
              proof={proof}
              reused={reused}
              txSignature={txSignature}
            />
          </SheetBody>
          <SheetFooter>
            <SheetClose>Close</SheetClose>
          </SheetFooter>
        </SheetContent>
      </Sheet>
      {/* A sheet cannot open without scripts, so the same proof is printed in place for that case. */}
      <noscript>
        <div className='flex flex-col gap-4 type-body-sm'>
          <h2 className='type-heading-sm'>{PROOF_DRAWER_TITLE}</h2>
          <ProofBody
            proof={proof}
            reused={reused}
            txSignature={txSignature}
            inline
          />
        </div>
      </noscript>
    </>
  )
}
