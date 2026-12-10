/** The two URLs for a drop: the consumer drop page and its Solana Actions endpoint. */
export interface DropShareLinks {
  dropUrl: string
  actionUrl: string
}

/** Builds both drop links from the site origin, for example `https://vouch.example`. */
export function dropShareLinks(origin: string, slug: string): DropShareLinks {
  return {
    dropUrl: `${origin}/drop/${slug}`,
    actionUrl: `${origin}/api/actions/drop/${slug}`,
  }
}
