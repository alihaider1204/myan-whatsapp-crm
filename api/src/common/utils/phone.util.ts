/**
 * Canonical phone format used across the platform: digits only, country code included,
 * no leading "+" (this matches the `from` field WhatsApp Cloud API sends in webhooks).
 */
export function normalizePhone(raw: unknown): string | null {
  if (raw === null || raw === undefined) return null
  let digits = String(raw).trim().replace(/\D/g, '')
  if (digits.startsWith('00')) digits = digits.slice(2)
  if (digits.length < 7 || digits.length > 15) return null
  return digits
}
