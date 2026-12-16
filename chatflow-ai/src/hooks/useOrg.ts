'use client'

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import api from '@/lib/api'
import type { ApiKey, AuditLog, Label, Member, MetaPage, Organization, Paginated, Presence, Role, WhatsappAccount, WhatsappSetupInfo } from '@/types/api'

export function useOrg() {
  return useQuery({
    queryKey: ['org'],
    queryFn: () => api.get<Organization>('/orgs/me').then(r => r.data),
    staleTime: 3 * 60_000,
  })
}

export type OrgInput = {
  name?: string
  website?: string | null
  logoUrl?: string | null
  timezone?: string
  language?: string
  currency?: string
  tradeLicenseNumber?: string | null
  trn?: string | null
  phone?: string | null
  email?: string | null
  address?: string | null
  vatRate?: number
  exchangeRateToAed?: number
  bankDetails?: string | null
  businessHours?: Organization['businessHours']
  webhookUrl?: string | null
  webhookSecret?: string | null
  aiEnabled?: boolean
}

export function useUpdateOrg() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (data: OrgInput) => api.patch<Organization>('/orgs/me', data).then(r => r.data),
    onSuccess: data => qc.setQueryData(['org'], data),
  })
}

export function useMembers() {
  return useQuery({
    queryKey: ['members'],
    queryFn: () => api.get<Member[]>('/orgs/me/members').then(r => r.data),
    staleTime: 2 * 60_000,
  })
}

function useMembersMutation<T, R>(fn: (v: T) => Promise<R>) {
  const qc = useQueryClient()
  return useMutation({ mutationFn: fn, onSuccess: () => qc.invalidateQueries({ queryKey: ['members'] }) })
}

export function useInviteMember() {
  return useMembersMutation((data: { email: string; role: Role }) => api.post('/orgs/me/members', data).then(r => r.data))
}

export function useResendInvite() {
  return useMembersMutation((id: string) => api.post(`/orgs/me/members/${id}/resend-invite`).then(r => r.data))
}

export function useRemoveMember() {
  return useMembersMutation((id: string) => api.delete(`/orgs/me/members/${id}`).then(r => r.data))
}

export function useUpdateMemberRole() {
  return useMembersMutation(({ id, role }: { id: string; role: Role }) => api.patch(`/orgs/me/members/${id}/role`, { role }).then(r => r.data))
}

export function useTransferOwnership() {
  return useMembersMutation((id: string) => api.post(`/orgs/me/members/${id}/transfer-ownership`).then(r => r.data))
}

export function useUpdatePresence() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (presence: Presence) => api.patch('/orgs/me/presence', { presence }).then(r => r.data),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['members'] }),
  })
}

export function useAuditLogs(page: number, filters?: { search?: string; action?: string; entity?: string }, enabled = true) {
  return useQuery({
    queryKey: ['audit-logs', page, filters?.search || '', filters?.action || '', filters?.entity || ''],
    queryFn: () =>
      api
        .get<Paginated<AuditLog>>('/orgs/me/audit-logs', {
          params: {
            page,
            limit: 25,
            ...(filters?.search ? { search: filters.search } : {}),
            ...(filters?.action ? { action: filters.action } : {}),
            ...(filters?.entity ? { entity: filters.entity } : {}),
          },
        })
        .then(r => r.data),
    enabled,
  })
}

export function useApiKeys(enabled = true) {
  return useQuery({ queryKey: ['api-keys'], queryFn: () => api.get<ApiKey[]>('/api-keys').then(r => r.data), enabled })
}

export function useCreateApiKey() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (data: { name: string; expiresAt?: string }) => api.post<{ id: string; key: string; prefix: string; message: string }>('/api-keys', data).then(r => r.data),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['api-keys'] }),
  })
}

export function useRevokeApiKey() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (id: string) => api.patch(`/api-keys/${id}/revoke`).then(r => r.data),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['api-keys'] }),
  })
}

export function useDeleteApiKey() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (id: string) => api.delete(`/api-keys/${id}`).then(r => r.data),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['api-keys'] }),
  })
}

export function useLabels() {
  return useQuery({
    queryKey: ['labels'],
    queryFn: () => api.get<Label[]>('/labels').then(r => r.data),
    staleTime: 3 * 60_000,
  })
}

export function useCreateLabel() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (data: { name: string; color?: string }) => api.post('/labels', data).then(r => r.data),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['labels'] }),
  })
}

export function useDeleteLabel() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (id: string) => api.delete(`/labels/${id}`).then(r => r.data),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['labels'] }),
  })
}

// ── Channels ─────────────────────────────────

export function useWhatsappAccounts() {
  return useQuery({
    queryKey: ['whatsapp-accounts'],
    queryFn: () => api.get<WhatsappAccount[]>('/whatsapp/accounts').then(r => r.data),
    staleTime: 2 * 60_000,
  })
}

export function useWhatsappSetupInfo(enabled = true) {
  return useQuery({ queryKey: ['whatsapp-setup'], queryFn: () => api.get<WhatsappSetupInfo>('/whatsapp/setup-info').then(r => r.data), enabled })
}

export function useConnectWhatsapp() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (data: { phoneNumber?: string; phoneNumberId: string; wabaId: string; accessToken: string; displayName?: string; businessId?: string }) =>
      api.post('/whatsapp/accounts', data).then(r => r.data),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['whatsapp-accounts'] }),
  })
}

export function useDisconnectWhatsapp() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (id: string) => api.delete(`/whatsapp/accounts/${id}`).then(r => r.data),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['whatsapp-accounts'] }),
  })
}

export type WhatsappQrStatus = {
  orgId: string
  status: 'DISCONNECTED' | 'CONNECTING' | 'QR_READY' | 'CONNECTED'
  qrDataUrl: string | null
  phoneNumber: string | null
  displayName: string | null
  lastError: string | null
  updatedAt: string
}

export function useWhatsappQrStatus(enabled = false, refetchInterval: number | false = false) {
  return useQuery({
    queryKey: ['whatsapp-qr-status'],
    queryFn: () => api.get<WhatsappQrStatus>('/whatsapp/qr/status').then(r => r.data),
    enabled,
    refetchInterval,
  })
}

export function useStartWhatsappQr() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (data?: { displayName?: string }) => api.post<WhatsappQrStatus>('/whatsapp/qr/start', data || {}).then(r => r.data),
    onSuccess: d => {
      qc.setQueryData(['whatsapp-qr-status'], d)
      qc.invalidateQueries({ queryKey: ['whatsapp-accounts'] })
    },
  })
}

export function useDisconnectWhatsappQr() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: () => api.post('/whatsapp/qr/disconnect').then(r => r.data),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['whatsapp-qr-status'] })
      qc.invalidateQueries({ queryKey: ['whatsapp-accounts'] })
    },
  })
}

export function useMetaPages() {
  return useQuery({ queryKey: ['meta-pages'], queryFn: () => api.get<MetaPage[]>('/meta/pages').then(r => r.data) })
}
