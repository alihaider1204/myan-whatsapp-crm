/**
 * Step B: Check / fix WABA subscribed_apps
 * Usage: node scripts/check-subscribed-apps.js
 * Requires: Docker/Postgres running, CONNECTED WABA with encrypted token
 */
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

async function checkSubscribed(wabaId, token) {
  const url = `https://graph.facebook.com/v20.0/${wabaId}/subscribed_apps`
  const res = await axios.get(url, { headers: { Authorization: `Bearer ${token}` } })
  return res.data
}

async function subscribe(wabaId, token) {
  const url = `https://graph.facebook.com/v20.0/${wabaId}/subscribed_apps`
  const res = await axios.post(url, null, { headers: { Authorization: `Bearer ${token}` } })
  return res.data
}

async function main() {
  console.log('APP_URL=', process.env.APP_URL)
  console.log('Expected Meta Callback URL=', `${process.env.APP_URL}/api/v1/webhooks/whatsapp`)

  const account = await p.wabaAccount.findFirst({
    where: { status: 'CONNECTED', phoneNumberId: { not: 'mock_phone_number_id_123' } },
    orderBy: { updatedAt: 'desc' },
  })
  if (!account) {
    console.log('No CONNECTED real WABA account found')
    return
  }

  console.log('Using account:', {
    phoneNumber: account.phoneNumber,
    phoneNumberId: account.phoneNumberId,
    wabaId: account.wabaId,
    displayName: account.displayName,
  })

  const token = decrypt(account.accessTokenEnc)

  console.log('\n--- GET subscribed_apps (before) ---')
  let before
  try {
    before = await checkSubscribed(account.wabaId, token)
    console.log(JSON.stringify(before, null, 2))
  } catch (e) {
    console.error('GET failed:', e.response?.data || e.message)
    return
  }

  const empty = !before?.data?.length
  if (empty) {
    console.log('\n--- data empty → POST subscribed_apps ---')
    try {
      const postRes = await subscribe(account.wabaId, token)
      console.log(JSON.stringify(postRes, null, 2))
    } catch (e) {
      console.error('POST failed:', e.response?.data || e.message)
      return
    }

    console.log('\n--- GET subscribed_apps (after) ---')
    const after = await checkSubscribed(account.wabaId, token)
    console.log(JSON.stringify(after, null, 2))
  } else {
    console.log('\nApp already subscribed to WABA — no POST needed')
  }
}

main().finally(() => p.$disconnect())
