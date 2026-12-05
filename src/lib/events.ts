// Events = the project slides in the monthly meeting decks ("CHAPTER 05: OUR PROJECTS").
// The slide title is the event name ("Drone Discovery Workshop"); the names box on the slide
// ("Priscilla, Kai Wen, Marcus & Jia En") lists the people in charge.
import { iso, monthIndex } from './dates'
import { jaroWinkler, normalise, tokens } from './names'

export type Block = { lines: string[]; size: number; title: boolean }   // one text box on a slide
export type Slide = { blocks: Block[] }
export type Deck = { name: string; slides: Slide[] }
export type Person = { id: string; name: string; nick?: string | null }
export type Project = {
  key: string
  name: string
  aka: string[]                    // other names the same event had in other decks
  date: string | null
  decks: string[]                  // monthly decks it appears in
  people: Map<string, string>      // person id → the names line it came from
  unmatched: string[]              // names on the slide that didn't match exactly one person
}

const CHAPTER_RE = /^chapter\s*\d+\s*[:.\-–]?\s*(.*)$/i
const DIVIDER_RE = /^(chapter\s*\d+\s*[:.\-–]?\s*)?(our|upcoming|on-?going|past|completed|current)?\s*projects?$/i
// Titles of supporting slides inside a project section, not events themselves.
const GENERIC_TITLE = /^(budget|statement of accounts?|details|workshop details|event details|overview|timeline|agenda|programme( outline)?|program( outline)?|thank you|q ?& ?a|recap|summary|photos?|sign ?ups? are full!?|we need volunteers.*)$/i
// Also a full stop typed instead of a comma ("Hong Wen. Ryan"), but not an initial ("J. Tan").
const NAME_SEP = /\s*(?:,|&|\+|\/|\band\b|(?<=[a-z]{2})\.(?=\s))\s*/i
// Page numbers, including Google Slides' slide-number placeholder "‹#›".
const PAGE_NO = /^(\d+|‹#›|<#>)$/

/**
 * One consistent event name: drop agenda numbering ("3. Hay Dairies"), labels ("Post event: Pickleball Clinic")
 * and ALL CAPS ("SIGN LANGUAGE WORKSHOP" → "Sign Language Workshop"; short acronyms like "KCUTS" stay).
 */
export function cleanTitle(t: string): string {
  let s = t.replace(/\s+/g, ' ').trim()
    .replace(/^(\d{1,2}(\.\d{1,2})*[.)]|[a-z][.)])\s*/i, '')
    // A label before a colon made only of these words: "Post event:", "Past Event Report:", "Upcoming project –".
    .replace(/^(?:(?:post|pre|past|upcoming|on-?going|new|recap|update|event|project|report|summary)[- ]?\s*){1,4}[:\-–]\s*/i, '')
    .trim()
  if (s === s.toUpperCase() && /[A-Z]{2}/.test(s) && (s.includes(' ') || s.length > 6))
    s = s.toLowerCase().replace(/(^|[\s(/-])([a-z])/g, (_, p, c) => p + c.toUpperCase())
  return s
}
const NAME_PART = /^[A-Za-z][A-Za-z.'’-]*(?: [A-Za-z][A-Za-z.'’-]*){0,3}$/

/** Matches a written name ("Kai Wen", "Priscilla", "Marcus") to exactly one person in the list, if possible. */
function resolveIn(people: Person[]) {
  const index = people.map(p => ({ id: p.id, toks: tokens(p.name), nick: p.nick ? tokens(p.nick).join(' ') : '' }))
  const containsRun = (hay: string[], t: string[]) => {
    for (let i = 0; i + t.length <= hay.length; i++) if (t.every((x, k) => hay[i + k] === x)) return true
    // "Kaiwen" written for "Kai Wen"
    const squash = t.join('')
    for (let i = 0; i < hay.length; i++) for (let j = i + 2; j <= hay.length; j++) if (hay.slice(i, j).join('') === squash) return true
    return false
  }
  return (part: string): string | 'ambiguous' | null => {
    const t = tokens(part)
    if (!t.length) return null
    const whole = t.join(' ')
    const exact = index.filter(p => p.toks.join(' ') === whole || p.nick === whole)
    if (exact.length === 1) return exact[0].id
    const hits = index.filter(p => containsRun(p.toks, t) || p.nick === whole)
    return hits.length === 1 ? hits[0].id : hits.length > 1 ? 'ambiguous' : null
  }
}
type Resolve = (part: string) => string | 'ambiguous' | null

/** Committee members (from the minutes) first; volunteers from the sign-up sheet only if no member fits. */
function resolver(primary: Person[], fallback: Person[]): Resolve {
  const a = resolveIn(primary), b = resolveIn(fallback)
  return part => a(part) ?? b(part)
}

/** A line like "Priscilla, Kai Wen, Marcus & Jia En" (optionally "ICs: …"): mostly names of people we know. */
function namesLine(raw: string, resolve: Resolve) {
  const line = raw.replace(/^[^:]{1,25}:\s*/, '')
  if (line.includes(':') || line.length > 120) return null
  const parts = line.split(NAME_SEP).map(s => s.trim()).filter(Boolean)
  if (!parts.length || parts.length > 12 || !parts.every(p => NAME_PART.test(p))) return null
  const resolved = parts.map(p => ({ part: p, id: resolve(p) }))
  const known = resolved.filter(r => r.id).length
  return known >= 1 && known / parts.length >= 0.5 ? resolved : null
}

export function projectsFrom(decks: Deck[], people: Person[], fallback: Person[] = []): Project[] {
  const resolve = resolver(people, fallback)
  const projects = new Map<string, Project>()
  const project = (title: string, deck: string) => {
    const key = normalise(title)
    const p: Project = projects.get(key) ?? { key, name: title, aka: [], date: null, decks: [], people: new Map(), unmatched: [] }
    if (!p.decks.includes(deck)) p.decks.push(deck)
    projects.set(key, p)
    return p
  }
  for (const deck of decks) {
    let chapter = ''
    // The project a title slide ("2. Drone Workshop x CAAS") started; its detail slides ("Build", "Fly") count toward it.
    let current: Project | null = null
    // The previous names slide: a next slide with the same names box ("Fly" after "Drone Workshop") is the same project.
    let prev = null as { p: Project; names: string } | null
    for (const slide of deck.slides) {
      const lines = slide.blocks.flatMap(b => b.lines)
      // The heading may be split over two lines in one box ("CHAPTER 05" / "OUR PROJECTS").
      const heads = [...lines, ...slide.blocks.map(b => b.lines.join(' '))].map(l => l.match(CHAPTER_RE)).filter(Boolean) as RegExpMatchArray[]
      const ch = heads.find(m => m[1].trim()) ?? heads[0]
      if (ch && ch[1] !== chapter) { chapter = ch[1]; current = null; prev = null }
      if (!/project/i.test(chapter)) continue
      const names = lines.map(l => ({ line: l, parts: namesLine(l, resolve) })).filter(x => x.parts)
      const nameText = new Set(names.map(n => n.line))
      // Title: the slide's title box, else its biggest text, skipping the chapter header and names lines.
      const title = [...slide.blocks].sort((a, b) => Number(b.title) - Number(a.title) || b.size - a.size)
        .map(b => cleanTitle(b.lines.filter(l => !nameText.has(l) && !CHAPTER_RE.test(l) && !PAGE_NO.test(l.trim())).join(' ')))
        .find(t => t.length >= 3 && t.length <= 80 && !CHAPTER_RE.test(t) && !DIVIDER_RE.test(t) && !GENERIC_TITLE.test(t))
      if (!names.length) {
        // A slide with just a big title (and maybe a page number) introduces a new project.
        const text = lines.filter(l => !PAGE_NO.test(l.trim()) && !CHAPTER_RE.test(l) && !DIVIDER_RE.test(l))
        if (title && text.length <= 3) { current = project(title, deck.name); prev = null }
        if (current) current.date ??= eventDate(current.name, lines)
        continue
      }
      // Names slide: belongs to the project its title slide started, else it's a project of its own.
      // Compare the people named, not the exact text ("ICs: Alex, Sam" = "Sam & Alex").
      const namesKey = [...new Set(names.flatMap(n => n.parts!.map(r => r.id && r.id !== 'ambiguous' ? r.id : normalise(r.part))))].sort().join('|')
      const p: Project | null = current ?? (prev?.names === namesKey ? prev.p : title ? project(title, deck.name) : null)
      if (!p) continue
      prev = { p, names: namesKey }
      p.date ??= eventDate(p.name, lines)
      for (const n of names) for (const r of n.parts!) {
        if (r.id && r.id !== 'ambiguous') { if (!p.people.has(r.id)) p.people.set(r.id, n.line) }
        else {
          const label = r.id === 'ambiguous' ? `${r.part} (more than one person)` : `${r.part} (not found)`
          if (!p.unmatched.includes(label)) p.unmatched.push(label)
        }
      }
    }
  }
  // A title slide with no names anywhere after it isn't a project anyone was in charge of.
  return mergeRenamed([...projects.values()].filter(p => p.people.size || p.unmatched.length))
    .sort((a, b) => (a.date ?? '9999').localeCompare(b.date ?? '9999') || a.name.localeCompare(b.name))
}

/**
 * Same event name written differently: all words of the shorter name appear in the longer one
 * ("Drone Workshop" / "Drone Workshop x CAAS"), or a near-identical spelling ("HayDiaries" / "Hay Dairies").
 */
const similarName = (a: string, b: string) => {
  const [x, y] = [normalise(a).split(' '), normalise(b).split(' ')].sort((m, n) => m.length - n.length)
  if (x.every(w => y.includes(w))) return true
  const [sa, sb] = [x.join(''), y.join('')]
  return Math.min(sa.length, sb.length) >= 6 && jaroWinkler(sa, sb) >= 0.92
}

/**
 * Mostly the same people and either the same date (renamed between decks: "Bouquet Making" / "Flower Arrangement")
 * or one without a date and a shorter form of the other's name ("Drone Workshop" / "Drone Workshop x CAAS").
 */
function mergeRenamed(list: Project[]): Project[] {
  const out: Project[] = []
  for (const p of list) {
    const twin = p.people.size ? out.find(o => {
      if (!o.people.size) return false
      const samePeople = p.people.size >= 2 && p.people.size === o.people.size && [...p.people.keys()].every(id => o.people.has(id))
      const sameEvent = p.date && o.date ? o.date === p.date : similarName(o.name, p.name) || samePeople
      if (!sameEvent) return false
      const shared = [...p.people.keys()].filter(id => o.people.has(id)).length
      return shared / Math.min(o.people.size, p.people.size) >= 0.5
    }) : undefined
    if (!twin) { out.push(p); continue }
    // Keep the fuller name ("Hay Dairies" over "HayDiaries", "Drone Workshop x CAAS" over "Drone Workshop") as the main one.
    twin.date ??= p.date
    const words = (n: string) => n.split(' ').length
    if (words(p.name) > words(twin.name)) { twin.aka.push(twin.name); twin.name = p.name }
    else twin.aka.push(p.name)
    twin.aka.push(...p.aka)
    p.decks.forEach(d => { if (!twin.decks.includes(d)) twin.decks.push(d) })
    p.people.forEach((line, id) => { if (!twin.people.has(id)) twin.people.set(id, line) })
    p.unmatched.forEach(u => { if (!twin.unmatched.includes(u)) twin.unmatched.push(u) })
  }
  return out
}

/** Event date from the title, else the slide ("Date: Saturday, 31 October 2026"), else null. */
export function eventDate(name: string, lines: string[]): string | null {
  for (const text of [name, ...lines.slice(0, 80)]) {
    let m = text.match(/\b(\d{1,2})(?:st|nd|rd|th)?[\s_-]+([A-Za-z]{3,9})\.?,?[\s_-]+(\d{4})\b/)
    if (m && monthIndex(m[2]) && +m[1] >= 1 && +m[1] <= 31) return iso(+m[3], monthIndex(m[2]), +m[1])
    m = text.match(/\b(\d{1,2})[/.](\d{1,2})[/.](20\d{2})\b/)
    if (m && +m[2] >= 1 && +m[2] <= 12) return iso(+m[3], +m[2], +m[1])
  }
  return null
}

const decodeXml = (s: string) =>
  s.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, '&')
const paras = (xml: string) =>
  xml.split(/<\/a:p>/).map(p => decodeXml(
    p.replace(/<a:br\b[^>]*?(?:\/>|>[\s\S]*?<\/a:br>)/g, ' ') // soft line break (self-closing or with run properties)
      .replace(/<[^>]+>/g, ''),
  ).replace(/\s+/g, ' ').trim()).filter(Boolean)

/** Slides of a .pptx (Google Slides are exported as .pptx): each text box with its font size and whether it's the title. */
export async function pptxSlides(buf: ArrayBuffer): Promise<Slide[]> {
  const { unzipSync, strFromU8 } = await import('fflate')
  const files = unzipSync(new Uint8Array(buf), { filter: f => /^ppt\/slides\/slide\d+\.xml$/.test(f.name) })
  const num = (n: string) => Number(n.match(/slide(\d+)\.xml$/)![1])
  return Object.keys(files).sort((a, b) => num(a) - num(b)).map(name => {
    const xml = strFromU8(files[name])
    const shapes: Block[] = [...xml.matchAll(/<p:sp[\s>][\s\S]*?<\/p:sp>/g)].map(([sp]) => ({
      lines: paras(sp),
      size: Math.max(0, ...[...sp.matchAll(/\bsz="(\d+)"/g)].map(m => Number(m[1]))),
      title: /<p:ph[^>]*type="(?:title|ctrTitle)"/.test(sp),
    }))
    const tables: Block[] = [...xml.matchAll(/<a:tbl>[\s\S]*?<\/a:tbl>/g)].map(([t]) => ({ lines: paras(t), size: 0, title: false }))
    return { blocks: [...shapes, ...tables].filter(b => b.lines.length) }
  })
}
