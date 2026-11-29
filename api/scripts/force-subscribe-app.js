require('dotenv').config()
const { PrismaClient } = require('@prisma/client')
const { createDecipheriv } = require('crypto')
const axios = require('axios')

const p = new PrismaClient()

function decrypt(text) {
  const raw = process.env.ENCRYPTION_KEY || 'chatflow_enc_key_32chars_devonly!'
  const key = Buffer.from(raw.padEnd(32, '0').slice(0, 32))
  const [ivHex, encHex] = text.split(':')
  const iv = Buffer.from(ivHex, 'hex')
  const enc = Buffer.from(encHex, 'hex')
  const decipher = createDecipheriv('aes-256-cbc', key, iv)
  return Buffer.concat([decipher.update(enc), decipher.final()]).toString('utf8')
}

async function main() {
  const account = await p.wabaAccount.findFirst({
    where: { phoneNumberId: '1357306850793754' },
  })
  if (!account) {
    console.log('Account not found')
    return
  }

  const token = decrypt(account.accessTokenEnc)
  const wabaId = account.wabaId
  const url = `https://graph.facebook.com/v20.0/${wabaId}/subscribed_apps`

  console.log('App ID (ours):', process.env.META_APP_ID)
  console.log('WABA ID:', wabaId)

  console.log('\n--- POST subscribed_apps ---')
  try {
    const post = await axios.post(url, null, {
      headers: { Authorization: `Bearer ${token}` },
    })
    console.log(JSON.stringify(post.data, null, 2))
  } catch (e) {
    console.error('POST failed:', JSON.stringify(e.response?.data || e.message, null, 2))
  }

  console.log('\n--- GET subscribed_apps (after) ---')
  const get = await axios.get(url, {
    headers: { Authorization: `Bearer ${token}` },
  })
  console.log(JSON.stringify(get.data, null, 2))

  const ours = (get.data.data || []).some(
    (x) => x.whatsapp_business_api_data?.id === process.env.META_APP_ID,
  )
  console.log('\nOur testingwa app subscribed?', ours ? 'YES' : 'NO')
}

main().finally(() => p.$disconnect())
