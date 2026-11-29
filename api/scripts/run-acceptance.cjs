const { spawnSync } = require('node:child_process')
if (!process.env.TEST_DATABASE_URL || !process.env.TEST_REDIS_URL) {
  console.error('TEST_DATABASE_URL and TEST_REDIS_URL are required. Acceptance refuses to silently skip infrastructure checks.')
  process.exit(1)
}
for (const args of [['--test', '--test-concurrency=1', 'scripts/automation-db.test.cjs', 'scripts/production-acceptance.test.cjs'], ['scripts/restore-acceptance.cjs']]) {
  const result = spawnSync(process.execPath, args, { stdio: 'inherit', env: process.env, timeout: 180000 })
  if (result.status !== 0) process.exit(result.status || 1)
}
