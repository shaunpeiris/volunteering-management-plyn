// All dates are ISO 'YYYY-MM-DD' strings, interpreted in Singapore time.

const pad = (n: number) => String(n).padStart(2, '0')
export const iso = (y: number, m: number, d: number) => `${y}-${pad(m)}-${pad(d)}`

export function today(): string {
  // en-CA formats as YYYY-MM-DD
  return new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Singapore' })
}

export const parts = (d: string) => d.split('-').map(Number) as [number, number, number]
export const ym = (d: string) => d.slice(0, 7)

const daysInMonth = (y: number, m: number) => new Date(Date.UTC(y, m, 0)).getUTCDate()

export function addDays(d: string, n: number): string {
  const [y, m, day] = parts(d)
  const t = new Date(Date.UTC(y, m - 1, day + n))
  return iso(t.getUTCFullYear(), t.getUTCMonth() + 1, t.getUTCDate())
}

export function addMonths(d: string, n: number): string {
  const [y, m, day] = parts(d)
  const total = y * 12 + (m - 1) + n
  const ny = Math.floor(total / 12), nm = (total % 12) + 1
  return iso(ny, nm, Math.min(day, daysInMonth(ny, nm)))
}

export function daysBetween(a: string, b: string): number {
  const [y1, m1, d1] = parts(a), [y2, m2, d2] = parts(b)
  return Math.round((Date.UTC(y2, m2 - 1, d2) - Date.UTC(y1, m1 - 1, d1)) / 86400000)
}

/** First Thursday of the month: the default meeting day. */
export function firstThursday(y: number, m: number): string {
  const dow = new Date(Date.UTC(y, m - 1, 1)).getUTCDay() // 0 Sun..6 Sat
  return iso(y, m, 1 + ((4 - dow + 7) % 7))
}

/** Month starts ('YYYY-MM-01') from a's month to b's month inclusive. */
export function monthsBetween(a: string, b: string): string[] {
  const out: string[] = []
  for (let d = ym(a) + '-01'; d <= b; d = addMonths(d, 1)) out.push(d)
  return out
}

const MONTHS = ['january', 'february', 'march', 'april', 'may', 'june', 'july', 'august', 'september', 'october', 'november', 'december']
/** "Nov", "Sept", "November" → 11. Not "Decisions". */
export const monthIndex = (name: string) => {
  const n = name.toLowerCase()
  return n.length >= 3 ? MONTHS.findIndex(m => m.startsWith(n)) + 1 : 0
}

export function fmt(d: string | null | undefined, withDay = false): string {
  if (!d) return '—'
  const [y, m, day] = parts(d)
  const dt = new Date(Date.UTC(y, m - 1, day))
  return dt.toLocaleDateString('en-SG', {
    timeZone: 'UTC', day: 'numeric', month: 'short', year: 'numeric',
    ...(withDay ? { weekday: 'short' } : {}),
  })
}
