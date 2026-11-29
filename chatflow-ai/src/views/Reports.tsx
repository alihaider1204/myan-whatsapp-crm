'use client'

import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import api, { getErrorMessage } from '@/lib/api'
import { Button, ErrorText, Loading, PageHeader, Field } from '@/components/ui'

type Report = { data: Array<{ date: string; sent: number; received: number; resolved: number }> }
const iso = (date: Date) => date.toISOString().slice(0, 10)

export default function Reports() {
  const [from, setFrom] = useState(() => iso(new Date(Date.now() - 29 * 86400_000)))
  const [to, setTo] = useState(() => iso(new Date()))
  const [range, setRange] = useState({ from, to })
  const { data, error, isFetching } = useQuery({ queryKey: ['reports', range], queryFn: () => api.get<Report>('/analytics/report', { params: range }).then(r => r.data) })
  const download = () => {
    if (!data) return
    const csv = ['date_utc,messages_sent,messages_received,resolutions', ...data.data.map(row => [row.date, row.sent, row.received, row.resolved].join(','))].join('\r\n')
    const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }))
    const link = document.createElement('a')
    link.href = url; link.download = `activity-${range.from}-${range.to}.csv`; link.click()
    setTimeout(() => URL.revokeObjectURL(url), 1000)
  }
  return <div className="page">
    <PageHeader title="Reports" subtitle="Daily activity by UTC date. Resolution events are recorded from the reporting upgrade onward." actions={<Button onClick={download} disabled={!data || isFetching}>Export CSV</Button>} />
    <form onSubmit={e => { e.preventDefault(); setRange({ from, to }) }} style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'end', gap: 12, marginBottom: 20 }}>
      <Field label="Start date (UTC)"><input className="input" type="date" value={from} max={to} required onChange={e => setFrom(e.target.value)} /></Field>
      <Field label="End date (UTC)"><input className="input" type="date" value={to} min={from} required onChange={e => setTo(e.target.value)} /></Field>
      <Button type="submit" variant="primary" loading={isFetching}>Run report</Button>
    </form>
    <ErrorText>{error ? getErrorMessage(error) : null}</ErrorText>
    {isFetching ? <Loading /> : data && <div className="card" style={{ overflowX: 'auto' }}><table className="table" style={{ width: '100%' }}><thead><tr><th>Date (UTC)</th><th>Sent</th><th>Received</th><th>Resolutions</th></tr></thead><tbody>{data.data.map(row => <tr key={row.date}><td>{row.date}</td><td>{row.sent}</td><td>{row.received}</td><td>{row.resolved}</td></tr>)}</tbody></table></div>}
  </div>
}
