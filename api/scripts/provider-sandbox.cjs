// Explicit opt-in; never reads application provider credentials or a .env file.
async function main() {
  const required = ['SANDBOX_WHATSAPP_TOKEN', 'SANDBOX_WHATSAPP_NUMBER_ID', 'SANDBOX_WHATSAPP_TO']
  if (process.env.SANDBOX_SEND !== '1' || required.some(key => !process.env[key])) throw new Error('Set SANDBOX_SEND=1 and all SANDBOX_WHATSAPP_* settings for a designated test recipient')
  if (!/^\d{7,15}$/.test(process.env.SANDBOX_WHATSAPP_TO) || !/^\d+$/.test(process.env.SANDBOX_WHATSAPP_NUMBER_ID)) throw new Error('Use numeric test number identifiers and an international recipient without +')
  require('ts-node/register/transpile-only')
  require('reflect-metadata')
  const axios = require('axios'); axios.defaults.timeout = 15000
  const { MetaCloudApiProvider } = require('../src/modules/whatsapp/providers/meta.provider')
  const result = await new MetaCloudApiProvider().sendText({ to: process.env.SANDBOX_WHATSAPP_TO, phoneNumberId: process.env.SANDBOX_WHATSAPP_NUMBER_ID, accessToken: process.env.SANDBOX_WHATSAPP_TOKEN, body: 'ChatFlow automation acceptance test. Please reply TEST.' })
  console.log(JSON.stringify({ status: 'provider-accepted', messageId: result.waMessageId, note: 'Verify inbound TEST, delivered/read receipts and agent takeover in the test workspace; acceptance is not delivery confirmation.' }))
}
main().catch(() => { console.error('Provider sandbox check failed or is not configured. No credentials are printed.'); process.exitCode = 1 })
