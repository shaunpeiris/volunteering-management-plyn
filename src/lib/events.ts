// Event participation: which people's names appear in each event's slides.
import { iso, monthIndex } from './dates'
import { tokens } from './names'

export type EventDoc = { id: string; name: string; date: string | null; lines: string[]; files: string[]; note?: string }
export type Person = { id: string; name: string; nick?: string | null }
export type Hit = { ic: boolean; evidence: string }

const words = (s: string) => new Set(s.split(/\s+/))
// Surnames and name parts shared by many people: never enough on their own.
const SURNAMES = words('tan lim lee ng ong wong goh chua chan koh teo ang yeo tay ho low toh sim chong chia seah lau leong lum poon chen wang kong heng cheong chiam peh soh foo yap quek tham loh liew chew chin chai neo kwek lai pang phua tang yong zhang huang wu liu yang zhou guo luo zheng liang deng cao peng zeng pan cai cheng')
const CONNECTORS = words('bin binte binti bte bt d o s o a l ap')
const COMMON = words('muhammad mohamed mohammed mohamad mohd muhd nur nurul siti abdul ahmad abdullah ismail ibrahim hassan hussain ali kumar singh kaur raj devi rani lakshmi')
// Words that are also ordinary English or slide words (month names, "Grace period", "Team Faith").
const STOP = words('january february march april may june july august september october november december grace faith hope joy crystal summer hazel angel jade ruby pearl rose ivy autumn winter sky sunny dawn eve honey mark will bill guy art max king queen event events team teams member members volunteer volunteers project projects planning committee budget venue total community youth network paya lebar kovan centre center games station booth registration emcee photographer photos logistics publicity finance programme program activity activities overview agenda timeline manpower family families elderly children school details others first second third chairman secretary treasurer auditor observer leader leaders support helpers helper briefing meeting')
const NEVER_ALONE = new Set([...SURNAMES, ...CONNECTORS, ...COMMON])
const IC_WORDS = 'ic|i\\/c|in[- ]?charge|leads?|head|chair|chairperson|organi[sz]ers?|coordinators?|planners?|planning|committee|planning committee|oic'
const IC_RE = new RegExp(`\\b(${IC_WORDS})\\b`, 'i')
const IC_HEADER = new RegExp(`^\\s*(project\\s+)?(${IC_WORDS})\\s*:?\\s*$`, 'i') // a heading line like "IC:" above the names

type Variant = { toks: string[]; partial: boolean }
export type Variants = Map<string, { list: Variant[]; own: Set<string> }>

/**
 * Ways a person's name might be written on a slide: full name (also with the given name run together,
 * "Tan Jiaying"), nickname, a 2-word part only they have ("Kai Wen"), or a 5+ letter word only they have ("Priscilla").
 */
export function nameVariants(people: Person[]): Variants {
  const toks = new Map(people.map(p => [p.id, tokens(p.name)]))
  const bigramOwners = new Map<string, Set<string>>(), wordOwners = new Map<string, Set<string>>()
  for (const [id, t] of toks) {
    for (let i = 0; i < t.length - 1; i++) {
      const b = `${t[i]} ${t[i + 1]}`
      bigramOwners.set(b, (bigramOwners.get(b) ?? new Set()).add(id))
    }
    for (const w of t) wordOwners.set(w, (wordOwners.get(w) ?? new Set()).add(id))
  }
  const out: Variants = new Map()
  for (const p of people) {
    const t = toks.get(p.id)!
    const list = new Map<string, Variant>()
    const add = (v: string[], partial: boolean) => { if (v.length) list.set(v.join(' '), { toks: v, partial }) }
    if (t.length >= 2) add(t, false)
    if (t.length >= 3) add([t[0], t.slice(1).join('')], false)
    const nick = p.nick ? tokens(p.nick) : []
    if (nick.length === 1 && nick[0].length >= 4 && !STOP.has(nick[0]) && !NEVER_ALONE.has(nick[0]) && (wordOwners.get(nick[0])?.size ?? 0) <= 1) add(nick, true)
    for (let i = 0; i < t.length - 1; i++) {
      if (NEVER_ALONE.has(t[i]) || CONNECTORS.has(t[i + 1]) || STOP.has(t[i])) continue
      if (bigramOwners.get(`${t[i]} ${t[i + 1]}`)!.size === 1 && !(i === 0 && t.length === 2)) add([t[i], t[i + 1]], true)
    }
    for (const w of t) if (w.length >= 5 && wordOwners.get(w)!.size === 1 && !NEVER_ALONE.has(w) && !STOP.has(w)) add([w], true)
    out.set(p.id, { list: [...list.values()], own: new Set(t) })
  }
  return out
}

/**
 * A partial name only counts when the words around it don't belong to someone else:
 * "Tan Wei Ming" is not "Lim Wei Ming"; "Hafiz Bin Rahman" is not "Muhammad Hafiz Bin Ismail".
 */
function fits(lt: string[], i: number, len: number, own: Set<string>): boolean {
  const before = lt[i - 1], after = lt[i + len]
  if (before && NEVER_ALONE.has(before) && !own.has(before)) return false
  if (after && SURNAMES.has(after) && !own.has(after)) return false
  if (after && CONNECTORS.has(after)) { const next = lt[i + len + 1]; if (next && !own.has(next)) return false }
  return true
}

/** People whose name appears in the event's slides; "IC" when on (or under) a line about leading or planning. */
export function matchEvent(ev: EventDoc, variants: Variants): Map<string, Hit> {
  const lines = ev.lines.map(raw => ({ raw, toks: tokens(raw) }))
  const hits = new Map<string, Hit>()
  for (const [id, { list, own }] of variants) {
    found: for (const v of list) {
      for (const [li, l] of lines.entries()) {
        for (let i = 0; i + v.toks.length <= l.toks.length; i++) {
          if (!v.toks.every((t, k) => l.toks[i + k] === t)) continue
          if (v.partial && !fits(l.toks, i, v.toks.length, own)) continue
          const ic = IC_RE.test(l.raw) || IC_HEADER.test(lines[li - 1]?.raw ?? '')
          hits.set(id, { ic, evidence: `"${v.toks.join(' ')}" in: ${l.raw.slice(0, 120)}` })
          break found
        }
      }
    }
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
