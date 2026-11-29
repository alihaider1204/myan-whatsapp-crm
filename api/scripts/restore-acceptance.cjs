// Opt-in drill: creates and drops only randomly named databases owned by this invocation.
const { execFileSync } = require('node:child_process')
const { randomUUID } = require('node:crypto')
const { mkdtempSync, readdirSync, rmSync } = require('node:fs')
const { tmpdir } = require('node:os')
const path = require('node:path')
const { PrismaClient } = require('@prisma/client')
const assert = require('node:assert/strict')

async function main() {
  if (!process.env.TEST_DATABASE_URL) throw new Error('TEST_DATABASE_URL is required; no application .env is loaded')
  const base = new URL(process.env.TEST_DATABASE_URL)
  if (!/(test|acceptance)/i.test(base.pathname)) throw new Error('The connection must name a test/acceptance database')
  const admin = new PrismaClient({ datasources: { db: { url: base.href } } })
  const prefix = `acceptance_${randomUUID().replace(/-/g, '')}`
  const names = [`${prefix}_source`, `${prefix}_restore`], created = []
  const temp = mkdtempSync(path.join(tmpdir(), 'chatflow-restore-'))
  const bin = name => process.env.PG_BIN ? path.join(process.env.PG_BIN, name + (process.platform === 'win32' ? '.exe' : '')) : name
  const url = name => { const u = new URL(base); u.pathname = `/${name}`; return u.href }
  const pgEnv = { ...process.env, PGHOST: base.hostname, PGPORT: base.port || '5432', PGUSER: decodeURIComponent(base.username), PGPASSWORD: decodeURIComponent(base.password) }
  const run = (command, args, env = pgEnv) => execFileSync(command, args, { env, stdio: 'pipe', timeout: 120000 })
  let source, restored
  try {
    for (const name of names) { await admin.$executeRawUnsafe(`CREATE DATABASE "${name}"`); created.push(name) }
    const migrations = readdirSync(path.join(__dirname, '../prisma/migrations')).filter(n => /^\d/.test(n)).sort()
    for (const migration of migrations.slice(0, -1)) run(bin('psql'), ['-X', '-v', 'ON_ERROR_STOP=1', '-d', names[0], '-f', path.join(__dirname, '../prisma/migrations', migration, 'migration.sql')])
    source = new PrismaClient({ datasources: { db: { url: url(names[0]) } } })
    const orgId = randomUUID(), flowId = randomUUID(), contactId = randomUUID()
    const nodes = JSON.stringify([{ id: 'start', type: 'start' }, { id: 'q', type: 'question', data: { text: 'Email?', answerType: 'email', variableName: 'email' } }])
    await source.$executeRaw`INSERT INTO organizations (id, name, slug, "updatedAt") VALUES (${orgId}, 'Restore acceptance', ${prefix}, NOW())`
    await source.$executeRaw`INSERT INTO contacts (id, "orgId", name, phone, "updatedAt") VALUES (${contactId}, ${orgId}, 'Restore marker', '923000000099', NOW())`
    await source.$executeRaw`INSERT INTO chatbot_flows (id, "orgId", name, "isPublished", "triggerType", nodes, edges, "updatedAt") VALUES (${flowId}, ${orgId}, 'Legacy published flow', true, 'all', ${nodes}::jsonb, '[]'::jsonb, NOW())`
    run(bin('psql'), ['-X', '-v', 'ON_ERROR_STOP=1', '-d', names[0], '-f', path.join(__dirname, '../prisma/migrations', migrations.at(-1), 'migration.sql')])
    const publication = await source.workflowVersion.findFirst({ where: { orgId, entityId: flowId } })
    assert.ok(publication)
    assert.equal((await source.chatbotFlow.findUnique({ where: { id: flowId } })).publishedVersionId, publication.id)
    const dump = path.join(temp, 'snapshot.dump')
    run(bin('pg_dump'), ['-d', names[0], '-Fc', '-f', dump])
    run(bin('pg_restore'), ['--list', dump])
    run(bin('pg_restore'), ['--exit-on-error', '--no-owner', '--no-privileges', '-d', names[1], dump])
    restored = new PrismaClient({ datasources: { db: { url: url(names[1]) } } })
    assert.deepEqual(await restored.workflowVersion.findUnique({ where: { id: publication.id } }), publication)
    assert.equal((await restored.contact.findUnique({ where: { id: contactId } })).name, 'Restore marker')
    await assert.rejects(restored.workflowVersion.update({ where: { id: publication.id }, data: { name: 'forbidden' } }), /immutable/)
    console.log(JSON.stringify({ status: 'passed', postgres: (await admin.$queryRaw`SHOW server_version`)[0].server_version, checks: ['upgrade populated pre-publication schema', 'publication backfill and pointer', 'custom-format dump archive', 'restore into separate database', 'contact and immutable publication equality', 'immutable trigger after restore'] }, null, 2))
  } finally {
    await source?.$disconnect(); await restored?.$disconnect()
    for (const name of created.reverse()) await admin.$executeRawUnsafe(`DROP DATABASE "${name}" WITH (FORCE)`)
    await admin.$disconnect()
    rmSync(temp, { recursive: true, force: true }) // Exact mkdtemp directory from this invocation.
  }
}
main().catch(() => { console.error('Restore acceptance failed. Check PostgreSQL tools, permissions and migration compatibility.'); process.exitCode = 1 })
