/** Business hours helpers */

export type DayKey = 'sun' | 'mon' | 'tue' | 'wed' | 'thu' | 'fri' | 'sat'

export type BusinessHoursConfig = {
  enabled?: boolean
  timezone?: string
  days?: Partial<Record<DayKey, Array<{ start: string; end: string }>>>
  oooMessage?: string
}

const WEEKDAY_MAP: Record<string, DayKey> = {
  Sun: 'sun', Mon: 'mon', Tue: 'tue', Wed: 'wed', Thu: 'thu', Fri: 'fri', Sat: 'sat',
}

function parseHm(hm: string): number {
  const [h, m] = String(hm).split(':').map(Number)
  return (h || 0) * 60 + (m || 0)
}

/** Returns the weekday, minutes since midnight and calendar date in the given timezone. */
export function localTimeParts(timezone: string | undefined, now = new Date()) {
  const tz = timezone || 'UTC'
  let parts: Intl.DateTimeFormatPart[]
  try {
    parts = new Intl.DateTimeFormat('en-US', {
      timeZone: tz,
      year: 'numeric', month: '2-digit', day: '2-digit',
      hour: '2-digit', minute: '2-digit', hour12: false, weekday: 'short',
    }).formatToParts(now)
  } catch {
    parts = new Intl.DateTimeFormat('en-US', {
      timeZone: 'UTC',
      year: 'numeric', month: '2-digit', day: '2-digit',
      hour: '2-digit', minute: '2-digit', hour12: false, weekday: 'short',
    }).formatToParts(now)
  }
  const get = (type: string) => parts.find(p => p.type === type)?.value || ''
  const hour = Number(get('hour')) % 24
  return {
    day: WEEKDAY_MAP[get('weekday')] || 'mon',
    minutes: hour * 60 + Number(get('minute')),
    date: `${get('year')}-${get('month')}-${get('day')}`,
  }
}

/** Midnight for a local calendar day, including DST changes and half-hour offsets. */
export function startOfLocalDay(date: string, timezone: string): Date {
  const utc = Date.parse(`${date}T00:00:00Z`)
  let low = utc - 36 * 3600_000
  let high = utc + 36 * 3600_000
  const formatter = new Intl.DateTimeFormat('en-CA', { timeZone: timezone, year: 'numeric', month: '2-digit', day: '2-digit' })
  const dayAt = (time: number) => {
    const parts = formatter.formatToParts(new Date(time))
    const get = (name: string) => parts.find(p => p.type === name)!.value
    return `${get('year')}-${get('month')}-${get('day')}`
  }
  while (low < high) {
    const mid = Math.floor((low + high) / 2)
    if (dayAt(mid) < date) low = mid + 1
    else high = mid
  }
  return new Date(low)
}

/** Returns true if currently within configured business hours (or hours are not configured). */
export function isWithinBusinessHours(config: BusinessHoursConfig | null | undefined, now = new Date()): boolean {
  if (!config || config.enabled === false || !config.days || !Object.keys(config.days).length) return true
  const { day, minutes } = localTimeParts(config.timezone, now)
  const slots = config.days[day] || []
  if (!slots.length) return false
  return slots.some(s => minutes >= parseHm(s.start) && minutes < (s.end === '24:00' ? 1440 : parseHm(s.end)))
}

export function getOooMessage(config: BusinessHoursConfig | null | undefined): string {
  return config?.oooMessage || "Thanks for your message! We're currently outside business hours and will reply as soon as we're back."
}
