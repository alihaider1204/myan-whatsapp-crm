import type { FlowEdge, FlowNode } from '../types/api'

export const FLOW_END = '__end'
export const FLOW_TEAM = '__team'

/** Matches the API's resolveGuidedTarget. Parity tests cover all legacy connection forms. */
export function normalizeFlowGraph(nodes: FlowNode[], edges: FlowEdge[]): FlowNode[] {
  return nodes.map((node, index) => {
    const d = { ...node.data }
    const next = (handle?: string) => {
      if (!handle && (node.next || node.data?.next)) return node.next || node.data?.next
      const outgoing = edges.filter(e => e.source === node.id)
      if (outgoing.length) return (handle ? outgoing.find(e => e.sourceHandle === handle || e.label === handle) : outgoing.find(e => !e.sourceHandle) || outgoing.find(e => e.sourceHandle === 'success') || outgoing[0])?.target
      return !handle && !edges.length ? nodes[index + 1]?.id : undefined
    }
    if (['menu', 'question'].includes(node.type)) {
      d.successNodeId = d.successNodeId || next() || FLOW_END
      d.failureNodeId = d.failureNodeId || next('failure')
      d.options = d.options?.map(o => ({ ...o, next: o.next || d.successNodeId }))
      delete d.next
    } else if (node.type === 'condition') {
      d.yesNodeId = d.yesNodeId || next('yes') || FLOW_END
      d.noNodeId = d.noNodeId || next('no') || FLOW_END
      delete d.next
    } else if (node.type !== 'handover') d.next = next() || FLOW_END
    if (['menu', 'question', 'condition'].includes(node.type)) d.timeoutNodeId = d.timeoutNodeId || next('timeout') || FLOW_END
    return { ...node, next: undefined, data: d }
  })
}

export type FlowPort = { key: string; label: string; target: string }
export function flowPorts(node: FlowNode): FlowPort[] {
  const d = node.data || {}
  if (node.type === 'handover') return []
  if (node.type === 'condition') return [{ key: 'yesNodeId', label: 'Yes', target: d.yesNodeId || FLOW_END }, { key: 'noNodeId', label: 'No', target: d.noNodeId || FLOW_END }, { key: 'timeoutNodeId', label: 'Timeout', target: d.timeoutNodeId || FLOW_END }]
  if (['menu', 'question'].includes(node.type)) return [
    ...(node.type === 'menu' ? (d.options || []).map((o, i) => ({ key: `option:${i}`, label: `${i + 1}. ${o.label || 'Untitled option'}`, target: o.next || d.successNodeId || FLOW_END })) : [{ key: 'successNodeId', label: 'Valid answer', target: d.successNodeId || FLOW_END }]),
    { key: 'failureNodeId', label: 'Attempts exhausted', target: d.failureNodeId || FLOW_TEAM }, { key: 'timeoutNodeId', label: 'Timeout', target: d.timeoutNodeId || FLOW_END },
  ]
  return [{ key: 'next', label: node.type === 'subflow' ? 'On return' : 'Then', target: d.next || FLOW_END }]
}

export function connectFlowPort(nodes: FlowNode[], id: string, port: string, target: string): FlowNode[] {
  return nodes.map(n => n.id !== id ? n : { ...n, data: port.startsWith('option:') ? { ...n.data, options: n.data?.options?.map((o, i) => i === Number(port.slice(7)) ? { ...o, next: target } : o) } : { ...n.data, [port]: target === FLOW_TEAM ? undefined : target } })
}

export function removeFlowNode(nodes: FlowNode[], id: string): FlowNode[] {
  // Deleting a destination ends that branch; it never silently rewires to a neighbouring step.
  return nodes.filter(n => n.id !== id).map(n => {
    let result = [n]
    for (const port of flowPorts(n)) if (port.target === id) result = connectFlowPort(result, n.id, port.key, FLOW_END)
    if (result[0].data?.successNodeId === id) result[0] = { ...result[0], data: { ...result[0].data, successNodeId: FLOW_END } }
    return result[0]
  })
}

export function flowPosition(node: FlowNode, index: number) {
  return node.position || { x: 60 + (index % 3) * 300, y: 60 + Math.floor(index / 3) * 210 }
}
