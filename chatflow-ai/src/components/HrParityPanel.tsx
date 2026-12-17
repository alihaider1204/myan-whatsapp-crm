'use client'

import { memo, useMemo, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import {
  FileText,
  Download,
  Plus,
  Trash2,
  Plane,
  CalendarClock,
  ShieldCheck,
  BellRing,
  Building2,
  Clock,
  ChevronLeft,
  ChevronRight,
  Sparkles,
  Edit,
  Upload,
  CheckCircle2,
  AlertTriangle,
  Wallet,
} from 'lucide-react'
import api from '@/lib/api'
import { useHasRole } from '@/store/auth.store'
import { toast } from '@/store/toast.store'
import { Badge, Button, EmptyState, Field, Loading, Modal, Select, confirmDialog, formatMoney } from '@/components/ui'

export type ParitySubTab = 'letters' | 'benefits' | 'pro-vault' | 'roster'

interface EmployeeOption {
  userId: string
  user?: { id: string; firstName: string; lastName: string; email: string }
  designation?: string | null
  department?: string | null
  baseSalary?: number
  housingAllowance?: number
  transportAllowance?: number
  otherAllowance?: number
  grossSalary?: number
  joiningDate?: string | null
  currency?: string
}

interface HrLetterRow {
  id: string
  letterNumber: string
  type: 'SALARY_CERTIFICATE' | 'NOC' | 'OFFER_LETTER' | 'EXPERIENCE_LETTER' | 'TERMINATION_LETTER'
  language: 'EN' | 'EN_AR'
  recipientName: string
  addressedTo: string | null
  nocPurpose: string | null
  designation: string | null
  department: string | null
  monthlySalary: number
  currency: string
  issuedAt: string
}

interface BenefitEmployeeRow {
  userId: string
  name: string
  email: string
  role: string
  designation: string
  department: string | null
  joiningDate: string
  currency: string
  baseSalary: number
  nationality: string | null
  passportNumber: string | null
  emiratesIdNumber: string | null
  airTicketLastIssuedAt: string | null
  leave: {
    tier: string
    serviceMonths: number
    annualQuota: number
    monthlyRate: number
    accruedThisYear: number
    carryForward: number
    taken: number
    encashed: number
    totalEntitled: number
    availableDays: number
    dailyBasicRate: number
    encashmentValue: number
  }
  airTicket: {
    eligible: boolean
    entitlementType: 'ANNUAL' | 'BIENNIAL'
    frequencyMonths: number
    allowance: number
    status: 'NOT_ELIGIBLE' | 'ELIGIBLE_NOW' | 'DUE_SOON' | 'ACCRUING'
    isEligibleNow: boolean
    nextEligibleDate: string | null
    daysUntilEligible: number | null
    accruedAllowance: number
    progressPct: number
  }
}

interface AirTicketHistoryRow {
  id: string
  userId: string
  cycleYear: number
  entitlementType: string
  amount: number
  currency: string
  payoutMode: string
  destination: string | null
  travelDate: string | null
  bookingRef: string | null
  status: string
  issuedAt: string
  user?: { firstName: string; lastName: string; email: string }
}

interface CompanyComplianceDocRow {
  id: string
  category: string
  title: string
  documentNumber: string | null
  issuingAuthority: string | null
  branchLocation: string | null
  issueDate: string | null
  expiryDate: string
  renewalCost: number
  currency: string
  status: string
  fileName: string | null
  hasAttachment: boolean
  notes: string | null
  daysRemaining: number
  bucket: 'EXPIRED' | 'CRITICAL_30' | 'EXPIRING_60' | 'EXPIRING_90' | 'VALID'
}

interface ShiftTemplateRow {
  id: string
  name: string
  shiftType: 'MORNING' | 'EVENING' | 'SPLIT' | 'ON_CALL'
  department: string | null
  startTime: string
  endTime: string
  splitStartTime: string | null
  splitEndTime: string | null
  graceMinutes: number
  color: string
}

interface RosterAssignmentRow {
  id: string
  userId: string
  shiftTemplateId: string
  date: string
  locationNote: string | null
  notes: string | null
  shiftTemplate: ShiftTemplateRow
}

interface WeeklyRosterPayload {
  weekStart: string
  weekEnd: string
  weekDays: string[]
  templates: ShiftTemplateRow[]
  employees: Array<{
    userId: string
    name: string
    email: string
    role: string
    designation: string
    department: string | null
    defaultShift: string
  }>
  assignments: RosterAssignmentRow[]
}

const LETTER_TYPE_OPTIONS = [
  { value: 'SALARY_CERTIFICATE', label: 'Salary Certificate (Bank / Embassy)' },
  { value: 'NOC', label: 'NOC — No Objection Certificate' },
  { value: 'OFFER_LETTER', label: 'Offer of Employment Letter' },
  { value: 'EXPERIENCE_LETTER', label: 'Experience & Service Certificate' },
  { value: 'TERMINATION_LETTER', label: 'Notice of Termination' },
]

const NOC_PURPOSE_OPTIONS = [
  { value: 'DRIVING_LICENSE', label: 'UAE Driving License (RTA)' },
  { value: 'FAMILY_VISA', label: 'Family Residence Visa (GDRFA / ICP)' },
  { value: 'TRAVEL', label: 'International Travel / Embassy Visa' },
  { value: 'BANK_ACCOUNT', label: 'Bank Account / Credit Facility' },
  { value: 'TENANCY', label: 'Ejari / Residential Tenancy' },
  { value: 'PART_TIME', label: 'Approved Part-Time Work' },
  { value: 'OTHER', label: 'General Official Purpose' },
]

const BANK_AUTHORITY_PRESETS = [
  { value: 'Emirates NBD Bank', label: 'Emirates NBD Bank' },
  { value: 'Abu Dhabi Commercial Bank (ADCB)', label: 'ADCB (Abu Dhabi Commercial Bank)' },
  { value: 'First Abu Dhabi Bank (FAB)', label: 'FAB (First Abu Dhabi Bank)' },
  { value: 'Wio Bank PJSC', label: 'Wio Bank PJSC' },
  { value: 'Dubai Islamic Bank (DIB)', label: 'Dubai Islamic Bank (DIB)' },
  { value: 'Mashreq Bank', label: 'Mashreq Bank' },
  { value: 'Roads & Transport Authority (RTA Dubai)', label: 'RTA Dubai (Driving License)' },
  { value: 'GDRFA Dubai (Amer / Residency)', label: 'GDRFA Dubai (Family Visa)' },
  { value: 'Embassy / Consulate General', label: 'Embassy / Consulate General' },
  { value: 'To Whom It May Concern', label: 'To Whom It May Concern' },
]

const COMPLIANCE_CATEGORY_OPTIONS = [
  { value: 'TRADE_LICENSE', label: 'Trade License (DED / Freezone)' },
  { value: 'EJARI_TENANCY', label: 'Ejari / Tenancy Contract' },
  { value: 'ESTABLISHMENT_CARD', label: 'Establishment Card (MOHRE / ICP)' },
  { value: 'CHAMBER_OF_COMMERCE', label: 'Chamber of Commerce Certificate' },
  { value: 'CIVIL_DEFENSE', label: 'Civil Defense Safety Certificate' },
  { value: 'FLEET_MULKIYA', label: 'Fleet Vehicle Mulkiya' },
  { value: 'FLEET_INSURANCE', label: 'Fleet / Commercial Insurance' },
  { value: 'MOHRE_QUOTA', label: 'MOHRE Visa Quota' },
  { value: 'OTHER', label: 'Other Company PRO Document' },
]

const SHIFT_TYPE_OPTIONS = [
  { value: 'MORNING', label: 'Morning Shift' },
  { value: 'EVENING', label: 'Evening Shift' },
  { value: 'SPLIT', label: 'Split Shift (2 Legs)' },
  { value: 'ON_CALL', label: 'On-Call Field Service (Flexible)' },
]

function addDays(iso: string, delta: number): string {
  const dt = new Date(`${iso}T00:00:00Z`)
  dt.setUTCDate(dt.getUTCDate() + delta)
  return dt.toISOString().slice(0, 10)
}

function fmtShortDay(iso: string) {
  const dt = new Date(`${iso}T00:00:00Z`)
  return {
    dow: dt.toLocaleDateString('en-US', { weekday: 'short', timeZone: 'UTC' }),
    day: dt.toLocaleDateString('en-US', { day: '2-digit', month: 'short', timeZone: 'UTC' }),
  }
}

async function downloadBlobUrl(endpoint: string, fallbackName: string) {
  const res = await api.get(endpoint, { responseType: 'blob' })
  const disp = String(res.headers['content-disposition'] || '')
  const match = disp.match(/filename="([^"]+)"/)
  const url = URL.createObjectURL(res.data)
  const a = document.createElement('a')
  a.href = url
  a.download = match ? match[1] : fallbackName
  a.click()
  setTimeout(() => URL.revokeObjectURL(url), 1500)
}

function fileToDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(String(reader.result || ''))
    reader.onerror = () => reject(new Error('Failed to read file'))
    reader.readAsDataURL(file)
  })
}

export const HrParityPanel = memo(function HrParityPanel({ initialSub }: { initialSub?: ParitySubTab }) {
  const isAdmin = useHasRole('ADMIN')
  const derivedSub: ParitySubTab = initialSub || 'letters'
  const [subOverride, setSubOverride] = useState<{ forUrl: ParitySubTab | undefined; value: ParitySubTab } | null>(null)
  const sub: ParitySubTab = subOverride && subOverride.forUrl === initialSub ? subOverride.value : derivedSub
  const setSub = (next: ParitySubTab) => setSubOverride({ forUrl: initialSub, value: next })

  return (
    <div style={{ display: 'grid', gap: 16 }}>
      <div className="tabs-line" role="tablist" style={{ marginBottom: 2 }}>
        <button type="button" role="tab" aria-selected={sub === 'letters'} className="tab-line" onClick={() => setSub('letters')}>
          <FileText size={14} /> HR Letters (EN / AR PDF)
        </button>
        <button type="button" role="tab" aria-selected={sub === 'benefits'} className="tab-line" onClick={() => setSub('benefits')}>
          <Plane size={14} /> 30-Day Leave &amp; Air Tickets
        </button>
        <button type="button" role="tab" aria-selected={sub === 'pro-vault'} className="tab-line" onClick={() => setSub('pro-vault')}>
          <Building2 size={14} /> Company PRO &amp; License Vault
        </button>
        <button type="button" role="tab" aria-selected={sub === 'roster'} className="tab-line" onClick={() => setSub('roster')}>
          <CalendarClock size={14} /> Shift &amp; Technician Roster
        </button>
      </div>

      {sub === 'letters' && <HrLettersSubTab isAdmin={isAdmin} />}
      {sub === 'benefits' && <LeaveAndTicketsSubTab isAdmin={isAdmin} />}
      {sub === 'pro-vault' && <CompanyProVaultSubTab isAdmin={isAdmin} />}
      {sub === 'roster' && <ShiftRosterSubTab isAdmin={isAdmin} />}
    </div>
  )
})

// ═════════════════════════════════════════════════════════════════════════════
// 1. 1-CLICK UAE HR LETTERS (Salary Cert, NOC, Offer, Experience, Termination)
// ═════════════════════════════════════════════════════════════════════════════

function HrLettersSubTab({ isAdmin }: { isAdmin: boolean }) {
  const qc = useQueryClient()
  const [typeFilter, setTypeFilter] = useState('')
  const [search, setSearch] = useState('')
  const [modalOpen, setModalOpen] = useState(false)

  // Generator form state
  const [userId, setUserId] = useState('')
  const [letterType, setLetterType] = useState<HrLetterRow['type']>('SALARY_CERTIFICATE')
  const [language, setLanguage] = useState<'EN' | 'EN_AR'>('EN_AR')
  const [addressedTo, setAddressedTo] = useState('Emirates NBD Bank')
  const [nocPurpose, setNocPurpose] = useState('DRIVING_LICENSE')
  const [recipientName, setRecipientName] = useState('')
  const [designation, setDesignation] = useState('')
  const [department, setDepartment] = useState('')
  const [monthlySalary, setMonthlySalary] = useState('')
  const [joiningDate, setJoiningDate] = useState('')
  const [lastWorkingDate, setLastWorkingDate] = useState('')
  const [passportNumber, setPassportNumber] = useState('')
  const [emiratesIdNumber, setEmiratesIdNumber] = useState('')
  const [customBody, setCustomBody] = useState('')

  const { data: employees = [] } = useQuery({
    queryKey: ['hr-employees-mini'],
    queryFn: () => api.get<EmployeeOption[]>('/hr/employees').then(r => r.data),
    staleTime: 60_000,
  })

  const { data: lettersRes, isLoading } = useQuery({
    queryKey: ['hr-letters', typeFilter, search],
    queryFn: () =>
      api
        .get<{ data: HrLetterRow[] }>('/hr/letters', {
          params: {
            ...(typeFilter ? { type: typeFilter } : {}),
            ...(search.trim() ? { search: search.trim() } : {}),
          },
        })
        .then(r => r.data),
  })

  const onSelectEmployee = (uid: string) => {
    setUserId(uid)
    const emp = employees.find(e => e.userId === uid)
    if (emp) {
      setRecipientName(`${emp.user?.firstName || ''} ${emp.user?.lastName || ''}`.trim())
      setDesignation(emp.designation || '')
      setDepartment(emp.department || '')
      setMonthlySalary(emp.grossSalary ? String(emp.grossSalary) : emp.baseSalary ? String(emp.baseSalary) : '')
      setJoiningDate(emp.joiningDate ? String(emp.joiningDate).slice(0, 10) : '')
    }
  }

  const createAndDownload = useMutation({
    mutationFn: async () => {
      const payload = {
        type: letterType,
        language,
        userId: userId || undefined,
        recipientName: recipientName.trim() || undefined,
        addressedTo: addressedTo.trim() || undefined,
        nocPurpose: letterType === 'NOC' ? nocPurpose : undefined,
        designation: designation.trim() || undefined,
        department: department.trim() || undefined,
        monthlySalary: monthlySalary ? Number(monthlySalary) : undefined,
        joiningDate: joiningDate || undefined,
        lastWorkingDate: lastWorkingDate || undefined,
        passportNumber: passportNumber.trim() || undefined,
        emiratesIdNumber: emiratesIdNumber.trim() || undefined,
        customBody: customBody.trim() || undefined,
      }
      const created = await api.post<HrLetterRow>('/hr/letters', payload).then(r => r.data)
      await downloadBlobUrl(`/hr/letters/${created.id}/pdf?lang=${language}`, `${created.letterNumber}_${language}.pdf`)
      return created
    },
    onSuccess: created => {
      toast.success(`Issued ${created.letterNumber} & downloaded ${language === 'EN_AR' ? 'Bilingual EN/AR' : 'English'} PDF`)
      setModalOpen(false)
      setCustomBody('')
      qc.invalidateQueries({ queryKey: ['hr-letters'] })
    },
    onError: e => toast.error(e),
  })

  const deleteLetter = useMutation({
    mutationFn: (id: string) => api.delete(`/hr/letters/${id}`).then(r => r.data),
    onSuccess: () => {
      toast.success('Letter removed')
      qc.invalidateQueries({ queryKey: ['hr-letters'] })
    },
    onError: e => toast.error(e),
  })

  const letters = lettersRes?.data || []

  const quickStart = (presetType: HrLetterRow['type'], defaultAddr: string) => {
    setLetterType(presetType)
    setAddressedTo(defaultAddr)
    setModalOpen(true)
  }

  return (
    <div style={{ display: 'grid', gap: 16 }}>
      {/* 1-Click Quick-Issue Cards */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(210px, 1fr))', gap: 12 }}>
        <div className="card" style={{ padding: 14, display: 'grid', gap: 8 }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <Badge color="#059669">Bank / Embassy</Badge>
            <FileText size={16} className="text-secondary" />
          </div>
          <div style={{ fontWeight: 600, fontSize: 14 }}>Salary Certificate</div>
          <div className="text-xs text-secondary">Addressed to Emirates NBD, ADCB, FAB, Wio, or Embassies with WPS salary table.</div>
          <Button size="sm" variant="primary" onClick={() => quickStart('SALARY_CERTIFICATE', 'Emirates NBD Bank')}>
            <Plus size={13} /> Issue Salary Cert
          </Button>
        </div>

        <div className="card" style={{ padding: 14, display: 'grid', gap: 8 }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <Badge color="#2563EB">RTA / GDRFA / Travel</Badge>
            <ShieldCheck size={16} className="text-secondary" />
          </div>
          <div style={{ fontWeight: 600, fontSize: 14 }}>No Objection (NOC)</div>
          <div className="text-xs text-secondary">Driving license, family visa sponsorship, embassy travel, or Ejari tenancy NOC.</div>
          <Button size="sm" onClick={() => quickStart('NOC', 'Roads & Transport Authority (RTA Dubai)')}>
            <Plus size={13} /> Issue NOC
          </Button>
        </div>

        <div className="card" style={{ padding: 14, display: 'grid', gap: 8 }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <Badge color="#7C3AED">Hiring / Onboarding</Badge>
            <Sparkles size={16} className="text-secondary" />
          </div>
          <div style={{ fontWeight: 600, fontSize: 14 }}>Offer Letter</div>
          <div className="text-xs text-secondary">UAE Labour Law offer with compensation schedule, probation &amp; candidate sign-off.</div>
          <Button size="sm" onClick={() => quickStart('OFFER_LETTER', 'To Whom It May Concern')}>
            <Plus size={13} /> Issue Offer Letter
          </Button>
        </div>

        <div className="card" style={{ padding: 14, display: 'grid', gap: 8 }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <Badge color="#D97706">Offboarding</Badge>
            <FileText size={16} className="text-secondary" />
          </div>
          <div style={{ fontWeight: 600, fontSize: 14 }}>Experience / Termination</div>
          <div className="text-xs text-secondary">Service certificate or formal UAE termination notice with clearance checklist.</div>
          <div style={{ display: 'flex', gap: 6 }}>
            <Button size="sm" onClick={() => quickStart('EXPERIENCE_LETTER', 'To Whom It May Concern')}>Experience</Button>
            <Button size="sm" onClick={() => quickStart('TERMINATION_LETTER', 'To Whom It May Concern')}>Termination</Button>
          </div>
        </div>
      </div>

      {/* Filters & Issued Register */}
      <div className="card" style={{ padding: 16, display: 'grid', gap: 12 }}>
        <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between' }}>
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', flex: 1, minWidth: 240 }}>
            <input
              className="input"
              style={{ maxWidth: 260 }}
              placeholder="Search ref #, employee, bank…"
              value={search}
              onChange={e => setSearch(e.target.value)}
            />
            <div style={{ minWidth: 200 }}>
              <Select
                value={typeFilter}
                onValueChange={setTypeFilter}
                options={[{ value: '', label: 'All Letter Types' }, ...LETTER_TYPE_OPTIONS]}
              />
            </div>
          </div>
          <Button variant="primary" onClick={() => setModalOpen(true)}>
            <Plus size={14} /> Generate HR Letter
          </Button>
        </div>

        {isLoading ? (
          <Loading label="Loading issued letters…" />
        ) : letters.length === 0 ? (
          <EmptyState
            icon={<FileText size={28} />}
            title="No HR letters generated yet"
            description="Generate branded EN or Bilingual EN/AR Salary Certificates, NOCs, Offer Letters, and Experience Certificates in one click."
            action={<Button variant="primary" onClick={() => setModalOpen(true)}><Plus size={14} /> Generate First Letter</Button>}
          />
        ) : (
          <div className="table-wrap">
            <table className="table table-compact">
              <thead>
                <tr>
                  <th>Ref #</th>
                  <th>Employee / Candidate</th>
                  <th>Letter Type</th>
                  <th className="hide-mobile">Addressed To</th>
                  <th className="hide-mobile">Issued</th>
                  <th style={{ width: 210 }}>PDF Downloads</th>
                </tr>
              </thead>
              <tbody>
                {letters.map(l => (
                  <tr key={l.id}>
                    <td className="tabular" style={{ fontWeight: 600 }}>{l.letterNumber}</td>
                    <td>
                      <div style={{ fontWeight: 500 }}>{l.recipientName}</div>
                      <div className="text-xs text-secondary">{l.designation || 'Staff'}{l.monthlySalary > 0 ? ` · ${formatMoney(l.monthlySalary, l.currency)}/mo` : ''}</div>
                    </td>
                    <td>
                      <Badge color={l.type === 'SALARY_CERTIFICATE' ? '#059669' : l.type === 'NOC' ? '#2563EB' : l.type === 'OFFER_LETTER' ? '#7C3AED' : '#D97706'}>
                        {l.type.replace(/_/g, ' ')}
                      </Badge>
                    </td>
                    <td className="hide-mobile text-secondary">{l.addressedTo || 'To Whom It May Concern'}</td>
                    <td className="hide-mobile text-xs text-secondary">{new Date(l.issuedAt).toLocaleDateString()}</td>
                    <td>
                      <div style={{ display: 'flex', gap: 6, alignItems: 'center', flexWrap: 'wrap' }}>
                        <Button
                          size="sm"
                          onClick={() =>
                            downloadBlobUrl(`/hr/letters/${l.id}/pdf?lang=EN`, `${l.letterNumber}_EN.pdf`).catch(e => toast.error(e))
                          }
                        >
                          <Download size={12} /> EN
                        </Button>
                        <Button
                          size="sm"
                          variant="primary"
                          onClick={() =>
                            downloadBlobUrl(`/hr/letters/${l.id}/pdf?lang=EN_AR`, `${l.letterNumber}_EN_AR.pdf`).catch(e => toast.error(e))
                          }
                        >
                          <Download size={12} /> EN/AR
                        </Button>
                        {isAdmin && (
                          <button
                            type="button"
                            className="icon-btn"
                            style={{ color: 'var(--danger)' }}
                            title="Delete letter"
                            onClick={async () => {
                              const ok = await confirmDialog({
                                title: `Delete ${l.letterNumber}?`,
                                message: 'This removes the issued letter record.',
                                confirmLabel: 'Delete',
                                danger: true,
                              })
                              if (ok) deleteLetter.mutate(l.id)
                            }}
                          >
                            <Trash2 size={13} />
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Letter Generator Modal */}
      {modalOpen && (
        <Modal open title="Generate UAE HR Letter (EN / EN+AR PDF)" onClose={() => setModalOpen(false)} width={640}>
          <div style={{ display: 'grid', gap: 12 }}>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: 12 }}>
              <Field label="Letter Type">
                <Select
                  value={letterType}
                  onValueChange={v => setLetterType(v as HrLetterRow['type'])}
                  options={LETTER_TYPE_OPTIONS}
                />
              </Field>
              <Field label="PDF Language">
                <Select
                  value={language}
                  onValueChange={v => setLanguage(v as 'EN' | 'EN_AR')}
                  options={[
                    { value: 'EN_AR', label: 'Bilingual English + Arabic (UAE Official)' },
                    { value: 'EN', label: 'English Only' },
                  ]}
                />
              </Field>
            </div>

            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: 12 }}>
              <Field label="Auto-Fill from Employee">
                <Select
                  value={userId}
                  onValueChange={onSelectEmployee}
                  options={[
                    { value: '', label: '— Custom / External Recipient —' },
                    ...employees.map(e => ({
                      value: e.userId,
                      label: `${e.user?.firstName || ''} ${e.user?.lastName || ''}`.trim() || e.user?.email || e.userId,
                    })),
                  ]}
                />
              </Field>
              <Field label="Recipient Full Name *">
                <input className="input" value={recipientName} onChange={e => setRecipientName(e.target.value)} placeholder="e.g. Tariq Al Mansoori" />
              </Field>
            </div>

            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: 12 }}>
              <Field label="Addressed To (Bank / Authority Preset)">
                <Select
                  value={BANK_AUTHORITY_PRESETS.some(p => p.value === addressedTo) ? addressedTo : 'To Whom It May Concern'}
                  onValueChange={setAddressedTo}
                  options={[...BANK_AUTHORITY_PRESETS]}
                />
              </Field>
              <Field label="Or Custom Addressee">
                <input className="input" value={addressedTo} onChange={e => setAddressedTo(e.target.value)} placeholder="Emirates NBD Bank, Dubai" />
              </Field>
            </div>

            {letterType === 'NOC' && (
              <Field label="NOC Purpose">
                <Select value={nocPurpose} onValueChange={setNocPurpose} options={NOC_PURPOSE_OPTIONS} />
              </Field>
            )}

            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(170px, 1fr))', gap: 12 }}>
              <Field label="Designation">
                <input className="input" value={designation} onChange={e => setDesignation(e.target.value)} placeholder="Sales Executive" />
              </Field>
              <Field label="Department">
                <input className="input" value={department} onChange={e => setDepartment(e.target.value)} placeholder="Showroom / Sales" />
              </Field>
              <Field label="Monthly Gross Salary (AED)">
                <input className="input" type="number" min={0} value={monthlySalary} onChange={e => setMonthlySalary(e.target.value)} placeholder="8500" />
              </Field>
            </div>

            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(170px, 1fr))', gap: 12 }}>
              <Field label="Joining Date">
                <input className="input" type="date" value={joiningDate} onChange={e => setJoiningDate(e.target.value)} />
              </Field>
              {(letterType === 'EXPERIENCE_LETTER' || letterType === 'TERMINATION_LETTER') && (
                <Field label="Last Working Date">
                  <input className="input" type="date" value={lastWorkingDate} onChange={e => setLastWorkingDate(e.target.value)} />
                </Field>
              )}
              <Field label="Passport No. (optional)">
                <input className="input" value={passportNumber} onChange={e => setPassportNumber(e.target.value)} placeholder="P1234567" />
              </Field>
              <Field label="Emirates ID (optional)">
                <input className="input" value={emiratesIdNumber} onChange={e => setEmiratesIdNumber(e.target.value)} placeholder="784-1990-1234567-1" />
              </Field>
            </div>

            <Field label="Custom Clause / Notes (optional)">
              <textarea
                className="input"
                rows={2}
                value={customBody}
                onChange={e => setCustomBody(e.target.value)}
                placeholder="Optional custom paragraph overriding default closing clause…"
              />
            </Field>

            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8, paddingTop: 6 }}>
              <Button onClick={() => setModalOpen(false)}>Cancel</Button>
              <Button variant="primary" disabled={createAndDownload.isPending || (!userId && !recipientName.trim())} onClick={() => createAndDownload.mutate()}>
                <Download size={14} /> {createAndDownload.isPending ? 'Generating PDF…' : 'Generate & Download PDF'}
              </Button>
            </div>
          </div>
        </Modal>
      )}
    </div>
  )
}

// ═════════════════════════════════════════════════════════════════════════════
// 2. 30-DAY UAE LEAVE ACCRUAL & ANNUAL/BIENNIAL AIR TICKET TRACKER
// ═════════════════════════════════════════════════════════════════════════════

function LeaveAndTicketsSubTab({ isAdmin }: { isAdmin: boolean }) {
  const qc = useQueryClient()
  const [editEmp, setEditEmp] = useState<BenefitEmployeeRow | null>(null)
  const [encashEmp, setEncashEmp] = useState<BenefitEmployeeRow | null>(null)
  const [ticketEmp, setTicketEmp] = useState<BenefitEmployeeRow | null>(null)

  // Edit benefits form
  const [quota, setQuota] = useState('30')
  const [carryFwd, setCarryFwd] = useState('0')
  const [ticketEligible, setTicketEligible] = useState('true')
  const [ticketFreq, setTicketFreq] = useState('12')
  const [ticketAllowance, setTicketAllowance] = useState('1500')
  const [nationality, setNationality] = useState('')
  const [passportNo, setPassportNo] = useState('')
  const [eidNo, setEidNo] = useState('')

  // Encash form
  const [encashDays, setEncashDays] = useState('5')

  // Air ticket issue form
  const [ticketAmount, setTicketAmount] = useState('1500')
  const [payoutMode, setPayoutMode] = useState('TICKET_BOOKED')
  const [destination, setDestination] = useState('')
  const [travelDate, setTravelDate] = useState(() => new Date().toISOString().slice(0, 10))
  const [bookingRef, setBookingRef] = useState('')

  const { data, isLoading } = useQuery({
    queryKey: ['hr-benefits-tracker'],
    queryFn: () =>
      api
        .get<{
          summary: {
            employeeCount: number
            totalAvailableLeaveDays: number
            totalLeaveLiabilityAed: number
            eligibleAirTicketsNow: number
            dueSoonAirTickets: number
            totalAccruedTicketLiabilityAed: number
          }
          employees: BenefitEmployeeRow[]
          ticketHistory: AirTicketHistoryRow[]
        }>('/hr/benefits/tracker')
        .then(r => r.data),
  })

  const saveBenefits = useMutation({
    mutationFn: () =>
      api
        .patch(`/hr/benefits/employees/${editEmp?.userId}`, {
          annualLeaveQuota: Number(quota) || 30,
          leaveCarryForwardDays: Number(carryFwd) || 0,
          airTicketEligible: ticketEligible === 'true',
          airTicketFrequencyMonths: Number(ticketFreq) === 24 ? 24 : 12,
          airTicketAllowance: Number(ticketAllowance) || 0,
          nationality: nationality.trim() || null,
          passportNumber: passportNo.trim() || null,
          emiratesIdNumber: eidNo.trim() || null,
        })
        .then(r => r.data),
    onSuccess: () => {
      toast.success('Employee leave & air ticket entitlement updated')
      setEditEmp(null)
      qc.invalidateQueries({ queryKey: ['hr-benefits-tracker'] })
    },
    onError: e => toast.error(e),
  })

  const encashLeave = useMutation({
    mutationFn: () =>
      api
        .post<{ encashedDays: number; payoutAmount: number; currency: string }>(
          `/hr/benefits/employees/${encashEmp?.userId}/encash`,
          { days: Number(encashDays) },
        )
        .then(r => r.data),
    onSuccess: res => {
      toast.success(`Encashed ${res.encashedDays} days — Payout ${formatMoney(res.payoutAmount, res.currency)}`)
      setEncashEmp(null)
      qc.invalidateQueries({ queryKey: ['hr-benefits-tracker'] })
    },
    onError: e => toast.error(e),
  })

  const issueTicket = useMutation({
    mutationFn: () =>
      api
        .post('/hr/air-tickets', {
          userId: ticketEmp?.userId,
          amount: Number(ticketAmount) || 0,
          payoutMode,
          destination: destination.trim() || undefined,
          travelDate: travelDate || undefined,
          bookingRef: bookingRef.trim() || undefined,
        })
        .then(r => r.data),
    onSuccess: () => {
      toast.success('Air ticket / allowance recorded and cycle reset')
      setTicketEmp(null)
      setDestination('')
      setBookingRef('')
      qc.invalidateQueries({ queryKey: ['hr-benefits-tracker'] })
    },
    onError: e => toast.error(e),
  })

  const openEdit = (e: BenefitEmployeeRow) => {
    setEditEmp(e)
    setQuota(String(e.leave.annualQuota))
    setCarryFwd(String(e.leave.carryForward))
    setTicketEligible(e.airTicket.eligible ? 'true' : 'false')
    setTicketFreq(String(e.airTicket.frequencyMonths))
    setTicketAllowance(String(e.airTicket.allowance))
    setNationality(e.nationality || '')
    setPassportNo(e.passportNumber || '')
    setEidNo(e.emiratesIdNumber || '')
  }

  const openTicket = (e: BenefitEmployeeRow) => {
    setTicketEmp(e)
    setTicketAmount(String(e.airTicket.allowance || 1500))
    setPayoutMode('TICKET_BOOKED')
  }

  if (isLoading) return <Loading label="Calculating UAE 30-day leave accrual & air ticket eligibility…" />

  const summary = data?.summary
  const employees = data?.employees || []
  const history = data?.ticketHistory || []

  return (
    <div style={{ display: 'grid', gap: 16 }}>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))', gap: 12 }}>
        <div className="card" style={{ padding: 14 }}>
          <div className="text-xs text-secondary">Total Available Annual Leave</div>
          <div style={{ fontSize: 22, fontWeight: 700, marginTop: 4 }} className="tabular">
            {summary?.totalAvailableLeaveDays ?? 0} days
          </div>
          <div className="text-xs text-secondary">UAE Art. 29 (2.5d/mo after 12m)</div>
        </div>
        <div className="card" style={{ padding: 14 }}>
          <div className="text-xs text-secondary">Leave Encashment Liability</div>
          <div style={{ fontSize: 22, fontWeight: 700, marginTop: 4, color: '#D97706' }} className="tabular">
            {formatMoney(summary?.totalLeaveLiabilityAed ?? 0, 'AED')}
          </div>
          <div className="text-xs text-secondary">Accrued on Basic Salary ÷ 30</div>
        </div>
        <div className="card" style={{ padding: 14 }}>
          <div className="text-xs text-secondary">Air Tickets Eligible Now</div>
          <div style={{ fontSize: 22, fontWeight: 700, marginTop: 4, color: '#059669' }} className="tabular">
            {summary?.eligibleAirTicketsNow ?? 0}
            {(summary?.dueSoonAirTickets ?? 0) > 0 && (
              <span className="text-xs text-secondary" style={{ fontWeight: 500, marginLeft: 6 }}>
                (+{summary?.dueSoonAirTickets} due ≤60d)
              </span>
            )}
          </div>
          <div className="text-xs text-secondary">Annual &amp; Biennial home-country tickets</div>
        </div>
        <div className="card" style={{ padding: 14 }}>
          <div className="text-xs text-secondary">Accrued Air Ticket Provision</div>
          <div style={{ fontSize: 22, fontWeight: 700, marginTop: 4 }} className="tabular">
            {formatMoney(summary?.totalAccruedTicketLiabilityAed ?? 0, 'AED')}
          </div>
          <div className="text-xs text-secondary">Pro-rata cycle provision</div>
        </div>
      </div>

      <div className="card" style={{ overflow: 'hidden' }}>
        <div style={{ padding: '12px 16px', borderBottom: '1px solid var(--border)', display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
          <div>
            <div style={{ fontWeight: 600 }}>Employee Annual Leave Accrual &amp; Air Ticket Tracker</div>
            <div className="text-xs text-secondary">Automatic monthly UAE statutory accrual with carry-forward, leave encashment &amp; air ticket cycle tracking.</div>
          </div>
        </div>
        <div className="table-wrap">
          <table className="table table-compact">
            <thead>
              <tr>
                <th>Employee</th>
                <th>UAE Leave Accrual</th>
                <th>Available Balance</th>
                <th>Air Ticket Cycle</th>
                {isAdmin && <th style={{ width: 220 }}>Actions</th>}
              </tr>
            </thead>
            <tbody>
              {employees.map(emp => (
                <tr key={emp.userId}>
                  <td>
                    <div style={{ fontWeight: 600 }}>{emp.name}</div>
                    <div className="text-xs text-secondary">{emp.designation} · Joined {emp.joiningDate} ({emp.leave.serviceMonths}m)</div>
                  </td>
                  <td className="tabular">
                    <div style={{ fontSize: 13 }}>
                      +{emp.leave.accruedThisYear}d accrued
                      {emp.leave.carryForward > 0 ? ` +${emp.leave.carryForward}d CF` : ''}
                    </div>
                    <div className="text-xs text-secondary">
                      Rate: {emp.leave.monthlyRate}d/mo · Taken {emp.leave.taken}d · Encashed {emp.leave.encashed}d
                    </div>
                  </td>
                  <td className="tabular">
                    <div style={{ fontWeight: 700, color: '#059669' }}>{emp.leave.availableDays} days</div>
                    <div className="text-xs text-secondary">Value: {formatMoney(emp.leave.encashmentValue, emp.currency)}</div>
                  </td>
                  <td>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                      <Badge
                        color={
                          emp.airTicket.status === 'ELIGIBLE_NOW'
                            ? '#059669'
                            : emp.airTicket.status === 'DUE_SOON'
                              ? '#D97706'
                              : emp.airTicket.status === 'NOT_ELIGIBLE'
                                ? '#64748B'
                                : '#2563EB'
                        }
                      >
                        {emp.airTicket.status === 'ELIGIBLE_NOW'
                          ? 'Eligible Now'
                          : emp.airTicket.status === 'DUE_SOON'
                            ? `Due in ${emp.airTicket.daysUntilEligible}d`
                            : emp.airTicket.status === 'NOT_ELIGIBLE'
                              ? 'Not Eligible'
                              : `${emp.airTicket.progressPct}% Accrued`}
                      </Badge>
                      <span className="text-xs text-secondary">
                        {emp.airTicket.entitlementType === 'BIENNIAL' ? '24m' : '12m'} · {formatMoney(emp.airTicket.allowance, emp.currency)}
                      </span>
                    </div>
                    {emp.airTicket.nextEligibleDate && (
                      <div className="text-xs text-secondary" style={{ marginTop: 2 }}>
                        Next cycle: {emp.airTicket.nextEligibleDate}
                      </div>
                    )}
                  </td>
                  {isAdmin && (
                    <td>
                      <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                        <Button size="sm" onClick={() => openEdit(emp)}><Edit size={12} /> Setup</Button>
                        <Button
                          size="sm"
                          disabled={emp.leave.availableDays <= 0}
                          onClick={() => {
                            setEncashEmp(emp)
                            setEncashDays(String(Math.min(5, emp.leave.availableDays)))
                          }}
                        >
                          <Wallet size={12} /> Encash
                        </Button>
                        <Button size="sm" variant="primary" disabled={!emp.airTicket.eligible} onClick={() => openTicket(emp)}>
                          <Plane size={12} /> Ticket
                        </Button>
                      </div>
                    </td>
                  )}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {/* Air Ticket Issuance History */}
      {history.length > 0 && (
        <div className="card" style={{ overflow: 'hidden' }}>
          <div style={{ padding: '12px 16px', borderBottom: '1px solid var(--border)', fontWeight: 600 }}>
            Recent Air Ticket Bookings &amp; Allowance Payouts
          </div>
          <div className="table-wrap">
            <table className="table table-compact">
              <thead>
                <tr>
                  <th>Employee</th>
                  <th>Cycle</th>
                  <th>Mode</th>
                  <th>Destination / Ref</th>
                  <th>Amount</th>
                  <th>Issued On</th>
                </tr>
              </thead>
              <tbody>
                {history.map(t => (
                  <tr key={t.id}>
                    <td style={{ fontWeight: 500 }}>{`${t.user?.firstName || ''} ${t.user?.lastName || ''}`.trim() || t.user?.email}</td>
                    <td>{t.cycleYear} ({t.entitlementType})</td>
                    <td><Badge color={t.payoutMode === 'CASH_ALLOWANCE' ? '#2563EB' : '#059669'}>{t.payoutMode.replace(/_/g, ' ')}</Badge></td>
                    <td className="text-secondary">{[t.destination, t.bookingRef].filter(Boolean).join(' · ') || '—'}</td>
                    <td className="tabular" style={{ fontWeight: 600 }}>{formatMoney(t.amount, t.currency)}</td>
                    <td className="text-xs text-secondary">{t.travelDate || new Date(t.issuedAt).toLocaleDateString()}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Edit Employee Benefits Modal */}
      {editEmp && (
        <Modal open title={`UAE Leave & Air Ticket Setup — ${editEmp.name}`} onClose={() => setEditEmp(null)} width={560}>
          <div style={{ display: 'grid', gap: 12 }}>
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
              <Field label="Annual Leave Quota (Days/Yr)">
                <input className="input" type="number" min={0} max={60} value={quota} onChange={e => setQuota(e.target.value)} />
              </Field>
              <Field label="Carry-Forward Days (Prior Yr)">
                <input className="input" type="number" min={0} max={60} step="0.5" value={carryFwd} onChange={e => setCarryFwd(e.target.value)} />
              </Field>
            </div>
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: 12 }}>
              <Field label="Air Ticket Eligible">
                <Select
                  value={ticketEligible}
                  onValueChange={setTicketEligible}
                  options={[
                    { value: 'true', label: 'Yes — Eligible' },
                    { value: 'false', label: 'No — Not Eligible' },
                  ]}
                />
              </Field>
              <Field label="Ticket Frequency">
                <Select
                  value={ticketFreq}
                  onValueChange={setTicketFreq}
                  options={[
                    { value: '12', label: 'Annual (Every 12 mo)' },
                    { value: '24', label: 'Biennial (Every 24 mo)' },
                  ]}
                />
              </Field>
              <Field label="Allowance Cap (AED)">
                <input className="input" type="number" min={0} value={ticketAllowance} onChange={e => setTicketAllowance(e.target.value)} />
              </Field>
            </div>
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: 12 }}>
              <Field label="Nationality">
                <input className="input" value={nationality} onChange={e => setNationality(e.target.value)} placeholder="UAE / India / Pakistan" />
              </Field>
              <Field label="Passport Number">
                <input className="input" value={passportNo} onChange={e => setPassportNo(e.target.value)} placeholder="P1234567" />
              </Field>
              <Field label="Emirates ID">
                <input className="input" value={eidNo} onChange={e => setEidNo(e.target.value)} placeholder="784-1992-..." />
              </Field>
            </div>
            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
              <Button onClick={() => setEditEmp(null)}>Cancel</Button>
              <Button variant="primary" disabled={saveBenefits.isPending} onClick={() => saveBenefits.mutate()}>
                {saveBenefits.isPending ? 'Saving…' : 'Save Entitlements'}
              </Button>
            </div>
          </div>
        </Modal>
      )}

      {/* Encash Leave Modal */}
      {encashEmp && (
        <Modal open title={`Encash Unused Annual Leave — ${encashEmp.name}`} onClose={() => setEncashEmp(null)} width={460}>
          <div style={{ display: 'grid', gap: 12 }}>
            <div className="text-sm text-secondary">
              Available balance: <strong>{encashEmp.leave.availableDays} days</strong> · Daily basic rate:{' '}
              <strong>{formatMoney(encashEmp.leave.dailyBasicRate, encashEmp.currency)}/day</strong>
            </div>
            <Field label="Days to Encash">
              <input
                className="input"
                type="number"
                min={0.5}
                max={encashEmp.leave.availableDays}
                step="0.5"
                value={encashDays}
                onChange={e => setEncashDays(e.target.value)}
              />
            </Field>
            <div className="card" style={{ padding: 12, background: 'var(--bg-subtle)' }}>
              <div className="text-xs text-secondary">Calculated Encashment Payout</div>
              <div style={{ fontSize: 18, fontWeight: 700, color: '#059669' }} className="tabular">
                {formatMoney((Number(encashDays) || 0) * encashEmp.leave.dailyBasicRate, encashEmp.currency)}
              </div>
            </div>
            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
              <Button onClick={() => setEncashEmp(null)}>Cancel</Button>
              <Button variant="primary" disabled={encashLeave.isPending} onClick={() => encashLeave.mutate()}>
                {encashLeave.isPending ? 'Recording…' : 'Confirm Encashment'}
              </Button>
            </div>
          </div>
        </Modal>
      )}

      {/* Issue Air Ticket Modal */}
      {ticketEmp && (
        <Modal open title={`Record Air Ticket / Allowance — ${ticketEmp.name}`} onClose={() => setTicketEmp(null)} width={500}>
          <div style={{ display: 'grid', gap: 12 }}>
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
              <Field label="Fulfillment Mode">
                <Select
                  value={payoutMode}
                  onValueChange={setPayoutMode}
                  options={[
                    { value: 'TICKET_BOOKED', label: 'Company-Booked Return Ticket' },
                    { value: 'CASH_ALLOWANCE', label: 'Cash Allowance via Payroll' },
                  ]}
                />
              </Field>
              <Field label="Amount (AED)">
                <input className="input" type="number" min={0} value={ticketAmount} onChange={e => setTicketAmount(e.target.value)} />
              </Field>
            </div>
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
              <Field label="Home Country / Destination">
                <input className="input" value={destination} onChange={e => setDestination(e.target.value)} placeholder="e.g. DXB → LHE / BOM / MNL" />
              </Field>
              <Field label="Travel / Payout Date">
                <input className="input" type="date" value={travelDate} onChange={e => setTravelDate(e.target.value)} />
              </Field>
            </div>
            <Field label="Airline PNR / Booking Reference">
              <input className="input" value={bookingRef} onChange={e => setBookingRef(e.target.value)} placeholder="e.g. EK-7X92PL" />
            </Field>
            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
              <Button onClick={() => setTicketEmp(null)}>Cancel</Button>
              <Button variant="primary" disabled={issueTicket.isPending} onClick={() => issueTicket.mutate()}>
                <Plane size={14} /> {issueTicket.isPending ? 'Saving…' : 'Record Air Ticket'}
              </Button>
            </div>
          </div>
        </Modal>
      )}
    </div>
  )
}

// ═════════════════════════════════════════════════════════════════════════════
// 3. COMPANY-LEVEL PRO & LICENSE COMPLIANCE VAULT
// ═════════════════════════════════════════════════════════════════════════════

function CompanyProVaultSubTab({ isAdmin }: { isAdmin: boolean }) {
  const qc = useQueryClient()
  const [catFilter, setCatFilter] = useState('')
  const [bucketFilter, setBucketFilter] = useState('')
  const [search, setSearch] = useState('')
  const [modalDoc, setModalDoc] = useState<CompanyComplianceDocRow | 'new' | null>(null)

  const [category, setCategory] = useState('TRADE_LICENSE')
  const [title, setTitle] = useState('')
  const [docNumber, setDocNumber] = useState('')
  const [authority, setAuthority] = useState('DED Dubai')
  const [branch, setBranch] = useState('Al Quoz Showroom & Warehouse')
  const [issueDate, setIssueDate] = useState('')
  const [expiryDate, setExpiryDate] = useState('')
  const [renewalCost, setRenewalCost] = useState('')
  const [status, setStatus] = useState('ACTIVE')
  const [notes, setNotes] = useState('')
  const [fileDataUrl, setFileDataUrl] = useState<string | null>(null)
  const [fileName, setFileName] = useState<string | null>(null)

  const { data, isLoading } = useQuery({
    queryKey: ['hr-company-docs', catFilter, bucketFilter, search],
    queryFn: () =>
      api
        .get<{
          summary: {
            total: number
            expired: number
            critical30: number
            expiring60: number
            totalAnnualRenewalCost: number
          }
          data: CompanyComplianceDocRow[]
        }>('/hr/company-docs', {
          params: {
            ...(catFilter ? { category: catFilter } : {}),
            ...(bucketFilter ? { bucket: bucketFilter } : {}),
            ...(search.trim() ? { search: search.trim() } : {}),
          },
        })
        .then(r => r.data),
  })

  const openModal = (doc: CompanyComplianceDocRow | 'new') => {
    setModalDoc(doc)
    setFileDataUrl(null)
    if (doc === 'new') {
      setCategory('TRADE_LICENSE')
      setTitle('')
      setDocNumber('')
      setAuthority('DED Dubai')
      setBranch('Al Quoz Showroom & Warehouse')
      setIssueDate('')
      setExpiryDate('')
      setRenewalCost('')
      setStatus('ACTIVE')
      setNotes('')
      setFileName(null)
    } else {
      setCategory(doc.category)
      setTitle(doc.title)
      setDocNumber(doc.documentNumber || '')
      setAuthority(doc.issuingAuthority || '')
      setBranch(doc.branchLocation || '')
      setIssueDate(doc.issueDate || '')
      setExpiryDate(doc.expiryDate)
      setRenewalCost(doc.renewalCost ? String(doc.renewalCost) : '')
      setStatus(doc.status)
      setNotes(doc.notes || '')
      setFileName(doc.fileName)
    }
  }

  const saveDoc = useMutation({
    mutationFn: () => {
      const payload = {
        category,
        title: title.trim(),
        documentNumber: docNumber.trim() || undefined,
        issuingAuthority: authority.trim() || undefined,
        branchLocation: branch.trim() || undefined,
        issueDate: issueDate || undefined,
        expiryDate,
        renewalCost: Number(renewalCost) || 0,
        status,
        notes: notes.trim() || undefined,
        ...(fileDataUrl ? { fileDataUrl, fileName } : {}),
      }
      return modalDoc === 'new'
        ? api.post('/hr/company-docs', payload).then(r => r.data)
        : api.patch(`/hr/company-docs/${modalDoc?.id}`, payload).then(r => r.data)
    },
    onSuccess: () => {
      toast.success(modalDoc === 'new' ? 'Company PRO document added to vault' : 'PRO document updated')
      setModalDoc(null)
      qc.invalidateQueries({ queryKey: ['hr-company-docs'] })
    },
    onError: e => toast.error(e),
  })

  const deleteDoc = useMutation({
    mutationFn: (id: string) => api.delete(`/hr/company-docs/${id}`).then(r => r.data),
    onSuccess: () => {
      toast.success('Document removed from vault')
      qc.invalidateQueries({ queryKey: ['hr-company-docs'] })
    },
    onError: e => toast.error(e),
  })

  const sendReminders = useMutation({
    mutationFn: () =>
      api.post<{ alertedDocs: number; notificationsSent: number }>('/hr/company-docs/send-reminders').then(r => r.data),
    onSuccess: res => {
      toast.success(
        res.alertedDocs > 0
          ? `Sent PRO renewal reminders for ${res.alertedDocs} expiring/expired document(s)`
          : 'All company PRO documents are valid (>60 days remaining)',
      )
      qc.invalidateQueries({ queryKey: ['hr-company-docs'] })
    },
    onError: e => toast.error(e),
  })

  const summary = data?.summary
  const docs = data?.data || []

  return (
    <div style={{ display: 'grid', gap: 16 }}>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(190px, 1fr))', gap: 12 }}>
        <div className="card" style={{ padding: 14 }}>
          <div className="text-xs text-secondary">Tracked Company PRO Docs</div>
          <div style={{ fontSize: 22, fontWeight: 700, marginTop: 4 }} className="tabular">{summary?.total ?? 0}</div>
          <div className="text-xs text-secondary">Licenses, Ejari, Civil Defense, Fleet</div>
        </div>
        <div className="card" style={{ padding: 14 }}>
          <div className="text-xs text-secondary">Expired</div>
          <div style={{ fontSize: 22, fontWeight: 700, marginTop: 4, color: (summary?.expired ?? 0) > 0 ? '#DC2626' : '#059669' }} className="tabular">
            {summary?.expired ?? 0}
          </div>
          <div className="text-xs text-secondary">Immediate PRO renewal needed</div>
        </div>
        <div className="card" style={{ padding: 14 }}>
          <div className="text-xs text-secondary">Expiring ≤ 60 Days</div>
          <div style={{ fontSize: 22, fontWeight: 700, marginTop: 4, color: (summary?.expiring60 ?? 0) > 0 ? '#D97706' : '#059669' }} className="tabular">
            {summary?.expiring60 ?? 0}
            {(summary?.critical30 ?? 0) > 0 && <span className="text-xs" style={{ color: '#DC2626', marginLeft: 6 }}>({summary?.critical30} ≤30d)</span>}
          </div>
          <div className="text-xs text-secondary">Automated daily 9 AM UAE alerts</div>
        </div>
        <div className="card" style={{ padding: 14 }}>
          <div className="text-xs text-secondary">Annual Renewal Cost</div>
          <div style={{ fontSize: 22, fontWeight: 700, marginTop: 4 }} className="tabular">
            {formatMoney(summary?.totalAnnualRenewalCost ?? 0, 'AED')}
          </div>
          <div className="text-xs text-secondary">Total tracked government &amp; fleet fees</div>
        </div>
      </div>

      <div className="card" style={{ padding: 16, display: 'grid', gap: 12 }}>
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between' }}>
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', flex: 1, minWidth: 260 }}>
            <input
              className="input"
              style={{ maxWidth: 220 }}
              placeholder="Search license, plate, Ejari…"
              value={search}
              onChange={e => setSearch(e.target.value)}
            />
            <div style={{ minWidth: 195 }}>
              <Select
                value={catFilter}
                onValueChange={setCatFilter}
                options={[{ value: '', label: 'All Categories' }, ...COMPLIANCE_CATEGORY_OPTIONS]}
              />
            </div>
            <div style={{ minWidth: 165 }}>
              <Select
                value={bucketFilter}
                onValueChange={setBucketFilter}
                options={[
                  { value: '', label: 'All Statuses' },
                  { value: 'EXPIRING_60', label: 'Expired & ≤ 60 Days' },
                  { value: 'EXPIRED', label: 'Expired Only' },
                  { value: 'VALID', label: 'Valid (> 90 Days)' },
                ]}
              />
            </div>
          </div>
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
            <Button onClick={() => sendReminders.mutate()} disabled={sendReminders.isPending}>
              <BellRing size={14} /> {sendReminders.isPending ? 'Checking…' : 'Send Expiry Alerts'}
            </Button>
            <Button variant="primary" onClick={() => openModal('new')}>
              <Plus size={14} /> Add PRO Document
            </Button>
          </div>
        </div>

        {isLoading ? (
          <Loading label="Loading Company PRO Compliance Vault…" />
        ) : docs.length === 0 ? (
          <EmptyState
            icon={<Building2 size={28} />}
            title="No company compliance documents yet"
            description="Track DED Trade License, Al Quoz / Sharjah Ejari Tenancy, Establishment Card, Chamber of Commerce, Civil Defense, and Fleet Mulkiya & Insurance."
            action={<Button variant="primary" onClick={() => openModal('new')}><Plus size={14} /> Add Trade License / Ejari</Button>}
          />
        ) : (
          <div className="table-wrap">
            <table className="table table-compact">
              <thead>
                <tr>
                  <th>Document</th>
                  <th>Category</th>
                  <th className="hide-mobile">Authority &amp; Branch</th>
                  <th>Expiry Countdown</th>
                  <th className="hide-mobile">Renewal Cost</th>
                  <th style={{ width: 140 }}>Actions</th>
                </tr>
              </thead>
              <tbody>
                {docs.map(d => {
                  const color =
                    d.bucket === 'EXPIRED'
                      ? '#DC2626'
                      : d.bucket === 'CRITICAL_30'
                        ? '#EA580C'
                        : d.bucket === 'EXPIRING_60'
                          ? '#D97706'
                          : '#059669'
                  return (
                    <tr key={d.id}>
                      <td>
                        <div style={{ fontWeight: 600 }}>{d.title}</div>
                        <div className="text-xs text-secondary">{d.documentNumber ? `#${d.documentNumber}` : 'No ref #'}</div>
                      </td>
                      <td>
                        <Badge color="#2563EB">{d.category.replace(/_/g, ' ')}</Badge>
                      </td>
                      <td className="hide-mobile text-secondary">
                        <div>{d.issuingAuthority || '—'}</div>
                        <div className="text-xs">{d.branchLocation || ''}</div>
                      </td>
                      <td>
                        <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                          {d.bucket === 'EXPIRED' ? <AlertTriangle size={13} color="#DC2626" /> : <CheckCircle2 size={13} color={color} />}
                          <Badge color={color}>
                            {d.daysRemaining < 0 ? `Expired ${Math.abs(d.daysRemaining)}d ago` : `${d.daysRemaining}d left`}
                          </Badge>
                        </div>
                        <div className="text-xs text-secondary" style={{ marginTop: 2 }}>{d.expiryDate}</div>
                      </td>
                      <td className="hide-mobile tabular" style={{ fontWeight: 500 }}>
                        {d.renewalCost > 0 ? formatMoney(d.renewalCost, d.currency) : '—'}
                      </td>
                      <td>
                        <div style={{ display: 'flex', gap: 4 }}>
                          {d.hasAttachment && (
                            <button
                              type="button"
                              className="icon-btn"
                              title="Download scan"
                              onClick={() =>
                                downloadBlobUrl(`/hr/company-docs/${d.id}/attachment`, d.fileName || 'document.pdf').catch(e => toast.error(e))
                              }
                            >
                              <Download size={14} />
                            </button>
                          )}
                          <button type="button" className="icon-btn" title="Edit document" onClick={() => openModal(d)}>
                            <Edit size={14} />
                          </button>
                          {isAdmin && (
                            <button
                              type="button"
                              className="icon-btn"
                              style={{ color: 'var(--danger)' }}
                              title="Delete document"
                              onClick={async () => {
                                const ok = await confirmDialog({
                                  title: `Delete "${d.title}"?`,
                                  message: 'This permanently deletes this company compliance record.',
                                  confirmLabel: 'Delete',
                                  danger: true,
                                })
                                if (ok) deleteDoc.mutate(d.id)
                              }}
                            >
                              <Trash2 size={14} />
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {modalDoc && (
        <Modal open title={modalDoc === 'new' ? 'Add Company PRO / License Document' : `Edit ${modalDoc.title}`} onClose={() => setModalDoc(null)} width={600}>
          <div style={{ display: 'grid', gap: 12 }}>
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
              <Field label="Category">
                <Select value={category} onValueChange={setCategory} options={COMPLIANCE_CATEGORY_OPTIONS} />
              </Field>
              <Field label="Status">
                <Select
                  value={status}
                  onValueChange={setStatus}
                  options={[
                    { value: 'ACTIVE', label: 'Active' },
                    { value: 'RENEWAL_IN_PROGRESS', label: 'Renewal in Progress' },
                    { value: 'EXPIRED', label: 'Expired' },
                    { value: 'ARCHIVED', label: 'Archived' },
                  ]}
                />
              </Field>
            </div>
            <Field label="Document Title *">
              <input className="input" value={title} onChange={e => setTitle(e.target.value)} placeholder="e.g. MYQ DED Commercial Trade License 2026" />
            </Field>
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
              <Field label="License / Registration / Plate #">
                <input className="input" value={docNumber} onChange={e => setDocNumber(e.target.value)} placeholder="CN-1029384" />
              </Field>
              <Field label="Issuing Authority">
                <input className="input" value={authority} onChange={e => setAuthority(e.target.value)} placeholder="DED Dubai / Dubai Land Dept / RTA" />
              </Field>
            </div>
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: 12 }}>
              <Field label="Issue Date">
                <input className="input" type="date" value={issueDate} onChange={e => setIssueDate(e.target.value)} />
              </Field>
              <Field label="Expiry Date *">
                <input className="input" type="date" value={expiryDate} onChange={e => setExpiryDate(e.target.value)} />
              </Field>
              <Field label="Renewal Cost (AED)">
                <input className="input" type="number" min={0} value={renewalCost} onChange={e => setRenewalCost(e.target.value)} placeholder="14500" />
              </Field>
            </div>
            <Field label="Branch / Facility / Vehicle">
              <input className="input" value={branch} onChange={e => setBranch(e.target.value)} placeholder="Al Quoz Industrial Area 3" />
            </Field>
            <Field label="Upload Scan (PDF / PNG / JPG — max 3.5 MB)">
              <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
                <label className="btn btn-sm" style={{ cursor: 'pointer', display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                  <Upload size={13} /> Choose File
                  <input
                    type="file"
                    accept="application/pdf,image/png,image/jpeg,image/webp"
                    style={{ display: 'none' }}
                    onChange={async e => {
                      const f = e.target.files?.[0]
                      if (!f) return
                      if (f.size > 3.5 * 1024 * 1024) {
                        toast.error('File exceeds 3.5 MB limit')
                        return
                      }
                      const url = await fileToDataUrl(f)
                      setFileDataUrl(url)
                      setFileName(f.name)
                    }}
                  />
                </label>
                <span className="text-xs text-secondary">{fileName || 'No file attached'}</span>
              </div>
            </Field>
            <Field label="PRO Notes">
              <textarea className="input" rows={2} value={notes} onChange={e => setNotes(e.target.value)} placeholder="Tasheel / Amer contact or renewal steps…" />
            </Field>
            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
              <Button onClick={() => setModalDoc(null)}>Cancel</Button>
              <Button variant="primary" disabled={saveDoc.isPending || !title.trim() || !expiryDate} onClick={() => saveDoc.mutate()}>
                {saveDoc.isPending ? 'Saving…' : 'Save PRO Document'}
              </Button>
            </div>
          </div>
        </Modal>
      )}
    </div>
  )
}

// ═════════════════════════════════════════════════════════════════════════════
// 4. SHIFT & TECHNICIAN ROSTER PLANNER (Integrated with Attendance Check-In)
// ═════════════════════════════════════════════════════════════════════════════

function ShiftRosterSubTab({ isAdmin }: { isAdmin: boolean }) {
  const qc = useQueryClient()
  const [weekStart, setWeekStart] = useState<string | undefined>(undefined)
  const [tplModal, setTplModal] = useState(false)
  const [assignModal, setAssignModal] = useState<{ userId?: string; date?: string } | null>(null)

  // New shift template form
  const [shiftName, setShiftName] = useState('')
  const [shiftType, setShiftType] = useState<ShiftTemplateRow['shiftType']>('MORNING')
  const [shiftDept, setShiftDept] = useState('Showroom / Warehouse')
  const [startTime, setStartTime] = useState('09:00')
  const [endTime, setEndTime] = useState('18:00')
  const [splitStart, setSplitStart] = useState('16:00')
  const [splitEnd, setSplitEnd] = useState('20:00')
  const [grace, setGrace] = useState('15')
  const [color, setColor] = useState('#059669')

  // Bulk assign form
  const [selUserIds, setSelUserIds] = useState<string[]>([])
  const [selDates, setSelDates] = useState<string[]>([])
  const [selShiftId, setSelShiftId] = useState('')
  const [locationNote, setLocationNote] = useState('')

  const { data: roster, isLoading } = useQuery({
    queryKey: ['hr-weekly-roster', weekStart],
    queryFn: () =>
      api.get<WeeklyRosterPayload>('/hr/roster', { params: weekStart ? { weekStart } : undefined }).then(r => r.data),
  })

  const seedPresets = useMutation({
    mutationFn: () => api.post<{ created: number }>('/hr/shifts/templates/seed').then(r => r.data),
    onSuccess: res => {
      toast.success(res.created > 0 ? `Loaded ${res.created} UAE Machinery & REMACH shift templates` : 'All standard UAE shift templates are already loaded')
      qc.invalidateQueries({ queryKey: ['hr-weekly-roster'] })
    },
    onError: e => toast.error(e),
  })

  const createTemplate = useMutation({
    mutationFn: () =>
      api
        .post('/hr/shifts/templates', {
          name: shiftName.trim(),
          shiftType,
          department: shiftDept.trim() || undefined,
          startTime,
          endTime,
          ...(shiftType === 'SPLIT' ? { splitStartTime: splitStart, splitEndTime: splitEnd } : {}),
          graceMinutes: Number(grace) || 15,
          color,
        })
        .then(r => r.data),
    onSuccess: () => {
      toast.success('Shift template created')
      setTplModal(false)
      setShiftName('')
      qc.invalidateQueries({ queryKey: ['hr-weekly-roster'] })
    },
    onError: e => toast.error(e),
  })

  const assignBulk = useMutation({
    mutationFn: () =>
      api
        .post<{ assigned: number }>('/hr/roster/assign', {
          userIds: selUserIds,
          dates: selDates,
          shiftTemplateId: selShiftId,
          locationNote: locationNote.trim() || undefined,
        })
        .then(r => r.data),
    onSuccess: res => {
      toast.success(`Assigned ${res.assigned} shift slot(s) — Attendance late rules updated automatically`)
      setAssignModal(null)
      qc.invalidateQueries({ queryKey: ['hr-weekly-roster'] })
      qc.invalidateQueries({ queryKey: ['hr-me'] })
    },
    onError: e => toast.error(e),
  })

  const removeAssignment = useMutation({
    mutationFn: (id: string) => api.delete(`/hr/roster/${id}`).then(r => r.data),
    onSuccess: () => {
      toast.success('Roster slot cleared')
      qc.invalidateQueries({ queryKey: ['hr-weekly-roster'] })
    },
    onError: e => toast.error(e),
  })

  const assignmentMap = useMemo(() => {
    const m = new Map<string, RosterAssignmentRow>()
    for (const a of roster?.assignments || []) {
      m.set(`${a.userId}:${a.date}`, a)
    }
    return m
  }, [roster?.assignments])

  const openAssign = (uid?: string, date?: string) => {
    const defaultTpl = roster?.templates?.[0]?.id || ''
    setSelShiftId(defaultTpl)
    setSelUserIds(uid ? [uid] : roster?.employees?.[0] ? [roster.employees[0].userId] : [])
    setSelDates(date ? [date] : (roster?.weekDays || []).slice(0, 6)) // Default Mon-Sat UAE workweek
    setLocationNote('')
    setAssignModal({ userId: uid, date })
  }

  if (isLoading || !roster) return <Loading label="Loading weekly shift & technician roster…" />

  return (
    <div style={{ display: 'grid', gap: 16 }}>
      {/* Shift Templates Palette */}
      <div className="card" style={{ padding: 16, display: 'grid', gap: 12 }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
          <div>
            <div style={{ fontWeight: 600 }}>Shift Templates (Tied Directly to Attendance Late-Minute Calculation)</div>
            <div className="text-xs text-secondary">Assign Showroom, Warehouse, Split Retail, or REMACH Field On-Call shifts — check-in automatically enforces each day&apos;s rostered shift.</div>
          </div>
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
            {isAdmin && (
              <>
                <Button onClick={() => seedPresets.mutate()} disabled={seedPresets.isPending}>
                  <Sparkles size={14} /> Load UAE Machinery Shifts
                </Button>
                <Button onClick={() => setTplModal(true)}>
                  <Plus size={14} /> New Shift
                </Button>
              </>
            )}
            <Button variant="primary" disabled={!roster.templates.length} onClick={() => openAssign()}>
              <CalendarClock size={14} /> Bulk Assign Week
            </Button>
          </div>
        </div>

        {roster.templates.length === 0 ? (
          <div className="text-sm text-secondary">
            No shift templates configured yet. Click <strong>Load UAE Machinery Shifts</strong> to create Morning, Warehouse, Evening, Split, and REMACH Field On-Call presets in 1 click.
          </div>
        ) : (
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
            {roster.templates.map(t => (
              <div
                key={t.id}
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: 8,
                  padding: '6px 10px',
                  borderRadius: 8,
                  border: '1px solid var(--border)',
                  background: 'var(--bg-subtle)',
                  fontSize: 12,
                }}
              >
                <span style={{ width: 9, height: 9, borderRadius: 99, background: t.color, flexShrink: 0 }} />
                <strong>{t.name}</strong>
                <span className="text-secondary tabular">
                  {t.startTime}–{t.endTime}
                  {t.splitStartTime && t.splitEndTime ? ` & ${t.splitStartTime}–${t.splitEndTime}` : ''}
                </span>
                <Badge color={t.color}>{t.shiftType.replace(/_/g, ' ')}</Badge>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Interactive 7-Day Weekly Team Roster Grid */}
      <div className="card" style={{ overflow: 'hidden' }}>
        <div style={{ padding: '12px 16px', borderBottom: '1px solid var(--border)', display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <Button size="sm" onClick={() => setWeekStart(addDays(roster.weekStart, -7))}><ChevronLeft size={14} /></Button>
            <strong className="tabular" style={{ fontSize: 13.5 }}>
              Week of {roster.weekStart} → {roster.weekEnd}
            </strong>
            <Button size="sm" onClick={() => setWeekStart(addDays(roster.weekStart, 7))}><ChevronRight size={14} /></Button>
            <Button size="sm" onClick={() => setWeekStart(undefined)}>This Week</Button>
          </div>
          <span className="text-xs text-secondary">Click any cell to assign or swap shift</span>
        </div>

        <div className="table-wrap">
          <table className="table table-compact">
            <thead>
              <tr>
                <th style={{ minWidth: 180 }}>Employee / Technician</th>
                {roster.weekDays.map(d => {
                  const lbl = fmtShortDay(d)
                  const isToday = d === new Date().toISOString().slice(0, 10)
                  return (
                    <th key={d} style={{ minWidth: 118, background: isToday ? 'rgba(5, 150, 105, 0.08)' : undefined }}>
                      <div style={{ fontWeight: 700 }}>{lbl.dow}</div>
                      <div className="text-xs text-secondary">{lbl.day}</div>
                    </th>
                  )
                })}
              </tr>
            </thead>
            <tbody>
              {roster.employees.map(emp => (
                <tr key={emp.userId}>
                  <td>
                    <div style={{ fontWeight: 600 }}>{emp.name}</div>
                    <div className="text-xs text-secondary">{emp.designation} · Default {emp.defaultShift}</div>
                  </td>
                  {roster.weekDays.map(d => {
                    const slot = assignmentMap.get(`${emp.userId}:${d}`)
                    return (
                      <td key={d} style={{ verticalAlign: 'middle', padding: 6 }}>
                        {slot ? (
                          <div
                            style={{
                              padding: '5px 7px',
                              borderRadius: 6,
                              borderLeft: `3px solid ${slot.shiftTemplate.color}`,
                              background: 'var(--bg-subtle)',
                              fontSize: 11.5,
                              display: 'grid',
                              gap: 2,
                            }}
                          >
                            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 4 }}>
                              <button
                                type="button"
                                onClick={() => openAssign(emp.userId, d)}
                                style={{ background: 'none', border: 'none', padding: 0, cursor: 'pointer', fontWeight: 600, color: 'inherit', textAlign: 'left', fontSize: 11.5 }}
                              >
                                {slot.shiftTemplate.name}
                              </button>
                              <button
                                type="button"
                                className="icon-btn"
                                style={{ padding: 2 }}
                                title="Clear shift"
                                onClick={() => removeAssignment.mutate(slot.id)}
                              >
                                <Trash2 size={11} />
                              </button>
                            </div>
                            <div className="text-xs text-secondary tabular" style={{ fontSize: 10.5 }}>
                              <Clock size={10} style={{ display: 'inline', marginRight: 3 }} />
                              {slot.shiftTemplate.startTime}–{slot.shiftTemplate.endTime}
                            </div>
                            {slot.locationNote && (
                              <div className="text-xs text-secondary truncate" style={{ fontSize: 10 }}>{slot.locationNote}</div>
                            )}
                          </div>
                        ) : (
                          <button
                            type="button"
                            disabled={!roster.templates.length}
                            onClick={() => openAssign(emp.userId, d)}
                            style={{
                              width: '100%',
                              padding: '7px 4px',
                              borderRadius: 6,
                              border: '1px dashed var(--border)',
                              background: 'transparent',
                              color: 'var(--text-tertiary)',
                              cursor: roster.templates.length ? 'pointer' : 'not-allowed',
                              fontSize: 11,
                            }}
                          >
                            + Assign
                          </button>
                        )}
                      </td>
                    )
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {/* Create Shift Template Modal */}
      {tplModal && (
        <Modal open title="Create Shift Template" onClose={() => setTplModal(false)} width={520}>
          <div style={{ display: 'grid', gap: 12 }}>
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
              <Field label="Shift Name *">
                <input className="input" value={shiftName} onChange={e => setShiftName(e.target.value)} placeholder="e.g. Sharjah Warehouse Morning" />
              </Field>
              <Field label="Shift Type">
                <Select value={shiftType} onValueChange={v => setShiftType(v as ShiftTemplateRow['shiftType'])} options={SHIFT_TYPE_OPTIONS} />
              </Field>
            </div>
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: 12 }}>
              <Field label="Start Time (HH:mm)">
                <input className="input" type="time" value={startTime} onChange={e => setStartTime(e.target.value)} />
              </Field>
              <Field label="End Time (HH:mm)">
                <input className="input" type="time" value={endTime} onChange={e => setEndTime(e.target.value)} />
              </Field>
              <Field label="Grace Mins">
                <input className="input" type="number" min={0} max={120} value={grace} onChange={e => setGrace(e.target.value)} />
              </Field>
            </div>
            {shiftType === 'SPLIT' && (
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
                <Field label="2nd Leg Start">
                  <input className="input" type="time" value={splitStart} onChange={e => setSplitStart(e.target.value)} />
                </Field>
                <Field label="2nd Leg End">
                  <input className="input" type="time" value={splitEnd} onChange={e => setSplitEnd(e.target.value)} />
                </Field>
              </div>
            )}
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 120px', gap: 12 }}>
              <Field label="Department / Team">
                <input className="input" value={shiftDept} onChange={e => setShiftDept(e.target.value)} placeholder="REMACH Service / Showroom" />
              </Field>
              <Field label="Badge Color">
                <input className="input" type="color" value={color} onChange={e => setColor(e.target.value)} style={{ height: 38, padding: 4 }} />
              </Field>
            </div>
            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
              <Button onClick={() => setTplModal(false)}>Cancel</Button>
              <Button variant="primary" disabled={createTemplate.isPending || !shiftName.trim()} onClick={() => createTemplate.mutate()}>
                {createTemplate.isPending ? 'Saving…' : 'Create Shift Template'}
              </Button>
            </div>
          </div>
        </Modal>
      )}

      {/* Bulk / Single Shift Assignment Modal */}
      {assignModal && (
        <Modal open title="Assign Shift Schedule" onClose={() => setAssignModal(null)} width={560}>
          <div style={{ display: 'grid', gap: 12 }}>
            <Field label="Shift Template *">
              <Select
                value={selShiftId}
                onValueChange={setSelShiftId}
                options={roster.templates.map(t => ({
                  value: t.id,
                  label: `${t.name} (${t.startTime}–${t.endTime} · ${t.shiftType.replace(/_/g, ' ')})`,
                }))}
              />
            </Field>
            <Field label="Select Employees / Technicians">
              <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', maxHeight: 140, overflowY: 'auto', padding: 8, border: '1px solid var(--border)', borderRadius: 8 }}>
                {roster.employees.map(emp => {
                  const active = selUserIds.includes(emp.userId)
                  return (
                    <button
                      key={emp.userId}
                      type="button"
                      onClick={() =>
                        setSelUserIds(prev => (prev.includes(emp.userId) ? prev.filter(x => x !== emp.userId) : [...prev, emp.userId]))
                      }
                      style={{
                        padding: '4px 10px',
                        borderRadius: 99,
                        fontSize: 12,
                        cursor: 'pointer',
                        border: active ? '1px solid #059669' : '1px solid var(--border)',
                        background: active ? 'rgba(5, 150, 105, 0.12)' : 'var(--bg-subtle)',
                        color: active ? '#059669' : 'inherit',
                        fontWeight: active ? 600 : 400,
                      }}
                    >
                      {emp.name}
                    </button>
                  )
                })}
              </div>
            </Field>
            <Field label="Select Days in Week">
              <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                {roster.weekDays.map(d => {
                  const lbl = fmtShortDay(d)
                  const active = selDates.includes(d)
                  return (
                    <button
                      key={d}
                      type="button"
                      onClick={() => setSelDates(prev => (prev.includes(d) ? prev.filter(x => x !== d) : [...prev, d]))}
                      style={{
                        padding: '5px 10px',
                        borderRadius: 8,
                        fontSize: 12,
                        cursor: 'pointer',
                        border: active ? '1px solid #059669' : '1px solid var(--border)',
                        background: active ? '#059669' : 'var(--bg-subtle)',
                        color: active ? '#fff' : 'inherit',
                        fontWeight: 600,
                      }}
                    >
                      {lbl.dow} {lbl.day.split(' ')[0]}
                    </button>
                  )
                })}
              </div>
            </Field>
            <Field label="Site / Location Note (optional)">
              <input className="input" value={locationNote} onChange={e => setLocationNote(e.target.value)} placeholder="e.g. Al Quoz Showroom / REMACH Site Visit" />
            </Field>
            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
              <Button onClick={() => setAssignModal(null)}>Cancel</Button>
              <Button
                variant="primary"
                disabled={assignBulk.isPending || !selShiftId || !selUserIds.length || !selDates.length}
                onClick={() => assignBulk.mutate()}
              >
                {assignBulk.isPending ? 'Assigning…' : `Assign ${selUserIds.length * selDates.length} Slot(s)`}
              </Button>
            </div>
          </div>
        </Modal>
      )}
    </div>
  )
}
