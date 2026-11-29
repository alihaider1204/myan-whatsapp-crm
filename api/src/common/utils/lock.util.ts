import { PrismaClient } from '@prisma/client'
import { createHash } from 'crypto'

function lockKey(name: string): bigint {
  const hex = createHash('sha256').update(name).digest('hex').slice(0, 15)
  return BigInt(`0x${hex}`)
}

/**
 * Runs `fn` only if this process acquires a Postgres advisory lock for `name`.
 * Keeps cron jobs from running twice when the API is scaled to several instances.
 */
export async function withAdvisoryLock(prisma: PrismaClient, name: string, fn: () => Promise<void>) {
  const key = lockKey(name)
  // A transaction pins one connection. Session locks on the pooled client can
  // be acquired and released on different connections, leaking the lock and
  // allowing a later call on the owning connection to acquire it recursively.
  await prisma.$transaction(async tx => {
    const rows = await tx.$queryRaw<Array<{ locked: boolean }>>`SELECT pg_try_advisory_xact_lock(${key}) AS locked`
    if (rows[0]?.locked) await fn()
  }, { timeout: 10 * 60 * 1000 })
}
