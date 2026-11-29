import { BadRequestException } from '@nestjs/common'
import { GuidedNode, resolveGuidedNext } from './guided-flow'

/** Validate actual runtime paths, including failures/timeouts and implicit ordered connections. */
export function validatePublishedGraph(nodes: GuidedNode[], edges: any[], options: { variables?: boolean } = {}) {
  const fail = (message: string): never => { throw new BadRequestException(message) }
  const start = nodes.find(n => n.type === 'start')
  if (!start || nodes.filter(n => n.type === 'start').length !== 1) fail('A published flow needs exactly one start step')
  const target = (id?: string) => nodes.find(n => n.id === id)
  const next = (n: GuidedNode, handle?: string) => resolveGuidedNext(nodes, edges, n, handle)
  const ids = new Set<string>(), handles = new Set<string>()
  for (const edge of edges) {
    if (!edge || !target(edge.source) || (!target(edge.target) && edge.target !== '__end')) fail('Connection points to a missing step')
    if (ids.has(edge.id)) fail('Connections need unique IDs')
    ids.add(edge.id)
    const node = target(edge.source)
    const handle = edge.sourceHandle || ''
    const allowed = node.type === 'condition' ? ['yes', 'no', 'timeout'] : ['menu', 'question'].includes(node.type) ? ['', 'success', 'failure', 'timeout'] : ['']
    if (!allowed.includes(handle)) fail(`Invalid connection handle on step ${node.id}`)
    const key = `${node.id}:${handle || 'success'}`
    if (handles.has(key)) fail(`Ambiguous connections on step ${node.id}`)
    handles.add(key)
  }
  type Link = { from: string; to: string; saves?: string; outcome: string }
  const links: Link[] = []
  const add = (n: GuidedNode, to: GuidedNode | undefined, outcome: string, saves?: string) => { if (to) links.push({ from: n.id, to: to.id, saves, outcome }) }
  for (const n of nodes) {
    const d = n.data || {}
    if (n.type === 'handover') continue
    if (n.type === 'condition') {
      if (!d.keyword?.trim()) fail(`Condition ${n.id} needs a keyword`)
      add(n, d.yesNodeId ? target(d.yesNodeId) : next(n, 'yes'), 'yes')
      add(n, d.noNodeId ? target(d.noNodeId) : next(n, 'no'), 'no')
    } else if (['question', 'menu'].includes(n.type)) {
      const outgoing = edges.filter(e => e.source === n.id)
      const defaults = !outgoing.length || outgoing.some(e => !e.sourceHandle || e.sourceHandle === 'success')
      if (!defaults && !d.successNodeId && (n.type !== 'menu' || d.options?.some(o => !o.next))) fail(`Step ${n.id} needs an explicit success path`)
      const success = d.successNodeId ? target(d.successNodeId) : next(n)
      if (n.type === 'menu') for (const option of d.options || []) add(n, option.next ? target(option.next) : success, 'success', d.variableName)
      else add(n, success, 'success', d.variableName)
      add(n, d.failureNodeId ? target(d.failureNodeId) : next(n, 'failure'), 'failure')
    } else add(n, next(n), 'next')
    if (['question', 'menu', 'condition'].includes(n.type)) add(n, d.timeoutNodeId ? target(d.timeoutNodeId) : next(n, 'timeout'), 'timeout')
  }
  const reachable = new Set([start.id])
  for (let changed = true; changed;) {
    changed = false
    for (const l of links) if (reachable.has(l.from) && !reachable.has(l.to)) { reachable.add(l.to); changed = true }
  }
  for (const node of nodes) if (!reachable.has(node.id)) fail(`Step ${node.id} is unreachable from Start`)
  // Check every possible single turn. Wait boundaries permit conversation loops, never automatic loops.
  const checked = new Set<string>()
  const walk = (id: string, input: boolean, resumed: boolean, path: Set<string>, depth: number) => {
    const n = target(id), key = `${id}:${input}:${resumed}`
    if (depth > 25) fail(`Path through ${id} exceeds 25 automatic steps`)
    if (path.has(key)) fail(`Automatic loop at step ${id}; add a question/menu boundary or end the path`)
    if (checked.has(`${key}:${depth}`)) return
    const stop = n.type === 'handover' || (n.type === 'subflow' && options.variables === false) || (['question', 'menu'].includes(n.type) && !resumed) || (n.type === 'condition' && !input)
    if (stop) return
    const seen = new Set(path); seen.add(key)
    for (const l of links.filter(l => l.from === id && l.outcome !== 'timeout')) {
      walk(l.to, ['start', 'jump'].includes(n.type) ? input : l.outcome === 'success', false, seen, depth + 1)
    }
    checked.add(`${key}:${depth}`)
  }
  walk(start.id, true, false, new Set(), 1)
  for (const node of nodes.filter(n => ['question', 'menu', 'condition'].includes(n.type))) {
    walk(node.id, true, true, new Set(), 1)
    for (const l of links.filter(l => l.from === node.id && l.outcome === 'timeout')) walk(l.to, false, false, new Set(), 2)
  }
  if (options.variables === false) return
  // Definite assignment: a referenced answer must be collected on every path reaching the message.
  const variables = new Set(nodes.map(n => n.data?.variableName).filter(Boolean))
  const available = new Map(nodes.map(n => [n.id, new Set(n.id === start.id ? [] : variables)]))
  for (let changed = true; changed;) {
    changed = false
    for (const n of nodes.filter(n => n.id !== start.id)) {
      const inputs = links.filter(l => l.to === n.id).map(l => new Set([...available.get(l.from), ...(l.saves ? [l.saves] : [])]))
      const common = new Set([...variables].filter(v => inputs.length && inputs.every(set => set.has(v))))
      const old = available.get(n.id)
      if (old.size !== common.size || [...old].some(v => !common.has(v))) { available.set(n.id, common); changed = true }
    }
  }
  for (const n of nodes) for (const text of [n.data?.text, n.data?.fallbackText, ...(n.data?.options || []).map(o => o.label)]) {
    for (const match of String(text || '').matchAll(/\{\{\s*([^{}]+?)\s*\}\}/g)) {
      if (!/^answers\.[a-z][a-z0-9_]{0,39}$/.test(match[1])) fail(`Unknown flow variable: ${match[1]}`)
      const variable = match[1].slice(8)
      if (!available.get(n.id).has(variable)) fail(`Answer ${variable} is not collected on every path to step ${n.id}`)
    }
  }
}
