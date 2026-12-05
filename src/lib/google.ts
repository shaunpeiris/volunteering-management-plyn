// Read-only Google Drive access straight from the browser (Google Identity Services token flow).
// Needs only a public OAuth Client ID; no server, no secret.

const SCOPE = 'https://www.googleapis.com/auth/drive.readonly'
const TOKEN_KEY = 'plyn-google-token'
const GDOC = 'application/vnd.google-apps.document'
const GSHEET = 'application/vnd.google-apps.spreadsheet'
const DOCX = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
const XLSX = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'

export type DriveFile = { id: string; name: string; mimeType: string; modifiedTime?: string }
export const MIME = {
  folder: 'application/vnd.google-apps.folder',
  gdoc: 'application/vnd.google-apps.document',
  gslides: 'application/vnd.google-apps.presentation',
  docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  pptx: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  pdf: 'application/pdf',
}

let gis: Promise<void> | null = null
/** Load Google's sign-in script ahead of the click, so the consent popup isn't blocked. */
export const loadGoogle = () => (gis ??= new Promise<void>((res, rej) => {
  const s = document.createElement('script')
  s.src = 'https://accounts.google.com/gsi/client'
  s.onload = () => res()
  s.onerror = () => { gis = null; rej(new Error('Could not load Google sign-in. Check your connection.')) }
  document.head.appendChild(s)
}))

function cachedToken(): string | null {
  try {
    const t = JSON.parse(sessionStorage.getItem(TOKEN_KEY) ?? '')
    return t.exp > Date.now() + 60_000 ? t.value : null
  } catch { return null }
}
export const hasGoogleToken = () => !!cachedToken()

export async function googleToken(clientId: string): Promise<string> {
  const cached = cachedToken()
  if (cached) return cached
  await loadGoogle()
  return new Promise((resolve, reject) => {
    const client = (window as any).google.accounts.oauth2.initTokenClient({
      client_id: clientId.trim(),
      scope: SCOPE,
      callback: (r: any) => {
        if (r.error) return reject(new Error(r.error_description || r.error))
        sessionStorage.setItem(TOKEN_KEY, JSON.stringify({ value: r.access_token, exp: Date.now() + r.expires_in * 1000 }))
        resolve(r.access_token)
      },
      error_callback: (e: any) => reject(new Error(e?.type === 'popup_closed' ? 'Google sign-in was closed.' : e?.message || 'Google sign-in failed.')),
    })
    client.requestAccessToken()
  })
}

async function drive(path: string, token: string): Promise<Response> {
  const r = await fetch(`https://www.googleapis.com/drive/v3/${path}`, { headers: { Authorization: `Bearer ${token}` } })
  if (r.status === 401) { sessionStorage.removeItem(TOKEN_KEY); throw new Error('Google access expired. Click Sync again.') }
  if (!r.ok) {
    const j = await r.json().catch(() => null)
    throw new Error(r.status === 404 ? 'File or folder not found. Check the link and that your Google account can open it.' : j?.error?.message ?? `Google Drive error ${r.status}`)
  }
  return r
}

/** Accepts a full Google link or a bare id. */
export function idFromUrl(s: string): string | null {
  const t = s.trim()
  return t.match(/\/d\/([-\w]{20,})/)?.[1] ?? t.match(/folders\/([-\w]{20,})/)?.[1] ?? t.match(/[?&]id=([-\w]{20,})/)?.[1]
    ?? (/^[-\w]{20,}$/.test(t) ? t : null)
}

/** Download as a File the existing parsers understand (Google Docs → .docx, Google Sheets → .xlsx). */
export async function downloadFile(f: DriveFile, token: string): Promise<File> {
  if (f.mimeType === GDOC) {
    const blob = await (await drive(`files/${f.id}/export?mimeType=${encodeURIComponent(DOCX)}`, token)).blob()
    return new File([blob], driveFileName(f))
  }
  if (f.mimeType === GSHEET) {
    const blob = await (await drive(`files/${f.id}/export?mimeType=${encodeURIComponent(XLSX)}`, token)).blob()
    return new File([blob], `${f.name}.xlsx`)
  }
  const blob = await (await drive(`files/${f.id}?alt=media&supportsAllDrives=true`, token)).blob()
  return new File([blob], f.name)
}

/** The name a Drive file is saved under (meeting.source_file), so re-syncs can skip it. */
export const driveFileName = (f: DriveFile) => (f.mimeType === GDOC && !/\.docx$/i.test(f.name) ? `${f.name}.docx` : f.name)

export async function fetchSheet(url: string, token: string): Promise<File> {
  const id = idFromUrl(url)
  if (!id) throw new Error('The sheet link in Settings doesn\'t look like a Google link.')
  const meta = await (await drive(`files/${id}?fields=id,name,mimeType&supportsAllDrives=true`, token)).json()
  return downloadFile(meta, token)
}

/** Everything directly inside a folder (files and subfolders). Accepts a link or an id. */
export async function listFolder(urlOrId: string, token: string): Promise<DriveFile[]> {
  const id = idFromUrl(urlOrId)
  if (!id) throw new Error('That folder link doesn\'t look like a Google Drive link.')
  const out: DriveFile[] = []
  let page = ''
  do {
    const q = encodeURIComponent(`'${id}' in parents and trashed = false`)
    const r = await (await drive(`files?q=${q}&fields=nextPageToken,files(id,name,mimeType,modifiedTime)&pageSize=200&supportsAllDrives=true&includeItemsFromAllDrives=true${page ? `&pageToken=${page}` : ''}`, token)).json()
    out.push(...r.files)
    page = r.nextPageToken ?? ''
  } while (page)
  return out
}

export const isMinutesFile = (f: DriveFile) => f.mimeType === GDOC || f.mimeType === DOCX || f.mimeType === MIME.pdf || /\.(docx|pdf)$/i.test(f.name)

/** A Google Slides deck exported as .pptx, so each slide's text boxes, sizes and title are kept. */
export async function exportPptx(f: DriveFile, token: string): Promise<ArrayBuffer> {
  return (await drive(`files/${f.id}/export?mimeType=${encodeURIComponent(MIME.pptx)}`, token)).arrayBuffer()
}
