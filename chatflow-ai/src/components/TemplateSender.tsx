'use client'

import { useMemo, useState } from 'react'
import Link from 'next/link'
import { useApprovedTemplates, templateBody, templateVariableCount } from '@/hooks/useTemplates'
import { Button, Field, Loading, Modal, Select } from './ui'

type Props = {
  open: boolean
  onClose: () => void
  onSend: (templateId: string, variables: string[]) => void
  sending?: boolean
  contactName?: string | null
  title?: string
}

/** Picks an approved template and collects its variables. Starts fresh each time it opens. */
export default function TemplateSender(props: Props) {
  return props.open ? <TemplateSenderDialog {...props} /> : null
}

function TemplateSenderDialog({ onClose, onSend, sending, contactName, title = 'Send template' }: Props) {
  const { data, isLoading } = useApprovedTemplates()
  const templates = data?.data ?? []
  const [templateId, setTemplateId] = useState('')
  const [vars, setVars] = useState<string[]>([])
  const template = templates.find(t => t.id === templateId)

  const chooseTemplate = (id: string) => {
    setTemplateId(id)
    const count = templateVariableCount(templates.find(t => t.id === id))
    setVars(Array.from({ length: count }, (_, i) => (i === 0 && contactName ? '{{contact.name}}' : '')))
  }

  const preview = useMemo(() => {
    const body = templateBody(template)
    return body.replace(/\{\{\s*(\d+)\s*\}\}/g, (_: string, n: string) => {
      const v = vars[Number(n) - 1]
      if (!v) return `{{${n}}}`
      return v.replace(/\{\{\s*contact\.name\s*\}\}/g, contactName || 'there')
    })
  }, [template, vars, contactName])

  const canSend = !!template && vars.every(v => v.trim())

  return (
    <Modal
      open
      onClose={onClose}
      title={title}
      width={560}
      footer={
        <>
          <Button onClick={onClose}>Cancel</Button>
          <Button variant="primary" disabled={!canSend} loading={sending} onClick={() => onSend(templateId, vars)}>
            Send template
          </Button>
        </>
      }
    >
      {isLoading ? (
        <Loading />
      ) : !templates.length ? (
        <div className="callout">
          You don&apos;t have any approved templates yet. WhatsApp requires an approved template to message customers outside the 24-hour
          window. <Link href="/templates?new=1" className="link">Create a template</Link>
        </div>
      ) : (
        <>
          <Field label="Template">
            <Select className="input" value={templateId} onChange={e => chooseTemplate(e.target.value)}>
              <option value="">Choose an approved template…</option>
              {templates.map(t => (
                <option key={t.id} value={t.id}>
                  {t.name} ({t.language})
                </option>
              ))}
            </Select>
          </Field>
          {vars.map((v, i) => (
            <Field key={i} label={`Variable {{${i + 1}}}`} hint={i === 0 ? 'Tip: {{contact.name}} inserts the customer’s name.' : undefined}>
              <input className="input" value={v} onChange={e => setVars(prev => prev.map((x, j) => (j === i ? e.target.value : x)))} />
            </Field>
          ))}
          {template && (
            <div className="field">
              <span className="label">Preview</span>
              <div className="wa-preview">
                <div className="wa-bubble">{preview}</div>
              </div>
            </div>
          )}
        </>
      )}
    </Modal>
  )
}
