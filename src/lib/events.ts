// Event participation: which people's names appear in each event's slides.
import { iso, monthIndex } from './dates'
import { tokens } from './names'

export type EventDoc = { id: string; name: string; date: string | null; lines: string[]; files: string[]; note?: string }
export type Person = { id: string; name: string; nick?: string | null }
export type Hit = { ic: boolean; evidence: string }

// Common Singapore surnames and slide words: never matched on their own.
const SURNAMES = new Set('tan lim lee ng ong wong goh chua chan koh teo ang yeo tay ho low toh sim chong chia seah lau leong lum poon chen wang kong heng cheong chiam peh soh foo yap quek tham loh liew chew chin chai neo kwek lai pang phua tang yong zhang huang wu liu yang zhou guo luo zheng liang deng cao peng zeng pan cai cheng'.split(' '))
const STOP = new Set('event events team teams member members volunteer volunteers project projects planning committee budget venue total community youth network paya lebar kovan centre center games station booth registration emcee photographer photos logistics publicity finance programme program activity activities overview agenda timeline manpower family families elderly children school details others first second third chairman secretary treasurer auditor observer leader leaders support helpers helper briefing meeting'.split(' '))
const IC_RE = /\b(ic|i\/c|in[- ]?charge|lead|leads|head|chair|chairperson|organi[sz]er|coordinator|planner|planning|committee|oic)\b/i

/**
 * Ways a person's name might be written on a slide, most specific first:
 * full name, nickname, a 2-word part unique to them ("Sui Yang"), or a unique 5+ letter word ("Estelle").
 */
export function nameVariants(people: Person[]): Map<string, string[]> {
  const toks = new Map(people.map(p => [p.id, tokens(p.name)]))
  const bigramOwners = new Map<string, Set<string>>(), wordOwners = new Map<string, Set<string>>()
  for (const [id, t] of toks) {
    for (let i = 0; i < t.length - 1; i++) {
      const b = `${t[i]} ${t[i + 1]}`
      bigramOwners.set(b, (bigramOwners.get(b) ?? new Set()).add(id))
    }
    for (const w of t) wordOwners.set(w, (wordOwners.get(w) ?? new Set()).add(id))
  }
  const out = new Map<string, string[]>()
  for (const p of people) {
    const t = toks.get(p.id)!
    const v = new Set<string>()
    if (t.length >= 2) v.add(t.join(' '))
    const nick = p.nick ? tokens(p.nick).join(' ') : ''
    if (nick.length >= 4 && !STOP.has(nick) && (wordOwners.get(nick)?.size ?? 0) <= 1) v.add(nick)
    for (let i = 0; i < t.length - 1; i++) {
      const b = `${t[i]} ${t[i + 1]}`
      if (bigramOwners.get(b)!.size === 1 && !SURNAMES.has(t[i])) v.add(b)
    }
    for (const w of t) if (w.length >= 5 && wordOwners.get(w)!.size === 1 && !SURNAMES.has(w) && !STOP.has(w)) v.add(w)
    out.set(p.id, [...v])
  }
  return out
}

/** People whose name appears in the event's slides; "IC" when it's on a line about leading or planning. */
export function matchEvent(ev: EventDoc, variants: Map<string, string[]>): Map<string, Hit> {
  const lines = ev.lines.map(l => ({ raw: l, norm: ` ${tokens(l).join(' ')} ` }))
  const all = lines.map(l => l.norm).join(' ')
  const hits = new Map<string, Hit>()
  for (const [id, vs] of variants) {
    const v = vs.find(x => all.includes(` ${x} `))
    if (!v) continue
    const where = lines.filter(l => l.norm.includes(` ${v} `))
    hits.set(id, { ic: where.some(l => IC_RE.test(l.raw)), evidence: `"${v}" in: ${where[0].raw.slice(0, 120)}` })
  }
  return hits
}

/** Event date from the name, else the slides (e.g. "Date: Saturday, 31 October 2026"), else null. */
export function eventDate(name: string, lines: string[]): string | null {
  for (const text of [name, ...lines.slice(0, 80)]) {
    let m = text.match(/\b(\d{1,2})(?:st|nd|rd|th)?[\s_-]+([A-Za-z]{3,9})\.?,?[\s_-]+(\d{4})\b/)
    if (m && monthIndex(m[2]) && +m[1] >= 1 && +m[1] <= 31) return iso(+m[3], monthIndex(m[2]), +m[1])
    m = text.match(/\b(\d{1,2})[/.](\d{1,2})[/.](20\d{2})\b/)
    if (m && +m[2] >= 1 && +m[2] <= 12) return iso(+m[3], +m[2], +m[1])
  }
  return null
}

/** Text of a .pptx: one line per paragraph, slides in order. */
export async function pptxLines(buf: ArrayBuffer): Promise<string[]> {
  const { unzipSync, strFromU8 } = await import('fflate')
  const files = unzipSync(new Uint8Array(buf), { filter: f => /^ppt\/slides\/slide\d+\.xml$/.test(f.name) })
  const num = (n: string) => Number(n.match(/slide(\d+)\.xml$/)![1])
  return Object.keys(files).sort((a, b) => num(a) - num(b)).flatMap(name =>
    strFromU8(files[name]).split(/<\/a:p>/).map(p => decodeXml(p.replace(/<a:br\/>/g, ' ').replace(/<[^>]+>/g, '')).trim()).filter(Boolean))
}

const decodeXml = (s: string) =>
  s.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, '&')
