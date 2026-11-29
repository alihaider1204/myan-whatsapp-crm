export function hasSubscriptionAccess(sub: { status: string; trialEndsAt?: Date | null; graceEndsAt?: Date | null } | null, now = new Date()) {
  if (!sub) return false
  if (sub.status === 'ACTIVE') return true
  if (sub.status === 'PAST_DUE') return !!sub.graceEndsAt && sub.graceEndsAt > now
  if (sub.status === 'TRIALING') return !!sub.trialEndsAt && sub.trialEndsAt > now
  return false
}
