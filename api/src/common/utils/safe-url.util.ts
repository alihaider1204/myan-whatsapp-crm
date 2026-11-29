import { BadRequestException } from '@nestjs/common'
import { lookup } from 'dns/promises'
import { isIP } from 'net'

function isPrivateIp(ip: string): boolean {
  if (ip.includes(':')) {
    const v6 = ip.toLowerCase()
    if (v6 === '::1' || v6 === '::') return true
    if (v6.startsWith('fc') || v6.startsWith('fd') || v6.startsWith('fe80')) return true
    if (v6.startsWith('::ffff:')) return isPrivateIp(v6.slice(7))
    return false
  }
  const [a, b] = ip.split('.').map(Number)
  if (a === 10 || a === 127 || a === 0) return true
  if (a === 169 && b === 254) return true
  if (a === 172 && b >= 16 && b <= 31) return true
  if (a === 192 && b === 168) return true
  if (a === 100 && b >= 64 && b <= 127) return true
  if (a >= 224) return true
  return false
}

/**
 * Validates that a URL is http(s) and does not resolve to a private/internal address.
 * Prevents SSRF through user-configured webhook URLs. Local addresses are allowed
 * outside production so developers can test against localhost.
 */
export async function assertSafeUrl(raw: string): Promise<URL> {
  let url: URL
  try {
    url = new URL(raw)
  } catch {
    throw new BadRequestException('Invalid URL')
  }
  if (!['http:', 'https:'].includes(url.protocol)) throw new BadRequestException('URL must use http or https')
  if (process.env.NODE_ENV !== 'production') return url

  if (url.protocol !== 'https:') throw new BadRequestException('URL must use https')
  const host = url.hostname.replace(/^\[|\]$/g, '')
  if (host === 'localhost' || host.endsWith('.local') || host.endsWith('.internal')) {
    throw new BadRequestException('URL host is not allowed')
  }
  const addresses = isIP(host) ? [{ address: host }] : await lookup(host, { all: true }).catch(() => [])
  if (!addresses.length) throw new BadRequestException('URL host could not be resolved')
  if (addresses.some(a => isPrivateIp(a.address))) throw new BadRequestException('URL resolves to a private address')
  return url
}

/** Hosts Meta serves inbound Messenger/Instagram attachments from. */
const META_MEDIA_HOST_SUFFIXES = ['fbcdn.net', 'fbsbx.com', 'cdninstagram.com', 'facebook.com', 'instagram.com', 'whatsapp.net']

export function isMetaMediaUrl(raw: string): boolean {
  try {
    const { protocol, hostname } = new URL(raw)
    return protocol === 'https:' && META_MEDIA_HOST_SUFFIXES.some(s => hostname === s || hostname.endsWith(`.${s}`))
  } catch {
    return false
  }
}

/** fetch() with a timeout and SSRF protection, used for outbound webhooks. */
export async function safeFetch(url: string, init: RequestInit = {}, timeoutMs = 10_000) {
  await assertSafeUrl(url)
  return fetch(url, { ...init, redirect: 'manual', signal: AbortSignal.timeout(timeoutMs) })
}
