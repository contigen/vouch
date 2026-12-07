// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, render, waitFor } from '@testing-library/react'
import { act } from 'react'
import { parseWidgetMessage, VouchReputation } from './VouchReputation'

const ORIGIN = 'https://vouch.example'
const frame = {}
const exp = { origin: ORIGIN, frameWindow: frame, site: 'abc' }
const good = { source: 'vouch-widget', site: 'abc', type: 'result', token: 't' }

afterEach(cleanup)

describe('parseWidgetMessage', () => {
  it('accepts a well-formed result and clamps height', () => {
    expect(parseWidgetMessage({ origin: ORIGIN, source: frame, data: good }, exp)).toEqual({
      kind: 'result',
      detail: { type: 'result', site: 'abc', token: 't', result: undefined },
    })
    expect(
      parseWidgetMessage(
        { origin: ORIGIN, source: frame, data: { ...good, type: 'height', height: 5000 } },
        exp,
      ),
    ).toEqual({ kind: 'height', height: 900 })
  })

  it('rejects wrong origin, wrong source, wrong site and bad shapes', () => {
    const bad = [
      { origin: 'https://evil.example', source: frame, data: good },
      { origin: ORIGIN, source: {}, data: good },
      { origin: ORIGIN, source: frame, data: { ...good, site: 'other' } },
      { origin: ORIGIN, source: frame, data: { ...good, source: 'x' } },
      { origin: ORIGIN, source: frame, data: { ...good, token: 5 } },
      { origin: ORIGIN, source: frame, data: { ...good, type: 'height', height: NaN } },
      { origin: ORIGIN, source: frame, data: 'str' },
      { origin: ORIGIN, source: frame, data: null },
    ]
    for (const e of bad) expect(parseWidgetMessage(e, exp)).toBeNull()
    expect(parseWidgetMessage({ origin: ORIGIN, source: null, data: good }, { ...exp, frameWindow: null })).toBeNull()
  })
})

describe('VouchReputation', () => {
  it('calls onResult only for messages from its own iframe and origin', async () => {
    const onResult = vi.fn()
    const { container } = render(
      <VouchReputation siteKey='abc' vouchOrigin={ORIGIN} onResult={onResult} />,
    )
    const iframe = await waitFor(() => {
      const f = container.querySelector('iframe')
      expect(f).not.toBeNull()
      return f as HTMLIFrameElement
    })
    expect(iframe.src).toContain(`${ORIGIN}/widget/embed?site=abc`)
    const send = (origin: string, source: MessageEventSource | null) =>
      act(() => {
        window.dispatchEvent(new MessageEvent('message', { origin, source, data: good }))
      })
    send('https://evil.example', iframe.contentWindow)
    send(ORIGIN, window)
    expect(onResult).not.toHaveBeenCalled()
    send(ORIGIN, iframe.contentWindow)
    expect(onResult).toHaveBeenCalledTimes(1)
  })

  it('refuses an invalid site key', () => {
    const { container } = render(<VouchReputation siteKey='bad key!' vouchOrigin={ORIGIN} />)
    expect(container.querySelector('iframe')).toBeNull()
  })
})
