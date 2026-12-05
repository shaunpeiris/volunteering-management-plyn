// Pulls the response sheet, the minutes folder and the meeting slides folder from Google Drive.
// Each part is shown as soon as it's ready. Only new or changed files are re-read.
import { pptxSlides, type Deck, type Slide } from './events'
import { parseFormRows, type FormRow } from './form'
import { downloadFile, exportPptx, fetchSheet, googleToken, isMinutesFile, listFolder, MIME, type DriveFile } from './google'
import type { ParsedMeeting } from './members'
import { extractText, parseMinutesText } from './minutes'
import type { Settings } from './settings'

export type Cache = {
  parser: number               // bump PARSER_VERSION to re-read every file after a parsing fix
  syncedAt: string | null
  sheet: { rows: FormRow[]; colOf: Record<string, number>; skipped: number; tab: string } | null
  minutes: Record<string, { modified: string; name: string; meeting: ParsedMeeting | null; note?: string }>
  decks: Record<string, { modified: string; name: string; slides: Slide[]; note?: string }>
  errors: { sheet?: string; minutes?: string; events?: string }
}
const PARSER_VERSION = 4
export const EMPTY_CACHE: Cache = { parser: PARSER_VERSION, syncedAt: null, sheet: null, minutes: {}, decks: {}, errors: {} }

// Session storage: survives page changes and reloads, but is gone when the browser closes,
// so volunteers' details aren't left readable on a shared computer.
const KEY = 'plyn-vm-cache'
export function loadCache(): Cache {
  try {
    localStorage.removeItem(KEY) // older versions kept it permanently
    const c = JSON.parse(sessionStorage.getItem(KEY) ?? 'null')
    return c && c.parser === PARSER_VERSION ? { ...EMPTY_CACHE, ...c } : EMPTY_CACHE
  } catch { return EMPTY_CACHE }
}
/** False when the browser has no room; the data still works until the tab is closed. */
export function saveCache(c: Cache): boolean {
  try { sessionStorage.setItem(KEY, JSON.stringify(c)); return true }
  catch { try { sessionStorage.removeItem(KEY) } catch { /* ignore */ } return false } // never reload an older copy
}
export const clearCache = () => { try { sessionStorage.removeItem(KEY); sessionStorage.removeItem('plyn-google-token') } catch { /* ignore */ } }

async function readTables(file: File): Promise<{ name: string; table: unknown[][] }[]> {
  const XLSX = await import('xlsx')
  const wb = /\.csv$/i.test(file.name)
    ? XLSX.read(await file.text(), { type: 'string', raw: true })
    : XLSX.read(await file.arrayBuffer(), { cellDates: true })
  return wb.SheetNames.map(name => ({ name, table: XLSX.utils.sheet_to_json<unknown[]>(wb.Sheets[name], { header: 1, raw: true, defval: '', blankrows: true }) }))
}

const isDeck = (f: DriveFile) => f.mimeType === MIME.gslides || f.mimeType === MIME.pptx || /\.pptx$/i.test(f.name)

/**
 * onPartial is called after each source (responses, then minutes, then slides) so the app can show
 * what's ready while the rest loads. A failed file is stored with modified: '' so it's retried next sync.
 */
export async function syncAll(s: Settings, prev: Cache, progress: (msg: string) => void, onPartial: (c: Cache) => void): Promise<Cache> {
  progress('Connecting to Google…')
  const token = await googleToken(s.google.clientId)
  let next: Cache = { ...prev, parser: PARSER_VERSION, errors: {} }
  const publish = () => { next = { ...next, syncedAt: new Date().toISOString() }; onPartial(next) }

  if (s.google.sheetUrl) {
    try {
      progress('Reading volunteer responses…')
      const sheets = await readTables(await fetchSheet(s.google.sheetUrl, token))
      const tab = sheets.find(t => /form responses/i.test(t.name)) ?? sheets.find(t => t.table.some(r => r.some(c => /^timestamp/i.test(String(c))))) ?? sheets[0]
      const r = parseFormRows(tab.table)
      next.sheet = { rows: r.rows, colOf: r.colOf, skipped: r.skipped, tab: tab.name }
    } catch (e: any) { next.errors.sheet = e.message }
    publish()
  }

  if (s.google.folderUrl) {
    try {
      // Minutes directly in the folder, or one level down in subfolders.
      const top = await listFolder(s.google.folderUrl, token)
      const files = top.filter(isMinutesFile)
      for (const sub of top.filter(f => f.mimeType === MIME.folder)) files.push(...(await listFolder(sub.id, token)).filter(isMinutesFile))
      const minutes: Cache['minutes'] = {}
      for (const [i, f] of files.entries()) {
        const old = prev.minutes[f.id]
        if (old && old.modified && old.modified === f.modifiedTime) { minutes[f.id] = old; continue }
        progress(`Reading minutes ${i + 1} of ${files.length}…`)
        try {
          const file = await downloadFile(f, token)
          const p = parseMinutesText(await extractText(file), file.name)
          // No date or no attendance list: don't use it (an empty list would mark everyone absent).
          const note = !p.date ? 'No meeting date found in the file or its name.'
            : !p.lines.length ? 'No PRESENT / ABSENT WITH APOLOGIES list found in the file.' : undefined
          minutes[f.id] = {
            modified: f.modifiedTime ?? '', name: f.name, note,
            meeting: note ? null : { fileId: f.id, file: f.name, date: p.date!, ordinal: p.ordinal, lines: p.lines, staff: p.staff, warnings: p.warnings },
          }
        } catch (e: any) {
          // Keep the last good copy if a changed file can't be read this time; retry next sync.
          minutes[f.id] = { modified: '', name: f.name, meeting: old?.meeting ?? null, note: `Couldn't read it this time: ${e.message}` }
        }
      }
      next.minutes = minutes
    } catch (e: any) { next.errors.minutes = e.message }
    publish()
  }

  if (s.google.eventsUrl) {
    try {
      progress('Checking the meeting slides folder…')
      // Decks directly in the folder, or one level down in subfolders.
      const top = await listFolder(s.google.eventsUrl, token)
      const found: DriveFile[] = top.filter(isDeck)
      for (const sub of top.filter(f => f.mimeType === MIME.folder)) found.push(...(await listFolder(sub.id, token)).filter(isDeck))
      const decks: Cache['decks'] = {}
      for (const [i, f] of found.entries()) {
        const old = prev.decks[f.id]
        if (old && old.modified && old.modified === f.modifiedTime) { decks[f.id] = old; continue }
        progress(`Reading slides ${i + 1} of ${found.length}…`)
        try {
          const buf = f.mimeType === MIME.gslides ? await exportPptx(f, token) : await (await downloadFile(f, token)).arrayBuffer()
          decks[f.id] = { modified: f.modifiedTime ?? '', name: f.name.replace(/\.pptx$/i, ''), slides: await pptxSlides(buf) }
        } catch (e: any) { decks[f.id] = { modified: '', name: f.name, slides: old?.slides ?? [], note: `Couldn't read it this time: ${e.message}` } }
      }
      next.decks = decks
    } catch (e: any) { next.errors.events = e.message }
  }

  publish()
  return next
}

export function meetingsFrom(c: Cache, s: Settings): ParsedMeeting[] {
  // One file per date; if two files share a date, the later-modified one wins.
  const byDate = new Map<string, { m: ParsedMeeting; modified: string }>()
  for (const f of Object.values(c.minutes)) {
    const m = f.meeting
    if (!m || m.date < s.termStart || m.date > s.termEnd) continue
    const cur = byDate.get(m.date)
    if (!cur || f.modified > cur.modified) byDate.set(m.date, { m, modified: f.modified })
  }
  return [...byDate.values()].map(v => v.m)
}

export const decksFrom = (c: Cache): Deck[] =>
  Object.values(c.decks).map(d => ({ name: d.name, slides: d.slides })).sort((a, b) => a.name.localeCompare(b.name))
