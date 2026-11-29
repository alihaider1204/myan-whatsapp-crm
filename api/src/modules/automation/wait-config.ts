import { BadRequestException } from '@nestjs/common'

export const WAIT_KINDS = ['REPLY', 'PAYMENT', 'DEAL_STAGE', 'BUSINESS_HOURS'] as const
export type WaitConfig = {
  kind: typeof WAIT_KINDS[number]
  timeoutMinutes: number
  keyword?: string
  orderId?: string
  dealId?: string
  stage?: string
  successAction?: number
  timeoutAction?: number
}

/** Destinations are zero-based later actions; -1 explicitly ends this execution. */
export function parseWaitConfig(raw: any, index: number, count: number): WaitConfig {
  if (!raw || !WAIT_KINDS.includes(raw.kind)) throw new BadRequestException('Choose what to wait for')
  if (!Number.isInteger(raw.timeoutMinutes) || raw.timeoutMinutes < 1 || raw.timeoutMinutes > 43200) throw new BadRequestException('Wait timeout must be 1–43200 whole minutes')
  const result: WaitConfig = { kind: raw.kind, timeoutMinutes: raw.timeoutMinutes }
  for (const key of ['successAction', 'timeoutAction'] as const) {
    const target = raw[key]
    if (target === undefined) continue
    if (!Number.isInteger(target) || (target !== -1 && (target <= index || target >= count))) throw new BadRequestException('Wait paths must end or point to a later action')
    result[key] = target
  }
  for (const key of ['keyword', 'orderId', 'dealId', 'stage'] as const) {
    if (raw[key] === undefined || raw[key] === '') continue
    if (typeof raw[key] !== 'string' || raw[key].length > 100 || !raw[key].trim() || raw[key].includes('{{')) throw new BadRequestException(`Invalid wait ${key}`)
    result[key] = raw[key].trim()
  }
  if (result.kind === 'DEAL_STAGE' && !['new', 'qualified', 'proposal', 'negotiation', 'won', 'lost'].includes(result.stage || '')) throw new BadRequestException('Choose the deal stage to wait for')
  return result
}

export function waitDestination(config: WaitConfig, actionIndex: number, count: number, outcome: string) {
  const next = outcome === 'SUCCESS' ? config.successAction ?? actionIndex + 1 : config.timeoutAction ?? -1
  return next >= count ? -1 : next
}
