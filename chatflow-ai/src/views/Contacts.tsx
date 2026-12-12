'use client'

import { useEffect, useMemo, useRef, useState, type ChangeEvent } from 'react'
import Link from 'next/link'
import { useRouter, useSearchParams } from 'next/navigation'
import { Plus, Download, Upload, Trash2, Edit, X, Users, Tag, MessageSquare, Briefcase, FileUp, FileText } from 'lucide-react'
import {
  useContacts, useContact, useContactTags, useCreateContact, useUpdateContact, useDeleteContact,
  useBulkDeleteContacts, useBulkTagContacts, useImportContacts, exportContactsCsv, type ContactInput,
} from '@/hooks/useContacts'
import { useStartConversation } from '@/hooks/useConversations'
import { useHasRole } from '@/store/auth.store'
import { toast } from '@/store/toast.store'
import TemplateSender from '@/components/TemplateSender'
import {
  Avatar, Button, Badge, EmptyState, ErrorText, Field, Loading, Modal, PageHeader, Pagination, SearchInput, confirmDialog, promptDialog,
  formatPhone, formatDate, formatDateTime, Select } from '@/components/ui'
import { getErrorMessage } from '@/lib/api'
import type { Contact, ImportResult } from '@/types/api'

type Form = {
  phone: string
  name: string
  company: string
  email: string
  city: string
  country: string
  trn: string
  address: string
  website: string
  industry: string
  customerType: string
  customerCategory: string
  creditTerms: string
  paymentTerms: string
  tags: string
  notes: string
  subscribed: boolean
}
const emptyForm: Form = {
  phone: '',
  name: '',
  company: '',
  email: '',
  city: '',
  country: '',
  trn: '',
  address: '',
  website: '',
  industry: '',
  customerType: 'COMPANY',
  customerCategory: '',
  creditTerms: '',
  paymentTerms: '',
  tags: '',
  notes: '',
  subscribed: true,
}

// Muted palette; Badge tints these with a hex alpha, so they must stay hex
const TAG_COLORS = ['#2563EB', '#7C3AED', '#0891B2', '#059669', '#D97706', '#DB2777', '#4F46E5', '#64748B']
function tagColor(tag: string) {
  let h = 0
  for (let i = 0; i < tag.length; i++) h = tag.charCodeAt(i) + ((h << 5) - h)
  return TAG_COLORS[Math.abs(h) % TAG_COLORS.length]
}

function displayName(c: Contact) {
  if (c.name?.trim()) return c.name
  if (c.phone) return formatPhone(c.phone)
  const ig = c.identities?.find(i => i.username)
  return ig?.username ? `@${ig.username}` : 'Unnamed contact'
}

function useDebounced<T>(value: T, ms = 300) {
  const [v, setV] = useState(value)
  useEffect(() => {
    const t = setTimeout(() => setV(value), ms)
    return () => clearTimeout(t)
  }, [value, ms])
  return v
}

export default function Contacts() {
  const router = useRouter()
  const params = useSearchParams()
  const isManager = useHasRole('MANAGER')
  const [search, setSearch] = useState('')
  const debouncedSearch = useDebounced(search.trim())
  const [tag, setTag] = useState('')
  const [subscribed, setSubscribed] = useState('')
  const [selected, setSelected] = useState<string[]>([])
  const [editing, setEditing] = useState<Contact | 'new' | null>(params.get('new') === '1' ? 'new' : null)
  const [importOpen, setImportOpen] = useState(false)
  const [exporting, setExporting] = useState(false)
  const openId = params.get('open')

  const filters = useMemo(
    () => ({ search: debouncedSearch || undefined, tag: tag || undefined, subscribed: subscribed || undefined }),
    [debouncedSearch, tag, subscribed],
  )
  // The page belongs to the filters it was chosen for; new filters start again at page 1
  const filterKey = JSON.stringify(filters)
  const [paging, setPaging] = useState({ filterKey, page: 1 })
  const page = paging.filterKey === filterKey ? paging.page : 1
  const setPage = (p: number) => setPaging({ filterKey, page: p })
  const { data, isLoading, isFetching } = useContacts({ ...filters, page, limit: 25 })
  const { data: tags = [] } = useContactTags()
  const deleteContact = useDeleteContact()
  const bulkDelete = useBulkDeleteContacts()
  const bulkTag = useBulkTagContacts()

  const contacts = data?.data ?? []
  const total = data?.total ?? 0
  const totalPages = data?.totalPages ?? 1
  const allOnPageSelected = contacts.length > 0 && contacts.every(c => selected.includes(c.id))

  const setOpen = (id: string | null) => {
    const sp = new URLSearchParams(Array.from(params.entries()))
    if (id) sp.set('open', id)
    else sp.delete('open')
    sp.delete('new')
    router.replace(`/contacts${sp.toString() ? `?${sp}` : ''}`, { scroll: false })
  }

  const handleDelete = async (c: Contact) => {
    const ok = await confirmDialog({
      title: 'Delete contact?',
      message: `${displayName(c)} and all of their conversation history will be permanently deleted.`,
      confirmLabel: 'Delete',
      danger: true,
    })
    if (!ok) return
    deleteContact.mutate(c.id, {
      onSuccess: () => {
        toast.success('Contact deleted')
        setSelected(prev => prev.filter(x => x !== c.id))
        if (openId === c.id) setOpen(null)
      },
    })
  }

  const handleBulkDelete = async () => {
    const ok = await confirmDialog({
      title: `Delete ${selected.length} contacts?`,
      message: 'Their conversation history will also be deleted. This cannot be undone.',
      confirmLabel: 'Delete',
      danger: true,
    })
    if (!ok) return
    bulkDelete.mutate(selected, {
      onSuccess: d => {
        toast.success(d?.message || 'Contacts deleted')
        setSelected([])
      },
    })
  }

  const handleBulkTag = async () => {
    const value = await promptDialog({ title: `Tag ${selected.length} contacts`, label: 'Tags to add (comma separated)', placeholder: 'vip, newsletter', confirmLabel: 'Add tags' })
    if (!value) return
    bulkTag.mutate({ ids: selected, add: value.split(',').map(t => t.trim()).filter(Boolean) }, { onSuccess: d => toast.success(d?.message || 'Tags added') })
  }

  const handleExport = async () => {
    setExporting(true)
    try {
      await exportContactsCsv(filters)
    } catch (err) {
      toast.error(err, 'Export failed')
    } finally {
      setExporting(false)
    }
  }

  return (
    <div className="page">
      <PageHeader
        title="Contacts"
        subtitle={isLoading ? 'Loading…' : `${total.toLocaleString()} contact${total === 1 ? '' : 's'}${tag || subscribed || debouncedSearch ? ' match your filters' : ''}`}
        actions={
          <>
            {isManager && (
              <>
                <Button onClick={handleExport} loading={exporting}><Download size={15} /> Export CSV</Button>
                <Button onClick={() => setImportOpen(true)}><Upload size={15} /> Import</Button>
              </>
            )}
            <Button variant="primary" onClick={() => setEditing('new')}><Plus size={15} /> Add contact</Button>
          </>
        }
      />

      <div className="toolbar">
        <SearchInput value={search} onChange={setSearch} placeholder="Search by name, phone or email…" aria-label="Search contacts" />
        <Select className="input" value={tag} onChange={e => setTag(e.target.value)} aria-label="Filter by tag">
          <option value="">All tags</option>
          {tags.map(t => <option key={t.tag} value={t.tag}>{t.tag} ({t.count})</option>)}
        </Select>
        <Select className="input" value={subscribed} onChange={e => setSubscribed(e.target.value)} aria-label="Filter by subscription">
          <option value="">All contacts</option>
          <option value="true">Subscribed</option>
          <option value="false">Opted out</option>
        </Select>
      </div>

      {selected.length > 0 && (
        <div className="bulk-bar" role="region" aria-label="Bulk actions">
          <span className="text-sm" style={{ fontWeight: 600, marginRight: 4 }}>{selected.length} selected</span>
          <Button size="sm" onClick={handleBulkTag} loading={bulkTag.isPending}><Tag size={13} /> Add tags</Button>
          {isManager && <Button size="sm" variant="danger" onClick={handleBulkDelete} loading={bulkDelete.isPending}><Trash2 size={13} /> Delete</Button>}
          <Button size="sm" variant="ghost" onClick={() => setSelected([])} style={{ marginLeft: 'auto' }}>Clear selection</Button>
        </div>
      )}

      {isLoading ? (
        <Loading />
      ) : contacts.length === 0 ? (
        <EmptyState
          icon={<Users size={20} />}
          title={debouncedSearch || tag || subscribed ? 'No contacts match your filters' : 'No contacts yet'}
          description={debouncedSearch || tag || subscribed ? 'Try a different search or clear the filters.' : 'Add contacts one by one or import a CSV. Customers who message you are added automatically.'}
          action={!debouncedSearch && !tag && !subscribed ? <Button variant="primary" onClick={() => setEditing('new')}><Plus size={15} /> Add contact</Button> : undefined}
        />
      ) : (
        <div className="card" style={{ overflow: 'hidden', opacity: isFetching ? 0.75 : 1, transition: 'opacity .15s' }}>
          <div className="table-wrap">
            <table className="table">
              <thead>
                <tr>
                  <th style={{ width: 44 }}>
                    <input
                      type="checkbox"
                      aria-label="Select all on page"
                      checked={allOnPageSelected}
                      onChange={() =>
                        setSelected(prev =>
                          allOnPageSelected ? prev.filter(id => !contacts.some(c => c.id === id)) : [...new Set([...prev, ...contacts.map(c => c.id)])],
                        )
                      }
                    />
                  </th>
                  <th>Name</th>
                  <th className="hide-mobile">Phone</th>
                  <th className="hide-mobile">Email</th>
                  <th className="hide-mobile">Tags</th>
                  <th className="hide-mobile">Status</th>
                  <th className="hide-mobile">Added</th>
                  <th style={{ width: 84 }}><span className="sr-only">Actions</span></th>
                </tr>
              </thead>
              <tbody>
                {contacts.map(c => (
                  <tr key={c.id} style={{ cursor: 'pointer' }} onClick={() => setOpen(c.id)}>
                    <td onClick={e => e.stopPropagation()}>
                      <input
                        type="checkbox"
                        aria-label={`Select ${displayName(c)}`}
                        checked={selected.includes(c.id)}
                        onChange={() => setSelected(prev => (prev.includes(c.id) ? prev.filter(x => x !== c.id) : [...prev, c.id]))}
                      />
                    </td>
                    <td>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 10, minWidth: 0 }}>
                        <Avatar name={displayName(c)} seed={c.id} size={30} />
                        <div style={{ minWidth: 0, flex: 1 }}>
                          <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                            <span className="truncate" style={{ fontWeight: 500, maxWidth: 180 }} title={displayName(c)}>{displayName(c)}</span>
                            <Link
                              href={`/quotations?contactId=${c.id}`}
                              onClick={e => e.stopPropagation()}
                              className="btn btn-secondary btn-sm"
                              style={{ padding: '2px 7px', height: 22, fontSize: 11 }}
                              title="Make a Quotation"
                              aria-label="Make a Quotation"
                            >
                              <FileText size={11} /> <span className="hide-mobile">Quotation</span>
                            </Link>
                          </div>
                          {c.company && <div className="text-xs text-secondary truncate" style={{ maxWidth: 180 }}>{c.company}</div>}
                          {c.phone && c.name && <div className="text-xs text-tertiary tabular show-mobile">{formatPhone(c.phone)}</div>}
                        </div>
                      </div>
                    </td>
                    <td className="tabular hide-mobile" style={{ whiteSpace: 'nowrap' }}>{c.phone ? formatPhone(c.phone) : <span className="text-tertiary">—</span>}</td>
                    <td className="hide-mobile" style={{ color: 'var(--text-secondary)' }}>{c.email || '—'}</td>
                    <td className="hide-mobile">
                      <div style={{ display: 'flex', gap: 4, flexWrap: 'wrap' }}>
                        {c.tags.slice(0, 3).map(t => <Badge key={t} color={tagColor(t)}>{t}</Badge>)}
                        {c.tags.length > 3 && <Badge>+{c.tags.length - 3}</Badge>}
                        {!c.tags.length && <span className="text-tertiary">—</span>}
                      </div>
                    </td>
                    <td className="hide-mobile">{c.subscribed ? <Badge color="#16A34A" dot>Subscribed</Badge> : <Badge color="#DC2626" dot>Opted out</Badge>}</td>
                    <td className="hide-mobile" style={{ color: 'var(--text-secondary)', whiteSpace: 'nowrap' }}>{formatDate(c.createdAt)}</td>
                    <td onClick={e => e.stopPropagation()}>
                      <div className="table-actions">
                        <button type="button" className="icon-btn" title="Edit" aria-label="Edit" onClick={() => setEditing(c)}><Edit size={14} /></button>
                        {isManager && (
                          <button type="button" className="icon-btn" title="Delete" aria-label="Delete" onClick={() => handleDelete(c)} style={{ color: 'var(--danger)' }}>
                            <Trash2 size={14} />
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <Pagination
            page={page}
            totalPages={totalPages}
            onChange={setPage}
            summary={<span className="tabular">Showing {((page - 1) * 25 + 1).toLocaleString()}–{Math.min(page * 25, total).toLocaleString()} of {total.toLocaleString()}</span>}
          />
        </div>
      )}

      {editing && (
        <ContactForm
          key={editing === 'new' ? 'new' : editing.id}
          contact={editing}
          onClose={() => {
            setEditing(null)
            if (params.get('new')) router.replace('/contacts')
          }}
        />
      )}
      {importOpen && <ImportModal onClose={() => setImportOpen(false)} />}
      {openId && <ContactDrawer id={openId} onClose={() => setOpen(null)} onEdit={c => setEditing(c)} onDelete={handleDelete} canDelete={isManager} />}
    </div>
  )
}

function formFrom(contact: Contact): Form {
  return {
    phone: contact.phone ? `+${contact.phone}` : '',
    name: contact.name || '',
    company: contact.company || '',
    email: contact.email || '',
    city: contact.city || '',
    country: contact.country || '',
    trn: contact.trn || '',
    address: contact.address || '',
    website: contact.website || '',
    industry: contact.industry || '',
    customerType: contact.customerType || 'COMPANY',
    customerCategory: contact.customerCategory || '',
    creditTerms: contact.creditTerms || '',
    paymentTerms: contact.paymentTerms || '',
    tags: (contact.tags || []).join(', '),
    notes: contact.notes || '',
    subscribed: contact.subscribed,
  }
}

function ContactForm({ contact, onClose }: { contact: Contact | 'new'; onClose: () => void }) {
  const create = useCreateContact()
  const update = useUpdateContact()
  const [form, setForm] = useState<Form>(() => (contact === 'new' ? emptyForm : formFrom(contact)))
  const [error, setError] = useState<string | null>(null)
  const isNew = contact === 'new'

  const set = (k: keyof Form) => (e: ChangeEvent<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>) => {
    const t = e.target
    setForm(f => ({ ...f, [k]: t instanceof HTMLInputElement && t.type === 'checkbox' ? t.checked : t.value }))
  }
  const phoneRequired = contact === 'new' || !!contact.phone

  const submit = () => {
    setError(null)
    const payload: ContactInput = {
      name: form.name,
      company: form.company,
      email: form.email,
      city: form.city,
      country: form.country,
      trn: form.trn.trim() || null,
      address: form.address.trim() || null,
      website: form.website.trim() || null,
      industry: form.industry || null,
      customerType: form.customerType || 'COMPANY',
      customerCategory: form.customerCategory || null,
      creditTerms: form.creditTerms || null,
      paymentTerms: form.paymentTerms || null,
      notes: form.notes,
      tags: form.tags.split(',').map(t => t.trim()).filter(Boolean),
      subscribed: form.subscribed,
    }
    if (form.phone.trim() || phoneRequired) payload.phone = form.phone
    const opts = {
      onSuccess: () => {
        toast.success(isNew ? 'Contact added' : 'Contact updated')
        onClose()
      },
      onError: (err: unknown) => setError(getErrorMessage(err)),
    }
    if (contact === 'new') create.mutate(payload, opts)
    else update.mutate({ id: contact.id, ...payload }, opts)
  }

  return (
    <Modal
      open
      onClose={onClose}
      title={isNew ? 'Add contact' : 'Edit contact'}
      description={isNew ? 'Customers who message you are added automatically.' : undefined}
      footer={
        <>
          <Button onClick={onClose}>Cancel</Button>
          <Button variant="primary" onClick={submit} loading={create.isPending || update.isPending} disabled={phoneRequired && !form.phone.trim()}>
            {isNew ? 'Add contact' : 'Save changes'}
          </Button>
        </>
      }
    >
      <div onKeyDown={e => e.key === 'Enter' && (e.target as HTMLElement).tagName === 'INPUT' && submit()}>
        <ErrorText>{error}</ErrorText>
        <div className="form-row">
          <Field label={`Phone number${phoneRequired ? ' *' : ''}`} hint="Include country code (+971 / +968 / +92)">
            <input className="input" type="tel" value={form.phone} onChange={set('phone')} placeholder="+971 50 123 4567" autoFocus={isNew} />
          </Field>
          <Field label="Customer Type">
            <Select className="input" value={form.customerType} onChange={set('customerType')}>
              <option value="COMPANY">Company</option>
              <option value="INDIVIDUAL">Individual</option>
            </Select>
          </Field>
        </div>
        <div className="form-row">
          <Field label="Contact Name"><input className="input" value={form.name} onChange={set('name')} maxLength={120} /></Field>
          <Field label="Company Name"><input className="input" value={form.company} onChange={set('company')} maxLength={160} placeholder="e.g. Al-Noor Engineering LLC" /></Field>
        </div>
        <div className="form-row">
          <Field label="Email"><input className="input" type="email" value={form.email} onChange={set('email')} /></Field>
          <Field label="Tax Registration # (TRN)"><input className="input" value={form.trn} onChange={set('trn')} placeholder="100456789000003" /></Field>
        </div>
        <div className="form-row">
          <Field label="Customer Category">
            <Select className="input" value={form.customerCategory} onChange={set('customerCategory')}>
              <option value="">Select category…</option>
              <option value="END_USER">End User</option>
              <option value="DEALER">Dealer</option>
              <option value="DISTRIBUTOR">Distributor</option>
            </Select>
          </Field>
          <Field label="Industry">
            <Select className="input" value={form.industry} onChange={set('industry')}>
              <option value="">Select industry…</option>
              <option value="Woodworking">Woodworking</option>
              <option value="Furniture">Furniture</option>
              <option value="Construction">Construction</option>
              <option value="Interiors">Interiors</option>
              <option value="Trading">Trading</option>
              <option value="Manufacturing">Manufacturing</option>
              <option value="Other">Other</option>
            </Select>
          </Field>
        </div>
        <div className="form-row">
          <Field label="Credit Terms">
            <Select className="input" value={form.creditTerms} onChange={set('creditTerms')}>
              <option value="">Default / None</option>
              <option value="Cash">Cash</option>
              <option value="15 Days">15 Days</option>
              <option value="30 Days">30 Days</option>
              <option value="60 Days">60 Days</option>
            </Select>
          </Field>
          <Field label="Payment Terms">
            <Select className="input" value={form.paymentTerms} onChange={set('paymentTerms')}>
              <option value="">Default / None</option>
              <option value="Advance">100% Advance</option>
              <option value="50% Advance, 50% On Delivery">50% Advance, 50% On Delivery</option>
              <option value="On Delivery">On Delivery</option>
              <option value="Credit">Credit</option>
            </Select>
          </Field>
        </div>
        <div className="form-row">
          <Field label="City"><input className="input" value={form.city} onChange={set('city')} /></Field>
          <Field label="Country"><input className="input" value={form.country} onChange={set('country')} /></Field>
        </div>
        <div className="form-row">
          <Field label="Address"><input className="input" value={form.address} onChange={set('address')} placeholder="Street / Industrial Area" /></Field>
          <Field label="Website"><input className="input" value={form.website} onChange={set('website')} placeholder="https://company.com" /></Field>
        </div>
        <Field label="Tags" hint="Comma separated"><input className="input" value={form.tags} onChange={set('tags')} placeholder="vip, newsletter" /></Field>
        <Field label="Notes"><textarea className="input" value={form.notes} onChange={set('notes')} rows={3} /></Field>
        <label className="check">
          <input type="checkbox" checked={form.subscribed} onChange={set('subscribed')} />
          <span>Subscribed to marketing messages<span className="hint" style={{ display: 'block', marginTop: 2 }}>Only tick this if the contact has given consent.</span></span>
        </label>
      </div>
    </Modal>
  )
}

// Mounted only while open, so every import starts from a clean form
function ImportModal({ onClose }: { onClose: () => void }) {
  const importContacts = useImportContacts()
  const fileRef = useRef<HTMLInputElement>(null)
  const [file, setFile] = useState<File | null>(null)
  const [tags, setTags] = useState('')
  const [updateExisting, setUpdateExisting] = useState(false)
  const [result, setResult] = useState<ImportResult | null>(null)

  const sample = 'name,phone,email,tags\nJane Doe,+14155550100,jane@example.com,vip;newsletter\n'

  return (
    <Modal
      open
      onClose={onClose}
      title="Import contacts"
      description="Upload a CSV file with one contact per row."
      footer={
        result ? (
          <Button variant="primary" onClick={onClose}>Done</Button>
        ) : (
          <>
            <Button onClick={onClose}>Cancel</Button>
            <Button
              variant="primary"
              disabled={!file}
              loading={importContacts.isPending}
              onClick={() => file && importContacts.mutate({ file, tags, updateExisting }, { onSuccess: setResult })}
            >
              Import
            </Button>
          </>
        )
      }
    >
      {result ? (
        <div>
          <div className="callout callout-success" style={{ marginBottom: 16 }}>{result.message}</div>
          {!result.queued && (
            <div>
              <div className="kv"><span className="kv-k">New contacts</span><span className="kv-v tabular">{result.created ?? 0}</span></div>
              <div className="kv"><span className="kv-k">Existing contacts updated</span><span className="kv-v tabular">{result.updated ?? 0}</span></div>
              <div className="kv"><span className="kv-k">Rows skipped (missing or invalid phone, duplicates)</span><span className="kv-v tabular">{(result.skipped || 0) + (result.invalid || 0)}</span></div>
            </div>
          )}
        </div>
      ) : (
        <>
          <p className="text-sm text-secondary" style={{ lineHeight: 1.6, marginBottom: 16 }}>
            Upload a CSV with a header row. Recognised columns: <strong>phone</strong> (required, with country code), name, email, city, country and tags
            (separated by <code>;</code> or <code>,</code>). Only import people who agreed to receive messages from you.{' '}
            <a href={`data:text/csv;charset=utf-8,${encodeURIComponent(sample)}`} download="contacts-sample.csv" className="link">Download a sample</a>
          </p>
          <input ref={fileRef} type="file" accept=".csv,text/csv" style={{ display: 'none' }} onChange={e => setFile(e.target.files?.[0] || null)} />
          <Field label="CSV file">
            <button
              type="button"
              onClick={() => fileRef.current?.click()}
              style={{ width: '100%', padding: '20px 16px', border: '1px dashed var(--border-strong)', borderRadius: 'var(--radius)', background: 'var(--muted)', display: 'grid', justifyItems: 'center', gap: 6, color: 'var(--text-secondary)', fontSize: 13 }}
            >
              <FileUp size={20} color="var(--icon-color)" />
              {file ? <span style={{ color: 'var(--text-primary)', fontWeight: 500 }}>{file.name} · {Math.ceil(file.size / 1024)} KB</span> : <span>Choose a CSV file <span className="text-tertiary">(max 10 MB)</span></span>}
            </button>
          </Field>
          <Field label="Add tags to every imported contact" hint="Optional, comma separated">
            <input className="input" value={tags} onChange={e => setTags(e.target.value)} placeholder="imported-oct" />
          </Field>
          <label className="check">
            <input type="checkbox" checked={updateExisting} onChange={e => setUpdateExisting(e.target.checked)} />
            Update name/email of contacts that already exist
          </label>
        </>
      )}
    </Modal>
  )
}

function ContactDrawer({
  id,
  onClose,
  onEdit,
  onDelete,
  canDelete,
}: {
  id: string
  onClose: () => void
  onEdit: (c: Contact) => void
  onDelete: (c: Contact) => void
  canDelete: boolean
}) {
  const router = useRouter()
  const { data: c, isLoading, isError } = useContact(id)
  const start = useStartConversation()
  const [templateOpen, setTemplateOpen] = useState(false)
  const [tab, setTab] = useState<'details' | 'conversations' | 'leads'>('details')

  const openConversation = () => {
    const open = (c?.conversations || []).find(cv => cv.channel === 'whatsapp') || c?.conversations?.[0]
    if (open) router.push(`/inbox?c=${open.id}`)
    else setTemplateOpen(true)
  }

  return (
    <>
      <div className="drawer-backdrop" onClick={onClose} />
      <aside role="dialog" aria-modal="true" aria-label="Contact details" className="drawer" style={{ width: 'min(460px, 100vw)' }}>
        <div className="drawer-header">
          <span className="card-title">Contact</span>
          <button type="button" aria-label="Close" onClick={onClose} className="icon-btn"><X size={16} /></button>
        </div>
        {isLoading ? (
          <Loading />
        ) : isError || !c ? (
          <div className="text-sm text-secondary" style={{ padding: 20 }}>Contact not found.</div>
        ) : (
          <div style={{ padding: 20 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 14, marginBottom: 16 }}>
              <Avatar name={displayName(c)} seed={c.id} size={52} />
              <div style={{ minWidth: 0 }}>
                <div className="truncate" style={{ fontSize: 17, fontWeight: 600 }}>{displayName(c)}</div>
                <div className="text-sm text-secondary tabular">{c.phone ? formatPhone(c.phone) : 'No phone number'}</div>
              </div>
            </div>
            <div style={{ display: 'flex', gap: 8, marginBottom: 18, flexWrap: 'wrap' }}>
              {c.phone && (
                <Button variant="primary" size="sm" onClick={openConversation} disabled={!c.subscribed && !c.conversations?.length}>
                  <MessageSquare size={14} /> Message
                </Button>
              )}
              <Button size="sm" onClick={() => onEdit(c)}><Edit size={14} /> Edit</Button>
              <Link href={`/quotations?contactId=${c.id}`} className="btn btn-primary btn-sm"><FileText size={14} /> Make a Quotation</Link>
              <Link href={`/crm?tab=leads&contact=${c.id}`} className="btn btn-secondary btn-sm"><Briefcase size={14} /> Add lead</Link>
              {canDelete && <Button size="sm" variant="ghost" onClick={() => onDelete(c)} style={{ color: 'var(--danger)', marginLeft: 'auto' }}><Trash2 size={14} /> Delete</Button>}
            </div>
            <div role="tablist" className="tabs-line" style={{ marginBottom: 12 }}>
              {([['details', 'Details'], ['conversations', `Conversations (${c.conversations?.length ?? 0})`], ['leads', `Leads (${c.leads?.length ?? 0})`]] as const).map(([id, label]) => (
                <button key={id} type="button" role="tab" className="tab-line" aria-selected={tab === id} onClick={() => setTab(id)}>{label}</button>
              ))}
            </div>
            {tab === 'details' && (
            <>
            {[
              ['Company', c.company || '—'],
              ['Customer Type', c.customerType === 'INDIVIDUAL' ? 'Individual' : 'Company'],
              ['Category', c.customerCategory ? c.customerCategory.replace(/_/g, ' ') : '—'],
              ['Industry', c.industry || '—'],
              ['TRN', c.trn || '—'],
              ['Credit Terms', c.creditTerms || '—'],
              ['Payment Terms', c.paymentTerms || '—'],
              ['Email', c.email || '—'],
              ['Website', c.website || '—'],
              ['Address', c.address || '—'],
              ['Location', [c.city, c.country].filter(Boolean).join(', ') || '—'],
              ['Marketing', c.subscribed ? 'Subscribed' : 'Opted out'],
              ['Last seen', c.lastSeenAt ? formatDateTime(c.lastSeenAt) : '—'],
              ['Added', formatDateTime(c.createdAt)],
              ['Channels', (c.identities || []).map(i => i.channel.charAt(0) + i.channel.slice(1).toLowerCase()).join(', ') || '—'],
            ].map(([label, value]) => (
              <div key={label} className="kv">
                <span className="kv-k">{label}</span>
                <span className="kv-v">{value}</span>
              </div>
            ))}
            {c.tags?.length > 0 && (
              <div style={{ marginTop: 16 }}>
                <div className="eyebrow" style={{ marginBottom: 8 }}>Tags</div>
                <div style={{ display: 'flex', gap: 4, flexWrap: 'wrap' }}>
                  {c.tags.map(t => <Badge key={t} color={tagColor(t)}>{t}</Badge>)}
                </div>
              </div>
            )}
            {c.notes && (
              <div style={{ marginTop: 16 }}>
                <div className="eyebrow" style={{ marginBottom: 8 }}>Notes</div>
                <p className="callout" style={{ whiteSpace: 'pre-wrap', color: 'var(--text-primary)' }}>{c.notes}</p>
              </div>
            )}
            </>
            )}

            {tab === 'conversations' && (
              <div className="card">
                {!c.conversations?.length && <div className="text-sm text-secondary" style={{ padding: 16 }}>No conversations yet.</div>}
                {(c.conversations || []).map(cv => (
                  <Link key={cv.id} href={`/inbox?c=${cv.id}`} className="list-row" style={{ color: 'var(--text-primary)', display: 'grid', gap: 2 }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8, fontSize: 13 }}>
                      <span style={{ fontWeight: 500, textTransform: 'capitalize' }}>{cv.channel}</span>
                      <Badge color={cv.status === 'OPEN' ? '#16A34A' : '#64748B'}>{cv.status.charAt(0) + cv.status.slice(1).toLowerCase()}</Badge>
                    </div>
                    <div className="truncate text-xs text-secondary">{cv.lastMessageText || 'No messages'}</div>
                  </Link>
                ))}
              </div>
            )}

            {tab === 'leads' && (
              <div className="card">
                {!c.leads?.length && <div className="text-sm text-secondary" style={{ padding: 16 }}>No leads linked to this contact.</div>}
                {(c.leads || []).map(l => (
                  <Link key={l.id} href="/crm?tab=leads" className="list-row" style={{ color: 'var(--text-primary)', justifyContent: 'space-between', fontSize: 13 }}>
                    <span className="truncate" style={{ fontWeight: 500 }}>{l.title}</span>
                    <Badge>{l.status.charAt(0) + l.status.slice(1).toLowerCase()}</Badge>
                  </Link>
                ))}
              </div>
            )}
          </div>
        )}
      </aside>
      <TemplateSender
        open={templateOpen}
        onClose={() => setTemplateOpen(false)}
        contactName={c?.name}
        sending={start.isPending}
        title="Start WhatsApp conversation"
        onSend={(templateId, variables) =>
          start.mutate({ contactId: id, templateId, variables }, { onSuccess: res => router.push(`/inbox?c=${res.conversationId}`) })
        }
      />
    </>
  )
}
