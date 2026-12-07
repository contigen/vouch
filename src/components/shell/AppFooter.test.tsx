// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest'
import { cleanup, render, screen } from '@testing-library/react'
import { ATTRIBUTION_TEXT, ATTRIBUTION_URL } from '@/components/Attribution'
import { AppFooter } from './AppFooter'

afterEach(cleanup)

describe('AppFooter', () => {
  it('shows the attribution link, privacy link and devnet badge', () => {
    render(<AppFooter />)
    expect(screen.getByTestId('global-footer')).toBeTruthy()
    const attribution = screen.getByRole('link', { name: ATTRIBUTION_TEXT })
    expect(attribution.getAttribute('href')).toBe(ATTRIBUTION_URL)
    expect(attribution.getAttribute('rel')).toContain('noopener')
    expect(screen.getByRole('link', { name: 'Privacy' }).getAttribute('href')).toBe('/privacy')
    expect(screen.getByTestId('devnet-indicator').textContent).toBe('Devnet test funds')
  })

  it('uses the exact attribution text', () => {
    expect(ATTRIBUTION_TEXT).toBe('Onchain & market data powered by CoinGecko API')
  })
})
