// Pulls the response sheet, the minutes folder and the events folder from Google Drive.
// Results are cached in this browser so pages keep their data; only new or changed files are re-read.
import { eventDate, pptxLines, type EventDoc } from './events'
import { parseFormRows, type FormRow } from './form'
import { downloadFile, exportText, fetchSheet, googleToken, isMinutesFile, listFolder, MIME, type DriveFile } from './google'
import type { ParsedMeeting } from './members'
import { extractText, parseMinutesText } from './minutes'
import type { Settings } from './settings'

export type Cache = {
  parser: number               // bump PARSER_VERSION to re-read every file after a parsing fix
  syncedAt: string | null
  sheet: { rows: FormRow[]; colOf: Record<string, number>; skipped: number } | null
  minutes: Record<string, { modified: string; name: string; meeting: ParsedMeeting | null; note?: string }>
  eventFiles: Record<string, { modified: string; name: string; lines: string[]; note?: string }>
  events: { id: string; name: string; fileIds: string[] }[]
  errors: { sheet?: string; minutes?: string; events?: string }
}
const PARSER_VERSION = 2
export const EMPTY_CACHE: Cache = { parser: PARSER_VERSION, syncedAt: null, sheet: null, minutes: {}, eventFiles: {}, events: [], errors: {} }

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
  try { sessionStorage.setItem(KEY, JSON.stringify(c)); return true } catch { return false }
}
export const clearCache = () => { try { sessionStorage.removeItem(KEY); sessionStorage.removeItem('plyn-google-token') } catch { /* ignore */ } }

async function readTables(file: File): Promise<{ name: string; table: unknown[][] }[]> {
  const XLSX = await import('xlsx')
  const wb = /\.csv$/i.test(file.name)
    ? XLSX.read(await file.text(), { type: 'string', raw: true })
    : XLSX.read(await file.arrayBuffer(), { cellDates: true })
  return wb.SheetNames.map(name => ({ name, table: XLSX.utils.sheet_to_json<unknown[]>(wb.Sheets[name], { header: 1, raw: true, defval: '', blankrows: true }) }))
}

const EVENT_FILE = (f: DriveFile) => [MIME.gslides, MIME.pptx, MIME.pdf, MIME.gdoc, MIME.docx].includes(f.mimeType) || /\.(pptx|pdf|docx)$/i.test(f.name)
const textLines = (t: string) => t.split(/\r?\n/).map(l => l.replace(/\s+/g, ' ').trim().slice(0, 300)).filter(l => /[a-z]/i.test(l))

async function eventFileLines(f: DriveFile, token: string): Promise<string[]> {
  if (f.mimeType === MIME.gslides || f.mimeType === MIME.gdoc) return textLines(await exportText(f, token))
  const file = await downloadFile(f, token)
  if (f.mimeType === MIME.pptx || /\.pptx$/i.test(f.name)) return pptxLines(await file.arrayBuffer())
  return textLines(await extractText(file))
}

export async function syncAll(s: Settings, prev: Cache, progress: (msg: string) => void): Promise<Cache> {
  progress('Connecting to Google…')
  const token = await googleToken(s.google.clientId)
  const next: Cache = { ...prev, parser: PARSER_VERSION, errors: {} }
  // A failed read is stored with modified: '' so the next sync tries it again.

  if (s.google.sheetUrl) {
    try {
      progress('Reading volunteer responses…')
      const sheets = await readTables(await fetchSheet(s.google.sheetUrl, token))
      const tab = sheets.find(t => /form responses/i.test(t.name)) ?? sheets.find(t => t.table.some(r => r.some(c => /^timestamp/i.test(String(c))))) ?? sheets[0]
      const r = parseFormRows(tab.table)
      next.sheet = { rows: r.rows, colOf: r.colOf, skipped: r.skipped }
    } catch (e: any) { next.errors.sheet = e.message }
  }

  if (s.google.folderUrl) {
    try {
      const files = (await listFolder(s.google.folderUrl, token)).filter(isMinutesFile)
      const minutes: Cache['minutes'] = {}
      for (const [i, f] of files.entries()) {
        const old = prev.minutes[f.id]
        if (old && old.modified === f.modifiedTime) { minutes[f.id] = old; continue }
        progress(`Reading minutes ${i + 1} of ${files.length}…`)
        try {
          const file = await downloadFile(f, token)
          const p = parseMinutesText(await extractText(file), file.name)
          minutes[f.id] = {
            modified: f.modifiedTime ?? '', name: f.name,
            meeting: p.date ? { fileId: f.id, file: f.name, date: p.date, ordinal: p.ordinal, lines: p.lines, staff: p.staff, warnings: p.warnings } : null,
            note: p.date ? undefined : 'No meeting date found in the file or its name.',
          }
        } catch (e: any) { minutes[f.id] = { modified: '', name: f.name, meeting: null, note: e.message } }
      }
      next.minutes = minutes
    } catch (e: any) { next.errors.minutes = e.message }
  }

  if (s.google.eventsUrl) {
    try {
      progress('Checking the events folder…')
      const top = await listFolder(s.google.eventsUrl, token)
      const events: Cache['events'] = []
      const wanted: DriveFile[] = []
      for (const item of top) {
        if (item.mimeType === MIME.folder) {
          // A subfolder per event: read every slide deck inside it.
          const files = (await listFolder(item.id, token)).filter(EVENT_FILE)
          events.push({ id: item.id, name: item.name, fileIds: files.map(f => f.id) })
          wanted.push(...files)
        } else if (EVENT_FILE(item)) {
          events.push({ id: item.id, name: item.name.replace(/\.(pptx|pdf|docx)$/i, ''), fileIds: [item.id] })
          wanted.push(item)
        }
      }
      const eventFiles: Cache['eventFiles'] = {}
      for (const [i, f] of wanted.entries()) {
        const old = prev.eventFiles[f.id]
        if (old && old.modified === f.modifiedTime) { eventFiles[f.id] = old; continue }
        progress(`Reading event slides ${i + 1} of ${wanted.length}…`)
        try { eventFiles[f.id] = { modified: f.modifiedTime ?? '', name: f.name, lines: await eventFileLines(f, token) } }
        catch (e: any) { eventFiles[f.id] = { modified: '', name: f.name, lines: [], note: e.message } }
      }
      next.events = events
      next.eventFiles = eventFiles
    } catch (e: any) { next.errors.events = e.message }
  }

  next.syncedAt = new Date().toISOString()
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

export function eventsFrom(c: Cache): EventDoc[] {
  return c.events.map(e => {
    const files = e.fileIds.map(id => c.eventFiles[id]).filter(Boolean)
    const lines = files.flatMap(f => f.lines)
    const notes = files.filter(f => f.note).map(f => `${f.name}: ${f.note}`)
    return { id: e.id, name: e.name, date: eventDate(e.name, lines), lines, files: files.map(f => f.name), note: notes.join('; ') || (lines.length ? undefined : 'No readable text') }
  }).sort((a, b) => (a.date ?? '9').localeCompare(b.date ?? '9'))
}
