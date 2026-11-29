/**
 * Mass feature smoke test against local ChatFlow API
 * Run: node scripts/mass-test.js
 */
require('dotenv').config()
const axios = require('axios')

const BASE = process.env.API_BASE || 'http://localhost:4000/api/v1'
const results = []

function ok(area, name, detail = '') {
  results.push({ area, name, status: 'PASS', detail })
  console.log(`  ✅ ${name}${detail ? ' — ' + detail : ''}`)
}
function fail(area, name, detail = '') {
  results.push({ area, name, status: 'FAIL', detail: String(detail).slice(0, 300) })
  console.log(`  ❌ ${name} — ${String(detail).slice(0, 200)}`)
}
function skip(area, name, detail = '') {
  results.push({ area, name, status: 'SKIP', detail })
  console.log(`  ⏭️  ${name} — ${detail}`)
}

async function tryReq(fn) {
  try {
    return await fn()
  } catch (e) {
    const msg = e.response?.data?.message || e.response?.data?.error || e.message
    const status = e.response?.status
    throw new Error(status ? `${status}: ${typeof msg === 'string' ? msg : JSON.stringify(msg)}` : String(msg))
  }
}

async function main() {
  const api = axios.create({ baseURL: BASE, validateStatus: () => true })
  let token = null
  let orgId = null
  let contactId = null
  let conversationId = null
  let templateId = null
  let campaignId = null
  let dealId = null
  let leadId = null
  let taskId = null
  let flowId = null
  let labelId = null
  let apiKeyId = null

  console.log('\n=== AUTH ===')
  {
    const area = 'Auth'
    const login = await api.post('/auth/login', { email: 'admin@chatflow.ai', password: 'Admin1234!' })
    if (login.status === 200 || login.status === 201) {
      token = login.data.accessToken
      ok(area, 'Login', `token ok`)
    } else fail(area, 'Login', `${login.status} ${JSON.stringify(login.data)}`)

    if (!token) {
      console.log('\nCannot continue without login.')
      return
    }
    api.defaults.headers.common.Authorization = `Bearer ${token}`

    const me = await api.get('/auth/me').catch(() => api.get('/users/me'))
    if (me.status >= 200 && me.status < 300) ok(area, 'Get current user', me.data?.email || me.data?.user?.email || 'ok')
    else fail(area, 'Get current user', `${me.status}`)

    const forgot = await api.post('/auth/forgot-password', { email: 'admin@chatflow.ai' })
    if (forgot.status >= 200 && forgot.status < 300) ok(area, 'Forgot password endpoint')
    else fail(area, 'Forgot password endpoint', `${forgot.status} ${JSON.stringify(forgot.data)}`)
  }

  console.log('\n=== ORG / TEAMS ===')
  {
    const area = 'Teams/Org'
    const org = await api.get('/orgs/me')
    if (org.status === 200) {
      orgId = org.data.id
      ok(area, 'GET /orgs/me', org.data.name)
    } else fail(area, 'GET /orgs/me', org.status)

    const patch = await api.patch('/orgs/me', { name: org.data?.name || 'ChatFlow' })
    if (patch.status >= 200 && patch.status < 300) ok(area, 'PATCH /orgs/me')
    else fail(area, 'PATCH /orgs/me', `${patch.status} ${JSON.stringify(patch.data)}`)

    const members = await api.get('/orgs/me/members')
    if (members.status === 200 && Array.isArray(members.data)) ok(area, 'GET members', `${members.data.length} members`)
    else fail(area, 'GET members', `${members.status}`)

    const invite = await api.post('/orgs/me/members', { email: `testagent_${Date.now()}@example.com`, role: 'AGENT' })
    if (invite.status >= 200 && invite.status < 300) {
      ok(area, 'Invite member')
      const mid = invite.data.id
      if (mid) {
        const role = await api.patch(`/orgs/me/members/${mid}/role`, { role: 'MANAGER' })
        if (role.status >= 200 && role.status < 300) ok(area, 'Update member role')
        else fail(area, 'Update member role', `${role.status} ${JSON.stringify(role.data)}`)
        const rem = await api.delete(`/orgs/me/members/${mid}`)
        if (rem.status >= 200 && rem.status < 300) ok(area, 'Remove member')
        else fail(area, 'Remove member', `${rem.status}`)
      }
    } else fail(area, 'Invite member', `${invite.status} ${JSON.stringify(invite.data)}`)
  }

  console.log('\n=== CONTACTS ===')
  {
    const area = 'Contacts'
    const list = await api.get('/contacts', { params: { limit: 20 } })
    if (list.status === 200 && list.data?.data) ok(area, 'List contacts', `total=${list.data.total}`)
    else fail(area, 'List contacts', `${list.status}`)

    const phone = `92${Date.now().toString().slice(-9)}`
    const create = await api.post('/contacts', { phone, name: 'Mass Test Contact', email: 'mass@test.com', tags: ['Test'] })
    if (create.status >= 200 && create.status < 300) {
      contactId = create.data.id
      ok(area, 'Create contact', contactId)
    } else fail(area, 'Create contact', `${create.status} ${JSON.stringify(create.data)}`)

    if (contactId) {
      const upd = await api.patch(`/contacts/${contactId}`, { name: 'Mass Test Updated' })
      if (upd.status >= 200 && upd.status < 300) ok(area, 'Update contact')
      else fail(area, 'Update contact', `${upd.status}`)

      const one = await api.get(`/contacts/${contactId}`)
      if (one.status === 200) ok(area, 'Get contact by id')
      else fail(area, 'Get contact by id', one.status)

      const exp = await api.get('/contacts/export/csv', { responseType: 'arraybuffer' })
      if (exp.status === 200) ok(area, 'Export CSV', `bytes=${exp.data?.byteLength || 0}`)
      else fail(area, 'Export CSV', exp.status)
    }
  }

  console.log('\n=== WHATSAPP / CONVERSATIONS / MESSAGES ===')
  {
    const area = 'Inbox/WhatsApp'
    const accounts = await api.get('/whatsapp/accounts')
    if (accounts.status === 200) {
      const rows = Array.isArray(accounts.data) ? accounts.data : accounts.data?.data || []
      const connected = rows.filter(a => a.status === 'CONNECTED')
      ok(area, 'List WhatsApp accounts', `${connected.length} connected / ${rows.length} total`)
      if (!connected.length) fail(area, 'Connected WhatsApp account', 'none CONNECTED')
      else ok(area, 'Connected WhatsApp account', connected[0].phoneNumber)
    } else fail(area, 'List WhatsApp accounts', accounts.status)

    const convos = await api.get('/conversations', { params: { limit: 20 } })
    if (convos.status === 200 && convos.data?.data) {
      ok(area, 'List conversations', `total=${convos.data.total}`)
      conversationId = convos.data.data.find(c => c.contact?.phone?.includes('923048887011'))?.id
        || convos.data.data[0]?.id
    } else fail(area, 'List conversations', convos.status)

    if (conversationId) {
      const msgs = await api.get(`/conversations/${conversationId}/messages`)
      if (msgs.status === 200) ok(area, 'List messages', `count=${msgs.data?.data?.length ?? '?'}`)
      else fail(area, 'List messages', msgs.status)

      const read = await api.patch(`/conversations/${conversationId}/read`)
      if (read.status >= 200 && read.status < 300) ok(area, 'Mark read')
      else fail(area, 'Mark read', `${read.status}`)

      const members = await api.get('/orgs/me/members')
      const userId = members.data?.[0]?.user?.id
      if (userId) {
        const assign = await api.patch(`/conversations/${conversationId}/assign`, { assigneeId: userId })
        if (assign.status >= 200 && assign.status < 300) ok(area, 'Assign conversation')
        else fail(area, 'Assign conversation', `${assign.status} ${JSON.stringify(assign.data)}`)
      }

      const pin = await api.patch(`/conversations/${conversationId}/pin`, { pin: true })
      if (pin.status >= 200 && pin.status < 300) ok(area, 'Pin conversation')
      else fail(area, 'Pin conversation', `${pin.status} ${JSON.stringify(pin.data)}`)

      // Send may fail if Meta token / 24h window / recipient / server crash
      try {
        const send = await api.post(`/conversations/${conversationId}/messages/text`, { body: 'Mass test ping from CRM ' + Date.now() }, { timeout: 20000 })
        if (send.status >= 200 && send.status < 300) ok(area, 'Send WhatsApp text', send.data?.id)
        else fail(area, 'Send WhatsApp text', `${send.status}: ${JSON.stringify(send.data)}`)
      } catch (e) {
        fail(area, 'Send WhatsApp text', e.message || e)
        // wait for API recover if crash
        await new Promise(r => setTimeout(r, 3000))
      }

      try {
        const resolve = await api.patch(`/conversations/${conversationId}/resolve`)
        if (resolve.status >= 200 && resolve.status < 300) ok(area, 'Resolve conversation')
        else fail(area, 'Resolve conversation', resolve.status)
      } catch (e) { fail(area, 'Resolve conversation', e.message) }

      try {
        const reopen = await api.patch(`/conversations/${conversationId}/reopen`)
        if (reopen.status >= 200 && reopen.status < 300) ok(area, 'Reopen conversation')
        else fail(area, 'Reopen conversation', reopen.status)
      } catch (e) { fail(area, 'Reopen conversation', e.message) }
    } else skip(area, 'Message/assign/send tests', 'no conversation found')
  }

  console.log('\n=== LABELS ===')
  {
    const area = 'Labels'
    const list = await api.get('/labels')
    if (list.status === 200) ok(area, 'List labels', `count=${Array.isArray(list.data) ? list.data.length : '?'}`)
    else fail(area, 'List labels', `${list.status} ${JSON.stringify(list.data)}`)

    const create = await api.post('/labels', { name: `test_${Date.now()}`, color: '#6366F1' })
    if (create.status >= 200 && create.status < 300) {
      labelId = create.data.id
      ok(area, 'Create label')
    } else fail(area, 'Create label', `${create.status} ${JSON.stringify(create.data)}`)

    if (labelId && conversationId) {
      const add = await api.post(`/conversations/${conversationId}/labels/${labelId}`)
      if (add.status >= 200 && add.status < 300) ok(area, 'Add label to conversation')
      else fail(area, 'Add label to conversation', `${add.status} ${JSON.stringify(add.data)}`)

      const rem = await api.delete(`/conversations/${conversationId}/labels/${labelId}`)
      if (rem.status >= 200 && rem.status < 300) ok(area, 'Remove label from conversation')
      else fail(area, 'Remove label from conversation', `${rem.status}`)
    }

    if (labelId) {
      const del = await api.delete(`/labels/${labelId}`)
      if (del.status >= 200 && del.status < 300) ok(area, 'Delete label')
      else fail(area, 'Delete label', del.status)
    }
  }

  console.log('\n=== TEMPLATES ===')
  {
    const area = 'Templates'
    const list = await api.get('/templates', { params: { limit: 50 } })
    if (list.status === 200) ok(area, 'List templates', `total=${list.data?.total ?? '?'}`)
    else fail(area, 'List templates', list.status)

    const name = `mass_test_${Date.now()}`
    const create = await api.post('/templates', {
      name,
      category: 'UTILITY',
      language: 'en',
      components: [{ type: 'BODY', text: 'Hello {{1}}, this is a mass test.' }],
    })
    if (create.status >= 200 && create.status < 300) {
      templateId = create.data.id
      ok(area, 'Create template', templateId)
    } else fail(area, 'Create template', `${create.status} ${JSON.stringify(create.data)}`)

    if (templateId) {
      const submit = await api.post(`/templates/${templateId}/submit`)
      if (submit.status >= 200 && submit.status < 300) ok(area, 'Submit template', submit.data?.status || 'ok')
      else fail(area, 'Submit template', `${submit.status} ${JSON.stringify(submit.data)}`)

      const sync = await api.post(`/templates/${templateId}/sync`)
      if (sync.status >= 200 && sync.status < 300) ok(area, 'Sync template')
      else fail(area, 'Sync template', `${sync.status} ${JSON.stringify(sync.data)}`)

      const del = await api.delete(`/templates/${templateId}`)
      if (del.status >= 200 && del.status < 300) ok(area, 'Delete template')
      else fail(area, 'Delete template', `${del.status} ${JSON.stringify(del.data)}`)
    }
  }

  console.log('\n=== CAMPAIGNS ===')
  {
    const area = 'Campaigns'
    const list = await api.get('/campaigns', { params: { limit: 50 } })
    if (list.status === 200) ok(area, 'List campaigns', `total=${list.data?.total ?? '?'}`)
    else fail(area, 'List campaigns', list.status)

    const create = await api.post('/campaigns', { name: `Mass Campaign ${Date.now()}`, type: 'broadcast' })
    if (create.status >= 200 && create.status < 300) {
      campaignId = create.data.id
      ok(area, 'Create campaign')
    } else fail(area, 'Create campaign', `${create.status} ${JSON.stringify(create.data)}`)

    if (campaignId && contactId) {
      const add = await api.post(`/campaigns/${campaignId}/contacts`, { contactIds: [contactId] })
      if (add.status >= 200 && add.status < 300) ok(area, 'Add contacts to campaign')
      else fail(area, 'Add contacts to campaign', `${add.status} ${JSON.stringify(add.data)}`)
    }

    if (campaignId) {
      const send = await api.post(`/campaigns/${campaignId}/send`)
      if (send.status >= 200 && send.status < 300) ok(area, 'Send/queue campaign', send.data?.message || 'queued')
      else fail(area, 'Send/queue campaign', `${send.status} ${JSON.stringify(send.data)}`)

      const pause = await api.post(`/campaigns/${campaignId}/pause`)
      if (pause.status >= 200 && pause.status < 300) ok(area, 'Pause campaign')
      else fail(area, 'Pause campaign', `${pause.status} ${JSON.stringify(pause.data)}`)

      const cancel = await api.post(`/campaigns/${campaignId}/cancel`)
      if (cancel.status >= 200 && cancel.status < 300) ok(area, 'Cancel campaign')
      else fail(area, 'Cancel campaign', `${cancel.status}`)

      const del = await api.delete(`/campaigns/${campaignId}`)
      if (del.status >= 200 && del.status < 300) ok(area, 'Delete campaign')
      else fail(area, 'Delete campaign', `${del.status}`)
    }
  }

  console.log('\n=== CRM ===')
  {
    const area = 'CRM'
    const leads = await api.get('/crm/leads', { params: { limit: 20 } })
    if (leads.status === 200) ok(area, 'List leads')
    else fail(area, 'List leads', `${leads.status} ${JSON.stringify(leads.data)}`)

    const lead = await api.post('/crm/leads', { title: 'Mass Lead', status: 'NEW', value: 1000 })
    if (lead.status >= 200 && lead.status < 300) {
      leadId = lead.data.id
      ok(area, 'Create lead')
    } else fail(area, 'Create lead', `${lead.status} ${JSON.stringify(lead.data)}`)

    if (leadId) {
      const upd = await api.patch(`/crm/leads/${leadId}`, { status: 'QUALIFIED' })
      if (upd.status >= 200 && upd.status < 300) ok(area, 'Update lead')
      else fail(area, 'Update lead', `${upd.status}`)
    }

    const deals = await api.get('/crm/deals', { params: { limit: 20 } })
    if (deals.status === 200) ok(area, 'List deals')
    else fail(area, 'List deals', deals.status)

    const deal = await api.post('/crm/deals', { title: 'Mass Deal', value: 5000, stage: 'new' })
    if (deal.status >= 200 && deal.status < 300) {
      dealId = deal.data.id
      ok(area, 'Create deal')
    } else fail(area, 'Create deal', `${deal.status} ${JSON.stringify(deal.data)}`)

    if (dealId) {
      const upd = await api.patch(`/crm/deals/${dealId}`, { stage: 'qualified' })
      if (upd.status >= 200 && upd.status < 300) ok(area, 'Update deal stage')
      else fail(area, 'Update deal stage', `${upd.status}`)
    }

    const tasks = await api.get('/crm/tasks', { params: { limit: 20 } })
    if (tasks.status === 200) ok(area, 'List tasks')
    else fail(area, 'List tasks', tasks.status)

    const task = await api.post('/crm/tasks', { title: 'Mass Task', dueAt: new Date(Date.now() + 86400000).toISOString() })
    if (task.status >= 200 && task.status < 300) {
      taskId = task.data.id
      ok(area, 'Create task')
    } else fail(area, 'Create task', `${task.status} ${JSON.stringify(task.data)}`)

    if (taskId) {
      const upd = await api.patch(`/crm/tasks/${taskId}`, { isDone: true })
      if (upd.status >= 200 && upd.status < 300) ok(area, 'Mark task done')
      else fail(area, 'Mark task done', `${upd.status} ${JSON.stringify(upd.data)}`)
    }
  }

  console.log('\n=== CHATBOT ===')
  {
    const area = 'Chatbot'
    const list = await api.get('/chatbot/flows')
    if (list.status === 200) ok(area, 'List flows', `total=${list.data?.total ?? '?'}`)
    else fail(area, 'List flows', `${list.status}`)

    const create = await api.post('/chatbot/flows', {
      name: `Mass Flow ${Date.now()}`,
      triggerType: 'keyword',
      triggerValue: 'masshello',
      nodes: [
        { id: 'start', type: 'start', data: {} },
        { id: 'welcome', type: 'text', data: { text: 'Hello from chatbot mass test!' } },
      ],
      edges: [],
    })
    if (create.status >= 200 && create.status < 300) {
      flowId = create.data.id
      ok(area, 'Create flow')
    } else fail(area, 'Create flow', `${create.status} ${JSON.stringify(create.data)}`)

    if (flowId) {
      const pub = await api.post(`/chatbot/flows/${flowId}/publish`)
      if (pub.status >= 200 && pub.status < 300) ok(area, 'Publish flow')
      else fail(area, 'Publish flow', `${pub.status}`)

      const unpub = await api.post(`/chatbot/flows/${flowId}/unpublish`)
      if (unpub.status >= 200 && unpub.status < 300) ok(area, 'Unpublish flow')
      else fail(area, 'Unpublish flow', unpub.status)

      const del = await api.delete(`/chatbot/flows/${flowId}`)
      if (del.status >= 200 && del.status < 300) ok(area, 'Delete flow')
      else fail(area, 'Delete flow', del.status)
    }
  }

  console.log('\n=== ANALYTICS ===')
  {
    const area = 'Analytics'
    const dash = await api.get('/analytics/dashboard')
    if (dash.status === 200 && dash.data?.kpis) ok(area, 'Dashboard KPIs', JSON.stringify(dash.data.kpis).slice(0, 120))
    else fail(area, 'Dashboard KPIs', `${dash.status}`)

    const msgs = await api.get('/analytics/messages')
    if (msgs.status === 200) ok(area, 'Message stats')
    else fail(area, 'Message stats', msgs.status)

    const camps = await api.get('/analytics/campaigns')
    if (camps.status === 200) ok(area, 'Campaign stats')
    else fail(area, 'Campaign stats', camps.status)
  }

  console.log('\n=== INTEGRATIONS ===')
  {
    const area = 'Integrations'
    const list = await api.get('/integrations')
    if (list.status === 200) ok(area, 'List integrations')
    else fail(area, 'List integrations', list.status)

    const up = await api.post('/integrations', { type: 'webhook', name: 'Custom Webhook', config: {} })
    if (up.status >= 200 && up.status < 300) ok(area, 'Connect integration')
    else fail(area, 'Connect integration', `${up.status} ${JSON.stringify(up.data)}`)

    const tog = await api.patch('/integrations/webhook/toggle', { active: false })
    if (tog.status >= 200 && tog.status < 300) ok(area, 'Toggle integration')
    else fail(area, 'Toggle integration', `${tog.status}`)

    const del = await api.delete('/integrations/webhook')
    if (del.status >= 200 && del.status < 300) ok(area, 'Disconnect integration')
    else fail(area, 'Disconnect integration', del.status)
  }

  console.log('\n=== API KEYS / SETTINGS ===')
  {
    const area = 'Settings/API Keys'
    const list = await api.get('/api-keys')
    if (list.status === 200) ok(area, 'List API keys')
    else fail(area, 'List API keys', `${list.status} ${JSON.stringify(list.data)}`)

    const create = await api.post('/api-keys', { name: `mass_${Date.now()}` })
    if (create.status >= 200 && create.status < 300) {
      apiKeyId = create.data.id
      ok(area, 'Create API key', create.data.key ? 'raw key returned' : 'no raw key in response')
    } else fail(area, 'Create API key', `${create.status} ${JSON.stringify(create.data)}`)

    if (apiKeyId) {
      const rev = await api.patch(`/api-keys/${apiKeyId}/revoke`)
      if (rev.status >= 200 && rev.status < 300) ok(area, 'Revoke API key')
      else fail(area, 'Revoke API key', `${rev.status}`)

      const del = await api.delete(`/api-keys/${apiKeyId}`)
      if (del.status >= 200 && del.status < 300) ok(area, 'Delete API key')
      else fail(area, 'Delete API key', del.status)
    }
  }

  console.log('\n=== NOTIFICATIONS ===')
  {
    const area = 'Notifications'
    const list = await api.get('/notifications')
    if (list.status === 200) ok(area, 'List notifications')
    else fail(area, 'List notifications', `${list.status} ${JSON.stringify(list.data)}`)
  }

  console.log('\n=== BILLING (expected limited) ===')
  {
    const area = 'Billing'
    const sub = await api.get('/billing/subscription')
    if (sub.status >= 200 && sub.status < 300) ok(area, 'GET subscription (exists)')
    else fail(area, 'GET subscription', `${sub.status} ${JSON.stringify(sub.data)} — expected weak without Stripe`)
  }

  console.log('\n=== AI (expected limited / skipped) ===')
  {
    const area = 'AI'
    const sug = await api.post('/ai/suggest-reply', { conversationId, lastMessage: 'hello' })
    if (sug.status >= 200 && sug.status < 300) ok(area, 'suggest-reply', 'returned (may be mock without OPENAI_API_KEY)')
    else fail(area, 'suggest-reply', `${sug.status} ${JSON.stringify(sug.data)}`)
  }

  console.log('\n=== WEBHOOK VERIFY ===')
  {
    const area = 'Webhooks'
    const verify = await axios.get('http://localhost:4000/api/v1/webhooks/whatsapp', {
      params: {
        'hub.mode': 'subscribe',
        'hub.verify_token': process.env.META_VERIFY_TOKEN || 'chatflow_webhook_verify_token',
        'hub.challenge': 'mass_test_challenge',
      },
      validateStatus: () => true,
      transformResponse: r => r,
    })
    if (verify.status === 200 && String(verify.data).includes('mass_test_challenge')) ok(area, 'Webhook GET verify')
    else fail(area, 'Webhook GET verify', `${verify.status} ${verify.data}`)
  }

  // cleanup contact
  if (contactId) {
    await api.delete(`/contacts/${contactId}`)
  }
  if (leadId) await api.delete(`/crm/leads/${leadId}`).catch(() => {})

  // Summary
  const pass = results.filter(r => r.status === 'PASS').length
  const fails = results.filter(r => r.status === 'FAIL')
  const skips = results.filter(r => r.status === 'SKIP').length

  console.log('\n========== SUMMARY ==========')
  console.log(`PASS: ${pass}`)
  console.log(`FAIL: ${fails.length}`)
  console.log(`SKIP: ${skips}`)
  if (fails.length) {
    console.log('\nFailures:')
    for (const f of fails) console.log(` - [${f.area}] ${f.name}: ${f.detail}`)
  }

  // Group by area
  const byArea = {}
  for (const r of results) {
    byArea[r.area] = byArea[r.area] || { PASS: 0, FAIL: 0, SKIP: 0, fails: [] }
    byArea[r.area][r.status]++
    if (r.status === 'FAIL') byArea[r.area].fails.push(r)
  }
  console.log('\nBy area:')
  for (const [area, s] of Object.entries(byArea)) {
    console.log(` ${area}: ✅${s.PASS} ❌${s.FAIL} ⏭️${s.SKIP}`)
  }

  // write json report
  const fs = require('fs')
  fs.writeFileSync('scripts/mass-test-report.json', JSON.stringify({ pass, fail: fails.length, skip: skips, results, byArea }, null, 2))
  console.log('\nWrote scripts/mass-test-report.json')
}

main().catch(e => {
  console.error(e)
  process.exit(1)
})
