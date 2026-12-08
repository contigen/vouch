'use server'

import { auth, signOut } from '@/auth'
import { redirect } from 'next/navigation'

/** Returns the current session, or null when the visitor is signed out. */
export async function getUserSession() {
  const session = await auth()
  if (!session?.user?.id) return null
  return session
}

/** Returns the current session or redirects to /connect. Call at the top of every Server Action. */
export async function requireUserSession() {
  const session = await getUserSession()
  if (!session) redirect('/connect')
  return session
}

/** Returns the signed-in user's id or redirects to /connect. */
export async function getUserId() {
  const session = await requireUserSession()
  return session.user.id
}

/** Ends the session and sends the visitor to /connect. Safe to call when already signed out. */
export async function signOutAction() {
  await signOut({ redirectTo: '/connect?reason=session' })
}
