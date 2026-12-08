'use client'

import { useEffect, useState } from 'react'
import type { ProofSummary } from '@/lib/verify'
import { Alert, AlertDescription, AlertTitle } from '@/components/glaze/ui/alert'
import { Field, FieldLabel } from '@/components/glaze/ui/field'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/glaze/ui/select'
import { Status } from '@/components/glaze/ui/status'
import { BotSimulator } from './BotSimulator'
import { ProofDrawer } from './ProofDrawer'

export interface SimulatorDrop {
  slug: string
  title: string
  type?: 'WAITLIST' | 'EVENT_PASS'
  /** Base price in lamports as text. */
  basePriceLamports?: string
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
      <Status status='running' live>
        Loading proof
      </Status>
    )
  }
  if (loaded.state === 'error') {
    return (
      <Alert status='fail'>
        <AlertTitle>This proof is not available</AlertTitle>
        <AlertDescription>Run the test again.</AlertDescription>
      </Alert>
    )
  }
  return <ProofDrawer proof={loaded.proof} reused={reused} />
}

export function SimulatorSection({ drops }: { drops: SimulatorDrop[] }) {
  const [slug, setSlug] = useState(drops[0]?.slug ?? '')

  const selected = drops.find(d => d.slug === slug)
  const items = drops.map(d => ({ value: d.slug, label: d.title }))
  const picker =
    drops.length > 0 ? (
      <Field name='drop'>
        <FieldLabel>Drop to test</FieldLabel>
        <Select
          items={items}
          value={slug}
          onValueChange={v => setSlug(v ?? '')}
        >
          <SelectTrigger>
            <SelectValue placeholder='Pick a drop' />
          </SelectTrigger>
          <SelectContent>
            {items.map(d => (
              <SelectItem key={d.value} value={d.value}>
                {d.label}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </Field>
    ) : null

  return (
    <BotSimulator
      dropSlug={slug || undefined}
      offerDrop={
        selected?.type && selected.basePriceLamports !== undefined
          ? { type: selected.type, basePriceLamports: selected.basePriceLamports }
          : undefined
      }
      dropPicker={picker}
      renderProof={proofId => <ProofLoader proofId={proofId} reused={false} />}
    />
  )
}
