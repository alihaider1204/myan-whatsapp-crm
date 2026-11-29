/** Bound dependency probes even when a database/Redis client is reconnecting indefinitely. */
export async function probe(operation: () => Promise<unknown>, timeoutMs = 2000): Promise<'ok' | 'down'> {
  let timer: ReturnType<typeof setTimeout>
  try {
    await Promise.race([Promise.resolve().then(operation), new Promise((_, reject) => { timer = setTimeout(() => reject(new Error('Probe timeout')), timeoutMs) })])
    return 'ok'
  } catch { return 'down' } finally { clearTimeout(timer) }
}
