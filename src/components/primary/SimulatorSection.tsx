'use client'

import { useEffect, useId, useState } from 'react'
import type { ProofSummary } from '@/lib/verify'
import { BotSimulator } from './BotSimulator'
import { ProofDrawer } from './ProofDrawer'

export interface SimulatorDrop {
  slug: string
  title: string
}

type Loaded =
  | { id: string; state: 'ok'; proof: ProofSummary }
  | { id: string; state: 'error' }

/** Loads one proof summary from the read-only proofs route and shows the Proof_Drawer. */
function ProofLoader({ proofId, reused }: { proofId: string; reused: boolean }) {
  const [loaded, setLoaded] = useState<Loaded | null>(null)

  useEffect(() => {
    const ctrl = new AbortController()
    fetch(`/api/proofs/${encodeURIComponent(proofId)}`, { signal: ctrl.signal })
      .then(async res => {
        const body = (await res.json().catch(() => null)) as { proof?: ProofSummary } | null
        if (!res.ok || !body?.proof) throw new Error('proof unavailable')
        setLoaded({ id: proofId, state: 'ok', proof: body.proof })
      })
      .catch(() => {
        if (!ctrl.signal.aborted) setLoaded({ id: proofId, state: 'error' })
      })
    return () => ctrl.abort()
  }, [proofId])

  if (!loaded || loaded.id !== proofId) {
    return (
      <p role='status' className='text-sm'>
        Loading proof
      </p>
    )
  }
  if (loaded.state === 'error') {
    return <p className='text-sm'>This proof is not available. Run the test again.</p>
  }
  return <ProofDrawer proof={loaded.proof} reused={reused} />
}

export function SimulatorSection({ drops }: { drops: SimulatorDrop[] }) {
  const selectId = useId()
  const [slug, setSlug] = useState(drops[0]?.slug ?? '')

  return (
    <div className='flex flex-col gap-3'>
      {drops.length > 0 && (
        <div className='space-y-1'>
          <label htmlFor={selectId} className='block text-sm font-medium'>
            Drop to test
          </label>
          <select
            id={selectId}
            className='rounded border p-2 text-sm'
            value={slug}
            onChange={e => setSlug(e.target.value)}
          >
            {drops.map(d => (
              <option key={d.slug} value={d.slug}>
                {d.title}
              </option>
            ))}
          </select>
        </div>
      )}
      <BotSimulator
        dropSlug={slug || undefined}
        renderProof={proofId => <ProofLoader proofId={proofId} reused={false} />}
      />
    </div>
  )
}
