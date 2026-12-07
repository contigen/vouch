import NextAuth from 'next-auth'
import Credentials from 'next-auth/providers/credentials'
import { authConfig } from './auth.config'
import { verifySignIn } from './lib/siws'

export const { handlers, signIn, signOut, auth } = NextAuth({
  ...authConfig,
  providers: [
    Credentials({
      // Only a signed message is accepted. A bare wallet address fails schema validation.
      credentials: { address: {}, nonce: {}, signature: {} },
      async authorize(credentials, request) {
        // Throws SiwsError (a CredentialsSignin) with a code the client maps to plain copy.
        const user = await verifySignIn(credentials, new Date(), request.headers)
        return { id: user.id, walletAddress: user.walletAddress }
      },
    }),
  ],
})
