import { z } from "zod";
import { dbTry } from "./db";
import type { DropType } from "./offer";
import { POLICY } from "./policy";
import type { DropState } from "./program-client";
import { isValidSlug } from "./slug";

/** Drops domain rules: input validation, daily limit, pending expiry, slug uniqueness, publish check. */

export const DEFAULT_DAILY_DROP_LIMIT = 20;
export const PENDING_DROP_TTL_MS = 24 * 60 * 60 * 1000;
export const DAY_MS = 24 * 60 * 60 * 1000;
export const MAX_TITLE_LEN = 80;
export const MAX_DESCRIPTION_LEN = 1000;
export const MAX_SECRET_LEN = 2000;
export const MAX_SUPPLY_LIMIT = 1_000_000;
const LAMPORTS_PER_SOL = 1_000_000_000n;

/** On-chain `drop_type` codes: 0 WaitlistGate, 1 EventPass. */
export const DROP_TYPE_CODE: Record<DropType, number> = {
  WAITLIST: 0,
  EVENT_PASS: 1,
};

/* ---------------------------- input validation ---------------------------- */

export type DropField =
  | "type"
  | "title"
  | "description"
  | "slug"
  | "secret"
  | "basePriceSol"
  | "maxSupply";

export interface DropInput {
  type: DropType;
  title: string;
  description: string;
  slug: string;
  /** Gated_Secret. Present only for Waitlist_Drops. */
  secret?: string;
  /** Event passes only. Decimal SOL text such as "0.05". */
  basePriceSol?: string;
  maxSupply: number;
  /** Event passes only. Shows the ticket price in other tokens. Off by default. */
  tokenQuotingEnabled?: boolean;
}

export interface ValidDrop {
  type: DropType;
  title: string;
  description: string;
  slug: string;
  secret: string | null;
  basePriceLamports: bigint;
  maxSupply: number;
  tokenQuotingEnabled: boolean;
}

export type DropValidation =
  | { ok: true; value: ValidDrop }
  | { ok: false; errors: Partial<Record<DropField, string>> };

/** Decimal SOL text to lamports. Null when malformed or finer than 1 lamport. */
export function solToLamports(text: string): bigint | null {
  const m = /^(\d{1,9})(?:\.(\d{1,9}))?$/.exec(text.trim());
  if (!m) return null;
  return BigInt(m[1]) * LAMPORTS_PER_SOL + BigInt((m[2] ?? "").padEnd(9, "0"));
}

/** Zod shape for the request body. Unknown fields are rejected (R24.4). */
export const dropInputSchema = z
  .object({
    type: z.enum(["WAITLIST", "EVENT_PASS"]),
    title: z.string(),
    description: z.string(),
    slug: z.string(),
    secret: z.string().optional(),
    basePriceSol: z.string().optional(),
    maxSupply: z.number(),
    tokenQuotingEnabled: z.boolean().optional().default(false),
  })
  .strict();

/** Field-level, plain-English validation (R14.2, R14.8, G-4). */
export function validateDropInput(input: DropInput): DropValidation {
  const errors: Partial<Record<DropField, string>> = {};
  const title = input.title.trim();
  const description = input.description.trim();

  if (input.type !== "WAITLIST" && input.type !== "EVENT_PASS")
    errors.type = "Choose a drop type.";
  if (title.length < 1) errors.title = "Add a title.";
  else if (title.length > MAX_TITLE_LEN)
    errors.title = `Keep the title under ${MAX_TITLE_LEN} characters.`;
  if (description.length < 1) errors.description = "Add a short description.";
  else if (description.length > MAX_DESCRIPTION_LEN)
    errors.description = `Keep the description under ${MAX_DESCRIPTION_LEN} characters.`;
  if (!isValidSlug(input.slug))
    errors.slug =
      "Use 1 to 32 characters: lowercase letters, numbers and dashes.";
  if (
    !Number.isInteger(input.maxSupply) ||
    input.maxSupply < 1 ||
    input.maxSupply > MAX_SUPPLY_LIMIT
  )
    errors.maxSupply = `Enter a whole number from 1 to ${MAX_SUPPLY_LIMIT.toLocaleString("en-US")}.`;

  let secret: string | null = null;
  let basePriceLamports = 0n;
  if (input.type === "WAITLIST") {
    const s = input.secret ?? "";
    if (s.trim().length < 1)
      errors.secret = "Add the secret link or perk that claimants unlock.";
    else if (s.length > MAX_SECRET_LEN)
      errors.secret = `Keep the secret under ${MAX_SECRET_LEN} characters.`;
    else secret = s;
    if (
      input.basePriceSol !== undefined &&
      input.basePriceSol.trim() !== "" &&
      solToLamports(input.basePriceSol) !== 0n
    )
      errors.basePriceSol = "A waitlist is free. Leave the price empty.";
  } else if (input.type === "EVENT_PASS") {
    const lamports =
      input.basePriceSol === undefined
        ? null
        : solToLamports(input.basePriceSol);
    if (lamports === null)
      errors.basePriceSol = "Enter a price in SOL, for example 0.05.";
    else if (lamports < POLICY.MIN_EVENT_BASE_LAMPORTS)
      errors.basePriceSol = "The price must be at least 0.001 SOL.";
    else basePriceLamports = lamports;
    if (input.secret !== undefined && input.secret !== "")
      errors.secret = "Passes do not carry a secret.";
  }

  if (Object.keys(errors).length > 0) return { ok: false, errors };
  return {
    ok: true,
    value: {
      type: input.type,
      title,
      description,
      slug: input.slug,
      secret,
      basePriceLamports,
      maxSupply: input.maxSupply,
      // Only priced passes have a price to quote.
      tokenQuotingEnabled:
        input.type === "EVENT_PASS" && input.tokenQuotingEnabled === true,
    },
  };
}

/* ------------------------------ daily limit ------------------------------- */

/** Configurable via DROPS_PER_DAY_LIMIT; invalid values fall back to 20 (R24.9). */
export function dailyDropLimit(
  env: string | undefined = process.env.DROPS_PER_DAY_LIMIT,
): number {
  const n = Number(env);
  return env !== undefined && env.trim() !== "" && Number.isInteger(n) && n >= 1
    ? n
    : DEFAULT_DAILY_DROP_LIMIT;
}

/** True when the creator may start another Drop. */
export function withinDailyLimit(
  createdInLast24h: number,
  limit: number = dailyDropLimit(),
): boolean {
  return createdInLast24h < limit;
}

/* ----------------------------- pending expiry ----------------------------- */

export function pendingExpiry(now: Date): Date {
  return new Date(now.getTime() + PENDING_DROP_TTL_MS);
}

export function isPendingExpired(
  drop: { status: string; pendingExpiresAt: Date | null },
  now: Date,
): boolean {
  return (
    drop.status === "PENDING" &&
    drop.pendingExpiresAt !== null &&
    drop.pendingExpiresAt.getTime() <= now.getTime()
  );
}

/* ------------------------------ publish check ----------------------------- */

export interface DropMetadata {
  creatorWallet: string;
  slug: string;
  type: DropType;
  basePriceLamports: bigint;
  maxSupply: number;
  /** Hex SHA-256 of the Gated_Secret. */
  gatedContentHash: string;
}

export type PublishCheck =
  { ok: true } | { ok: false; mismatches: Array<keyof DropMetadata> };

const toHex = (b: Uint8Array): string => Buffer.from(b).toString("hex");

/**
 * Publication is allowed only when every checked field matches the Drop_Account (R14.4, Property 65).
 */
export function publishMatches(
  onchain: DropState,
  metadata: DropMetadata,
): PublishCheck {
  const mismatches: Array<keyof DropMetadata> = [];
  if (onchain.creator.toBase58() !== metadata.creatorWallet)
    mismatches.push("creatorWallet");
  if (onchain.slug !== metadata.slug) mismatches.push("slug");
  if (onchain.dropType !== DROP_TYPE_CODE[metadata.type])
    mismatches.push("type");
  if (onchain.basePriceLamports !== metadata.basePriceLamports)
    mismatches.push("basePriceLamports");
  if (onchain.maxSupply !== metadata.maxSupply) mismatches.push("maxSupply");
  if (
    toHex(onchain.gatedContentHash) !== metadata.gatedContentHash.toLowerCase()
  )
    mismatches.push("gatedContentHash");
  return mismatches.length === 0 ? { ok: true } : { ok: false, mismatches };
}

/* ------------------------------ database reads ---------------------------- */

/**
 * Drops the creator started in the last 24 hours, counting every status so that
 * deleting and recreating does not bypass the limit. Throws StoreUnavailableError.
 */
export async function countRecentDrops(
  creatorWallet: string,
  now: Date = new Date(),
): Promise<number> {
  const res = await dbTry("drops.countRecent", async () => {
    const { prisma } = await import("./prisma");
    return prisma.drop.count({
      where: {
        creatorWallet,
        createdAt: { gt: new Date(now.getTime() - DAY_MS) },
      },
    });
  });
  if (!res.ok) throw res.error;
  return res.value;
}

/**
 * Slugs are globally unique in the database, whatever the status (G-5). The unique
 * index is the final guarantee; this is the early check. Throws StoreUnavailableError.
 */
export async function isSlugAvailable(slug: string): Promise<boolean> {
  const res = await dbTry("drops.slugTaken", async () => {
    const { prisma } = await import("./prisma");
    return prisma.drop.findUnique({ where: { slug }, select: { id: true } });
  });
  if (!res.ok) throw res.error;
  return res.value === null;
}
