// Settings live in this browser only. Nothing about volunteers is stored here.

export type Settings = {
  name: string                      // your name, used as {sender_name} in messages
  termName: string
  termStart: string
  termEnd: string
  threshold: number                 // GRL/KOB: fraction of meetings held
  consecutiveMisses: number
  observerRequired: number
  observerWindowMonths: number
  newSignupCriticalDays: number
  grlFollowupDays: number
  paPendingDays: number
  noMeetingMonths: number[]         // every year, 1-12 (August by default)
  noMeetingSpecific: string[]       // 'YYYY-MM' marked "no meeting" by you
  meetingExpected: string[]         // 'YYYY-MM' you marked as "meeting held, minutes missing"
  intakeFlagsFrom: string           // follow-up flags only for sign-ups on/after this date
  nextMeeting: string
  nextBrief: string
  volunteerBrief: string            // free text, e.g. "10 April (Friday), 7.30pm-8pm" (online briefing for ad-hoc volunteers)
  links: { telegram_channel: string; telegram_group: string; pa_form_link: string; faq_link: string }
  templates: Record<string, string> // your edits to the default template text
  google: { clientId: string; sheetUrl: string; folderUrl: string; eventsUrl: string }
}

export const DEFAULT_SETTINGS: Settings = {
  name: '',
  termName: '4th Term',
  termStart: '2025-09-30',
  termEnd: '2027-09-30',
  threshold: 0.5,
  consecutiveMisses: 3,
  observerRequired: 3,
  observerWindowMonths: 6,
  newSignupCriticalDays: 7,
  grlFollowupDays: 21,
  paPendingDays: 30,
  noMeetingMonths: [8],
  noMeetingSpecific: [],
  meetingExpected: [],
  intakeFlagsFrom: '2025-09-30',
  nextMeeting: '',
  nextBrief: '',
  volunteerBrief: '',
  links: {
    telegram_channel: 't.me/payalebaryn',
    telegram_group: 'tinyurl.com/PLYN-AV',
    pa_form_link: 'tinyurl.com/PAVolunteerRegistrationForm',
    faq_link: 'tinyurl.com/PLYN-AV',
  },
  templates: {},
  // PLYN's own Google project and Drive files. Safe to publish: the Client ID is public by design,
  // and the links only open for Google accounts the files are shared with.
  google: {
    clientId: '760441862638-ogq03ik88ktg1n0c3gjlg4ukhq0d1tda.apps.googleusercontent.com',
    sheetUrl: 'https://docs.google.com/spreadsheets/d/1zxvr4jHg-yAo3Gy-qXG7t2rdKskXEuET2lPZ9Nm-MNI/edit#gid=2087285393',
    folderUrl: 'https://drive.google.com/drive/folders/1b-eWUZH1jzj7scfp39SeX5TxrmQ15kpV',
    eventsUrl: 'https://drive.google.com/drive/folders/1VfiGz9dGnZfeorgZMhTDVUgI8_ZGET0U',
  },
}

export function withDefaults(data: Partial<Settings> | null | undefined): Settings {
  const g = data?.google
  return {
    ...DEFAULT_SETTINGS,
    ...(data ?? {}),
    // Only known links (drops fields from older versions, e.g. a PA contact).
    links: Object.fromEntries(Object.entries(DEFAULT_SETTINGS.links).map(([k, v]) => [k, (data?.links as Record<string, string> | undefined)?.[k] || v])) as Settings['links'],
    templates: { ...(data?.templates ?? {}) },
    // A blank field falls back to the default.
    google: {
      clientId: g?.clientId || DEFAULT_SETTINGS.google.clientId,
      sheetUrl: g?.sheetUrl || DEFAULT_SETTINGS.google.sheetUrl,
      folderUrl: g?.folderUrl || DEFAULT_SETTINGS.google.folderUrl,
      eventsUrl: g?.eventsUrl || DEFAULT_SETTINGS.google.eventsUrl,
    },
  }
}

const KEY = 'plyn-vm-settings'
const OLD_DB = 'plyn-vm-hub-db' // earlier version's local database

export function loadSettings(): Settings {
  try {
    const saved = localStorage.getItem(KEY)
    if (saved) return withDefaults(JSON.parse(saved))
    // One-time move from the earlier version: keep your name and settings, then delete its stored volunteer data.
    const old = JSON.parse(localStorage.getItem(OLD_DB) ?? 'null')
    if (old) {
      const s = withDefaults({ ...(old.settings?.[0]?.data ?? {}), name: old.app_user?.[0]?.name ?? '' })
      localStorage.setItem(KEY, JSON.stringify(s))
      localStorage.removeItem(OLD_DB)
      return s
    }
  } catch { /* fall through */ }
  return withDefaults(null)
}

export function persistSettings(s: Settings) {
  try { localStorage.setItem(KEY, JSON.stringify(s)) } catch { /* private mode: keep in memory */ }
}
