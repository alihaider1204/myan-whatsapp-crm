const test = require('node:test')
const assert = require('node:assert/strict')

const {
  toWhatsAppJid,
  jidToE164,
  phoneNumberIdForQr,
  orgIdFromQrPhoneNumberId,
  unwrapBaileysMessage,
  mapBaileysMessageToWebhook,
  QrSessionService,
} = require('../dist/modules/whatsapp/qr-session.service')
const { QrWhatsAppProvider } = require('../dist/modules/whatsapp/providers/qr.provider')
const { WhatsappService } = require('../dist/modules/whatsapp/whatsapp.service')
const { MockWhatsAppProvider } = require('../dist/modules/whatsapp/providers/mock.provider')

test('Phase 6: JID and QR phoneNumberId helpers', () => {
  assert.equal(phoneNumberIdForQr('org_123'), 'qr_org_123')
  assert.equal(orgIdFromQrPhoneNumberId('qr_org_123'), 'org_123')
  assert.equal(orgIdFromQrPhoneNumberId('12345678'), null)

  assert.equal(toWhatsAppJid('+971 50 123 4567'), '971501234567@s.whatsapp.net')
  assert.throws(() => toWhatsAppJid('123'), /Invalid WhatsApp phone number/)

  assert.equal(jidToE164('971501234567:14@s.whatsapp.net'), '971501234567')
  assert.equal(jidToE164('923001112233@s.whatsapp.net'), '923001112233')
  assert.equal(jidToE164(null), null)
})

test('Phase 6: Baileys inbound message mapping & unwrapping', () => {
  // Plain text
  const textPayload = mapBaileysMessageToWebhook('org_1', {
    key: { remoteJid: '971501112233@s.whatsapp.net', fromMe: false, id: 'm1' },
    pushName: 'Ahmed UAE',
    messageTimestamp: 1700000000,
    message: { conversation: 'Need 21-ton excavator price' },
  })
  assert.equal(textPayload.entry[0].changes[0].value.metadata.phone_number_id, 'qr_org_1')
  assert.equal(textPayload.entry[0].changes[0].value.contacts[0].profile.name, 'Ahmed UAE')
  assert.equal(textPayload.entry[0].changes[0].value.messages[0].text.body, 'Need 21-ton excavator price')

  // Ephemeral extendedTextMessage
  const ephemPayload = mapBaileysMessageToWebhook('org_2', {
    key: { remoteJid: '96891234567@s.whatsapp.net', fromMe: false, id: 'm2' },
    message: { ephemeralMessage: { message: { extendedTextMessage: { text: 'Hello Oman' } } } },
  })
  assert.equal(ephemPayload.entry[0].changes[0].value.messages[0].text.body, 'Hello Oman')

  // Document message
  const docPayload = mapBaileysMessageToWebhook('org_3', {
    key: { remoteJid: '923001234567@s.whatsapp.net', fromMe: false, id: 'm3' },
    message: { documentMessage: { mimetype: 'application/pdf', fileName: 'PO.pdf', caption: 'Signed PO' } },
  })
  assert.equal(docPayload.entry[0].changes[0].value.messages[0].type, 'document')
  assert.equal(docPayload.entry[0].changes[0].value.messages[0].document.filename, 'PO.pdf')

  // Ignored cases: fromMe, groups, status broadcast
  assert.equal(mapBaileysMessageToWebhook('org_1', {
    key: { remoteJid: '971501112233@s.whatsapp.net', fromMe: true, id: 'm4' },
    message: { conversation: 'self' },
  }), null)
  assert.equal(mapBaileysMessageToWebhook('org_1', {
    key: { remoteJid: '120363000000@g.us', fromMe: false, id: 'm5' },
    message: { conversation: 'group msg' },
  }), null)
  assert.equal(mapBaileysMessageToWebhook('org_1', {
    key: { remoteJid: 'status@broadcast', fromMe: false, id: 'm6' },
    message: { conversation: 'status' },
  }), null)
  assert.equal(unwrapBaileysMessage(null), null)
})

test('Phase 6: QrSessionService + QrWhatsAppProvider sendText, sendTemplate, sendMedia & pacing', async () => {
  const sentCalls = []
  const config = {
    get: (k, def) => (k === 'WA_QR_SEND_DELAY_MS' ? 0 : k === 'WA_QR_AUTH_DIR' ? './uploads/test-qr-auth' : def),
  }
  const gateway = { emitToManagers: () => {} }
  const events = { emit: () => {} }
  const prisma = { wabaAccount: {}, orgSettings: {} }

  const service = new QrSessionService(prisma, config, gateway, events)
  const provider = new QrWhatsAppProvider(service)

  // Unconnected throws ServiceUnavailableException
  await assert.rejects(
    () => provider.sendText({ to: '+971501112233', body: 'hi', phoneNumberId: 'qr_org_a', accessToken: 'qr-session' }),
    /not connected/,
  )

  // Inject mock connected socket into internal session map
  service.sessions.set('org_a', {
    orgId: 'org_a',
    status: 'CONNECTED',
    qrDataUrl: null,
    phoneNumber: '+971500000001',
    displayName: 'MYQ UAE',
    lastError: null,
    retries: 0,
    manualClose: false,
    updatedAt: new Date(),
    sock: {
      sendMessage: async (jid, payload) => {
        sentCalls.push({ jid, payload })
        return { key: { id: `baileys_${sentCalls.length}` } }
      },
    },
  })

  // Text send
  const r1 = await provider.sendText({
    to: '+971501112233',
    body: 'Assalam o Alaikum from MYQ!',
    phoneNumberId: 'qr_org_a',
    accessToken: 'qr-session',
  })
  assert.equal(r1.waMessageId, 'baileys_1')
  assert.equal(sentCalls[0].jid, '971501112233@s.whatsapp.net')
  assert.equal(sentCalls[0].payload.text, 'Assalam o Alaikum from MYQ!')

  // Template fallback renders parameters as free-form text
  const r2 = await provider.sendTemplate({
    to: '+96891234567',
    templateName: 'ig_lead_greeting',
    language: 'en',
    components: [{ type: 'body', parameters: [{ type: 'text', text: 'Hi Ali, thanks for your Excavator inquiry!' }] }],
    phoneNumberId: 'qr_org_a',
    accessToken: 'qr-session',
  })
  assert.equal(r2.waMessageId, 'baileys_2')
  assert.equal(sentCalls[1].payload.text, 'Hi Ali, thanks for your Excavator inquiry!')

  // Upload + send PDF document
  const pdfBuf = Buffer.from('%PDF-1.4 test')
  const mediaId = await provider.uploadMedia(pdfBuf, 'application/pdf', 'MYQE-2026-0001.pdf')
  assert.ok(mediaId.startsWith('qr_media_'))

  const r3 = await provider.sendMedia({
    to: '+971501112233',
    type: 'document',
    mediaId,
    caption: 'Your Quotation PDF',
    filename: 'MYQE-2026-0001.pdf',
    phoneNumberId: 'qr_org_a',
    accessToken: 'qr-session',
  })
  assert.equal(r3.waMessageId, 'baileys_3')
  assert.equal(sentCalls[2].payload.fileName, 'MYQE-2026-0001.pdf')
  assert.equal(sentCalls[2].payload.mimetype, 'application/pdf')
  assert.ok(Buffer.isBuffer(sentCalls[2].payload.document))
})

test('Phase 6: WhatsappService routes businessId=qr accounts to QrWhatsAppProvider automatically', async () => {
  const prisma = {
    wabaAccount: {
      findFirst: async () => ({
        id: 'waba_qr_1',
        orgId: 'org_a',
        phoneNumberId: 'qr_org_a',
        businessId: 'qr',
        accessTokenEnc: 'invalid-or-mock',
        status: 'CONNECTED',
      }),
    },
  }
  const config = { get: (_k, def) => def }
  const mockProvider = new MockWhatsAppProvider()
  const qrSessions = new QrSessionService(prisma, config, { emitToManagers: () => {} }, { emit: () => {} })
  const qrProvider = new QrWhatsAppProvider(qrSessions)
  const service = new WhatsappService(prisma, config, mockProvider, qrProvider, qrSessions)

  const resolved = await service.getProviderAndCredentials('org_a')
  assert.equal(resolved.provider, qrProvider)
})
