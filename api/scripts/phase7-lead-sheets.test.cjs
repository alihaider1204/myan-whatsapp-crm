const test = require('node:test')
const assert = require('node:assert/strict')

const {
  resolveGoogleSheetCsvUrl,
  parseCsvRows,
  extractLeadFields,
  renderGreeting,
  computeRowHash,
  LeadSheetsService,
} = require('../dist/modules/lead-sheets/lead-sheets.service')

test('Phase 7: resolveGoogleSheetCsvUrl converts edit URLs and blocks SSRF', () => {
  assert.equal(
    resolveGoogleSheetCsvUrl('https://docs.google.com/spreadsheets/d/1AbCdEfG_123/edit#gid=456'),
    'https://docs.google.com/spreadsheets/d/1AbCdEfG_123/export?format=csv&gid=456',
  )
  assert.equal(
    resolveGoogleSheetCsvUrl('https://docs.google.com/spreadsheets/d/1AbCdEfG_123/pub?output=csv'),
    'https://docs.google.com/spreadsheets/d/1AbCdEfG_123/pub?output=csv',
  )
  assert.throws(() => resolveGoogleSheetCsvUrl('http://127.0.0.1:4000/sheet.csv'), /Private or local/)
  assert.throws(() => resolveGoogleSheetCsvUrl('http://169.254.169.254/latest/meta-data'), /Private or local/)
  assert.throws(() => resolveGoogleSheetCsvUrl('file:///etc/passwd'), /http or https/)
  assert.equal(
    resolveGoogleSheetCsvUrl('http://127.0.0.1:4999/sheet.csv', true),
    'http://127.0.0.1:4999/sheet.csv',
  )
})

test('Phase 7: parseCsvRows handles BOM, CRLF, quoted commas and escaped quotes', () => {
  const csv = '\uFEFFfull_name,phone_number,email,interested_in\r\n"Tariq, Al-Mansoor",+971501234567,tariq@ae.com,"21-Ton ""Heavy"" Excavator"\r\nSara Khan,+923001112233,sara@pk.com,Wheel Loader\r\n'
  const rows = parseCsvRows(csv)
  assert.equal(rows.length, 2)
  assert.equal(rows[0].full_name, 'Tariq, Al-Mansoor')
  assert.equal(rows[0].interested_in, '21-Ton "Heavy" Excavator')
  assert.equal(rows[1].phone_number, '+923001112233')
})

test('Phase 7: extractLeadFields & renderGreeting & computeRowHash', () => {
  const fields = extractLeadFields(
    { Customer: 'Ali Raza', WhatsApp: '+923009998877', 'E-mail': 'ali@pk.com', Machine: 'Crane 50T' },
    { name: 'Customer', phone: 'WhatsApp', email: 'E-mail', interest: 'Machine' },
  )
  assert.deepEqual(fields, {
    name: 'Ali Raza',
    phone: '+923009998877',
    email: 'ali@pk.com',
    interest: 'Crane 50T',
  })

  const autoFields = extractLeadFields({
    full_name: 'Omar',
    phone_number: '+96891234567',
    email: 'omar@om.com',
    interested_in: 'Forklift',
  })
  assert.equal(autoFields.name, 'Omar')
  assert.equal(autoFields.interest, 'Forklift')

  const msg = renderGreeting('Hi {{name}}, regarding {{interest}} at {{company}}', {
    name: 'Omar',
    interest: 'Forklift',
    company: 'SA Trading',
  })
  assert.equal(msg, 'Hi Omar, regarding Forklift at SA Trading')

  const h1 = computeRowHash('s1', { phone: '971501112233', email: 'A@B.COM', interest: 'Crane' })
  const h2 = computeRowHash('s1', { phone: '971501112233', email: 'a@b.com', interest: 'crane' })
  assert.equal(h1, h2)
})

test('Phase 7: processLeadRow creates Contact, Lead, auto-assigns, arms SLA, sends automated WhatsApp & deduplicates', async () => {
  const seenHashes = new Set()
  const sendCalls = []
  let armedSla = false
  let createdLead = null

  const prisma = {
    leadSheetRow: {
      findUnique: async ({ where }) => (seenHashes.has(where.sourceId_rowHash.rowHash) ? { id: 'dup' } : null),
      create: async ({ data }) => {
        seenHashes.add(data.rowHash)
        return { id: 'row_1', ...data }
      },
    },
    contact: {
      findUnique: async () => null,
      create: async ({ data }) => ({ id: 'c_1', ...data }),
    },
    lead: {
      create: async ({ data }) => {
        createdLead = { id: 'l_1', ...data }
        return createdLead
      },
    },
  }
  const assignment = {
    autoAssign: async () => 'salesman_1',
    armSla: async () => { armedSla = true; return new Date() },
  }
  const messages = {
    findOrCreateConversation: async () => ({ conv: { id: 'conv_1', assigneeId: null }, isNew: true }),
    sendText: async (orgId, convId, body, senderId, opts) => {
      sendCalls.push({ orgId, convId, body, senderId, opts })
      return { id: 'msg_1' }
    },
  }
  const config = { get: (_k, def) => def }

  const service = new LeadSheetsService(prisma, assignment, messages, config)
  const source = {
    id: 'src_1',
    orgId: 'org_myq',
    name: 'IG Excavator Ads',
    greetingTemplate: 'Hi {{name}}, thanks for {{interest}}!',
    autoStartWhatsapp: true,
    autoAssign: true,
  }

  const r1 = await service.processLeadRow(
    source,
    'MYQ Equipment',
    { name: 'Tariq', phone: '+971501234567', email: 'tariq@ae.com', interest: 'Excavator' },
    {},
    2,
  )
  assert.equal(r1.created, true)
  assert.equal(r1.row.assignedUserId, 'salesman_1')
  assert.equal(r1.row.whatsappSent, true)
  assert.equal(armedSla, true)
  assert.equal(createdLead.assigneeId, 'salesman_1')
  assert.equal(sendCalls.length, 1)
  assert.equal(sendCalls[0].senderId, null)
  assert.equal(sendCalls[0].opts.skipWindowCheck, true)
  assert.equal(sendCalls[0].opts.systemAutomated, true)
  assert.equal(sendCalls[0].body, 'Hi Tariq, thanks for Excavator!')

  // Duplicate row skipped
  const r2 = await service.processLeadRow(
    source,
    'MYQ Equipment',
    { name: 'Tariq', phone: '+971501234567', email: 'tariq@ae.com', interest: 'Excavator' },
    {},
    2,
  )
  assert.equal(r2.created, false)
  assert.equal(r2.reason, 'duplicate')
  assert.equal(sendCalls.length, 1)
})
