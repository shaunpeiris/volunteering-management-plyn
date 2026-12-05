import { iso, monthIndex } from './dates'
import { splitNick } from './names'

// ── Roles ─────────────────────────────────────────────────────────
// Longest first: "Assistant Secretary" before "Secretary", "Grassroots Member" before "Member".
const ROLE_PATTERNS: [string, string][] = [
  ['Assistant Secretary', 'assistant secretary|asst\\.? secretary'],
  ['Assistant Treasurer', 'assistant treasurer|asst\\.? treasurer'],
  ['Grassroots Member', 'grassroots member|grm'],
  ['Media and Publicity', 'media (?:and|&) publicity'],
  ['Vice-Chairman', 'vice[- ]?chair(?:man|person)'],
  ['Chairman', 'chair(?:man|person)'],
  ['Secretary', 'secretary'],
  ['Treasurer', 'treasurer'],
  ['Auditor', 'auditor'],
  ['Observer', 'observer'],
  ['Member', 'member|grl'],
]
// A role may be followed by a note in brackets: "Vice-Chairman (Events)".
const ROLE_RES = ROLE_PATTERNS.map(([role, p]) => [role, new RegExp(`^(.*\\S)\\s+(?:${p})(?:\\s*\\([^)]*\\))?$`, 'i')] as const)

export const KOB_TITLES = ['Chairman', 'Vice-Chairman', 'Secretary', 'Assistant Secretary', 'Treasurer', 'Assistant Treasurer', 'Auditor', 'Media and Publicity']
export const ALL_TITLES = [...KOB_TITLES, 'Member', 'Observer', 'Grassroots Member']

export type RoleCat = 'kob' | 'grl' | 'grm' | 'observer' | 'staff' | 'unknown'

/** Canonical title for free text ("GRM" → "Grassroots Member", "Vice Chairman" → "Vice-Chairman"). */
export function canonicalTitle(t: string | null | undefined): string | null {
  if (!t) return null
  const hit = ROLE_RES.find(([, re]) => re.test('x ' + t.trim()))
  return hit ? hit[0] : t.trim()
}

export function roleCat(title: string | null | undefined): RoleCat {
  const t = canonicalTitle(title)
  if (!t) return 'unknown'
  if (KOB_TITLES.includes(t)) return 'kob'
  if (t === 'Member') return 'grl'
  if (t === 'Grassroots Member') return 'grm'
  if (t === 'Observer') return 'observer'
  return 'unknown'
}
/** Observer, GRL and KOB are expected at monthly meetings. GRMs and staff are not. */
export const isExpected = (title: string | null | undefined) => ['kob', 'grl', 'observer'].includes(roleCat(title))
export const isGrlOrKob = (title: string | null | undefined) => ['kob', 'grl'].includes(roleCat(title))

// ── Parsing ───────────────────────────────────────────────────────
export type Section = 'present' | 'apologies' | 'absent'
export type ParsedLine = { section: Section; raw: string; name: string; nick: string | null; role: string }
export type ParsedMinutes = {
  fileName: string
  headerDate: string | null
  fileDate: string | null
  date: string | null
  ordinal: number | null
  lines: ParsedLine[]
  staff: string[]
  warnings: string[]
}

const TITLE_RE = /^(?:Mrs|Mdm|Miss|Mr|Ms|Dr)\.?(?:\s+|(?=[A-Z]))/
// A heading may share a table row with the first name: "PRESENT<tab>Ms A Tan<tab>Chairman".
const SECTION_RE = /^(PRESENT|IN ATTENDANCE|ABSENT WITH APOLOG(?:Y|IES)|APOLOG(?:Y|IES)|ABSENT)\s*:?(?:\s*\t\s*(.*))?$/i
const STOP_RE = /^(remarks\s+presenter|\d+(\.\d+)?\.?\s+commencement|commencement of meeting)/i

function dateFrom(re: RegExp, s: string): string | null {
  const m = s.match(re)
  if (!m) return null
  const mon = monthIndex(m[2])
  const d = Number(m[1]), y = Number(m[3])
  return mon && d >= 1 && d <= 31 ? iso(y, mon, d) : null
}

export function parseMinutesText(text: string, fileName = ''): ParsedMinutes {
  const flat = text.replace(/\s+/g, ' ').toUpperCase()
  const headerDate = dateFrom(/HELD ON\s+(?:[A-Z]+DAY,?\s+)?(\d{1,2})\s*(?:ST|ND|RD|TH)?\s+([A-Z]+),?\s+(\d{4})/, flat)
  const fileDate = dateFrom(/(\d{1,2})[\s_-]+([A-Za-z]{3,9})[\s_-]+(\d{4})/, fileName)
  const ord = flat.match(/NOTES OF THE\s+(\d+)\s*(?:ST|ND|RD|TH)?\s+MEETING/)
  const warnings: string[] = []
  if (headerDate && fileDate && headerDate !== fileDate)
    warnings.push(`The header says ${headerDate} but the file name says ${fileDate}. Check the date.`)
  if (!headerDate && !fileDate) warnings.push('No meeting date found in the file or its name.')

  const lines: ParsedLine[] = []
  const staff: string[] = []
  let section: Section | 'staff' | null = null
  let pending = ''

  const flush = () => {
    if (pending && section && section !== 'staff') {
      warnings.push(`No role found for "${pending}".`)
      lines.push(toLine(section, pending, 'Unknown'))
    }
    pending = ''
  }

  const handle = (line: string) => {
    if (!section) return
    if (/^(page\s+)?\d+(\s+of\s+\d+)?$/i.test(line)) return // PDF page numbers
    if (section === 'staff') { staff.push(line); return }
    // A new "Mr/Ms …" line is a new person, never the end of the previous name.
    if (pending && TITLE_RE.test(line)) flush()
    const s = pending ? `${pending} ${line}` : line
    const hit = ROLE_RES.map(([role, re]) => [role, s.match(re)] as const).find(([, m]) => m)
    if (hit) {
      lines.push(toLine(section, hit[1]![1], hit[0]))
      pending = ''
    } else {
      pending = s // wrapped name: join with the next line
    }
  }

  for (const rawLine of text.split(/\r?\n/)) {
    const raw = rawLine.trim()
    const line = raw.replace(/\s+/g, ' ')
    if (!line) continue
    if (STOP_RE.test(line)) break
    const sec = raw.match(SECTION_RE)
    if (sec) {
      flush()
      const h = sec[1].toUpperCase()
      section = h === 'PRESENT' ? 'present' : h === 'IN ATTENDANCE' ? 'staff' : h === 'ABSENT' ? 'absent' : 'apologies'
      if (sec[2]?.trim()) handle(sec[2].replace(/\s+/g, ' ').trim())
      continue
    }
    handle(line)
  }
  flush()

  return {
    fileName, headerDate, fileDate, date: headerDate ?? fileDate,
    ordinal: ord ? Number(ord[1]) : null, lines, staff, warnings,
  }
}

function toLine(section: Section, rawName: string, role: string): ParsedLine {
  const stripped = rawName.replace(TITLE_RE, '').trim()
  const { name, nick } = splitNick(stripped)
  return { section, raw: `${rawName} ${role}`.trim(), name, nick, role }
}

// ── File extraction (browser) ─────────────────────────────────────
const decode = (s: string) =>
  s.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, '&')

/** Paragraphs → lines; table cells → tab-separated, one row per line. */
export function docxXmlToText(xml: string): string {
  return decode(
    xml
      .replace(/<w:tc[ >][\s\S]*?<\/w:tc>/g, tc => tc.replace(/<\/w:p>/g, ' ') + '\t')
      .replace(/<\/w:tr>/g, '\n')
      .replace(/<w:tab\s*\/>/g, '\t')
      .replace(/<w:br\s*\/>/g, '\n')
      .replace(/<\/w:p>/g, '\n')
      .replace(/<[^>]+>/g, ''),
  )
}

export async function extractText(file: File): Promise<string> {
  const buf = await file.arrayBuffer()
  if (/\.docx$/i.test(file.name)) {
    const { unzipSync, strFromU8 } = await import('fflate')
    const files = unzipSync(new Uint8Array(buf), { filter: f => f.name === 'word/document.xml' })
    const xml = files['word/document.xml']
    if (!xml) throw new Error('Not a valid .docx file')
    return docxXmlToText(strFromU8(xml))
  }
  if (/\.pdf$/i.test(file.name)) return extractPdf(buf)
  throw new Error('Only .docx and .pdf files are supported')
}

async function extractPdf(buf: ArrayBuffer): Promise<string> {
  const pdfjs = await import('pdfjs-dist')
  const worker = await import('pdfjs-dist/build/pdf.worker.min.mjs?url')
  pdfjs.GlobalWorkerOptions.workerSrc = worker.default
  const doc = await pdfjs.getDocument({ data: buf }).promise
  const out: string[] = []
  for (let p = 1; p <= doc.numPages; p++) {
    const page = await doc.getPage(p)
    const content = await page.getTextContent()
    // Group text items into lines by y-position, then order by x.
    const rows: { y: number; items: { x: number; s: string }[] }[] = []
    for (const it of content.items as any[]) {
      if (!it.str?.trim()) continue
      const x = it.transform[4], y = it.transform[5]
      let row = rows.find(r => Math.abs(r.y - y) <= 2)
      if (!row) rows.push((row = { y, items: [] }))
      row.items.push({ x, s: it.str })
    }
    rows.sort((a, b) => b.y - a.y)
    for (const r of rows) out.push(r.items.sort((a, b) => a.x - b.x).map(i => i.s).join(' '))
  }
  const text = out.join('\n')
  // ponytail: no OCR; scanned PDFs are rare, so ask for the .docx instead of shipping tesseract.
  if (text.replace(/\s/g, '').length < 50) throw new Error('This PDF has no text layer (scanned). Put the .docx or a Google Doc version in the Drive folder instead.')
  return text
}
