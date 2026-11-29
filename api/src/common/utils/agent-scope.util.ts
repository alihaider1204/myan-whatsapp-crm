export type RequestActor = {
  id?: string | null
  role?: string | null
  isApiKey?: boolean
}

/**
 * Returns the userId to scope queries to when the caller is a human AGENT (salesman).
 * Returns undefined for OWNER, ADMIN, MANAGER, and workspace API keys.
 */
export function agentScopeUserId(actor?: RequestActor | null): string | undefined {
  if (!actor || actor.isApiKey) return undefined
  if (actor.role === 'AGENT' && typeof actor.id === 'string' && actor.id) return actor.id
  return undefined
}
