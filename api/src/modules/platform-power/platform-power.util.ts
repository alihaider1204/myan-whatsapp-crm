/**
 * Pure, deterministic Platform Power utilities:
 * - @mentions parser (@ceo, @manager, @admin, @firstName, @emailPrefix)
 * - Custom Field key normalization & strict type validation
 * - Bulk operation UUID sanitization
 * - CEO Weekly Digest HTML Email & WhatsApp message builder
 */
import { escapeHtml } from '../../common/utils/html.util'

export const COMMENT_ENTITY_TYPES = ['QUOTATION', 'DEAL', 'INVOICE', 'SERVICE_TICKET', 'CONTACT', 'PURCHASE_ORDER'] as const
export const SAVED_VIEW_ENTITIES = ['CONTACTS', 'DEALS', 'INVOICES', 'QUOTATIONS', 'SERVICE_TICKETS'] as const
export const CUSTOM_FIELD_ENTITIES = ['CONTACT', 'PRODUCT', 'SERVICE_TICKET', 'DEAL'] as const
export const CUSTOM_FIELD_TYPES = ['TEXT', 'NUMBER', 'SELECT', 'BOOLEAN', 'DATE'] as const

export interface MentionCandidate {
  userId: string
  role: string
  firstName?: string | null
  lastName?: string | null
  email?: string | null
}

/**
 * Parses @tokens from comment text and resolves them against active workspace members.
 * Supports role aliases (@ceo / @owner / @manager / @admin) as well as @firstName and @emailPrefix.
 * Never duplicates user IDs and excludes the comment author from self-notifications.
 */
export function parseMentions(body: string, members: MentionCandidate[], authorId?: string) {
  const text = String(body || '')
  const matches = text.match(/@([a-zA-Z0-9._-]{2,40})/g) || []
  const tokens = Array.from(new Set(matches.map(m => m.slice(1).toLowerCase())))
  const resolved = new Set<string>()
  const matchedLabels: string[] = []

  for (const tok of tokens) {
    let hit = false
    for (const m of members || []) {
      if (!m?.userId || m.userId === authorId) continue
      const role = String(m.role || '').toUpperCase()
      const fn = String(m.firstName || '').trim().toLowerCase()
      const full = `${fn}${String(m.lastName || '').trim().toLowerCase()}`.replace(/\s+/g, '')
      const emailPrefix = String(m.email || '').split('@')[0].toLowerCase()

      const roleMatch =
        ((tok === 'ceo' || tok === 'owner') && role === 'OWNER') ||
        (tok === 'manager' && (role === 'MANAGER' || role === 'ADMIN')) ||
        (tok === 'admin' && (role === 'ADMIN' || role === 'OWNER'))

      const nameMatch = (fn && fn === tok) || (full && full === tok) || (emailPrefix && emailPrefix === tok)

      if (roleMatch || nameMatch) {
        resolved.add(m.userId)
        hit = true
      }
    }
    if (hit) matchedLabels.push(`@${tok}`)
  }

  return {
    tokens,
    mentionedUserIds: Array.from(resolved),
    matchedLabels,
  }
}

export function normalizeCustomFieldKey(label: string, rawKey?: string | null): string {
  const src = String(rawKey || label || '').trim().toLowerCase()
  const key = src
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 40)
  return key.length >= 2 ? key : `field_${Date.now().toString().slice(-5)}`
}

export interface CustomFieldDefLike {
  fieldKey: string
  label: string
  fieldType: string
  options?: string[]
  isRequired?: boolean
}

export function validateCustomFieldValue(
  def: CustomFieldDefLike,
  rawValue: unknown,
): { valid: true; value: string } | { valid: false; error: string } {
  const str = rawValue === null || rawValue === undefined ? '' : String(rawValue).trim()
  if (!str) {
    if (def.isRequired) return { valid: false, error: `${def.label} is required` }
    return { valid: true, value: '' }
  }

  const type = String(def.fieldType || 'TEXT').toUpperCase()
  if (type === 'NUMBER') {
    const n = Number(str)
    if (!Number.isFinite(n)) return { valid: false, error: `${def.label} must be a valid number` }
    return { valid: true, value: String(n) }
  }
  if (type === 'BOOLEAN') {
    const low = str.toLowerCase()
    if (!['true', 'false', 'yes', 'no', '1', '0'].includes(low)) {
      return { valid: false, error: `${def.label} must be Yes or No` }
    }
    return { valid: true, value: ['true', 'yes', '1'].includes(low) ? 'true' : 'false' }
  }
  if (type === 'DATE') {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(str) || Number.isNaN(new Date(`${str}T00:00:00Z`).getTime())) {
      return { valid: false, error: `${def.label} must be a valid YYYY-MM-DD date` }
    }
    return { valid: true, value: str }
  }
  if (type === 'SELECT') {
    const opts = Array.isArray(def.options) ? def.options : []
    if (opts.length && !opts.includes(str)) {
      return { valid: false, error: `${def.label} must be one of: ${opts.join(', ')}` }
    }
    return { valid: true, value: str.slice(0, 160) }
  }
  return { valid: true, value: str.slice(0, 500) }
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

export function sanitizeBulkIds(ids: unknown, max = 500): string[] {
  if (!Array.isArray(ids)) return []
  const out: string[] = []
  const seen = new Set<string>()
  for (const raw of ids) {
    const s = String(raw || '').trim()
    if (!UUID_RE.test(s) || seen.has(s)) continue
    seen.add(s)
    out.push(s)
    if (out.length >= max) break
  }
  return out
}

export interface CeoDigestSummary {
  generatedAt: string
  periodLabel: string
  companyNames: string[]
  currency: string
  acceptedSalesCount: number
  acceptedSalesTotal: number
  overdueInvoicesCount: number
  overdueInvoicesTotal: number
  pendingApprovalsCount: number
  expiringDocumentsCount: number
  expiringAmcsCount: number
  lowStockItemsCount: number
  maturingPdcsCount: number
  maturingPdcsTotal: number
}

export function buildCeoWeeklyDigestMessage(d: CeoDigestSummary) {
  const fmt = (n: number) => `${d.currency} ${Number(n || 0).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`
  const scope = d.companyNames.length > 1 ? `${d.companyNames.length} Companies (${d.companyNames.join(', ')})` : (d.companyNames[0] || 'Workspace')

  const whatsappText =
    `CEO Weekly Executive Digest (${d.periodLabel})\n` +
    `Scope: ${scope}\n\n` +
    `1. Accepted Sales (7d): ${d.acceptedSalesCount} quote(s) — ${fmt(d.acceptedSalesTotal)}\n` +
    `2. Overdue Invoices: ${d.overdueInvoicesCount} invoice(s) — ${fmt(d.overdueInvoicesTotal)}\n` +
    `3. Pending CEO Approvals: ${d.pendingApprovalsCount}\n` +
    `4. Expiring Visas/Docs (30d): ${d.expiringDocumentsCount} | Expiring AMCs: ${d.expiringAmcsCount}\n` +
    `5. Low Warehouse Stock Alerts: ${d.lowStockItemsCount} item(s)\n` +
    `6. PDC Cheques Maturing (7d): ${d.maturingPdcsCount} — ${fmt(d.maturingPdcsTotal)}\n\n` +
    `Generated automatically by MYAN Group CRM.`

  const html = `<!doctype html><html><body style="font-family:Inter,Arial,sans-serif;background:#f8fafc;padding:24px;color:#0f172a">
    <div style="max-width:580px;margin:0 auto;background:#ffffff;border:1px solid #e2e8f0;border-radius:12px;padding:24px">
      <h2 style="margin:0 0 6px;font-size:18px">CEO Weekly Executive Digest</h2>
      <p style="margin:0 0 18px;font-size:13px;color:#64748b">${escapeHtml(d.periodLabel)} · ${escapeHtml(scope)}</p>
      <table style="width:100%;border-collapse:collapse;font-size:13px">
        <tr style="border-bottom:1px solid #e2e8f0"><td style="padding:10px 0">Accepted Sales (Last 7 Days)</td><td style="padding:10px 0;text-align:right;font-weight:700;color:#059669">${d.acceptedSalesCount} · ${escapeHtml(fmt(d.acceptedSalesTotal))}</td></tr>
        <tr style="border-bottom:1px solid #e2e8f0"><td style="padding:10px 0">Overdue Unpaid Invoices</td><td style="padding:10px 0;text-align:right;font-weight:700;color:${d.overdueInvoicesCount > 0 ? '#dc2626' : '#0f172a'}">${d.overdueInvoicesCount} · ${escapeHtml(fmt(d.overdueInvoicesTotal))}</td></tr>
        <tr style="border-bottom:1px solid #e2e8f0"><td style="padding:10px 0">Pending Discount Approvals</td><td style="padding:10px 0;text-align:right;font-weight:700">${d.pendingApprovalsCount}</td></tr>
        <tr style="border-bottom:1px solid #e2e8f0"><td style="padding:10px 0">Expiring Visas / Documents (≤30d)</td><td style="padding:10px 0;text-align:right;font-weight:700">${d.expiringDocumentsCount}</td></tr>
        <tr style="border-bottom:1px solid #e2e8f0"><td style="padding:10px 0">Expiring AMC Contracts (≤30d)</td><td style="padding:10px 0;text-align:right;font-weight:700">${d.expiringAmcsCount}</td></tr>
        <tr style="border-bottom:1px solid #e2e8f0"><td style="padding:10px 0">Low Warehouse Stock Alerts</td><td style="padding:10px 0;text-align:right;font-weight:700">${d.lowStockItemsCount}</td></tr>
        <tr><td style="padding:10px 0">PDC Cheques Maturing (7d)</td><td style="padding:10px 0;text-align:right;font-weight:700">${d.maturingPdcsCount} · ${escapeHtml(fmt(d.maturingPdcsTotal))}</td></tr>
      </table>
      <p style="margin:18px 0 0;font-size:12px;color:#94a3b8">Automated Monday 8:00 AM UAE executive digest · MYAN Group CRM</p>
    </div>
  </body></html>`

  return { whatsappText, html }
}

export const MACHINERY_CUSTOM_FIELD_PRESETS = [
  { entityType: 'CONTACT', label: 'Factory Power Supply', fieldType: 'SELECT', options: ['3-Phase 380V', '3-Phase 415V', 'Single-Phase 220V', 'Generator'], placeholder: 'Select workshop power' },
  { entityType: 'CONTACT', label: 'Industry Sector', fieldType: 'SELECT', options: ['Woodworking / Joinery', 'Aluminum & Glass', 'Metal Fabrication', 'Marble & Stone', 'Packaging', 'Trading'], placeholder: 'Select sector' },
  { entityType: 'PRODUCT', label: 'Machine Voltage', fieldType: 'SELECT', options: ['380V 50Hz 3-Phase', '415V 50Hz 3-Phase', '220V Single-Phase'], placeholder: 'Select machine voltage' },
  { entityType: 'SERVICE_TICKET', label: 'Site Forklift Available', fieldType: 'BOOLEAN', options: [], placeholder: 'Yes / No' },
] as const
