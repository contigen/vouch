/** Public Solana Actions v2 runner used for shareable Blink links. */
export const SPOOL_ORIGIN = 'https://spool-action.vercel.app'

/** The shareable links for a drop: the drop page, Solana Actions endpoint, and Spool Blink link. */
export interface DropShareLinks {
  dropUrl: string
  actionUrl: string
  blinkUrl: string
}

/** Builds drop links from the site origin, for example `https://vouch.example`. */
export function dropShareLinks(origin: string, slug: string): DropShareLinks {
  const actionUrl = `${origin}/api/actions/drop/${slug}`
  return {
    dropUrl: `${origin}/drop/${slug}`,
    actionUrl,
    blinkUrl: `${SPOOL_ORIGIN}/?action=solana-action:${encodeURIComponent(actionUrl)}`,
  }
}
