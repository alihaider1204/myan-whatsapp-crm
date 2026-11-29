/** Helpers for WhatsApp template variables ({{1}}, {{2}} …). */

export type TemplateLike = { name: string; language: string; components: any }
export type ContactLike = { name?: string | null; phone?: string | null; email?: string | null; city?: string | null; country?: string | null }

function componentsOf(template: TemplateLike): any[] {
  return Array.isArray(template.components) ? template.components : []
}

function placeholderCount(text?: string | null): number {
  const matches: string[] = String(text || '').match(/\{\{\s*(\d+)\s*\}\}/g) || []
  return matches.reduce((max: number, m: string) => Math.max(max, Number(m.replace(/\D/g, ''))), 0)
}

export function bodyText(template: TemplateLike) {
  return componentsOf(template).find(c => String(c?.type).toUpperCase() === 'BODY')?.text || ''
}

export function headerComponent(template: TemplateLike) {
  return componentsOf(template).find(c => String(c?.type).toUpperCase() === 'HEADER')
}

/** Number of body variables a template needs. */
export function templateVariableCount(template: TemplateLike) {
  return placeholderCount(bodyText(template))
}

export function headerVariableCount(template: TemplateLike) {
  const header = headerComponent(template)
  return header && String(header.format || 'TEXT').toUpperCase() === 'TEXT' ? placeholderCount(header.text) : 0
}

/** Replaces merge tags such as {{contact.name}} with contact data. */
export function resolveMergeTags(value: string, contact?: ContactLike | null) {
  return String(value ?? '').replace(/\{\{\s*contact\.(\w+)\s*\}\}/g, (_m, field) => {
    const v = (contact as any)?.[field]
    if (v) return String(v)
    return field === 'name' ? 'there' : ''
  })
}

function textParam(text: string) {
  // WhatsApp rejects empty parameters and newlines/tabs inside parameters
  const clean = String(text || '').replace(/[\n\t]+/g, ' ').replace(/ {4,}/g, '   ').trim()
  return { type: 'text', text: clean || '-' }
}

/**
 * Builds the `components` array for the send API.
 * `variables` may be a plain list of body values, or { header: [], body: [] }.
 */
export function buildSendComponents(
  template: TemplateLike,
  variables: unknown,
  contact?: ContactLike | null,
): any[] {
  if (Array.isArray(variables) && variables.some(v => v && typeof v === 'object' && 'type' in (v as any))) {
    return variables as any[] // already in Meta's component format
  }
  const v: any = variables || {}
  const bodyValues: string[] = Array.isArray(v) ? v : Array.isArray(v.body) ? v.body : []
  const headerValues: string[] = Array.isArray(v.header) ? v.header : []

  const components: any[] = []
  const headerCount = headerVariableCount(template)
  if (headerCount) {
    components.push({
      type: 'header',
      parameters: Array.from({ length: headerCount }, (_, i) => textParam(resolveMergeTags(headerValues[i] ?? '', contact))),
    })
  }
  const bodyCount = templateVariableCount(template)
  if (bodyCount) {
    components.push({
      type: 'body',
      parameters: Array.from({ length: bodyCount }, (_, i) => textParam(resolveMergeTags(bodyValues[i] ?? '', contact))),
    })
  }
  return components
}

/** Renders the template body with variables for display in the inbox. */
export function renderTemplateText(template: TemplateLike, variables: unknown, contact?: ContactLike | null) {
  const v: any = variables || {}
  const bodyValues: string[] = Array.isArray(v) ? v.filter(x => typeof x !== 'object') : Array.isArray(v.body) ? v.body : []
  return String(bodyText(template)).replace(/\{\{\s*(\d+)\s*\}\}/g, (_m, n) =>
    resolveMergeTags(bodyValues[Number(n) - 1] ?? `{{${n}}}`, contact),
  )
}
