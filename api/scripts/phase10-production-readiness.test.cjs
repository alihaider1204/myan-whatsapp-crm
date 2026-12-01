const test = require('node:test')
const assert = require('node:assert/strict')
const path = require('node:path')
const fs = require('node:fs')

const { QrSessionService } = require('../dist/modules/whatsapp/qr-session.service')
const { HealthController } = require('../dist/health/health.controller')

test('Phase 10: Default WA_QR_AUTH_DIR is isolated outside public uploads/', () => {
  const config = {
    get: (_key, fallback) => fallback,
  }
  const svc = new QrSessionService({}, config, { emitToOrg: () => {} }, { emit: () => {} })
  const uploadsDir = path.resolve(process.cwd(), 'uploads')
  const authRoot = svc.authRoot
  assert.ok(
    !authRoot.startsWith(uploadsDir + path.sep) && authRoot !== uploadsDir,
    `Expected authRoot (${authRoot}) to be outside public uploads (${uploadsDir})`,
  )
  assert.ok(authRoot.endsWith(path.join('data', 'wa-qr-auth')))
})

test('Phase 10: HealthController live() and check() report healthy DB + Redis', async () => {
  const prisma = { $queryRaw: async () => [{ '?column?': 1 }] }
  const queue = { client: Promise.resolve({ ping: async () => 'PONG' }) }
  const ctrl = new HealthController(prisma, queue)

  assert.deepEqual(ctrl.live(), { status: 'ok' })

  let statusCode = 200
  const res = await ctrl.check({ status: code => { statusCode = code } })
  assert.equal(statusCode, 200)
  assert.equal(res.status, 'ok')
  assert.equal(res.checks.database, 'ok')
  assert.equal(res.checks.redis, 'ok')
})

test('Phase 10: Dockerfile and render.yaml configure persistent WA_QR_AUTH_DIR and non-root ownership', () => {
  const dockerfile = fs.readFileSync(path.resolve(__dirname, '../Dockerfile'), 'utf8')
  assert.ok(dockerfile.includes('WA_QR_AUTH_DIR=/app/data/wa-qr-auth'))
  assert.ok(dockerfile.includes('npm ci --legacy-peer-deps'))
  assert.ok(dockerfile.includes('USER node'))

  const renderYaml = fs.readFileSync(path.resolve(__dirname, '../../render.yaml'), 'utf8')
  assert.ok(renderYaml.includes('WA_QR_AUTH_DIR'))
  assert.ok(renderYaml.includes('/app/data/wa-qr-auth'))
})
