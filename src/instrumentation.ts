export async function register() {
  if (process.env.NEXT_RUNTIME !== 'nodejs') return
  const { assertEnv, CORE_KEYS } = await import('@/lib/env')
  // AUTH_SECRET and DATABASE_URL always gate startup. Production checks everything.
  if (process.env.NODE_ENV === 'production') assertEnv(process.env)
  else assertEnv(process.env, CORE_KEYS)
}
