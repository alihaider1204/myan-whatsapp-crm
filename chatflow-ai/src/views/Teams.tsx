'use client'

import { useState } from 'react'
import { useRouter, useSearchParams } from 'next/navigation'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { UserPlus, Trash2, Mail, Crown, Shuffle, Plus, Users, ShieldCheck, SlidersHorizontal, Check, Minus } from 'lucide-react'
import api, { getErrorMessage } from '@/lib/api'
import {
  useMembers, useInviteMember, useRemoveMember, useUpdateMemberRole, useResendInvite, useTransferOwnership,
} from '@/hooks/useOrg'
import { useSubscription } from '@/hooks/useBilling'
import { useAuthStore, hasRole } from '@/store/auth.store'
import { toast } from '@/store/toast.store'
import { Avatar, Button, Badge, EmptyState, ErrorText, Field, Loading, Modal, PageHeader, confirmDialog, formatDate, Select } from '@/components/ui'
import type { AssignmentRule, Member, Paginated, PermissionsMatrix, Role, SlaTransferLog } from '@/types/api'

const ROLE_INFO: Record<Role, string> = {
  OWNER: 'Full access including billing, All-Companies rollup, cost/profit & ownership',
  ADMIN: 'Manage team, tax/bank settings, cost/profit, integrations and audit logs',
  MANAGER: 'Manage leads, products, discount approvals, campaigns and automations',
  AGENT: 'Handle assigned conversations, contacts, quotations and follow-up tasks',
}
const LEVEL: Record<string, number> = { OWNER: 4, ADMIN: 3, MANAGER: 2, AGENT: 1 }
const ROLES = Object.keys(ROLE_INFO) as Role[]
const PRESENCE_COLOR: Record<string, string> = { ONLINE: '#16A34A', BUSY: '#D97706', AWAY: '#94A3B8', OFFLINE: '#CBD5E1' }

export default function Teams() {
  const router = useRouter()
  const params = useSearchParams()
  const qTab = params.get('tab')
  const [tab, setTab] = useState<'members' | 'assignment' | 'security'>(
    qTab === 'assignment' ? 'assignment' : qTab === 'security' ? 'security' : 'members',
  )
  const switchTab = (next: 'members' | 'assignment' | 'security') => {
    setTab(next)
    router.replace(next === 'members' ? '/teams' : `/teams?tab=${next}`, { scroll: false })
  }
  return (
    <div className="page">
      <PageHeader
        title="Team, Discount Rules & Security"
        subtitle="Manage teammates, per-user cost/margin permissions, salesman discount limits, auto-assignment, and role security matrix"
      />
      <div role="tablist" className="tabs-line" style={{ marginBottom: 20 }}>
        <button type="button" role="tab" className="tab-line" aria-selected={tab === 'members'} onClick={() => switchTab('members')}><Users size={14} /> Members &amp; Discount Rules</button>
        <button type="button" role="tab" className="tab-line" aria-selected={tab === 'assignment'} onClick={() => switchTab('assignment')}><Shuffle size={14} /> Auto-assignment</button>
        <button type="button" role="tab" className="tab-line" aria-selected={tab === 'security'} onClick={() => switchTab('security')}><ShieldCheck size={14} /> Security &amp; Permissions</button>
      </div>
      {tab === 'members' && <Members />}
      {tab === 'assignment' && <AssignmentRules />}
      {tab === 'security' && <SecurityMatrixTab />}
    </div>
  )
}

function Members() {
  const qc = useQueryClient()
  const me = useAuthStore(s => s.user)
  const isAdmin = hasRole(me, 'ADMIN')
  const { data: members, isLoading } = useMembers()
  const { data: billing } = useSubscription()
  const remove = useRemoveMember()
  const updateRole = useUpdateMemberRole()
  const resend = useResendInvite()
  const transfer = useTransferOwnership()
  const [inviteOpen, setInviteOpen] = useState(false)
  const [permTarget, setPermTarget] = useState<Member | null>(null)

  const list = members || []
  const seats = billing?.usage?.members
  const canManage = (m: Member) => isAdmin && m.userId !== me?.id && m.role !== 'OWNER' && (me?.role === 'OWNER' || LEVEL[m.role] < LEVEL[me?.role || 'AGENT'])
  const grantable = ROLES.filter(r => r !== 'OWNER' && (me?.role === 'OWNER' || LEVEL[r] < LEVEL[me?.role || 'AGENT']))

  const updateDiscountLimit = useMutation({
    mutationFn: ({ id, maxDiscountPercent }: { id: string; maxDiscountPercent: number }) =>
      api.patch(`/orgs/me/members/${id}/discount-limit`, { maxDiscountPercent }).then(r => r.data),
    onSuccess: () => {
      toast.success('Discount limit updated')
      qc.invalidateQueries({ queryKey: ['members'] })
    },
    onError: e => toast.error(e),
  })

  return (
    <>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 14, flexWrap: 'wrap', gap: 12 }}>
        {seats ? (
          <div style={{ display: 'flex', alignItems: 'center', gap: 10, minWidth: 220 }}>
            <div className="progress" style={{ width: 120 }}><span style={{ width: `${Math.min(100, (seats.used / Math.max(1, seats.limit)) * 100)}%`, background: seats.used >= seats.limit ? 'var(--danger)' : undefined }} /></div>
            <span className="text-sm text-secondary tabular">{seats.used} of {seats.limit} seats used</span>
          </div>
        ) : (
          <span className="text-sm text-secondary">{list.length} members</span>
        )}
        {isAdmin && <Button variant="primary" onClick={() => setInviteOpen(true)} disabled={!!seats && seats.used >= seats.limit}><UserPlus size={15} /> Invite member</Button>}
      </div>
      {isLoading ? (
        <Loading />
      ) : (
        <div className="card" style={{ overflow: 'hidden' }}>
          <div className="table-wrap">
            <table className="table table-compact">
              <thead><tr><th>Member</th><th>Role</th>{isAdmin && <th className="hide-mobile">Max Disc %</th>}<th className="hide-mobile">Status</th><th className="hide-mobile">Last login</th>{isAdmin && <th><span className="sr-only">Actions</span></th>}</tr></thead>
              <tbody>
                {list.map(m => {
                  const name = `${m.user.firstName} ${m.user.lastName}`.trim()
                  const invited = m.status === 'INVITED'
                  return (
                    <tr key={m.id}>
                      <td>
                        <div style={{ display: 'flex', alignItems: 'center', gap: 8, maxWidth: 165, minWidth: 0 }}>
                          <Avatar name={invited ? m.inviteEmail : name} seed={m.userId} size={30} status={invited ? null : PRESENCE_COLOR[m.presence]} />
                          <div style={{ minWidth: 0 }}>
                            <div className="truncate" style={{ fontWeight: 500 }}>{invited ? 'Invitation pending' : name}{m.userId === me?.id && <span className="text-secondary" style={{ fontWeight: 400 }}> (you)</span>}</div>
                            <div className="text-xs text-secondary truncate">{m.inviteEmail || m.user.email}</div>
                          </div>
                        </div>
                      </td>
                      <td>
                        {canManage(m) ? (
                          <Select className="input input-sm" style={{ width: 96 }} value={m.role} aria-label="Role" onChange={e => updateRole.mutate({ id: m.id, role: e.target.value as Role }, { onSuccess: () => toast.success('Role updated') })}>
                            {grantable.concat(grantable.includes(m.role) ? [] : [m.role]).map(r => <option key={r} value={r}>{r.charAt(0) + r.slice(1).toLowerCase()}</option>)}
                          </Select>
                        ) : (
                          <Badge color={m.role === 'OWNER' ? '#D97706' : '#64748B'}>{m.role === 'OWNER' && <Crown size={11} />} {m.role.charAt(0) + m.role.slice(1).toLowerCase()}</Badge>
                        )}
                      </td>
                      {isAdmin && (
                        <td className="hide-mobile">
                          {m.role === 'OWNER' || m.role === 'ADMIN' ? (
                            <span className="text-xs text-secondary">Unlimited</span>
                          ) : (
                            <input
                              className="input input-sm tabular"
                              type="number"
                              min={0}
                              max={100}
                              step={0.5}
                              style={{ width: 68 }}
                              defaultValue={m.maxDiscountPercent ?? 5}
                              aria-label="Max discount percent"
                              onBlur={e => {
                                const val = Number(e.target.value)
                                if (Number.isFinite(val) && val !== (m.maxDiscountPercent ?? 5)) {
                                  updateDiscountLimit.mutate({ id: m.id, maxDiscountPercent: val })
                                }
                              }}
                            />
                          )}
                        </td>
                      )}
                      <td className="hide-mobile" style={{ whiteSpace: 'nowrap' }}>
                        {invited ? <Badge color={m.inviteExpired ? '#DC2626' : '#D97706'} dot>{m.inviteExpired ? 'Invite expired' : 'Invited'}</Badge> : <Badge color={m.presence === 'OFFLINE' ? '#94A3B8' : PRESENCE_COLOR[m.presence]} dot>{m.presence.charAt(0) + m.presence.slice(1).toLowerCase()}</Badge>}
                      </td>
                      <td className="hide-mobile text-secondary" style={{ whiteSpace: 'nowrap' }}>{m.user.lastLoginAt ? formatDate(m.user.lastLoginAt) : '—'}</td>
                      {isAdmin && (
                        <td>
                          <div className="table-actions" style={{ alignItems: 'center' }}>
                            <Button
                              size="sm"
                              variant="secondary"
                              onClick={() => setPermTarget(m)}
                              title="Configure discount rules & per-user cost/margin permissions"
                            >
                              <SlidersHorizontal size={12} /> <span className="hide-mobile">Rules</span>
                            </Button>
                            {invited && isAdmin && (
                              <Button size="sm" onClick={() => resend.mutate(m.id, { onSuccess: d => toast.success(d?.message || 'Invitation sent') })} loading={resend.isPending && resend.variables === m.id}>
                                <Mail size={13} /> Resend
                              </Button>
                            )}
                            {me?.role === 'OWNER' && !invited && m.userId !== me.id && (
                              <button
                                type="button"
                                className="icon-btn"
                                title="Make owner"
                                aria-label="Transfer ownership"
                                onClick={async () => {
                                  const ok = await confirmDialog({ title: `Transfer ownership to ${name}?`, message: 'You will become an admin. Only the owner can manage billing.', confirmLabel: 'Transfer ownership', danger: true })
                                  if (ok) transfer.mutate(m.id, { onSuccess: () => { toast.success('Ownership transferred'); useAuthStore.getState().updateUser({ role: 'ADMIN' }) } })
                                }}
                              >
                                <Crown size={14} />
                              </button>
                            )}
                            {canManage(m) && (
                              <button
                                type="button"
                                className="icon-btn"
                                style={{ color: 'var(--danger)' }}
                                title={invited ? 'Cancel invitation' : 'Remove member'}
                                aria-label="Remove member"
                                onClick={async () => {
                                  const ok = await confirmDialog({
                                    title: invited ? 'Cancel invitation?' : `Remove ${name}?`,
                                    message: invited ? undefined : 'They lose access immediately. Their open conversations become unassigned.',
                                    confirmLabel: invited ? 'Cancel invitation' : 'Remove',
                                    danger: true,
                                  })
                                  if (ok) remove.mutate(m.id, { onSuccess: () => toast.success(invited ? 'Invitation cancelled' : 'Member removed') })
                                }}
                              >
                                <Trash2 size={14} />
                              </button>
                            )}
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
      )}
      <InviteModal open={inviteOpen} onClose={() => setInviteOpen(false)} roles={grantable} />
      {permTarget && <MemberPermissionsModal member={permTarget} onClose={() => setPermTarget(null)} />}
    </>
  )
}

function MemberPermissionsModal({ member, onClose }: { member: Member; onClose: () => void }) {
  const qc = useQueryClient()
  const toTri = (v?: boolean | null) => (v === true ? 'true' : v === false ? 'false' : 'default')
  const [maxDiscountPercent, setMaxDiscountPercent] = useState(String(member.maxDiscountPercent ?? 5))
  const [maxDiscountAmount, setMaxDiscountAmount] = useState(member.maxDiscountAmount != null ? String(member.maxDiscountAmount) : '')
  const [approvalRequiredAbovePercent, setApprovalRequiredAbovePercent] = useState(
    member.approvalRequiredAbovePercent != null ? String(member.approvalRequiredAbovePercent) : '',
  )
  const [approverLevel, setApproverLevel] = useState(member.approverLevel || 'OWNER')
  const [employeeCode, setEmployeeCode] = useState(member.employeeCode || '')
  const [branch, setBranch] = useState(member.branch || '')
  const [canViewCostPrice, setCanViewCostPrice] = useState(toTri(member.canViewCostPrice))
  const [canViewProfitMargin, setCanViewProfitMargin] = useState(toTri(member.canViewProfitMargin))
  const [canDeleteRecords, setCanDeleteRecords] = useState(toTri(member.canDeleteRecords))
  const [error, setError] = useState<string | null>(null)

  const save = useMutation({
    mutationFn: () =>
      api
        .patch(`/orgs/me/members/${member.id}/permissions`, {
          maxDiscountPercent: Number(maxDiscountPercent || 0),
          maxDiscountAmount: maxDiscountAmount.trim() !== '' ? Number(maxDiscountAmount) : null,
          approvalRequiredAbovePercent: approvalRequiredAbovePercent.trim() !== '' ? Number(approvalRequiredAbovePercent) : null,
          approverLevel,
          employeeCode: employeeCode.trim() || null,
          branch: branch.trim() || null,
          canViewCostPrice,
          canViewProfitMargin,
          canDeleteRecords,
        })
        .then(r => r.data),
    onSuccess: () => {
      toast.success('Member rules & permissions updated')
      qc.invalidateQueries({ queryKey: ['members'] })
      qc.invalidateQueries({ queryKey: ['org'] })
      onClose()
    },
    onError: e => setError(getErrorMessage(e)),
  })

  const name = `${member.user.firstName} ${member.user.lastName}`.trim() || member.user.email

  return (
    <Modal
      open
      onClose={onClose}
      title={`Discount Rules & Permissions — ${name}`}
      description="Override cost/profit visibility, delete rights, and quotation discount approval thresholds for this team member."
      footer={
        <>
          <Button onClick={onClose}>Cancel</Button>
          <Button variant="primary" loading={save.isPending} onClick={() => save.mutate()}>Save rules</Button>
        </>
      }
    >
      <ErrorText>{error}</ErrorText>
      <div className="form-row">
        <Field label="Employee code"><input className="input" value={employeeCode} onChange={e => setEmployeeCode(e.target.value)} placeholder="EMP-001" /></Field>
        <Field label="Branch"><input className="input" value={branch} onChange={e => setBranch(e.target.value)} placeholder="Dubai HQ / Sharjah" /></Field>
      </div>
      <div style={{ padding: 12, borderRadius: 10, border: '1px solid var(--border)', background: 'var(--muted)', marginBottom: 12 }}>
        <div className="text-xs" style={{ fontWeight: 700, marginBottom: 8 }}>Quotation Discount Rules</div>
        <div className="form-row">
          <Field label="Maximum Discount (%)">
            <input className="input tabular" type="number" min={0} max={100} step={0.5} value={maxDiscountPercent} onChange={e => setMaxDiscountPercent(e.target.value)} />
          </Field>
          <Field label="Max Discount Amount (optional)">
            <input className="input tabular" type="number" min={0} step="100" value={maxDiscountAmount} onChange={e => setMaxDiscountAmount(e.target.value)} placeholder="No cap" />
          </Field>
        </div>
        <div className="form-row">
          <Field label="Approval Required Above (%)" hint="Leave blank to use Max Discount %">
            <input className="input tabular" type="number" min={0} max={100} step={0.5} value={approvalRequiredAbovePercent} onChange={e => setApprovalRequiredAbovePercent(e.target.value)} placeholder={maxDiscountPercent} />
          </Field>
          <Field label="Required Approver Level">
            <Select className="input" value={approverLevel} onChange={e => setApproverLevel(e.target.value)}>
              <option value="OWNER">CEO / Owner</option>
              <option value="ADMIN">Admin / Accounts</option>
              <option value="MANAGER">Sales / Branch Manager</option>
            </Select>
          </Field>
        </div>
      </div>
      <div style={{ padding: 12, borderRadius: 10, border: '1px solid var(--border)', background: 'var(--muted)' }}>
        <div className="text-xs" style={{ fontWeight: 700, marginBottom: 8 }}>Per-User Permission Overrides</div>
        <div className="form-row">
          <Field label="View cost price (P.Price)">
            <Select className="input" value={canViewCostPrice} onChange={e => setCanViewCostPrice(e.target.value)}>
              <option value="default">Role default</option>
              <option value="true">Yes (Allow)</option>
              <option value="false">No (Hide)</option>
            </Select>
          </Field>
          <Field label="View profit margin">
            <Select className="input" value={canViewProfitMargin} onChange={e => setCanViewProfitMargin(e.target.value)}>
              <option value="default">Role default</option>
              <option value="true">Yes (Allow)</option>
              <option value="false">No (Hide)</option>
            </Select>
          </Field>
        </div>
        <Field label="Delete records permission">
          <Select className="input" value={canDeleteRecords} onChange={e => setCanDeleteRecords(e.target.value)}>
            <option value="default">Role default</option>
            <option value="true">Yes (Allow)</option>
            <option value="false">No (Deny)</option>
          </Select>
        </Field>
      </div>
    </Modal>
  )
}

function SecurityMatrixTab() {
  const { data, isLoading } = useQuery({
    queryKey: ['permissions-matrix'],
    queryFn: () => api.get<PermissionsMatrix>('/orgs/me/permissions-matrix').then(r => r.data),
  })
  if (isLoading || !data) return <Loading />
  return (
    <div style={{ display: 'grid', gap: 16 }}>
      <div className="card" style={{ overflow: 'hidden' }}>
        <div className="table-wrap">
          <table className="table">
            <thead>
              <tr>
                <th>Permission</th>
                {data.roles.map(r => (
                  <th key={r} style={{ textAlign: 'center', whiteSpace: 'nowrap' }}>{data.roleLabels[r] || r}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {data.rows.map(row => (
                <tr key={row.key}>
                  <td>
                    <span style={{ fontWeight: 500 }}>{row.label}</span>
                    {row.overridable && (
                      <span style={{ marginLeft: 6 }}><Badge color="#4F46E5">Per-user override *</Badge></span>
                    )}
                  </td>
                  {data.roles.map(r => (
                    <td key={r} style={{ textAlign: 'center' }}>
                      {row.roles[r] ? (
                        <span style={{ display: 'inline-flex', alignItems: 'center', justifyContent: 'center', width: 22, height: 22, borderRadius: '50%', background: 'var(--primary-soft)', color: 'var(--primary)' }}>
                          <Check size={13} />
                        </span>
                      ) : (
                        <Minus size={14} style={{ color: 'var(--text-tertiary)', display: 'inline' }} />
                      )}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
      <div className="callout">
        <div style={{ fontWeight: 600, color: 'var(--text-primary)', marginBottom: 6 }}>Scoped Data Access &amp; Overrides</div>
        <ul style={{ margin: 0, paddingLeft: 18, display: 'grid', gap: 4 }}>
          {data.scopingNotes.map(n => (
            <li key={n}>{n}</li>
          ))}
        </ul>
      </div>
    </div>
  )
}

function InviteModal({ open, onClose, roles }: { open: boolean; onClose: () => void; roles: Role[] }) {
  const invite = useInviteMember()
  const [email, setEmail] = useState('')
  const [role, setRole] = useState<Role>('AGENT')
  const [error, setError] = useState<string | null>(null)
  const submit = () => {
    setError(null)
    invite.mutate(
      { email: email.trim(), role },
      {
        onSuccess: d => {
          toast.success(d?.message || 'Invitation sent')
          setEmail('')
          onClose()
        },
        onError: e => setError(getErrorMessage(e)),
      },
    )
  }
  return (
    <Modal open={open} onClose={onClose} title="Invite a teammate" description="They get an email with a link to join this workspace." footer={<><Button onClick={onClose}>Cancel</Button><Button variant="primary" onClick={submit} loading={invite.isPending} disabled={!email.includes('@')}>Send invitation</Button></>}>
      <ErrorText>{error}</ErrorText>
      <Field label="Email address"><input className="input" type="email" value={email} onChange={e => setEmail(e.target.value)} autoFocus placeholder="teammate@company.com" onKeyDown={e => e.key === 'Enter' && submit()} /></Field>
      <Field label="Role">
        <div style={{ display: 'grid', gap: 6 }}>
          {roles.map(r => (
            <label key={r} className="radio-card" data-checked={role === r}>
              <input type="radio" name="invite-role" checked={role === r} onChange={() => setRole(r)} />
              <span>
                <span className="radio-card-title">{r.charAt(0) + r.slice(1).toLowerCase()}</span>
                <span className="radio-card-desc" style={{ display: 'block' }}>{ROLE_INFO[r]}</span>
              </span>
            </label>
          ))}
        </div>
      </Field>
      <p className="hint">The invitation link expires in 7 days.</p>
    </Modal>
  )
}

type RuleForm = Omit<AssignmentRule, 'id' | 'userId'> & { id?: string; userId: string }

function AssignmentRules() {
  const qc = useQueryClient()
  const isAdmin = useAuthStore(s => hasRole(s.user, 'ADMIN'))
  const isManager = useAuthStore(s => hasRole(s.user, 'MANAGER'))
  const { data: members } = useMembers()
  const { data: rules = [], isLoading } = useQuery({ queryKey: ['assignment-rules'], queryFn: () => api.get<AssignmentRule[]>('/assignment-rules').then(r => r.data) })
  const { data: transfers } = useQuery({
    queryKey: ['sla-transfers'],
    queryFn: () => api.get<Paginated<SlaTransferLog>>('/assignment-rules/sla-transfers', { params: { limit: 15 } }).then(r => r.data),
    enabled: isManager,
  })
  const upsert = useMutation({
    mutationFn: (body: RuleForm) => api.post<AssignmentRule>('/assignment-rules', body).then(r => r.data),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['assignment-rules'] }),
  })
  const remove = useMutation({
    mutationFn: (id: string) => api.delete(`/assignment-rules/${id}`).then(r => r.data),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['assignment-rules'] }),
  })
  const [form, setForm] = useState<RuleForm | null>(null)
  const active = (members || []).filter(m => m.status === 'ACTIVE')
  const strategyLabel: Record<string, string> = { ROUND_ROBIN: 'Round robin', LEAST_OPEN: 'Fewest open conversations', SPECIFIC_USER: 'Specific person' }

  return (
    <>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 16, marginBottom: 16, flexWrap: 'wrap' }}>
        <p className="text-sm text-secondary" style={{ maxWidth: 620, lineHeight: 1.6 }}>
          New unassigned conversations are assigned automatically using the highest-priority enabled rule. Configure an SLA window (e.g. 15 minutes) to auto-transfer unanswered leads to another salesman and alert managers.
        </p>
        {isAdmin && <Button variant="primary" onClick={() => setForm({ name: '', strategy: 'ROUND_ROBIN', onlineOnly: false, slaMinutes: 15, priority: 10, enabled: true, userId: '' })}><Plus size={15} /> Add rule</Button>}
      </div>
      {isLoading ? (
        <Loading />
      ) : !rules.length ? (
        <EmptyState icon={<Shuffle size={20} />} title="No assignment rules" description="Add a round-robin rule to spread new conversations across your salesmen." />
      ) : (
        <div className="card">
          {rules.map(r => (
            <div key={r.id} className="list-row" style={{ flexWrap: 'wrap', padding: '14px 18px' }}>
              <span className="stat-icon"><Shuffle size={14} /></span>
              <div style={{ flex: 1, minWidth: 200 }}>
                <div style={{ fontWeight: 600, fontSize: 13.5 }}>{r.name}</div>
                <div className="text-xs text-secondary" style={{ marginTop: 2 }}>
                  {strategyLabel[r.strategy]}
                  {r.strategy === 'SPECIFIC_USER' && ` · ${active.find(m => m.userId === r.userId)?.user.firstName || 'removed member'}`} · {r.onlineOnly ? 'online agents only' : 'all agents'} · {r.slaMinutes > 0 ? `${r.slaMinutes}m SLA auto-transfer` : 'no SLA transfer'} · priority {r.priority}
                </div>
              </div>
              <Badge color={r.enabled ? '#16A34A' : '#94A3B8'} dot>{r.enabled ? 'Enabled' : 'Disabled'}</Badge>
              {isAdmin && (
                <>
                  <Button size="sm" onClick={() => upsert.mutate({ ...r, userId: r.userId || '', slaMinutes: r.slaMinutes || 0, enabled: !r.enabled })}>{r.enabled ? 'Disable' : 'Enable'}</Button>
                  <Button size="sm" onClick={() => setForm({ ...r, userId: r.userId || '', slaMinutes: r.slaMinutes || 0 })}>Edit</Button>
                  <button type="button" className="icon-btn" style={{ color: 'var(--danger)' }} title="Delete" aria-label="Delete rule" onClick={() => remove.mutate(r.id)}><Trash2 size={14} /></button>
                </>
              )}
            </div>
          ))}
        </div>
      )}
      {isManager && (transfers?.data?.length ?? 0) > 0 && (
        <div className="card" style={{ marginTop: 18 }}>
          <div style={{ padding: '12px 18px', borderBottom: '1px solid var(--border)', fontWeight: 600, fontSize: 13.5 }}>
            Recent Missed Responses &amp; SLA Transfers ({transfers?.total ?? 0})
          </div>
          {transfers!.data.map(t => (
            <div key={t.id} className="list-row" style={{ flexWrap: 'wrap', padding: '12px 18px' }}>
              <div style={{ flex: 1, minWidth: 220 }}>
                <div style={{ fontWeight: 600, fontSize: 13 }}>
                  {t.conversation?.contact?.name || t.conversation?.contact?.phone || 'Customer'}
                </div>
                <div className="text-xs text-secondary" style={{ marginTop: 2 }}>
                  {t.fromAssigneeName} missed {t.slaMinutes}m SLA
                  {t.toAssigneeName ? ` → transferred to ${t.toAssigneeName}` : ' (no alternate salesman)'}
                </div>
              </div>
              <div className="text-xs text-secondary tabular">{new Date(t.transferredAt).toLocaleString()}</div>
            </div>
          ))}
        </div>
      )}
      <Modal
        open={!!form}
        onClose={() => setForm(null)}
        title={form?.id ? 'Edit rule' : 'New assignment rule'}
        footer={
          <>
            <Button onClick={() => setForm(null)}>Cancel</Button>
            <Button variant="primary" loading={upsert.isPending} onClick={() => form && upsert.mutate(form, { onSuccess: () => { toast.success('Rule saved'); setForm(null) } })}>Save</Button>
          </>
        }
      >
        {form && (
          <>
            <Field label="Name"><input className="input" value={form.name} onChange={e => setForm({ ...form, name: e.target.value })} placeholder="Sales round robin" /></Field>
            <Field label="Strategy">
              <Select className="input" value={form.strategy} onChange={e => setForm({ ...form, strategy: e.target.value as RuleForm['strategy'] })}>
                {Object.entries(strategyLabel).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
              </Select>
            </Field>
            {form.strategy === 'SPECIFIC_USER' && (
              <Field label="Assign to">
                <Select className="input" value={form.userId} onChange={e => setForm({ ...form, userId: e.target.value })}>
                  <option value="">Choose a member…</option>
                  {active.map(m => <option key={m.userId} value={m.userId}>{m.user.firstName} {m.user.lastName}</option>)}
                </Select>
              </Field>
            )}
            <Field label="No-reply SLA auto-transfer (minutes)" hint="Set to 15 to auto-transfer leads if no human replies within 15 minutes (0 = disabled)">
              <input className="input" type="number" min={0} max={1440} value={form.slaMinutes} onChange={e => setForm({ ...form, slaMinutes: Number(e.target.value) })} />
            </Field>
            <Field label="Priority" hint="Higher numbers win when several rules are enabled">
              <input className="input" type="number" min={0} max={1000} value={form.priority} onChange={e => setForm({ ...form, priority: Number(e.target.value) })} />
            </Field>
            <label className="check">
              <input type="checkbox" checked={form.onlineOnly} onChange={e => setForm({ ...form, onlineOnly: e.target.checked })} />
              Only assign to agents who are online
            </label>
          </>
        )}
      </Modal>
      {!active.length && <p className="hint" style={{ display: 'flex', alignItems: 'center', gap: 6 }}><Users size={12} /> No active members</p>}
    </>
  )
}
