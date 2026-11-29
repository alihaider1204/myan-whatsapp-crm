import { BadRequestException } from '@nestjs/common'

/** Copy only the allowed keys that are present (not undefined) on the source object. */
export function pick(source: Record<string, any> | null | undefined, keys: string[]): Record<string, any> {
  const out: Record<string, any> = {}
  if (!source || typeof source !== 'object') return out
  for (const key of keys) {
    if (source[key] !== undefined) out[key] = source[key]
  }
  return out
}

export function optionalString(value: unknown, max = 500): string | null | undefined {
  if (value === undefined) return undefined
  if (value === null) return null
  const s = String(value).trim()
  return s ? s.slice(0, max) : null
}

export function requiredString(value: unknown, field: string, max = 500): string {
  const s = optionalString(value, max)
  if (!s) throw new BadRequestException(`${field} is required`)
  return s
}

export function optionalNumber(value: unknown): number | null | undefined {
  if (value === undefined) return undefined
  if (value === null || value === '') return null
  const n = Number(value)
  return Number.isFinite(n) ? n : null
}

export function optionalDate(value: unknown): Date | null | undefined {
  if (value === undefined) return undefined
  if (value === null || value === '') return null
  const d = new Date(value as any)
  return Number.isNaN(d.getTime()) ? null : d
}

export function optionalBoolean(value: unknown): boolean | undefined {
  if (value === undefined || value === null) return undefined
  if (typeof value === 'boolean') return value
  return String(value).toLowerCase() === 'true'
}

export function stringArray(value: unknown, maxItems = 50, maxLen = 50): string[] | undefined {
  if (value === undefined) return undefined
  const arr = Array.isArray(value) ? value : String(value ?? '').split(',')
  return [...new Set(arr.map(v => String(v).trim().slice(0, maxLen)).filter(Boolean))].slice(0, maxItems)
}

export function oneOf<T extends string>(value: unknown, allowed: readonly T[]): T | undefined {
  if (value === undefined || value === null || value === '') return undefined
  const v = String(value).toUpperCase() as T
  return allowed.includes(v) ? v : undefined
}

export function clampInt(value: unknown, min: number, max: number, fallback: number): number {
  const n = Math.floor(Number(value))
  if (!Number.isFinite(n)) return fallback
  return Math.min(max, Math.max(min, n))
}
