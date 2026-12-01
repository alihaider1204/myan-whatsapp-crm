const test = require('node:test')
const assert = require('node:assert/strict')

const {
  validateMailHost,
  formatEmailBody,
  MailboxService,
} = require('../dist/modules/mailbox/mailbox.service')
const { QuotationsService } = require('../dist/modules/quotations/quotations.service')

test('Phase 8: validateMailHost blocks SSRF & private hosts and formatEmailBody formats cleanly', () => {
  assert.equal(validateMailHost('IMAP.GMAIL.COM'), 'imap.gmail.com')
  assert.throws(() => validateMailHost('127.0.0.1'), /Private or local/)
  assert.throws(() => validateMailHost('169.254.169.254'), /Private or local/)
  assert.throws(() => validateMailHost('10.0.0.5'), /Private or local/)
  assert.throws(() => validateMailHost('192.168.1.1'), /Private or local/)
  assert.throws(() => validateMailHost('172.16.0.1'), /Private or local/)
  assert.equal(validateMailHost('127.0.0.1', true), '127.0.0.1')

  assert.equal(formatEmailBody('Quote Request', 'Need 2 excavators'), '[Subject: Quote Request]\n\nNeed 2 excavators')
  assert.equal(formatEmailBody(null, 'Hello'), 'Hello')
})

test('Phase 8: MailboxService.ingestInboundEmail deduplicates, auto-assigns, arms SLA & emits Socket.IO', async () => {
  const seenIds = new Set()
  const emitted = []
  let armedSla = false

  const prisma = {
    message: {
      findFirst: async ({ where }) => (seenIds.has(where.providerMessageId) ? { id: 'dup' } : null),
      create: async ({ data }) => {
        seenIds.add(data.providerMessageId)
        return { id: 'msg_email_1', ...data }
      },
    },
    conversation: {
      update: async ({ data }) => data,
    },
  }
  const config = { get: (_k, def) => def }
  const emailService = {}
  const assignment = {
    autoAssign: async () => 'salesman_1',
    armSla: async () => { armedSla = true; return new Date() },
  }
  const gateway = {
    emitToConversationMembers: (orgId, assigneeId, event, data) => emitted.push({ orgId, assigneeId, event, data }),
    emitToConversation: (convId, event, data) => emitted.push({ convId, event, data }),
  }
  const messages = {
    findOrCreateConversation: async () => ({ conv: { id: 'conv_email_1', assigneeId: null, lastHumanReplyAt: null }, isNew: true }),
  }

  const service = new MailboxService(prisma, config, emailService, assignment, gateway, messages)
  const box = { id: 'mb_1', email: 'info@myq.ae', autoAssign: true }

  const r1 = await service.ingestInboundEmail('org_myq', box, {
    fromEmail: 'buyer@client.ae',
    fromName: 'Ahmed Client',
    subject: 'Excavator Quote',
    body: 'Please send quote for 2 units.',
    messageId: '<msg-001@client.ae>',
  })
  assert.equal(r1.created, true)
  assert.equal(r1.assigneeId, 'salesman_1')
  assert.equal(armedSla, true)
  assert.equal(emitted[0].event, 'message:inbound')
  assert.equal(emitted[0].assigneeId, 'salesman_1')

  // Duplicate messageId skipped
  const r2 = await service.ingestInboundEmail('org_myq', box, {
    fromEmail: 'buyer@client.ae',
    fromName: 'Ahmed Client',
    subject: 'Excavator Quote',
    body: 'Please send quote for 2 units.',
    messageId: '<msg-001@client.ae>',
  })
  assert.equal(r2.created, false)
  assert.equal(r2.reason, 'duplicate')
})

test('Phase 8: QuotationsService.sendViaEmail & sendMultiChannel enforce approval locks and send PDF', async () => {
  const emailSent = []
  const waSent = []
  let statusUpdated = null

  const baseQuote = {
    id: 'q_1',
    orgId: 'org_myq',
    quoteNumber: 'MYQE-2026-0001',
    currentRevision: 1,
    status: 'DRAFT',
    currency: 'AED',
    total: 100000,
    contactId: 'c_1',
    conversationId: 'conv_wa_1',
    pdfStorageKey: 'pdf_key',
    items: [],
    revisions: [],
    org: { name: 'MYQ Equipment' },
    contact: { name: 'Tariq', email: 'tariq@ae.com' },
  }

  const prisma = {
    quotation: {
      findFirst: async () => baseQuote,
      update: async ({ data }) => { statusUpdated = data.status; return { ...baseQuote, ...data } },
    },
  }
  const pdf = { render: async () => Buffer.from('%PDF-1.4') }
  const media = { read: async () => ({ buffer: Buffer.from('%PDF-1.4 mock') }) }
  const messages = {
    sendMedia: async (_orgId, convId, payload) => {
      waSent.push({ convId, filename: payload.file.originalname })
      return { id: 'wa_msg_1' }
    },
  }
  const mailbox = {
    sendEmailViaOrgMailbox: async (_orgId, opts) => {
      emailSent.push(opts)
      return { messageId: '<sent-1@myq.ae>' }
    },
  }

  const service = new QuotationsService(prisma, pdf, media, messages, undefined, undefined, mailbox)

  // Block PENDING_APPROVAL
  baseQuote.status = 'PENDING_APPROVAL'
  await assert.rejects(() => service.sendMultiChannel('org_myq', 'q_1', { channel: 'both' }, 'u_1'), /CEO discount approval/)

  // Block REJECTED
  baseQuote.status = 'REJECTED'
  await assert.rejects(() => service.sendViaEmail('org_myq', 'q_1', undefined, 'u_1'), /Rejected quotations/)

  // Invalid channel
  baseQuote.status = 'APPROVED'
  await assert.rejects(() => service.sendMultiChannel('org_myq', 'q_1', { channel: 'sms' }, 'u_1'), /whatsapp, email, or both/)

  // Send via BOTH (WhatsApp + Email)
  const bothRes = await service.sendMultiChannel('org_myq', 'q_1', { channel: 'both' }, 'u_1')
  assert.equal(bothRes.channel, 'both')
  assert.equal(waSent.length, 1)
  assert.equal(emailSent.length, 1)
  assert.equal(emailSent[0].to, 'tariq@ae.com')
  assert.equal(emailSent[0].attachments[0].filename, 'MYQE-2026-0001-Rev1.pdf')
  assert.equal(statusUpdated, 'SENT')
})
