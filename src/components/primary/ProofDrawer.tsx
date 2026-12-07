import type { ProofSummary } from '@/lib/verify'
import { Attribution } from '@/components/Attribution'

/** Query parameters that may carry credentials are never rendered (R5.2). */
const SECRET_QUERY = /key|token|secret|auth/i
const NOT_AVAILABLE = 'Not available'

export const PROOF_DRAWER_TITLE = 'Inspect Verifiable CoinGecko Proof'

export function explorerUrl(signature: string): string {
  return `https://explorer.solana.com/tx/${encodeURIComponent(signature)}?cluster=devnet`
}

function utc(iso: string): string {
  const d = new Date(iso)
  return Number.isNaN(d.getTime()) ? NOT_AVAILABLE : d.toISOString().replace('T', ' ').replace(/\.\d+Z$/, ' UTC')
}

function utcSeconds(seconds: number): string {
  return Number.isFinite(seconds) ? utc(new Date(seconds * 1000).toISOString()) : NOT_AVAILABLE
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

function Row({ label, value }: { label: string; value: string }) {
  return (
    <div className='flex flex-wrap gap-x-2'>
      <dt className='font-medium'>{label}</dt>
      <dd className='break-all'>{value}</dd>
    </div>
  )
}

export interface ProofDrawerProps {
  proof: ProofSummary
  /** True when an earlier proof was reused instead of a new CoinGecko run (R5.7). */
  reused?: boolean
  /** Devnet transaction signature, when one exists. */
  txSignature?: string | null
}

export function ProofDrawer({ proof, reused = false, txSignature }: ProofDrawerProps) {
  const audit = proof.auditTrail
  const na = proof.notAvailable ?? []
  const pillars = [
    ['Pillar 1', audit.pillars.p1],
    ['Pillar 2', audit.pillars.p2],
    ['Pillar 3', audit.pillars.p3],
  ] as const

  return (
    <details className='rounded border border-neutral-300 p-3 text-sm'>
      <summary className='cursor-pointer font-medium'>{PROOF_DRAWER_TITLE}</summary>
      <div className='mt-3 flex flex-col gap-4'>
        {reused ? <p>Reused from a verification run at {utc(proof.requestedAt)}</p> : null}

        <section aria-labelledby='proof-cg-heading' className='flex flex-col gap-2'>
          <h3 id='proof-cg-heading' className='font-semibold'>
            Provided by CoinGecko
          </h3>
          <dl className='flex flex-col gap-1'>
            <Row label='Run started' value={utc(proof.requestedAt)} />
            <Row label='Run finished' value={utc(proof.completedAt)} />
            <Row label='Liquid_Token count' value={fmt(audit.inputs?.holdings?.liquid?.length)} />
          </dl>
          {proof.calls.length === 0 ? (
            <p>{NOT_AVAILABLE}</p>
          ) : (
            <ol className='flex flex-col gap-2'>
              {proof.calls.map((c) => (
                <li key={c.seq} className='rounded bg-neutral-50 p-2'>
                  <dl className='flex flex-col gap-1'>
                    <Row label='Endpoint' value={fmt(c.endpointTemplate)} />
                    <Row label='Path' value={fmt(c.path)} />
                    <Row label='Query parameters' value={safeQuery(c.query ?? {})} />
                    <Row label='Requested at' value={utc(c.requestedAt)} />
                    <Row label='HTTP status' value={fmt(c.httpStatus)} />
                    <Row label='SHA-256' value={fmt(c.sha256)} />
                  </dl>
                </li>
              ))}
            </ol>
          )}
        </section>

        <section aria-labelledby='proof-vouch-heading' className='flex flex-col gap-2'>
          <h3 id='proof-vouch-heading' className='font-semibold'>
            Calculated by Vouch
          </h3>
          <dl className='flex flex-col gap-1'>
            <Row label='Scorer version' value={fmt(audit.scorerVersion)} />
            <Row label='Reference time' value={utcSeconds(audit.referenceTime)} />
            {pillars.map(([name, p]) => (
              <Row
                key={name}
                label={name}
                value={`${fmt(p?.applied)} (range ${p ? p.range.join(" to ") : NOT_AVAILABLE})`}
              />
            ))}
            <Row label='Score' value={fmt(proof.score)} />
            <Row label='Verdict' value={fmt(proof.plainStatus)} />
          </dl>
          {na.length > 0 ? (
            <div>
              <h4 className='font-medium'>Metrics that could not be derived</h4>
              <ul className='list-disc pl-5'>
                {na.map((m) => (
                  <li key={m.metric} className='break-all'>
                    {m.metric}: {NOT_AVAILABLE}
                  </li>
                ))}
              </ul>
            </div>
          ) : null}
        </section>

        {txSignature ? (
          <p>
            <a
              href={explorerUrl(txSignature)}
              target='_blank'
              rel='noopener noreferrer'
              className='underline'
            >
              View on Devnet Explorer
            </a>
          </p>
        ) : null}
        <p className='text-xs'>
          <Attribution />
        </p>
      </div>
    </details>
  )
}
