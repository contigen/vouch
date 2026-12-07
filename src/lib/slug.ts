export const MAX_SLUG_LEN = 32

/** Matches Rust `is_valid_slug`: 1 to 32 bytes, each in a-z, 0-9 or '-'. */
export function isValidSlug(slug: string): boolean {
  return /^[a-z0-9-]{1,32}$/.test(slug)
}
