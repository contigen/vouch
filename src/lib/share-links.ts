/** The two links a creator shares for a drop: the drop page and its Blink. */
export interface DropShareLinks {
  dropUrl: string
  blinkUrl: string
}

/** Builds both share links from the site origin, for example `https://vouch.example`. */
export function dropShareLinks(origin: string, slug: string): DropShareLinks {
  const actionUrl = `${origin}/api/actions/drop/${slug}`
  return {
    dropUrl: `${origin}/drop/${slug}`,
    blinkUrl: `https://dial.to/devnet?action=solana-action:${encodeURIComponent(actionUrl)}`,
  }
}
