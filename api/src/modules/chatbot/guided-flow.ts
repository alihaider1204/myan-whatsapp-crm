import { BadRequestException } from '@nestjs/common'
import { normalizePhone } from '../../common/utils/phone.util'
import { isEmail } from 'class-validator'

export type AnswerValue = string | number
export type Answers = Record<string, AnswerValue>
export type GuidedNode = {
  id: string
  type: 'start' | 'text' | 'menu' | 'question' | 'condition' | 'handover' | 'subflow' | 'jump'
  position?: { x: number; y: number }
  origin?: { callNodeId: string; flowId: string; versionId: string; versionNumber: number; nodeId: string; name: string }
  next?: string | null
  data?: {
    text?: string; next?: string; keyword?: string; yesNodeId?: string; noNodeId?: string
    options?: Array<{ label: string; keywords?: string; next?: string }>
    fallbackText?: string; answerType?: 'text' | 'email' | 'phone' | 'number' | 'date'
    variableName?: string; contactField?: 'name' | 'email' | 'city' | 'country'
    min?: number; max?: number; maxLength?: number; maxAttempts?: number; timeoutMinutes?: number
    successNodeId?: string; failureNodeId?: string; timeoutNodeId?: string
    flowId?: string; versionId?: string; variablePrefix?: string
  }
}
export type GuidedResult = {
  responses: string[]; handover: boolean; waitNodeId: string | null; retries: number; expiresAt: string | null
  variables: Answers; accepted: { nodeId: string; variableName: string; value: AnswerValue; contactField?: string } | null
  trace: Array<{ nodeId: string; outcome: string; label?: string; callNodeId?: string }>
}
export const VARIABLE_NAME = /^(?!constructor$|prototype$)[a-z][a-z0-9_]{0,39}$/

export function matchesKeyword(input: string, keyword: string) {
  const kw = keyword.trim()
  return !!kw && new RegExp(`(^|[^\\p{L}\\p{N}])${kw.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}($|[^\\p{L}\\p{N}])`, 'iu').test(input)
}
const keywords = (value?: string) => String(value || '').split(',').map(s => s.trim()).filter(Boolean)

export function validateQuestion(node: GuidedNode) {
  const d = node.data || {}
  const integer = (value: unknown, min: number, max: number) => typeof value === 'number' && Number.isInteger(value) && value >= min && value <= max
  if (d.maxAttempts !== undefined && !integer(d.maxAttempts, 1, 5)) throw new BadRequestException('Use 1–5 answer attempts')
  if (d.timeoutMinutes !== undefined && !integer(d.timeoutMinutes, 1, 10080)) throw new BadRequestException('Question timeout must be 1 minute to 7 days')
  if (d.variableName !== undefined && !VARIABLE_NAME.test(d.variableName)) throw new BadRequestException('Answer variable names must start with a lowercase letter and use letters, numbers or underscores (max 40)')
  if (node.type !== 'question') {
    if (d.contactField) throw new BadRequestException('Menus save choices to variables; use a question to update a contact field')
    return
  }
  if (!['text', 'email', 'phone', 'number', 'date'].includes(d.answerType || '')) throw new BadRequestException('Choose a valid answer type')
  if (!d.variableName) throw new BadRequestException('Questions need an answer variable')
  if (d.maxLength !== undefined && !integer(d.maxLength, 1, 1000)) throw new BadRequestException('Text answers must allow 1–1000 characters')
  for (const bound of [d.min, d.max]) if (bound !== undefined && (typeof bound !== 'number' || !Number.isFinite(bound))) throw new BadRequestException('Number bounds must be finite numbers')
  if (d.min !== undefined && d.max !== undefined && d.min > d.max) throw new BadRequestException('Minimum cannot exceed maximum')
  if (d.contactField && (!['name', 'email', 'city', 'country'].includes(d.contactField) || (d.contactField === 'email' ? d.answerType !== 'email' : d.answerType !== 'text'))) throw new BadRequestException('Contact email requires an email question; name, city and country require text questions')
}

export function parseAnswer(node: GuidedNode, input: string): AnswerValue | null {
  const d = node.data || {}
  const value = input.trim()
  if (!value || value.length > 1000) return null
  if (d.contactField && value.length > ({ name: 120, email: 254, city: 100, country: 100 }[d.contactField] || 0)) return null
  switch (d.answerType) {
    case 'text': return value.length <= (d.maxLength || 1000) ? value : null
    case 'email': return value.length <= 254 && isEmail(value) ? value.toLowerCase() : null
    case 'phone': {
      if (!/^\+?[\d\s().-]+$/.test(value)) return null
      const phone = normalizePhone(value)
      return phone && /^[1-9]\d{6,14}$/.test(phone) ? phone : null
    }
    case 'number': {
      if (!/^[+-]?(?:\d+(?:\.\d+)?|\.\d+)$/.test(value)) return null
      const n = Number(value)
      return Number.isFinite(n) && (d.min === undefined || n >= d.min) && (d.max === undefined || n <= d.max) ? n : null
    }
    case 'date': return /^\d{4}-\d{2}-\d{2}$/.test(value) && Number.isFinite(Date.parse(value)) && new Date(value).toISOString().slice(0, 10) === value ? value : null
    default: return null
  }
}

export function resolveGuidedTarget(nodes: GuidedNode[], edges: any[], node: GuidedNode, handle?: string): string | undefined {
  if (!handle && (node.next || node.data?.next)) return node.next || node.data?.next
  const outgoing = edges.filter(e => e.source === node.id)
  if (outgoing.length) {
    const edge = handle ? outgoing.find(e => e.sourceHandle === handle || e.label === handle) : outgoing.find(e => !e.sourceHandle) || outgoing.find(e => e.sourceHandle === 'success') || outgoing[0]
    return edge?.target
  }
  return !handle && !edges.length ? nodes[nodes.findIndex(n => n.id === node.id) + 1]?.id : undefined
}

export function resolveGuidedNext(nodes: GuidedNode[], edges: any[], node: GuidedNode, handle?: string): GuidedNode | undefined {
  return nodes.find(n => n.id === resolveGuidedTarget(nodes, edges, node, handle))
}

export function advanceGuidedFlow(nodes: GuidedNode[], edges: any[], startId: string, input: string, options: { resumed?: boolean; retries?: number; variables?: Answers; expiresAt?: string | null; timeout?: boolean; now?: Date } = {}): GuidedResult {
  const now = options.now || new Date()
  const result: GuidedResult = { responses: [], handover: false, waitNodeId: null, retries: 0, expiresAt: null, variables: { ...options.variables }, accepted: null, trace: [] }
  let current = nodes.find(n => n.id === startId)
  let first = true
  let inputAvailable = true
  const target = (id?: string | null) => nodes.find(n => n.id === id)
  const next = (node: GuidedNode, handle?: string) => resolveGuidedNext(nodes, edges, node, handle)
  const trace = (node: GuidedNode, outcome: string) => result.trace.push({ nodeId: node.id, outcome, ...(node.origin ? { label: `${node.origin.name} v${node.origin.versionNumber} · ${node.origin.nodeId}`, callNodeId: node.origin.callNodeId } : {}) })
  const render = (value: string) => {
    const rendered = value.replace(/\{\{\s*answers\.([a-z][a-z0-9_]{0,39})\s*\}\}/g, (_, key) => {
    if (!Object.prototype.hasOwnProperty.call(result.variables, key)) throw new BadRequestException(`Answer variable is unavailable: ${key}`)
    return String(result.variables[key])
    })
    if (rendered.length > 4096) throw new BadRequestException('Rendered flow message exceeds 4096 characters')
    return rendered
  }
  const wait = (node: GuidedNode, retries: number, preserve: boolean) => {
    result.waitNodeId = node.id; result.retries = retries
    result.expiresAt = preserve && options.expiresAt ? options.expiresAt : new Date(now.getTime() + (node.data?.timeoutMinutes || 30) * 60_000).toISOString()
    return result
  }
  for (let step = 0; current && step < 25; step++) {
    const node = current, d = node.data || {}
    if (first && options.resumed && (options.timeout || (options.expiresAt && Date.parse(options.expiresAt) <= now.getTime()))) {
      trace(node, 'timeout')
      current = d.timeoutNodeId ? target(d.timeoutNodeId) : next(node, 'timeout')
      inputAvailable = false; first = false; continue
    }
    trace(node, 'entered')
    switch (node.type) {
      case 'start':
      case 'jump': current = next(node); break
      case 'subflow': throw new BadRequestException('Subflows must be compiled before execution')
      case 'text': result.responses.push(render(d.text || '')); inputAvailable = false; current = next(node); break
      case 'handover': result.responses.push(render(d.text || 'Connecting you with a member of our team.')); result.handover = true; return result
      case 'condition': {
        if (!inputAvailable) return wait(node, 0, false)
        const matched = keywords(d.keyword).some(k => matchesKeyword(input, k))
        const destination = matched ? d.yesNodeId : d.noNodeId
        current = destination ? target(destination) : next(node, matched ? 'yes' : 'no')
        inputAvailable = false; break
      }
      case 'menu':
      case 'question': {
        const menuText = () => render(`${d.text || ''}${node.type === 'menu' ? '\n\n' + (d.options || []).map((o, i) => `${i + 1}. ${o.label}`).join('\n') : ''}`)
        if (!(first && options.resumed)) { result.responses.push(menuText()); return wait(node, 0, false) }
        let value: AnswerValue | null = null
        let option: { label: string; next?: string } | undefined
        if (node.type === 'menu') {
          const number = /^\d+$/.test(input.trim()) ? Number(input.trim()) : NaN
          option = (Number.isInteger(number) && number >= 1 ? d.options?.[number - 1] : undefined) || d.options?.find(o => o.label.trim().toLowerCase() === input.trim().toLowerCase() || keywords(o.keywords).some(k => matchesKeyword(input, k)))
          if (option) value = option.label
        } else value = parseAnswer(node, input)
        if (value !== null) {
          if (d.variableName) {
            result.variables[d.variableName] = value
            result.accepted = { nodeId: node.id, variableName: d.variableName, value, contactField: d.contactField }
          }
          trace(node, 'accepted')
          current = option?.next ? target(option.next) : d.successNodeId ? target(d.successNodeId) : next(node)
          inputAvailable = true; break
        }
        const retries = (options.retries || 0) + 1
        trace(node, 'invalid')
        if (retries >= (d.maxAttempts || 3)) {
          if (d.failureNodeId) { current = target(d.failureNodeId); inputAvailable = false; break }
          const failureId = resolveGuidedTarget(nodes, edges, node, 'failure')
          if (failureId) { current = target(failureId); inputAvailable = false; break }
          result.handover = true; result.responses.push('Let me connect you with a member of our team.'); return result
        }
        result.responses.push(render(d.fallbackText || (node.type === 'menu' ? "Please reply with one of the options." : `Please enter a valid ${d.answerType === 'date' ? 'date (YYYY-MM-DD)' : d.answerType}.`)))
        if (node.type === 'menu') result.responses.push(menuText())
        return wait(node, retries, true)
      }
    }
    first = false
  }
  if (current) throw new BadRequestException('Flow exceeded 25 automatic steps; add a question, menu or end step')
  return result
}
