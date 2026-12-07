import 'server-only'
import type { NextRequest } from 'next/server'
import { auth } from '@/auth'
import { errorCopy } from '@/lib/copy'
import { dbTry } from '@/lib/db'
import { truncateWallet } from '@/lib/log'
import { prisma } from '@/lib/prisma'
import { apiError, errorResponse, newRequestId } from '@/lib/request'
const NO_STORE = { 'Cache-Control': 'no-store' } as const
/**
 * "Delete my verification data" (R23.5, R23.6, R19.8).
 *
 * Deletes, in one transaction, everything stored about the signed-in wallet:
 * proofs (cascading to ProofCall and Attestation), any remaining attestations, referral codes
 * the wallet issued, sign-in nonces, and verification events for the wallet. One request, so it
 * finishes well inside the 60 seconds promised on the privacy page.
 *
 * Kept on purpose: ClaimRecord and BondRecord, and the `User` row. They mirror public on-chain
 * data or hold only the wallet address. Nothing on chain is changed. A ClaimRecord's link to a
 * deleted attestation is set to null by the database (`ON DELETE SET NULL`).
 *
 * VerificationEvent stores only a truncated wallet (first 4 and last 4 characters), so the match
 * is on that value. It can also remove events of another wallet with the same ends, which are
 * counters only and hold no personal data.
 *
 * Only the session's own wallet is ever used. The request carries no wallet or id.
 */
export async function DELETE(request: NextRequest): Promise<Response> {
  const requestId = await newRequestId()
  try {
    // Cross-site requests are refused. Session cookies are SameSite=Lax as well.
    const origin = request.headers.get('origin')
    if (origin && origin !== request.nextUrl.origin) {
      return apiError(requestId, 'forbidden', 403, 'This request is not allowed.', NO_STORE)
    }
    const session = await auth()
    const wallet = session?.user?.walletAddress
    if (!wallet) {
      return apiError(requestId, 'unauthorized', 401, 'Sign in to delete your data.', NO_STORE)
    }
    const walletTrunc = truncateWallet(wallet)
    const res = await dbTry('me.deleteData', () =>
      prisma.$transaction([
        prisma.verificationProof.deleteMany({ where: { walletAddress: wallet } }),
        prisma.attestation.deleteMany({ where: { walletAddress: wallet } }),
        prisma.verificationEvent.deleteMany({ where: { walletTrunc } }),
        prisma.referral.deleteMany({ where: { issuerWallet: wallet } }),
        prisma.authNonce.deleteMany({ where: { walletAddress: wallet } }),
      ]),
    )
    if (!res.ok) {
      return apiError(requestId, 'service_unavailable', 503, errorCopy('service_unavailable'), {
        ...NO_STORE,
        'Retry-After': '30',
      })
    }
    const [proofs, attestations, events, referrals, nonces] = res.value
    return Response.json(
      {
        requestId,
        deleted: {
          proofs: proofs.count,
          attestations: attestations.count,
          events: events.count,
          referrals: referrals.count,
          nonces: nonces.count,
        },
      },
      { headers: NO_STORE },
    )
  } catch (err) {
    return errorResponse(requestId, err)
  }
}
