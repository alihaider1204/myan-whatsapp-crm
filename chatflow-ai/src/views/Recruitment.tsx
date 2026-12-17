'use client'

import { useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import {
  Briefcase, UserPlus, Sparkles, Star, Download, Trash2, Edit, Plus, Upload, FileText, MapPin, Users,
} from 'lucide-react'
import api, { getErrorMessage } from '@/lib/api'
import { useHasRole } from '@/store/auth.store'
import { toast } from '@/store/toast.store'
import { Avatar, Badge, Button, EmptyState, ErrorText, Field, Loading, Modal, PageHeader, Tabs, confirmDialog, Select } from '@/components/ui'

interface JobOpening {
  id: string
  title: string
  department: string | null
  location: string | null
  employmentType: string
  salaryRange: string | null
  requirements: string | null
  description: string | null
  status: 'OPEN' | 'PAUSED' | 'CLOSED'
  _count?: { candidates: number }
  createdAt: string
}

interface Candidate {
  id: string
  jobId: string | null
  name: string
  email: string | null
  phone: string | null
  city: string | null
  stage: 'NEW' | 'SCREENING' | 'INTERVIEW' | 'ASSESSMENT' | 'OFFER' | 'HIRED' | 'REJECTED'
  rating: number | null
  aiScore: number | null
  aiSummary: string | null
  matchedSkills: string[]
  cvFileName: string | null
  cvText: string | null
  hasCv: boolean
  source: string
  notes: string | null
  job?: { id: string; title: string; department: string | null; location: string | null } | null
  createdAt: string
}

const BOARD_STAGES: Array<{ id: Candidate['stage']; label: string; color: string }> = [
  { id: 'NEW', label: 'New', color: '#64748B' },
  { id: 'SCREENING', label: 'Screening', color: '#2563EB' },
  { id: 'INTERVIEW', label: 'Interview', color: '#7C3AED' },
  { id: 'ASSESSMENT', label: 'Assessment', color: '#D97706' },
  { id: 'OFFER', label: 'Offer', color: '#0891B2' },
  { id: 'HIRED', label: 'Hired', color: '#16A34A' },
]

const ALL_STAGES: Array<{ id: Candidate['stage']; label: string; color: string }> = [
  ...BOARD_STAGES,
  { id: 'REJECTED', label: 'Rejected', color: '#DC2626' },
]

const JOB_STATUS_COLOR: Record<string, string> = {
  OPEN: '#16A34A',
  PAUSED: '#D97706',
  CLOSED: '#64748B',
}

function daysAgo(iso: string) {
  const diff = Math.max(0, Math.floor((Date.now() - new Date(iso).getTime()) / 86_400_000))
  return diff === 0 ? 'Today' : `${diff}d ago`
}

function scoreColor(score: number | null) {
  if (score == null) return '#64748B'
  if (score >= 75) return '#16A34A'
  if (score >= 55) return '#D97706'
  return '#DC2626'
}

export default function Recruitment() {
  const qc = useQueryClient()
  const isManager = useHasRole('MANAGER')
  const isAdmin = useHasRole('ADMIN')
  const [tab, setTab] = useState<'board' | 'jobs'>('board')
  const [view, setView] = useState<'board' | 'table'>('board')
  const [jobFilter, setJobFilter] = useState('')
  const [search, setSearch] = useState('')
  const [jobModal, setJobModal] = useState<JobOpening | 'new' | null>(null)
  const [candModal, setCandModal] = useState<Candidate | 'new' | null>(null)

  const { data: stats } = useQuery({
    queryKey: ['recruitment-stats'],
    queryFn: () => api.get<{ openJobs: number; totalCandidates: number; avgAiScore: number; byStage: Record<string, number> }>('/recruitment/stats').then(r => r.data),
  })

  const { data: jobsRes, isLoading: jobsLoading } = useQuery({
    queryKey: ['recruitment-jobs'],
    queryFn: () => api.get<{ data: JobOpening[] }>('/recruitment/jobs').then(r => r.data),
  })

  const { data: candsRes, isLoading: candsLoading } = useQuery({
    queryKey: ['recruitment-candidates', jobFilter, search],
    queryFn: () =>
      api
        .get<{ data: Candidate[] }>('/recruitment/candidates', {
          params: {
            ...(jobFilter ? { jobId: jobFilter } : {}),
            ...(search.trim() ? { search: search.trim() } : {}),
          },
        })
        .then(r => r.data),
  })

  const moveStage = useMutation({
    mutationFn: ({ id, stage }: { id: string; stage: Candidate['stage'] }) =>
      api.patch(`/recruitment/candidates/${id}`, { stage }).then(r => r.data),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['recruitment-candidates'] })
      qc.invalidateQueries({ queryKey: ['recruitment-stats'] })
    },
    onError: e => toast.error(e),
  })

  const screenCv = useMutation({
    mutationFn: (id: string) => api.post(`/recruitment/candidates/${id}/screen`, { autoAdvance: true }).then(r => r.data),
    onSuccess: (res: Candidate) => {
      toast.success(`AI CV Screen complete: ${res.aiScore ?? 0}/100`)
      qc.invalidateQueries({ queryKey: ['recruitment-candidates'] })
      qc.invalidateQueries({ queryKey: ['recruitment-stats'] })
    },
    onError: e => toast.error(e),
  })

  const deleteCandidate = useMutation({
    mutationFn: (id: string) => api.delete(`/recruitment/candidates/${id}`).then(r => r.data),
    onSuccess: () => {
      toast.success('Candidate removed')
      qc.invalidateQueries({ queryKey: ['recruitment-candidates'] })
      qc.invalidateQueries({ queryKey: ['recruitment-stats'] })
    },
    onError: e => toast.error(e),
  })

  const deleteJob = useMutation({
    mutationFn: (id: string) => api.delete(`/recruitment/jobs/${id}`).then(r => r.data),
    onSuccess: () => {
      toast.success('Job opening deleted')
      qc.invalidateQueries({ queryKey: ['recruitment-jobs'] })
      qc.invalidateQueries({ queryKey: ['recruitment-stats'] })
    },
    onError: e => toast.error(e),
  })

  const issueOfferLetter = useMutation({
    mutationFn: async ({ c, lang }: { c: Candidate; lang: 'EN' | 'EN_AR' }) => {
      const letter = await api
        .post<{ id: string; letterNumber: string }>(`/hr/letters/from-candidate/${c.id}`, { language: lang })
        .then(r => r.data)
      const res = await api.get(`/hr/letters/${letter.id}/pdf`, { params: { lang }, responseType: 'blob' })
      const url = URL.createObjectURL(res.data)
      const a = document.createElement('a')
      a.href = url
      a.download = `${letter.letterNumber}_Offer_${c.name.replace(/\s+/g, '_')}_${lang}.pdf`
      a.click()
      setTimeout(() => URL.revokeObjectURL(url), 1500)
      return letter
    },
    onSuccess: letter => {
      toast.success(`Offer Letter ${letter.letterNumber} generated & downloaded`)
      qc.invalidateQueries({ queryKey: ['recruitment-candidates'] })
      qc.invalidateQueries({ queryKey: ['recruitment-stats'] })
    },
    onError: e => toast.error(e),
  })

  const downloadCv = async (c: Candidate) => {
    try {
      const res = await api.get(`/recruitment/candidates/${c.id}/cv`, { responseType: 'blob' })
      const url = URL.createObjectURL(res.data)
      const a = document.createElement('a')
      a.href = url
      a.download = c.cvFileName || `${c.name.replace(/\s+/g, '_')}_CV.pdf`
      a.click()
      setTimeout(() => URL.revokeObjectURL(url), 1000)
    } catch (e) {
      toast.error(e, 'Could not download CV')
    }
  }

  const jobs = jobsRes?.data || []
  const candidates = candsRes?.data || []
  const interviewed = (stats?.byStage?.INTERVIEW || 0) + (stats?.byStage?.ASSESSMENT || 0) + (stats?.byStage?.OFFER || 0)

  return (
    <div className="page" style={{ maxWidth: tab === 'board' && view === 'board' ? 1480 : undefined }}>
      <PageHeader
        title="Recruitment"
        subtitle="Hiring pipeline, candidate talent pool, and automated CV screening."
        actions={
          isManager ? (
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
              <Button onClick={() => setJobModal('new')}>
                <Plus size={14} /> New Job Opening
              </Button>
              <Button variant="primary" onClick={() => setCandModal('new')}>
                <UserPlus size={14} /> Add Candidate
              </Button>
            </div>
          ) : undefined
        }
      />

      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))', gap: 12, marginBottom: 18 }}>
        <div className="card" style={{ padding: 14 }}>
          <div className="text-xs text-secondary">Open Positions</div>
          <div style={{ fontSize: 22, fontWeight: 700, marginTop: 4 }} className="tabular">{stats?.openJobs ?? jobs.filter(j => j.status === 'OPEN').length}</div>
        </div>
        <div className="card" style={{ padding: 14 }}>
          <div className="text-xs text-secondary">Talent Pool / Candidates</div>
          <div style={{ fontSize: 22, fontWeight: 700, marginTop: 4 }} className="tabular">{stats?.totalCandidates ?? candidates.length}</div>
        </div>
        <div className="card" style={{ padding: 14 }}>
          <div className="text-xs text-secondary">In Interview / Offer</div>
          <div style={{ fontSize: 22, fontWeight: 700, marginTop: 4, color: '#7C3AED' }} className="tabular">{interviewed}</div>
        </div>
        <div className="card" style={{ padding: 14 }}>
          <div className="text-xs text-secondary">Avg AI CV Score</div>
          <div style={{ fontSize: 22, fontWeight: 700, marginTop: 4, color: '#16A34A' }} className="tabular">{stats?.avgAiScore ? `${stats.avgAiScore}/100` : '—'}</div>
        </div>
      </div>

      <div role="tablist" className="tabs-line" style={{ marginBottom: 18 }}>
        <button type="button" role="tab" className="tab-line" aria-selected={tab === 'board'} onClick={() => setTab('board')}>
          <Users size={14} /> Hiring Board &amp; Talent Pool
        </button>
        <button type="button" role="tab" className="tab-line" aria-selected={tab === 'jobs'} onClick={() => setTab('jobs')}>
          <Briefcase size={14} /> Job Openings ({jobs.length})
        </button>
      </div>

      {tab === 'board' ? (
        <>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10, flexWrap: 'wrap', marginBottom: 16 }}>
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', flex: '1 1 280px' }}>
              <Select className="input input-sm" style={{ width: 220 }} value={jobFilter} onChange={e => setJobFilter(e.target.value)} aria-label="Filter by job">
                <option value="">All Jobs &amp; Talent Pool</option>
                <option value="unassigned">General Talent Pool (No job)</option>
                {jobs.map(j => (
                  <option key={j.id} value={j.id}>{j.title}</option>
                ))}
              </Select>
              <input
                className="input input-sm"
                style={{ width: 220 }}
                value={search}
                onChange={e => setSearch(e.target.value)}
                placeholder="Search candidates, city, skills…"
              />
            </div>
            <Tabs value={view} onChange={v => setView(v as 'board' | 'table')} items={[{ id: 'board', label: 'Board' }, { id: 'table', label: 'Table' }]} />
          </div>

          {candsLoading ? (
            <Loading />
          ) : !candidates.length ? (
            <EmptyState
              icon={<UserPlus size={20} />}
              title="No candidates yet"
              description="Add candidates with their CV or notes to automatically score them with AI against your job requirements and build your searchable talent pool."
              action={isManager ? <Button variant="primary" onClick={() => setCandModal('new')}><UserPlus size={14} /> Add Candidate</Button> : undefined}
            />
          ) : view === 'table' ? (
            <div className="card" style={{ overflow: 'hidden' }}>
              <div className="table-wrap">
                <table className="table table-compact">
                  <thead>
                    <tr>
                      <th>Candidate</th>
                      <th className="hide-mobile">Job Role</th>
                      <th>Stage</th>
                      <th>AI Score</th>
                      <th className="hide-mobile">CV</th>
                      {isManager && <th style={{ width: 120 }}><span className="sr-only">Actions</span></th>}
                    </tr>
                  </thead>
                  <tbody>
                    {candidates.map(c => {
                      const st = ALL_STAGES.find(s => s.id === c.stage)
                      return (
                        <tr key={c.id}>
                          <td>
                            <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                              <Avatar name={c.name} seed={c.id} size={28} />
                              <div>
                                <div style={{ fontWeight: 500 }}>{c.name}</div>
                                <div className="text-xs text-secondary">{[c.city, c.phone || c.email].filter(Boolean).join(' · ') || '—'}</div>
                              </div>
                            </div>
                          </td>
                          <td className="hide-mobile text-secondary">{c.job?.title || 'Talent Pool'}</td>
                          <td>
                            <Badge color={st?.color || '#64748B'}>{st?.label || c.stage}</Badge>
                          </td>
                          <td className="tabular">
                            {c.aiScore != null ? (
                              <Badge color={scoreColor(c.aiScore)}>{c.aiScore}/100</Badge>
                            ) : (
                              <span className="text-xs text-tertiary">Not screened</span>
                            )}
                          </td>
                          <td className="hide-mobile">
                            {c.hasCv ? (
                              <Button size="sm" onClick={() => downloadCv(c)}><Download size={12} /> CV</Button>
                            ) : (
                              <span className="text-xs text-tertiary">—</span>
                            )}
                          </td>
                          {isManager && (
                            <td>
                              <div className="table-actions">
                                <button
                                  type="button"
                                  className="icon-btn"
                                  title="1-Click Offer Letter (EN/AR PDF)"
                                  onClick={() => issueOfferLetter.mutate({ c, lang: 'EN_AR' })}
                                >
                                  <FileText size={14} />
                                </button>
                                <button type="button" className="icon-btn" title="AI Screen CV" onClick={() => screenCv.mutate(c.id)}>
                                  <Sparkles size={14} />
                                </button>
                                <button type="button" className="icon-btn" title="View / Edit" onClick={() => setCandModal(c)}>
                                  <Edit size={14} />
                                </button>
                                <button
                                  type="button"
                                  className="icon-btn"
                                  style={{ color: 'var(--danger)' }}
                                  title="Delete"
                                  onClick={async () => {
                                    const ok = await confirmDialog({ title: `Remove ${c.name}?`, message: 'This candidate and uploaded CV will be permanently deleted.', confirmLabel: 'Delete', danger: true })
                                    if (ok) deleteCandidate.mutate(c.id)
                                  }}
                                >
                                  <Trash2 size={14} />
                                </button>
                              </div>
                            </td>
                          )}
                        </tr>
                      )
                    })}
                  </tbody>
                </table>
              </div>
            </div>
          ) : (
            <div className="board">
              {BOARD_STAGES.map(st => {
                const col = candidates.filter(c => c.stage === st.id)
                return (
                  <div key={st.id} className="board-col">
                    <div className="board-col-head">
                      <span className="board-col-title">
                        <span style={{ width: 8, height: 8, borderRadius: 99, background: st.color, display: 'inline-block' }} />
                        {st.label}
                        <span className="board-col-count">{col.length}</span>
                      </span>
                    </div>
                    <div style={{ display: 'grid', gap: 10 }}>
                      {col.map(c => (
                        <div key={c.id} className="card" style={{ padding: 12, display: 'grid', gap: 8 }}>
                          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 8 }}>
                            <button
                              type="button"
                              onClick={() => setCandModal(c)}
                              style={{ display: 'flex', alignItems: 'center', gap: 8, background: 'none', border: 'none', padding: 0, cursor: 'pointer', textAlign: 'left', minWidth: 0 }}
                            >
                              <Avatar name={c.name} seed={c.id} size={28} />
                              <div style={{ minWidth: 0 }}>
                                <div className="truncate" style={{ fontWeight: 600, fontSize: 13 }}>{c.name}</div>
                                <div className="text-xs text-secondary truncate">{c.city || c.job?.title || 'Talent Pool'}</div>
                              </div>
                            </button>
                            {c.aiScore != null && (
                              <Badge color={scoreColor(c.aiScore)}>{c.aiScore}%</Badge>
                            )}
                          </div>
                          {c.aiSummary && (
                            <div className="text-xs text-secondary" style={{ lineHeight: 1.45, display: '-webkit-box', WebkitLineClamp: 2, WebkitBoxOrient: 'vertical', overflow: 'hidden' }}>
                              {c.aiSummary}
                            </div>
                          )}
                          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 6, flexWrap: 'wrap' }} className="text-xs text-secondary">
                            <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                              {c.rating != null && (
                                <span style={{ display: 'inline-flex', alignItems: 'center', gap: 2, color: '#D97706', fontWeight: 600 }}>
                                  <Star size={11} fill="#D97706" /> {c.rating.toFixed(1)}
                                </span>
                              )}
                              <span>{daysAgo(c.createdAt)}</span>
                            </span>
                            <div style={{ display: 'flex', gap: 4 }}>
                              {c.hasCv && (
                                <button type="button" className="icon-btn" title="Download CV" onClick={() => downloadCv(c)}>
                                  <FileText size={13} />
                                </button>
                              )}
                              {isManager && (
                                <button
                                  type="button"
                                  className="icon-btn"
                                  title="1-Click Offer Letter (EN/AR PDF)"
                                  onClick={() => issueOfferLetter.mutate({ c, lang: 'EN_AR' })}
                                >
                                  <Download size={13} />
                                </button>
                              )}
                              {isManager && (
                                <button type="button" className="icon-btn" title="AI Screen CV" onClick={() => screenCv.mutate(c.id)}>
                                  <Sparkles size={13} />
                                </button>
                              )}
                            </div>
                          </div>
                          {isManager && (
                            <Select
                              className="input input-sm"
                              value={c.stage}
                              aria-label={`Move ${c.name} stage`}
                              onChange={e => moveStage.mutate({ id: c.id, stage: e.target.value as Candidate['stage'] })}
                            >
                              {ALL_STAGES.map(opt => (
                                <option key={opt.id} value={opt.id}>Move to: {opt.label}</option>
                              ))}
                            </Select>
                          )}
                        </div>
                      ))}
                      {!col.length && <div className="board-empty">No candidates</div>}
                    </div>
                  </div>
                )
              })}
            </div>
          )}
        </>
      ) : jobsLoading ? (
        <Loading />
      ) : !jobs.length ? (
        <EmptyState
          icon={<Briefcase size={20} />}
          title="No job openings yet"
          description="Create a job role with required skills so our AI CV screener can automatically score and shortlist applicants."
          action={isManager ? <Button variant="primary" onClick={() => setJobModal('new')}><Plus size={14} /> New Job Opening</Button> : undefined}
        />
      ) : (
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(290px, 1fr))', gap: 14 }}>
          {jobs.map(j => (
            <div key={j.id} className="card" style={{ padding: 16, display: 'grid', gap: 10 }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 8 }}>
                <div>
                  <div style={{ fontWeight: 600, fontSize: 15 }}>{j.title}</div>
                  <div className="text-xs text-secondary" style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginTop: 3 }}>
                    {j.department && <span>{j.department}</span>}
                    {j.location && <span style={{ display: 'inline-flex', alignItems: 'center', gap: 3 }}><MapPin size={11} /> {j.location}</span>}
                    {j.salaryRange && <span>{j.salaryRange}</span>}
                  </div>
                </div>
                <Badge color={JOB_STATUS_COLOR[j.status] || '#64748B'}>{j.status}</Badge>
              </div>
              {j.requirements && (
                <div className="text-xs text-secondary" style={{ background: 'var(--bg-subtle)', padding: '8px 10px', borderRadius: 8 }}>
                  <strong>AI Screening Requirements:</strong> {j.requirements}
                </div>
              )}
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginTop: 4 }}>
                <button
                  type="button"
                  className="link text-xs"
                  style={{ background: 'none', border: 'none', padding: 0, cursor: 'pointer' }}
                  onClick={() => {
                    setJobFilter(j.id)
                    setTab('board')
                  }}
                >
                  {j._count?.candidates ?? 0} candidate{(j._count?.candidates ?? 0) === 1 ? '' : 's'} →
                </button>
                {isManager && (
                  <div style={{ display: 'flex', gap: 4 }}>
                    <button type="button" className="icon-btn" title="Edit job" onClick={() => setJobModal(j)}>
                      <Edit size={14} />
                    </button>
                    {isAdmin && (
                      <button
                        type="button"
                        className="icon-btn"
                        style={{ color: 'var(--danger)' }}
                        title="Delete job"
                        onClick={async () => {
                          const ok = await confirmDialog({ title: `Delete "${j.title}"?`, message: 'Candidates will stay safely in your Talent Pool.', confirmLabel: 'Delete', danger: true })
                          if (ok) deleteJob.mutate(j.id)
                        }}
                      >
                        <Trash2 size={14} />
                      </button>
                    )}
                  </div>
                )}
              </div>
            </div>
          ))}
        </div>
      )}

      {jobModal && <JobModal job={jobModal} onClose={() => setJobModal(null)} />}
      {candModal && <CandidateModal candidate={candModal} jobs={jobs} onClose={() => setCandModal(null)} onScreen={id => screenCv.mutate(id)} onDownloadCv={downloadCv} />}
    </div>
  )
}

function JobModal({ job, onClose }: { job: JobOpening | 'new'; onClose: () => void }) {
  const qc = useQueryClient()
  const isNew = job === 'new'
  const [title, setTitle] = useState(isNew ? '' : job.title)
  const [department, setDepartment] = useState(isNew ? '' : job.department || '')
  const [location, setLocation] = useState(isNew ? 'Dubai, UAE' : job.location || '')
  const [employmentType, setEmploymentType] = useState(isNew ? 'FULL_TIME' : job.employmentType)
  const [salaryRange, setSalaryRange] = useState(isNew ? '' : job.salaryRange || '')
  const [requirements, setRequirements] = useState(isNew ? '' : job.requirements || '')
  const [description, setDescription] = useState(isNew ? '' : job.description || '')
  const [status, setStatus] = useState(isNew ? 'OPEN' : job.status)
  const [error, setError] = useState<string | null>(null)

  const save = useMutation({
    mutationFn: () => {
      const payload = { title, department, location, employmentType, salaryRange, requirements, description, status }
      return isNew ? api.post('/recruitment/jobs', payload).then(r => r.data) : api.patch(`/recruitment/jobs/${job.id}`, payload).then(r => r.data)
    },
    onSuccess: () => {
      toast.success(isNew ? 'Job opening created' : 'Job opening updated')
      qc.invalidateQueries({ queryKey: ['recruitment-jobs'] })
      qc.invalidateQueries({ queryKey: ['recruitment-stats'] })
      onClose()
    },
    onError: e => setError(getErrorMessage(e)),
  })

  return (
    <Modal
      open
      onClose={onClose}
      title={isNew ? 'New Job Opening' : `Edit ${job.title}`}
      footer={
        <>
          <Button onClick={onClose}>Cancel</Button>
          <Button variant="primary" loading={save.isPending} disabled={!title.trim()} onClick={() => save.mutate()}>
            {isNew ? 'Create Opening' : 'Save Changes'}
          </Button>
        </>
      }
    >
      <ErrorText>{error}</ErrorText>
      <Field label="Job Title *">
        <input className="input" value={title} onChange={e => setTitle(e.target.value)} placeholder="e.g. Sales Executive — Machinery (Arabic/English)" />
      </Field>
      <div className="form-row">
        <Field label="Department"><input className="input" value={department} onChange={e => setDepartment(e.target.value)} placeholder="Sales" /></Field>
        <Field label="Location"><input className="input" value={location} onChange={e => setLocation(e.target.value)} placeholder="Dubai, UAE" /></Field>
      </div>
      <div className="form-row">
        <Field label="Employment Type">
          <Select className="input" value={employmentType} onChange={e => setEmploymentType(e.target.value)}>
            <option value="FULL_TIME">Full-Time</option>
            <option value="PART_TIME">Part-Time</option>
            <option value="CONTRACT">Contract</option>
          </Select>
        </Field>
        <Field label="Status">
          <Select className="input" value={status} onChange={e => setStatus(e.target.value as JobOpening['status'])}>
            <option value="OPEN">Open</option>
            <option value="PAUSED">Paused</option>
            <option value="CLOSED">Closed</option>
          </Select>
        </Field>
      </div>
      <Field label="Salary Range"><input className="input" value={salaryRange} onChange={e => setSalaryRange(e.target.value)} placeholder="AED 6,000 – 9,000 + Commission" /></Field>
      <Field label="Key Requirements / Skills (comma-separated — used by AI CV Screener)">
        <textarea className="input" rows={2} value={requirements} onChange={e => setRequirements(e.target.value)} placeholder="B2B Sales, Arabic, English, UAE Driving License, Machinery, CRM, Excel" />
      </Field>
      <Field label="Job Description">
        <textarea className="input" rows={3} value={description} onChange={e => setDescription(e.target.value)} placeholder="Responsibilities and target profile…" />
      </Field>
    </Modal>
  )
}

function CandidateModal({
  candidate,
  jobs,
  onClose,
  onScreen,
  onDownloadCv,
}: {
  candidate: Candidate | 'new'
  jobs: JobOpening[]
  onClose: () => void
  onScreen: (id: string) => void
  onDownloadCv: (c: Candidate) => void
}) {
  const qc = useQueryClient()
  const isNew = candidate === 'new'
  const [name, setName] = useState(isNew ? '' : candidate.name)
  const [email, setEmail] = useState(isNew ? '' : candidate.email || '')
  const [phone, setPhone] = useState(isNew ? '' : candidate.phone || '')
  const [city, setCity] = useState(isNew ? '' : candidate.city || '')
  const [jobId, setJobId] = useState(isNew ? jobs[0]?.id || '' : candidate.jobId || '')
  const [stage, setStage] = useState<Candidate['stage']>(isNew ? 'NEW' : candidate.stage)
  const [source, setSource] = useState(isNew ? 'DIRECT' : candidate.source || 'DIRECT')
  const [cvText, setCvText] = useState(isNew ? '' : candidate.cvText || '')
  const [notes, setNotes] = useState(isNew ? '' : candidate.notes || '')
  const [file, setFile] = useState<File | null>(null)
  const [autoScreen, setAutoScreen] = useState(true)
  const [error, setError] = useState<string | null>(null)

  const save = useMutation({
    mutationFn: () => {
      const fd = new FormData()
      fd.append('name', name.trim())
      if (email.trim()) fd.append('email', email.trim())
      if (phone.trim()) fd.append('phone', phone.trim())
      if (city.trim()) fd.append('city', city.trim())
      fd.append('jobId', jobId)
      fd.append('stage', stage)
      fd.append('source', source)
      if (cvText.trim()) fd.append('cvText', cvText.trim())
      if (notes.trim()) fd.append('notes', notes.trim())
      if (isNew) {
        fd.append('autoScreen', String(autoScreen))
        fd.append('autoAdvance', 'true')
      }
      if (file) fd.append('file', file)
      return isNew
        ? api.post('/recruitment/candidates', fd, { headers: { 'Content-Type': 'multipart/form-data' } }).then(r => r.data)
        : api.patch(`/recruitment/candidates/${candidate.id}`, fd, { headers: { 'Content-Type': 'multipart/form-data' } }).then(r => r.data)
    },
    onSuccess: () => {
      toast.success(isNew ? 'Candidate added & screened' : 'Candidate updated')
      qc.invalidateQueries({ queryKey: ['recruitment-candidates'] })
      qc.invalidateQueries({ queryKey: ['recruitment-stats'] })
      onClose()
    },
    onError: e => setError(getErrorMessage(e)),
  })

  return (
    <Modal
      open
      onClose={onClose}
      title={isNew ? 'Add Candidate / Upload CV' : candidate.name}
      footer={
        <>
          {!isNew && (
            <Button onClick={() => onScreen(candidate.id)}>
              <Sparkles size={14} /> Re-run AI Screen
            </Button>
          )}
          <Button onClick={onClose}>Cancel</Button>
          <Button variant="primary" loading={save.isPending} disabled={!name.trim()} onClick={() => save.mutate()}>
            {isNew ? 'Save & Screen CV' : 'Save Changes'}
          </Button>
        </>
      }
    >
      <ErrorText>{error}</ErrorText>
      {!isNew && candidate.aiSummary && (
        <div style={{ padding: 12, borderRadius: 10, background: 'var(--bg-subtle)', border: '1px solid var(--border)', marginBottom: 14 }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 6 }}>
            <span style={{ fontWeight: 600, fontSize: 13, display: 'inline-flex', alignItems: 'center', gap: 6 }}>
              <Sparkles size={14} /> AI CV Screening Result
            </span>
            <Badge color={scoreColor(candidate.aiScore)}>{candidate.aiScore ?? 0}/100</Badge>
          </div>
          <div className="text-xs text-secondary" style={{ lineHeight: 1.5 }}>{candidate.aiSummary}</div>
          {candidate.matchedSkills?.length > 0 && (
            <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginTop: 8 }}>
              {candidate.matchedSkills.map(sk => (
                <Badge key={sk} color="#2563EB">{sk}</Badge>
              ))}
            </div>
          )}
        </div>
      )}

      <div className="form-row">
        <Field label="Full Name *"><input className="input" value={name} onChange={e => setName(e.target.value)} placeholder="Ahmed Al Mansoori" /></Field>
        <Field label="City / Location"><input className="input" value={city} onChange={e => setCity(e.target.value)} placeholder="Dubai" /></Field>
      </div>
      <div className="form-row">
        <Field label="Phone / WhatsApp"><input className="input" value={phone} onChange={e => setPhone(e.target.value)} placeholder="+971 50 123 4567" /></Field>
        <Field label="Email"><input className="input" type="email" value={email} onChange={e => setEmail(e.target.value)} placeholder="ahmed@example.com" /></Field>
      </div>
      <div className="form-row">
        <Field label="Job Role">
          <Select className="input" value={jobId} onChange={e => setJobId(e.target.value)}>
            <option value="">General Talent Pool</option>
            {jobs.map(j => <option key={j.id} value={j.id}>{j.title}</option>)}
          </Select>
        </Field>
        <Field label="Stage">
          <Select className="input" value={stage} onChange={e => setStage(e.target.value as Candidate['stage'])}>
            {ALL_STAGES.map(s => <option key={s.id} value={s.id}>{s.label}</option>)}
          </Select>
        </Field>
      </div>
      <Field label="Upload CV (PDF, DOCX, TXT — max 8 MB)">
        <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
          <label style={{ display: 'inline-flex', alignItems: 'center', gap: 8, padding: '8px 12px', border: '1px dashed var(--border-strong)', borderRadius: 8, cursor: 'pointer', fontSize: 13 }}>
            <Upload size={14} />
            <span>{file ? file.name : !isNew && candidate.cvFileName ? `Replace (${candidate.cvFileName})` : 'Choose CV file…'}</span>
            <input type="file" accept=".pdf,.doc,.docx,.txt,.png,.jpg,.jpeg" style={{ display: 'none' }} onChange={e => setFile(e.target.files?.[0] || null)} />
          </label>
          {!isNew && candidate.hasCv && (
            <Button size="sm" onClick={() => onDownloadCv(candidate)}><Download size={13} /> Download Current CV</Button>
          )}
        </div>
      </Field>
      <Field label="CV Highlights / Experience Summary (optional — helps AI score accurately)">
        <textarea className="input" rows={3} value={cvText} onChange={e => setCvText(e.target.value)} placeholder="5 years B2B machinery sales in Dubai, fluent Arabic & English, UAE driving license…" />
      </Field>
      <div className="form-row">
        <Field label="Source">
          <Select className="input" value={source} onChange={e => setSource(e.target.value)}>
            <option value="DIRECT">Direct / Email</option>
            <option value="WHATSAPP">WhatsApp</option>
            <option value="WEBSITE">Website</option>
            <option value="LINKEDIN">LinkedIn</option>
            <option value="REFERRAL">Referral</option>
          </Select>
        </Field>
        <Field label="Internal Notes">
          <input className="input" value={notes} onChange={e => setNotes(e.target.value)} placeholder="Notice period, salary expectation…" />
        </Field>
      </div>
      {isNew && (
        <label className="check" style={{ marginTop: 4 }}>
          <input type="checkbox" checked={autoScreen} onChange={e => setAutoScreen(e.target.checked)} />
          <span className="text-xs">Automatically run AI CV Screening and advance strong matches (&ge; 70/100) to Screening</span>
        </label>
      )}
    </Modal>
  )
}
