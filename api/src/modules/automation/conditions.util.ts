import { BadRequestException } from '@nestjs/common'

type FieldType = 'string' | 'number' | 'boolean' | 'tags'
const operators: Record<FieldType, string[]> = {
  string: ['equals', 'notEquals', 'contains', 'notContains', 'isSet', 'isNotSet'],
  number: ['equals', 'notEquals', 'greaterThan', 'lessThan', 'isSet', 'isNotSet'],
  boolean: ['equals', 'notEquals', 'isSet', 'isNotSet'],
  tags: ['contains', 'notContains', 'isSet', 'isNotSet'],
}
export const CONDITION_FIELDS = [
  ['contact.name', 'Contact name', 'string'], ['contact.email', 'Contact email', 'string'],
  ['contact.city', 'Contact city', 'string'], ['contact.country', 'Contact country', 'string'],
  ['contact.tags', 'Contact tags', 'tags'], ['contact.subscribed', 'Contact subscribed', 'boolean'],
  ['conversation.channel', 'Conversation channel', 'string'], ['conversation.status', 'Conversation status', 'string'],
  ['conversation.assigneeId', 'Assigned agent ID', 'string'],
  ['lead.status', 'Lead status', 'string'], ['lead.value', 'Lead value', 'number'],
  ['deal.stage', 'Deal stage', 'string'], ['deal.value', 'Deal value', 'number'],
  ['event.message', 'Incoming message', 'string'], ['event.orderType', 'Order event type', 'string'],
  ['event.type', 'Event type', 'string'], ['event.reference', 'Record reference #', 'string'],
  ['event.amount', 'Record amount', 'number'], ['event.currency', 'Record currency', 'string'],
  ['event.status', 'Record status / stage', 'string'], ['event.priority', 'Ticket priority', 'string'],
  ['event.daysOverdue', 'Days overdue / remaining', 'number'], ['event.entityTitle', 'Record / machine title', 'string'],
  ['business.isOpen', 'Within business hours', 'boolean'],
].map(([key, label, type]) => ({ key, label, type: type as FieldType, operators: operators[type as FieldType] }))

export type Condition = { field: string; operator: string; value?: string | number | boolean }
export type ConditionGroup = { mode: 'all' | 'any'; rules: Condition[] }
export type ConditionContext = Record<string, string | number | boolean | string[] | null | undefined>

export function parseConditions(raw: unknown): ConditionGroup {
  if (raw === undefined || raw === null) return { mode: 'all', rules: [] }
  const group = raw as ConditionGroup
  if (!group || !['all', 'any'].includes(group.mode) || !Array.isArray(group.rules) || group.rules.length > 20) throw new BadRequestException('Use all or any with at most 20 conditions')
  const rules = group.rules.map(rule => {
    const field = CONDITION_FIELDS.find(field => field.key === rule?.field)
    if (!field || !field.operators.includes(rule.operator)) throw new BadRequestException('Unknown condition field or operator')
    if (['isSet', 'isNotSet'].includes(rule.operator)) return { field: field.key, operator: rule.operator }
    const value = rule.value
    if (field.type === 'number' && (typeof value !== 'number' || !Number.isFinite(value))) throw new BadRequestException('Numeric conditions need a finite number')
    if (field.type === 'boolean' && typeof value !== 'boolean') throw new BadRequestException('Boolean conditions need true or false')
    if (['string', 'tags'].includes(field.type) && (typeof value !== 'string' || !value.trim() || value.length > 500)) throw new BadRequestException('Text conditions need 1–500 characters')
    return { field: field.key, operator: rule.operator, value }
  })
  return { mode: group.mode, rules }
}

export function evaluateConditions(group: ConditionGroup, context: ConditionContext) {
  const text = (value: unknown) => String(value).trim().toLowerCase()
  const results = group.rules.map(rule => {
    const actual = Object.prototype.hasOwnProperty.call(context, rule.field) ? context[rule.field] : undefined
    const set = actual !== null && actual !== undefined && actual !== '' && (!Array.isArray(actual) || actual.length > 0)
    let matched = false
    if (rule.operator === 'isSet') matched = set
    else if (rule.operator === 'isNotSet') matched = !set
    else if (set || Array.isArray(actual)) {
      switch (rule.operator) {
        case 'equals': matched = typeof rule.value === 'string' ? text(actual) === text(rule.value) : actual === rule.value; break
        case 'notEquals': matched = typeof rule.value === 'string' ? text(actual) !== text(rule.value) : actual !== rule.value; break
        case 'contains': matched = Array.isArray(actual) ? actual.some(value => text(value) === text(rule.value)) : text(actual).includes(text(rule.value)); break
        case 'notContains': matched = Array.isArray(actual) ? !actual.some(value => text(value) === text(rule.value)) : !text(actual).includes(text(rule.value)); break
        case 'greaterThan': matched = typeof actual === 'number' && actual > (rule.value as number); break
        case 'lessThan': matched = typeof actual === 'number' && actual < (rule.value as number); break
      }
    }
    return { field: rule.field, operator: rule.operator, matched, missing: !set }
  })
  return { matched: results.length === 0 || (group.mode === 'all' ? results.every(r => r.matched) : results.some(r => r.matched)), results }
}

export const VARIABLE_FIELDS = [
  'contact.name', 'contact.email', 'contact.city', 'contact.country', 'contact.phone',
  'event.message', 'event.orderType', 'event.orderId',
  'event.reference', 'event.amount', 'event.currency', 'event.status', 'event.priority', 'event.daysOverdue', 'event.entityTitle',
]

export function validateVariables(value: unknown, depth = 0) {
  if (depth > 3) throw new BadRequestException('Automation variables are nested too deeply')
  if (typeof value === 'string') {
    for (const match of value.matchAll(/\{\{\s*([^{}]+?)\s*\}\}/g)) {
      if (!VARIABLE_FIELDS.includes(match[1])) throw new BadRequestException(`Unknown automation variable: ${match[1]}`)
    }
  } else if (Array.isArray(value)) {
    if (value.length > 50) throw new BadRequestException('Too many automation variable values')
    value.forEach(item => validateVariables(item, depth + 1))
  } else if (value && typeof value === 'object') Object.values(value).forEach(item => validateVariables(item, depth + 1))
}

/** Only expand content fields; IDs, URLs and configuration keys remain literal. */
export function renderActionConfig(config: any, context: ConditionContext) {
  const render = (value: unknown): any => {
    if (typeof value === 'string') return value.replace(/\{\{\s*([^{}]+?)\s*\}\}/g, (_, key) => {
      if (!VARIABLE_FIELDS.includes(key)) throw new BadRequestException(`Unknown automation variable: ${key}`)
      const value = context[key]
      if (value === undefined || value === null || value === '') throw new BadRequestException(`Automation variable has no value: ${key}`)
      return String(value)
    })
    if (Array.isArray(value)) return value.map(render)
    if (value && typeof value === 'object') return Object.fromEntries(Object.entries(value).map(([key, value]) => [key, render(value)]))
    return value
  }
  const out = { ...config }
  for (const key of ['text', 'title', 'description', 'variables']) if (out[key] !== undefined) out[key] = render(out[key])
  return out
}
