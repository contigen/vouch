// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest'
import { cleanup, render } from '@testing-library/react'
import fc from 'fast-check'
import { NetworkLabel, ScoreBadge } from './ScoreBadge'
import { LABEL_COPY } from '@/lib/copy'
import type { Verdict } from '@/lib/policy'

// jsdom has no ResizeObserver; Glaze components may use one.
globalThis.ResizeObserver ??= class {
  observe() {}
  unobserve() {}
  disconnect() {}
}

afterEach(cleanup)

const verdicts: Verdict[] = ['VERIFIED_HUMAN', 'NEW_EXPLORER', 'SUSPECTED_BOT']

describe('ScoreBadge', () => {
  // Feature: glaze-ui, Property 4: Scores carry their attribution
  // **Validates: Requirements 5.4, 14.2**
  it('always shows the attribution and shows the limitation only when not Verified Human', () => {
    fc.assert(
      fc.property(
        fc.constantFrom(...verdicts),
        fc.integer({ min: 0, max: 100 }),
        (verdict, score) => {
          const { container, unmount } = render(
            <ScoreBadge verdict={verdict} score={score} />,
          )
          const text = container.textContent ?? ''
          expect(text).toContain(LABEL_COPY.scoreAttribution)
          expect(text.toLowerCase()).toContain(
            LABEL_COPY.calculatedByVouch.toLowerCase(),
          )
          expect(text).toContain(`${LABEL_COPY.scoreLabel}: ${score}`)
          expect(text.includes(LABEL_COPY.limitation)).toBe(
            verdict !== 'VERIFIED_HUMAN',
          )
          unmount()
        },
      ),
      { numRuns: 30 },
    )
  })

  it('hides the limitation when asked, but keeps the attribution', () => {
    const { container } = render(
      <ScoreBadge verdict='SUSPECTED_BOT' score={10} hideLimitation />,
    )
    expect(container.textContent).not.toContain(LABEL_COPY.limitation)
    expect(container.textContent).toContain(LABEL_COPY.scoreAttribution)
  })
})

describe('NetworkLabel', () => {
  it('names mainnet history and devnet test funds with a hint', () => {
    const history = render(<NetworkLabel kind='history' />)
    expect(history.getByText(LABEL_COPY.networkHistory)).toBeTruthy()
    expect(
      history.container.querySelector(`[title="${LABEL_COPY.networkHistoryHint}"]`),
    ).not.toBeNull()
    cleanup()
    const funds = render(<NetworkLabel kind='testFunds'>extra</NetworkLabel>)
    expect(funds.getByText(LABEL_COPY.networkTestFunds)).toBeTruthy()
    expect(funds.getByText('extra')).toBeTruthy()
  })
})
