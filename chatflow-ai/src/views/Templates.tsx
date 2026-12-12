'use client'

import { useMemo, useState } from 'react'
import { useRouter, useSearchParams } from 'next/navigation'
import { Plus, CheckCircle, Clock, XCircle, FileText, Trash2, Send, RefreshCw, Edit, X, PauseCircle, type LucideIcon } from 'lucide-react'
import {
  useTemplates, useCreateTemplate, useUpdateTemplate, useSubmitTemplate, useSyncTemplate, useSyncAllTemplates, useDeleteTemplate, type TemplateInput,
} from '@/hooks/useTemplates'
import { useHasRole } from '@/store/auth.store'
import { toast } from '@/store/toast.store'
import { Button, Badge, EmptyState, ErrorText, Field, Loading, Modal, PageHeader, SearchInput, Tabs, confirmDialog, formatDate, Select } from '@/components/ui'
import { getErrorMessage } from '@/lib/api'
import type { Template, TemplateButton, TemplateCategory } from '@/types/api'

const STATUS: Record<string, { color: string; icon: LucideIcon; label: string }> = {
  DRAFT: { color: '#64748B', icon: FileText, label: 'Draft' },
  PENDING: { color: '#D97706', icon: Clock, label: 'In review' },
  APPROVED: { color: '#16A34A', icon: CheckCircle, label: 'Approved' },
  REJECTED: { color: '#DC2626', icon: XCircle, label: 'Rejected' },
  PAUSED: { color: '#D97706', icon: PauseCircle, label: 'Paused' },
  DISABLED: { color: '#94A3B8', icon: XCircle, label: 'Disabled' },
}

const LANGUAGES = ['en', 'en_US', 'en_GB', 'es', 'pt_BR', 'fr', 'de', 'it', 'ar', 'hi', 'ur', 'id', 'tr', 'ru', 'zh_CN']

type Form = TemplateInput
const emptyForm: Form = { name: '', category: 'UTILITY', language: 'en', headerText: '', body: '', bodyExamples: [], footer: '', buttons: [] }

function comp(t: Template, type: string) {
  return (t.components || []).find(c => String(c.type).toUpperCase() === type)
}

function varCount(text: string) {
  const nums = (text.match(/\{\{\s*(\d+)\s*\}\}/g) || []).map(m => Number(m.replace(/\D/g, '')))
  return nums.length ? Math.max(...nums) : 0
}

export default function Templates() {
  const router = useRouter()
  const params = useSearchParams()
  const canManage = useHasRole('MANAGER')
  const [category, setCategory] = useState('ALL')
  const [search, setSearch] = useState('')
  const [editing, setEditing] = useState<Template | 'new' | null>(params.get('new') === '1' ? 'new' : null)
  const { data, isLoading } = useTemplates({ limit: 100, ...(category !== 'ALL' ? { category } : {}) })
  const submit = useSubmitTemplate()
  const sync = useSyncTemplate()
  const syncAll = useSyncAllTemplates()
  const del = useDeleteTemplate()

  const templates = useMemo(() => {
    const rows = data?.data ?? []
    return search ? rows.filter(t => t.name.includes(search.toLowerCase().replace(/\s+/g, '_'))) : rows
  }, [data, search])

  const closeEditor = () => {
    setEditing(null)
    if (params.get('new')) router.replace('/templates')
  }

  return (
    <div className="page">
      <PageHeader
        title="Message templates"
        subtitle="WhatsApp requires approved templates to start conversations and send campaigns"
        actions={
          canManage && (
            <>
              <Button onClick={() => syncAll.mutate(undefined, { onSuccess: d => toast.success(d.updated ? `${d.updated} template(s) updated` : 'Statuses are up to date') })} loading={syncAll.isPending}>
                <RefreshCw size={15} /> Refresh statuses
              </Button>
              <Button variant="primary" onClick={() => setEditing('new')}><Plus size={15} /> New template</Button>
            </>
          )
        }
      />

      <div className="toolbar">
        <Tabs
          value={category}
          onChange={setCategory}
          items={['ALL', 'MARKETING', 'UTILITY', 'AUTHENTICATION'].map(c => ({ id: c, label: c === 'ALL' ? 'All' : c.charAt(0) + c.slice(1).toLowerCase() }))}
          ariaLabel="Template category"
        />
        <SearchInput value={search} onChange={setSearch} placeholder="Search templates" aria-label="Search templates" style={{ maxWidth: 320 }} />
      </div>

      {isLoading ? (
        <Loading />
      ) : !templates.length ? (
        <EmptyState
          icon={<FileText size={20} />}
          title={search ? 'No matching templates' : 'No templates yet'}
          description="Create a template, submit it to WhatsApp and use it once it's approved (usually within minutes to a few hours)."
          action={canManage ? <Button variant="primary" onClick={() => setEditing('new')}><Plus size={15} /> New template</Button> : undefined}
        />
      ) : (
        <div className="grid-cards">
          {templates.map(t => {
            const st = STATUS[t.status] || STATUS.DRAFT
            const Icon = st.icon
            return (
              <div key={t.id} className="card" style={{ display: 'flex', flexDirection: 'column' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8, padding: '14px 16px 12px', alignItems: 'flex-start' }}>
                  <div style={{ minWidth: 0 }}>
                    <div style={{ fontWeight: 600, fontSize: 13.5, fontFamily: 'var(--font-mono)', wordBreak: 'break-all' }}>{t.name}</div>
                    <div className="text-xs text-secondary" style={{ marginTop: 2 }}>{t.category.charAt(0) + t.category.slice(1).toLowerCase()} · {t.language} · {formatDate(t.updatedAt)}</div>
                  </div>
                  <Badge color={st.color}><Icon size={11} /> {st.label}</Badge>
                </div>
                <div style={{ padding: '0 16px', flex: 1 }}>
                  <TemplatePreview header={comp(t, 'HEADER')?.text} body={comp(t, 'BODY')?.text || ''} footer={comp(t, 'FOOTER')?.text} buttons={comp(t, 'BUTTONS')?.buttons || []} />
                  {t.status === 'REJECTED' && t.rejectionReason && (
                    <div className="callout callout-danger" style={{ marginTop: 10, fontSize: 12 }}>Rejected: {t.rejectionReason}</div>
                  )}
                </div>
                {canManage && (
                  <div className="card-footer" style={{ marginTop: 14, flexWrap: 'wrap' }}>
                    {['DRAFT', 'REJECTED'].includes(t.status) && (
                      <>
                        <Button size="sm" variant="primary" loading={submit.isPending && submit.variables === t.id} onClick={() => submit.mutate(t.id, { onSuccess: () => toast.success('Submitted to WhatsApp for review') })}>
                          <Send size={13} /> Submit
                        </Button>
                        <Button size="sm" onClick={() => setEditing(t)}><Edit size={13} /> Edit</Button>
                      </>
                    )}
                    {t.status === 'PENDING' && (
                      <Button size="sm" loading={sync.isPending && sync.variables === t.id} onClick={() => sync.mutate(t.id)}><RefreshCw size={13} /> Check status</Button>
                    )}
                    <button
                      type="button"
                      className="icon-btn"
                      style={{ marginLeft: 'auto', color: 'var(--danger)' }}
                      title="Delete"
                      aria-label="Delete template"
                      onClick={async () => {
                        const ok = await confirmDialog({ title: 'Delete template?', message: t.metaTemplateId ? 'It will also be deleted from your WhatsApp Business Account.' : undefined, confirmLabel: 'Delete', danger: true })
                        if (ok) del.mutate(t.id, { onSuccess: () => toast.success('Template deleted') })
                      }}
                    >
                      <Trash2 size={14} />
                    </button>
                  </div>
                )}
              </div>
            )
          })}
        </div>
      )}

      {editing && <TemplateEditor key={editing === 'new' ? 'new' : editing.id} template={editing} onClose={closeEditor} />}
    </div>
  )
}

function TemplatePreview({ header, body, footer, buttons }: { header?: string; body: string; footer?: string; buttons: TemplateButton[] }) {
  return (
    <div className="wa-preview">
      <div className="wa-bubble" style={{ justifySelf: 'stretch' }}>
        {header && <div className="wa-bubble-header">{header}</div>}
        {body || <span className="wa-placeholder">Your message…</span>}
        {footer && <div className="wa-bubble-footer">{footer}</div>}
      </div>
      {buttons.filter(b => b.text).map((b, i) => <div key={i} className="wa-button">{b.text}</div>)}
    </div>
  )
}

function formFrom(template: Template): Form {
  const body = comp(template, 'BODY')
  return {
    name: template.name,
    category: template.category,
    language: template.language,
    headerText: comp(template, 'HEADER')?.text || '',
    body: body?.text || '',
    bodyExamples: body?.example?.body_text?.[0] || [],
    footer: comp(template, 'FOOTER')?.text || '',
    buttons: comp(template, 'BUTTONS')?.buttons || [],
  }
}

function TemplateEditor({ template, onClose }: { template: Template | 'new'; onClose: () => void }) {
  const create = useCreateTemplate()
  const update = useUpdateTemplate()
  const submit = useSubmitTemplate()
  const [form, setForm] = useState<Form>(() => (template === 'new' ? emptyForm : formFrom(template)))
  const [error, setError] = useState<string | null>(null)
  const isNew = template === 'new'

  const count = varCount(form.body)
  const set = <K extends keyof Form>(k: K, v: Form[K]) => setForm(f => ({ ...f, [k]: v }))

  const save = async (andSubmit: boolean) => {
    setError(null)
    const payload = { ...form, bodyExamples: Array.from({ length: count }, (_, i) => form.bodyExamples[i] || '') }
    try {
      const saved = template === 'new' ? await create.mutateAsync(payload) : await update.mutateAsync({ id: template.id, ...payload })
      if (andSubmit) {
        await submit.mutateAsync(saved.id)
        toast.success('Template submitted for review')
      } else toast.success('Template saved as draft')
      onClose()
    } catch (err) {
      setError(getErrorMessage(err))
    }
  }

  const busy = create.isPending || update.isPending || submit.isPending
  const missingExamples = Array.from({ length: count }).some((_, i) => !form.bodyExamples[i]?.trim())

  return (
    <Modal
      open
      onClose={onClose}
      title={template === 'new' ? 'New template' : `Edit ${template.name}`}
      description="Templates are reviewed by WhatsApp before you can use them."
      width={820}
      footer={
        <>
          <Button onClick={onClose}>Cancel</Button>
          <Button onClick={() => save(false)} loading={busy} disabled={!form.name || !form.body}>Save draft</Button>
          <Button variant="primary" onClick={() => save(true)} loading={busy} disabled={!form.name || !form.body || missingExamples}>Save & submit</Button>
        </>
      }
    >
      <ErrorText>{error}</ErrorText>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 260px), 1fr))', gap: 24 }}>
        <div style={{ gridColumn: 'span 2', minWidth: 0 }}>
          <Field label="Name" hint="Lowercase letters, numbers and underscores only">
            <input className="input" value={form.name} disabled={!isNew} onChange={e => set('name', e.target.value.toLowerCase().replace(/[^a-z0-9_ ]/g, '').replace(/\s+/g, '_'))} placeholder="order_shipped" maxLength={512} />
          </Field>
          <div className="form-row">
            <Field label="Category" hint={form.category === 'MARKETING' ? 'Promotions & offers' : form.category === 'UTILITY' ? 'Order & account updates' : 'One-time passcodes'}>
              <Select className="input" value={form.category} onChange={e => set('category', e.target.value as TemplateCategory)}>
                <option value="UTILITY">Utility</option>
                <option value="MARKETING">Marketing</option>
                <option value="AUTHENTICATION">Authentication</option>
              </Select>
            </Field>
            <Field label="Language">
              <Select className="input" value={form.language} onChange={e => set('language', e.target.value)} disabled={!isNew}>
                {LANGUAGES.map(l => <option key={l} value={l}>{l}</option>)}
              </Select>
            </Field>
          </div>
          <Field label="Header (optional)" hint="Max 60 characters">
            <input className="input" value={form.headerText} onChange={e => set('headerText', e.target.value)} maxLength={60} />
          </Field>
          <Field label="Body" hint="Use {{1}}, {{2}}… for personalised values. Max 1024 characters.">
            <textarea className="input" rows={5} value={form.body} onChange={e => set('body', e.target.value)} maxLength={1024} placeholder="Hi {{1}}, your order {{2}} has shipped and will arrive soon." />
          </Field>
          {count > 0 && (
            <div className="callout field" style={{ display: 'grid', gap: 8 }}>
              <div className="label" style={{ marginBottom: 0 }}>Sample values <span className="text-secondary" style={{ fontWeight: 400 }}>· required by WhatsApp review</span></div>
              {Array.from({ length: count }).map((_, i) => (
                <input
                  key={i}
                  className="input"
                  placeholder={`Example for {{${i + 1}}}`}
                  value={form.bodyExamples[i] || ''}
                  onChange={e => set('bodyExamples', Array.from({ length: count }, (_, j) => (j === i ? e.target.value : form.bodyExamples[j] || '')))}
                />
              ))}
            </div>
          )}
          <Field label="Footer (optional)" hint="Max 60 characters, no variables">
            <input className="input" value={form.footer} onChange={e => set('footer', e.target.value)} maxLength={60} placeholder="Reply STOP to unsubscribe" />
          </Field>
          <div className="label">Buttons <span className="text-secondary" style={{ fontWeight: 400 }}>(optional, up to 3)</span></div>
          {form.buttons.map((b, i) => (
            <div key={i} style={{ display: 'flex', gap: 6, marginBottom: 6, flexWrap: 'wrap' }}>
              <Select className="input" style={{ width: 140 }} value={b.type} onChange={e => set('buttons', form.buttons.map((x, j) => (j === i ? { ...x, type: e.target.value as TemplateButton['type'] } : x)))}>
                <option value="QUICK_REPLY">Quick reply</option>
                <option value="URL">Website</option>
                <option value="PHONE_NUMBER">Call</option>
              </Select>
              <input className="input" style={{ flex: 1, minWidth: 120 }} placeholder="Label" maxLength={25} value={b.text} onChange={e => set('buttons', form.buttons.map((x, j) => (j === i ? { ...x, text: e.target.value } : x)))} />
              {b.type === 'URL' && <input className="input" style={{ flex: 1, minWidth: 160 }} placeholder="https://…" value={b.url || ''} onChange={e => set('buttons', form.buttons.map((x, j) => (j === i ? { ...x, url: e.target.value } : x)))} />}
              {b.type === 'PHONE_NUMBER' && <input className="input" style={{ flex: 1, minWidth: 160 }} placeholder="+14155550100" value={b.phone_number || ''} onChange={e => set('buttons', form.buttons.map((x, j) => (j === i ? { ...x, phone_number: e.target.value } : x)))} />}
              <button type="button" className="icon-btn" style={{ marginTop: 2 }} aria-label="Remove button" onClick={() => set('buttons', form.buttons.filter((_, j) => j !== i))}><X size={14} /></button>
            </div>
          ))}
          {form.buttons.length < 3 && (
            <Button size="sm" onClick={() => set('buttons', [...form.buttons, { type: 'QUICK_REPLY', text: '' }])}><Plus size={13} /> Add button</Button>
          )}
        </div>
        <div>
          <div style={{ position: 'sticky', top: 0 }}>
            <div className="label">Preview</div>
            <TemplatePreview
              header={form.headerText}
              body={form.body.replace(/\{\{\s*(\d+)\s*\}\}/g, (m, n) => form.bodyExamples[Number(n) - 1] || m)}
              footer={form.footer}
              buttons={form.buttons}
            />
            <div className="hint">Sample values replace the variables in this preview.</div>
          </div>
        </div>
      </div>
    </Modal>
  )
}
