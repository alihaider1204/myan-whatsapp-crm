'use client'

import { useEffect, useState } from 'react'
import Image from 'next/image'
import { FileText, Image as ImageIcon, Film, Mic, Download } from 'lucide-react'
import api from '@/lib/api'

type MessageMediaProps = {
  messageId: string
  type: string
  caption?: string | null
  fileName?: string | null
}

const mediaTypes = new Set(['IMAGE', 'VIDEO', 'AUDIO', 'DOCUMENT', 'STICKER'])

export function isMediaMessage(type?: string) {
  return !!type && mediaTypes.has(type.toUpperCase())
}

export default function MessageMedia({ messageId, type, caption, fileName }: MessageMediaProps) {
  // Tagged with the message id, so a stale result for a previous message reads as still loading
  const [media, setMedia] = useState<{ messageId: string; src: string | null; mimeType: string | null } | null>(null)
  const normalizedType = type.toUpperCase()

  useEffect(() => {
    let objectUrl: string | null = null
    let cancelled = false
    api
      .get<Blob>(`/messages/${messageId}/media`, { responseType: 'blob', timeout: 60_000 })
      .then(res => {
        if (cancelled) return
        objectUrl = URL.createObjectURL(res.data)
        const ct = res.headers['content-type']
        setMedia({ messageId, src: objectUrl, mimeType: typeof ct === 'string' ? ct : null })
      })
      .catch(() => !cancelled && setMedia({ messageId, src: null, mimeType: null }))
    return () => {
      cancelled = true
      if (objectUrl) URL.revokeObjectURL(objectUrl)
    }
  }, [messageId])

  const current = media?.messageId === messageId ? media : null
  const src = current?.src
  const mimeType = current?.mimeType

  if (!current) {
    return <div style={{ width: 220, height: 140, borderRadius: 8 }} className="shimmer" aria-label="Loading media" />
  }

  if (!src) {
    return (
      <div style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 13, color: 'var(--text-secondary)', padding: '6px 0' }}>
        <MediaIcon type={normalizedType} />
        <span>Media unavailable</span>
        {caption ? <Caption text={caption} /> : null}
      </div>
    )
  }

  if (normalizedType === 'VIDEO' || mimeType?.startsWith('video/')) {
    return (
      <div style={{ minWidth: 180, maxWidth: 320 }}>
        <video src={src} controls preload="metadata" style={{ width: '100%', borderRadius: 8, display: 'block', background: '#000' }} />
        {caption ? <Caption text={caption} /> : null}
      </div>
    )
  }

  if (normalizedType === 'AUDIO' || mimeType?.startsWith('audio/')) {
    return (
      <div style={{ minWidth: 220 }}>
        <audio src={src} controls style={{ width: '100%' }} />
        {caption ? <Caption text={caption} /> : null}
      </div>
    )
  }

  if (normalizedType === 'DOCUMENT' || !mimeType?.startsWith('image/')) {
    return (
      <div style={{ minWidth: 180 }}>
        <a href={src} download={fileName || 'document'} style={{ display: 'flex', alignItems: 'center', gap: 10, color: 'var(--text-primary)', fontSize: 13, padding: '8px 10px', border: '1px solid var(--border)', borderRadius: 8, background: 'var(--card)' }}>
          <span className="stat-icon"><FileText size={15} /></span>
          <span className="truncate" style={{ flex: 1, maxWidth: 200, fontWeight: 500 }}>{fileName || 'Document'}</span>
          <Download size={14} color="var(--icon-color)" aria-label="Download" />
        </a>
        {caption ? <Caption text={caption} /> : null}
      </div>
    )
  }

  return (
    <div style={{ minWidth: 120, maxWidth: 320 }}>
      <a href={src} target="_blank" rel="noopener noreferrer">
        {/* A local blob URL: nothing for the image optimizer to do */}
        <Image src={src} alt={caption || 'Image'} unoptimized width={0} height={0} style={{ width: '100%', height: 'auto', maxHeight: 360, objectFit: 'cover', borderRadius: 8, display: 'block' }} />
      </a>
      {caption ? <Caption text={caption} /> : null}
    </div>
  )
}

function Caption({ text }: { text: string }) {
  return <div style={{ fontSize: 14, lineHeight: 1.5, marginTop: 6, wordBreak: 'break-word', whiteSpace: 'pre-wrap' }}>{text}</div>
}

function MediaIcon({ type }: { type: string }) {
  if (type === 'VIDEO') return <Film size={16} />
  if (type === 'AUDIO') return <Mic size={16} />
  if (type === 'DOCUMENT') return <FileText size={16} />
  return <ImageIcon size={16} />
}
