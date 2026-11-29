export const META_GRAPH_VERSION = process.env.META_GRAPH_VERSION || 'v23.0'
export const META_GRAPH_URL = `https://graph.facebook.com/${META_GRAPH_VERSION}`
export const META_OAUTH_URL = `https://www.facebook.com/${META_GRAPH_VERSION}/dialog/oauth`

export function metaErrorMessage(error: any): string {
  const data = error?.response?.data
  const msg = data?.error?.error_user_msg || data?.error?.message
  const code = data?.error?.code
  if (msg) return code ? `Meta API (#${code}): ${msg}` : `Meta API: ${msg}`
  return error?.message || 'Unknown Meta API error'
}
