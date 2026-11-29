import { BadRequestException } from '@nestjs/common'
import { GuidedNode, resolveGuidedTarget, VARIABLE_NAME } from './guided-flow'

/** Materialize legacy edges/ordered defaults before composing graphs. No implicit fall-through remains. */
export function explicitGraph(nodes: GuidedNode[], edges: any[]): GuidedNode[] {
  return nodes.map(node => {
    const d = { ...node.data }
    const next = (handle?: string) => resolveGuidedTarget(nodes, edges, node, handle)
    if (['question', 'menu'].includes(node.type)) {
      d.successNodeId = d.successNodeId || next() || '__end'
      d.failureNodeId = d.failureNodeId || next('failure') // Unconfigured failure means handover.
      d.options = d.options?.map(o => ({ ...o, next: o.next || d.successNodeId }))
      delete d.next
    } else if (node.type === 'condition') {
      d.yesNodeId = d.yesNodeId || next('yes') || '__end'
      d.noNodeId = d.noNodeId || next('no') || '__end'
      delete d.next
    } else if (node.type !== 'handover') d.next = next() || '__end'
    if (['question', 'menu', 'condition'].includes(node.type)) d.timeoutNodeId = d.timeoutNodeId || next('timeout') || '__end'
    return { ...node, next: undefined, data: d }
  })
}

type Publication = { id: string; entityId: string; number: number; definition: any }
export type SubflowDependency = { flowId: string; versionId: string; number: number; name: string }

/** Flatten immutable child publications. The runtime needs no lookups or transient call stack. */
export async function compileSubflows(flow: any, resolve: (flowId: string, versionId: string) => Promise<Publication>) {
  const sourceNodes: GuidedNode[] = flow.nodes
  if (!sourceNodes.some(n => n.type === 'subflow')) return { nodes: sourceNodes, edges: flow.edges || [] }
  const nodes = explicitGraph(sourceNodes, flow.edges || [])
  const output: GuidedNode[] = [], dependencies: SubflowDependency[] = []
  const prefixes = new Set<string>(), usedVariables = new Set(nodes.map(n => n.data?.variableName).filter(Boolean))
  let depth = 0
  for (const [index, node] of nodes.entries()) {
    if (node.type !== 'subflow') { output.push(node); continue }
    const d = node.data || {}, prefix = d.variablePrefix
    if (!d.flowId || !d.versionId || !prefix || !VARIABLE_NAME.test(prefix)) throw new BadRequestException(`Subflow ${node.id} needs a published version and a valid answer prefix`)
    if (prefixes.has(prefix)) throw new BadRequestException('Each subflow call needs a different answer prefix')
    prefixes.add(prefix)
    const version = await resolve(d.flowId, d.versionId)
    const child = version.definition
    if (version.entityId === flow.id || child.dependencies?.some(dep => dep.flowId === flow.id)) throw new BadRequestException('A flow cannot call itself, including through another subflow')
    depth = Math.max(depth, 1 + (child.subflowDepth || 0))
    if (depth > 5) throw new BadRequestException('Subflows support at most five nesting levels')
    if (!Array.isArray(child.nodes) || child.nodes.some(n => n.type === 'subflow')) throw new BadRequestException('The chosen subflow does not have a compiled publication')
    const childNodes = explicitGraph(child.nodes, child.edges || [])
    if (output.length + childNodes.length + nodes.length - index > 100) throw new BadRequestException('The expanded flow can have at most 100 steps')
    const ids = new Map(childNodes.map((n, i) => [n.id, `__sf_${index}_${i}`]))
    const answerNames = new Map<string, string>()
    for (const n of childNodes) if (n.data?.variableName) {
      const key = `${prefix}_${n.data.variableName}`
      if (!VARIABLE_NAME.test(key)) throw new BadRequestException(`Subflow answer ${key} exceeds 40 characters; use a shorter prefix`)
      if (usedVariables.has(key) && !answerNames.has(n.data.variableName)) throw new BadRequestException(`Subflow answer conflicts with an existing variable: ${key}`)
      answerNames.set(n.data.variableName, key); usedVariables.add(key)
    }
    const continuation = d.next || '__end'
    const target = (id: string | undefined) => id === undefined ? undefined : id === '__end' ? continuation : ids.get(id) || id
    const text = (value?: string) => value?.replace(/\{\{\s*answers\.([a-z][a-z0-9_]{0,39})\s*\}\}/g, (_, key) => `{{answers.${answerNames.get(key) || key}}}`)
    const start = childNodes.find(n => n.type === 'start')
    if (!start) throw new BadRequestException('The chosen subflow has no Start step')
    output.push({ id: node.id, type: 'jump', position: node.position, data: { next: ids.get(start.id) } })
    for (const n of childNodes) {
      const data = { ...n.data }
      for (const key of ['next', 'yesNodeId', 'noNodeId', 'successNodeId', 'failureNodeId', 'timeoutNodeId']) if (data[key] !== undefined) data[key] = target(data[key])
      data.text = text(data.text); data.fallbackText = text(data.fallbackText)
      if (data.variableName) data.variableName = answerNames.get(data.variableName)
      data.options = data.options?.map(o => ({ ...o, label: text(o.label), next: target(o.next) }))
      output.push({ ...n, id: ids.get(n.id), type: n.type === 'start' ? 'jump' : n.type, data, origin: { ...(n.origin || { flowId: version.entityId, versionId: version.id, versionNumber: version.number, nodeId: n.id, name: child.name }), callNodeId: node.id } })
    }
    dependencies.push({ flowId: version.entityId, versionId: version.id, number: version.number, name: child.name }, ...(child.dependencies || []))
  }
  if (new Set(output.map(n => n.id)).size !== output.length) throw new BadRequestException('Reserved subflow step ID conflict')
  return { nodes: output, edges: [], sourceNodes, sourceEdges: flow.edges || [], subflowDepth: depth, dependencies: [...new Map(dependencies.map(d => [d.versionId, d])).values()] }
}
