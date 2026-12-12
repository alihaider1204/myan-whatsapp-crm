'use client'

import { useId, useState } from 'react'
import { Button, Select } from '@/components/ui'
import { connectFlowPort, FLOW_END, FLOW_TEAM, flowPorts, flowPosition } from '@/lib/flow-graph'
import type { FlowNode } from '@/types/api'

const labels: Record<FlowNode['type'], string> = { start: 'Start', text: 'Message', menu: 'Menu', question: 'Question', condition: 'Condition', handover: 'Hand over', subflow: 'Reusable flow' }
type Props = { nodes: FlowNode[]; selected: string; onSelect: (id: string) => void; onChange: (nodes: FlowNode[]) => void; disabled: boolean }

export default function FlowCanvas({ nodes, selected, onSelect, onChange, disabled }: Props) {
  const marker = useId().replace(/:/g, '')
  const [zoom, setZoom] = useState(1)
  const [drag, setDrag] = useState<{ id: string; startX: number; startY: number; originX: number; originY: number; x: number; y: number } | null>(null)
  const position = (node: FlowNode, index: number) => drag?.id === node.id ? drag : flowPosition(node, index)
  const right = Math.max(760, ...nodes.map((n, i) => position(n, i).x + 320))
  const height = Math.max(520, ...nodes.map((n, i) => position(n, i).y + 190))
  const width = right + 240
  const active = nodes.find(n => n.id === selected)
  const stepLabel = (node: FlowNode) => node.type === 'start' ? 'Start' : `${nodes.filter(n => n.type !== 'start').findIndex(n => n.id === node.id) + 1}. ${labels[node.type]}`
  const clamp = (n: number) => Math.min(20000, Math.max(0, Math.round(n / 10) * 10))
  const move = (id: string, x: number, y: number) => onChange(nodes.map(n => n.id === id ? { ...n, position: { x: clamp(x), y: clamp(y) } } : n))
  return <section className="card" aria-label="Workflow canvas" style={{ marginBottom: 18, overflow: 'hidden' }}>
    <div style={{ display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: 8, padding: 12, borderBottom: '1px solid var(--border)' }}>
      <strong style={{ flex: 1 }}>Branching canvas</strong>
      <Button size="sm" disabled={disabled} onClick={() => onChange(nodes.map((n, i) => ({ ...n, position: { x: 60 + (i % 3) * 300, y: 60 + Math.floor(i / 3) * 210 } })))}>Arrange</Button>
      <label className="text-xs">Zoom <Select className="input input-sm" aria-label="Canvas zoom" value={zoom} onChange={e => setZoom(Number(e.target.value))}>{[0.5, 0.75, 1, 1.25].map(v => <option key={v} value={v}>{v * 100}%</option>)}</Select></label>
    </div>
    <p id={`${marker}-help`} className="hint" style={{ padding: '0 12px' }}>Select a step to edit it. Drag steps, or focus a step and use arrow keys to move it (Shift for larger moves). Edit paths below. Moving a step does not change its paths.</p>
    <div tabIndex={0} role="region" aria-label="Scrollable flow diagram" style={{ height: 430, overflow: 'auto', background: 'var(--bg)' }}>
      <div style={{ width: width * zoom, height: height * zoom }}>
        <div style={{ width, height, position: 'relative', transform: `scale(${zoom})`, transformOrigin: 'top left', backgroundImage: 'radial-gradient(var(--border-strong) 1px, transparent 1px)', backgroundSize: '20px 20px' }}>
          <svg width={width} height={height} aria-hidden="true" style={{ position: 'absolute', inset: 0, pointerEvents: 'none' }}>
            <defs><marker id={marker} viewBox="0 0 10 10" refX="9" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse"><path d="M 0 0 L 10 5 L 0 10 z" fill="currentColor" /></marker></defs>
            {nodes.flatMap((n, i) => flowPorts(n).map((port, j) => {
              const from = position(n, i), targetIndex = nodes.findIndex(t => t.id === port.target)
              const to = targetIndex >= 0 ? position(nodes[targetIndex], targetIndex) : { x: right, y: port.target === FLOW_TEAM ? 250 : 70 }
              const x1 = from.x + 230, y1 = from.y + 28 + j * 8, x2 = to.x, y2 = to.y + 40
              const color = port.key === 'timeoutNodeId' ? '#b45309' : port.key === 'failureNodeId' ? '#dc2626' : '#6366f1'
              const curve = x2 > x1 ? Math.max(50, (x2 - x1) / 2) : 100
              return <g key={`${n.id}-${port.key}`} opacity={n.id === selected ? 1 : 0.35} color={color}>
                <path d={`M${x1},${y1} C${x1 + curve},${y1} ${x2 - curve},${y2} ${x2},${y2}`} fill="none" stroke={color} strokeWidth={n.id === selected ? 2.5 : 1.5} strokeDasharray={port.key === 'timeoutNodeId' ? '5 4' : undefined} markerEnd={`url(#${marker})`} />
                {n.id === selected && flowPorts(n).length <= 4 && <text x={x1 + 8} y={from.y + 123 + j * 16} fill={color} fontSize={11}>{port.label.slice(0, 24)} → {targetIndex < 0 && ![FLOW_END, FLOW_TEAM].includes(port.target) ? 'Missing step' : port.target === FLOW_END ? 'End / return' : port.target === FLOW_TEAM ? 'Team' : stepLabel(nodes[targetIndex])}</text>}
              </g>
            }))}
          </svg>
          {[{ id: FLOW_END, text: 'End / return to caller', y: 70 }, { id: FLOW_TEAM, text: 'Hand over to team', y: 250 }].map(sink => <div key={sink.id} className="card" style={{ position: 'absolute', left: right, top: sink.y, width: 210, padding: 18, fontSize: 13, borderStyle: 'dashed' }}>{sink.text}</div>)}
          {nodes.map((node, i) => {
            const p = position(node, i)
            return <button key={node.id} type="button" aria-pressed={selected === node.id} aria-describedby={`${marker}-help`} aria-label={`${stepLabel(node)} ${node.data?.text || node.data?.keyword || ''}`} className="card" style={{ position: 'absolute', left: p.x, top: p.y, width: 230, height: 110, padding: 14, textAlign: 'left', touchAction: 'none', border: `2px solid ${selected === node.id ? 'var(--primary, #6366f1)' : 'var(--border)'}`, cursor: disabled ? 'pointer' : 'grab', boxShadow: '0 2px 6px #0001', overflow: 'hidden' }} onClick={() => onSelect(node.id)}
              onPointerDown={e => { onSelect(node.id); if (disabled || e.button !== 0) return; e.currentTarget.setPointerCapture(e.pointerId); setDrag({ id: node.id, startX: e.clientX, startY: e.clientY, originX: p.x, originY: p.y, x: p.x, y: p.y }) }}
              onPointerMove={e => { if (drag?.id !== node.id) return; setDrag({ ...drag, x: clamp(drag.originX + (e.clientX - drag.startX) / zoom), y: clamp(drag.originY + (e.clientY - drag.startY) / zoom) }) }}
              onPointerUp={() => { if (drag?.id !== node.id) return; if (drag.x !== drag.originX || drag.y !== drag.originY) move(node.id, drag.x, drag.y); setDrag(null) }} onPointerCancel={() => setDrag(null)}
              onKeyDown={e => { if (disabled || !['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(e.key)) return; e.preventDefault(); const delta = e.shiftKey ? 100 : 20; move(node.id, p.x + (e.key === 'ArrowLeft' ? -delta : e.key === 'ArrowRight' ? delta : 0), p.y + (e.key === 'ArrowUp' ? -delta : e.key === 'ArrowDown' ? delta : 0)) }}>
              <strong style={{ display: 'block', marginBottom: 6 }}>{stepLabel(node)}</strong>
              <span className="text-xs text-secondary" style={{ overflowWrap: 'anywhere' }}>{node.type === 'subflow' ? `Answers: ${node.data?.variablePrefix || 'Choose a flow'}_*` : (node.data?.text || node.data?.keyword || (node.type === 'start' ? 'Workflow entry' : 'Configure this step')).slice(0, 100)}</span>
            </button>
          })}
        </div>
      </div>
    </div>
    {active && <fieldset disabled={disabled} style={{ margin: 0, padding: 14, border: 0, borderTop: '1px solid var(--border)', display: 'grid', gap: 8 }}><legend className="sr-only">Selected step connections</legend>
      <strong className="text-sm">Paths from {labels[active.type]}</strong>
      {flowPorts(active).length === 0 && <span className="hint">Hands over and stops the flow.</span>}
      {flowPorts(active).map(port => <label key={port.key} style={{ display: 'grid', gridTemplateColumns: 'minmax(110px, 1fr) 2fr', alignItems: 'center', gap: 10, fontSize: 13 }}><span>{port.label}</span><Select className="input input-sm" value={port.target} onChange={e => onChange(connectFlowPort(nodes, active.id, port.key, e.target.value))}>
        <option value={FLOW_END}>End / return to caller</option>
        {port.key === 'failureNodeId' && <option value={FLOW_TEAM}>Hand over to team</option>}
        {!nodes.some(n => n.id === port.target) && ![FLOW_END, FLOW_TEAM].includes(port.target) && <option value={port.target}>Missing step: {port.target}</option>}
        {nodes.map(n => <option key={n.id} value={n.id}>{stepLabel(n)} {n.data?.text?.slice(0, 30)}</option>)}
      </Select></label>)}
    </fieldset>}
  </section>
}
