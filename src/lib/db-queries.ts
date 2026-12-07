import 'server-only'
import { dbTry, type DbResult } from './db'
import { prisma } from './prisma'

export async function createOrGetUser(address: string) {
  return dbTry('createOrGetUser', () =>
    prisma.user.upsert({
      where: { walletAddress: address },
      update: {},
      create: { walletAddress: address },
    }),
  )
}

export type { DbResult }
