/** Exact simulation routes only; neighbouring mutations remain audited and subscription-gated. */
export function isReadOnlyWorkflowRequest(method: string, url: string) {
  if (method !== 'POST') return false
  const path = url.split('?')[0].replace(/\/$/, '')
  return path === '/api/v1/automations/preview' || /^\/api\/v1\/(?:automations|chatbot\/flows)\/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\/test$/i.test(path)
}
