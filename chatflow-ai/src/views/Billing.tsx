'use client'

import { useEffect } from 'react'
import { useRouter, useSearchParams } from 'next/navigation'
import { Check, CreditCard, Download, ExternalLink } from 'lucide-react'
import { useSubscription, usePlans, useCreateCheckout, useBillingPortal } from '@/hooks/useBilling'
import { useAuthStore, hasRole } from '@/store/auth.store'
import { toast } from '@/store/toast.store'
import { Button, Badge, Card, Loading, PageHeader, formatDate } from '@/components/ui'

const STATUS: Record<string, { label: string; color: string }> = {
  TRIALING: { label: 'Free trial', color: '#4F46E5' },
  ACTIVE: { label: 'Active', color: '#16A34A' },
  PAST_DUE: { label: 'Payment failed', color: '#DC2626' },
  CANCELLED: { label: 'Cancelled', color: '#64748B' },
  INCOMPLETE: { label: 'Incomplete', color: '#D97706' },
}

function Usage({ label, used, limit }: { label: string; used: number; limit: number }) {
  const unlimited = limit >= 1000
  const pct = limit ? Math.min(100, Math.round((used / limit) * 100)) : 0
  return (
    <div>
      <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 13, marginBottom: 6 }}>
        <span style={{ color: 'var(--text-secondary)' }}>{label}</span>
        <span className="tabular" style={{ fontWeight: 500 }}>{used} / {unlimited ? 'Unlimited' : limit}</span>
      </div>
      <div className="progress"><span style={{ width: `${unlimited ? 4 : pct}%`, background: pct >= 90 && !unlimited ? 'var(--danger)' : 'var(--primary)' }} /></div>
    </div>
  )
}

export default function Billing() {
  const router = useRouter()
  const params = useSearchParams()
  const isOwner = useAuthStore(s => hasRole(s.user, 'OWNER'))
  const { data, isLoading, refetch } = useSubscription()
  const { data: plans = [] } = usePlans()
  const checkout = useCreateCheckout()
  const portal = useBillingPortal()

  useEffect(() => {
    if (params.get('success')) {
      toast.success('Thanks! Your subscription is being activated.')
      setTimeout(() => refetch(), 3000)
      router.replace('/billing')
    } else if (params.get('cancelled')) {
      toast.info('Checkout cancelled')
      router.replace('/billing')
    }
  }, [params, router, refetch])

  if (isLoading || !data) return <div className="page"><Loading /></div>
  const sub = data.subscription
  const status = (sub && STATUS[sub.status]) || STATUS.TRIALING
  const invoices = sub?.invoices || []
  const hasPaidSub = !!sub?.stripeSubscriptionId && ['ACTIVE', 'PAST_DUE'].includes(sub?.status)
  const periodText =
    sub?.status === 'TRIALING' && data.trialDaysLeft !== null
      ? data.trialDaysLeft > 0 ? `${data.trialDaysLeft} day${data.trialDaysLeft === 1 ? '' : 's'} left in your free trial` : 'Your free trial has ended'
      : sub?.currentPeriodEnd
        ? `${sub.cancelledAt ? 'Access ends' : 'Renews'} ${formatDate(sub.currentPeriodEnd)}`
        : `$${data.plan?.price}/month`

  return (
    <div className="page">
      <PageHeader title="Billing" subtitle="Your plan, usage and invoices" />

      <Card style={{ marginBottom: 20 }}>
        <div style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 1.2fr) minmax(0, 1fr)', gap: 32 }} className="billing-hero">
          <div>
            <div className="eyebrow" style={{ marginBottom: 8 }}>Current plan</div>
            <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
              <span style={{ fontSize: 22, fontWeight: 600, letterSpacing: '-0.01em' }}>{data.plan?.name}</span>
              <Badge color={status.color} dot>{status.label}</Badge>
            </div>
            <div style={{ fontSize: 13, color: 'var(--text-secondary)', marginTop: 6 }}>{periodText}</div>
            {isOwner && data.billingEnabled && sub?.stripeCustomerId && (
              <div style={{ marginTop: 18 }}>
                <Button onClick={() => portal.mutate()} loading={portal.isPending}>
                  <CreditCard size={15} /> Manage payment &amp; invoices <ExternalLink size={13} />
                </Button>
              </div>
            )}
          </div>
          <div style={{ display: 'grid', gap: 14, alignContent: 'start' }}>
            <Usage label="Team members" used={data.usage.members.used} limit={data.usage.members.limit} />
            <Usage label="WhatsApp numbers" used={data.usage.phoneNumbers.used} limit={data.usage.phoneNumbers.limit} />
          </div>
        </div>
        <style>{`@media (max-width: 720px) { .billing-hero { grid-template-columns: 1fr !important; } }`}</style>
      </Card>

      {!data.billingEnabled && (
        <div className="callout callout-info" style={{ marginBottom: 20 }}>Online payments are not enabled on this server yet. Contact support to change your plan.</div>
      )}
      {!isOwner && <div className="callout callout-info" style={{ marginBottom: 20 }}>Only the workspace owner can change the plan.</div>}

      <h2 className="section-title">Plans</h2>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(250px, 1fr))', gap: 16, marginBottom: 28 }}>
        {plans.map(p => {
          const current = p.id === sub?.plan && (sub?.status === 'ACTIVE' || sub?.status === 'TRIALING')
          return (
            <div key={p.id} className="card" style={{ padding: 20, display: 'flex', flexDirection: 'column', borderColor: current ? 'var(--primary)' : undefined, boxShadow: current ? '0 0 0 1px var(--primary)' : undefined }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <span style={{ fontSize: 15, fontWeight: 600 }}>{p.name}</span>
                {current && <Badge color="#059669">Current</Badge>}
              </div>
              <div style={{ margin: '10px 0 16px', display: 'flex', alignItems: 'baseline', gap: 4 }}>
                <span style={{ fontSize: 28, fontWeight: 600, letterSpacing: '-0.02em' }} className="tabular">${p.price}</span>
                <span style={{ fontSize: 13, color: 'var(--text-secondary)' }}>/month</span>
              </div>
              <ul style={{ listStyle: 'none', padding: 0, margin: '0 0 18px', flex: 1, display: 'grid', gap: 8 }}>
                {p.features.map(f => (
                  <li key={f} style={{ display: 'flex', gap: 8, fontSize: 13, color: 'var(--text-primary)' }}><Check size={15} color="var(--primary)" style={{ flexShrink: 0, marginTop: 2 }} /> {f}</li>
                ))}
              </ul>
              {isOwner && data.billingEnabled && (
                hasPaidSub ? (
                  <Button onClick={() => portal.mutate()} disabled={current && sub?.status === 'ACTIVE'}>{current ? 'Current plan' : 'Switch plan'}</Button>
                ) : (
                  <Button variant={current ? 'secondary' : 'primary'} disabled={!p.available} loading={checkout.isPending && checkout.variables === p.id} onClick={() => checkout.mutate(p.id)}>
                    {p.available ? `Choose ${p.name}` : 'Contact sales'}
                  </Button>
                )
              )}
            </div>
          )
        })}
      </div>

      <h2 className="section-title">Invoices</h2>
      <div className="card" style={{ overflow: 'hidden' }}>
        {!invoices.length ? (
          <div className="text-sm text-secondary" style={{ padding: 20 }}>No invoices yet.</div>
        ) : (
          <div className="table-wrap">
            <table className="table">
              <thead><tr><th>Date</th><th>Amount</th><th>Status</th><th /></tr></thead>
              <tbody>
                {invoices.map(inv => (
                  <tr key={inv.id}>
                    <td>{formatDate(inv.paidAt || inv.createdAt)}</td>
                    <td className="tabular">{new Intl.NumberFormat(undefined, { style: 'currency', currency: (inv.currency || 'usd').toUpperCase() }).format(inv.amount / 100)}</td>
                    <td><Badge color={inv.status === 'paid' ? '#16A34A' : '#D97706'}>{inv.status}</Badge></td>
                    <td style={{ textAlign: 'right' }}>{inv.pdfUrl && <a href={inv.pdfUrl} target="_blank" rel="noopener noreferrer" className="btn btn-ghost btn-sm"><Download size={13} /> PDF</a>}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  )
}
