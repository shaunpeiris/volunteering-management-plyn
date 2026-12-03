export type Settings = {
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
  defaultFollowupDays: number
  claimHours: number
  noMeetingMonths: number[]         // every year, 1-12 (August by default)
  noMeetingSpecific: string[]       // 'YYYY-MM' one-off gaps
  intakeFlagsFrom: string           // intake flags only for sign-ups on/after this date
  nextMeeting: string
  nextBrief: string
  links: { telegram_channel: string; telegram_group: string; pa_form_link: string; faq_link: string }
  templates: Record<string, string> // overrides of the default template text
  google: { clientId: string; sheetUrl: string; masterlistUrl: string; folderUrl: string; ignored: string[] }
}

export const DEFAULT_SETTINGS: Settings = {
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
  defaultFollowupDays: 7,
  claimHours: 48,
  noMeetingMonths: [8],
  noMeetingSpecific: ['2025-10', '2025-12', '2026-03'],
  intakeFlagsFrom: '2025-09-30',
  nextMeeting: '',
  nextBrief: '',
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
    sheetUrl: 'https://docs.google.com/spreadsheets/d/1zxvr4jHg-yAo3Gy-qXG7t2rdKskXEuET2lPZ9Nm-MNI/edit',
    masterlistUrl: 'https://docs.google.com/spreadsheets/d/1QFL3sTmPLRrQzUn7dHGCMMnEellB1n-odruNisIcv4k/edit',
    folderUrl: 'https://drive.google.com/drive/folders/1b-eWUZH1jzj7scfp39SeX5TxrmQ15kpV',
    ignored: [],
  },
}

export const withDefaults = (data: Partial<Settings> | null | undefined): Settings => ({
  ...DEFAULT_SETTINGS,
  ...(data ?? {}),
  links: { ...DEFAULT_SETTINGS.links, ...(data?.links ?? {}) },
  templates: { ...(data?.templates ?? {}) },
  // A blank saved field falls back to the default, so earlier empty saves don't hide the defaults.
  google: {
    clientId: data?.google?.clientId || DEFAULT_SETTINGS.google.clientId,
    sheetUrl: data?.google?.sheetUrl || DEFAULT_SETTINGS.google.sheetUrl,
    masterlistUrl: data?.google?.masterlistUrl || DEFAULT_SETTINGS.google.masterlistUrl,
    folderUrl: data?.google?.folderUrl || DEFAULT_SETTINGS.google.folderUrl,
    ignored: data?.google?.ignored ?? [],
  },
})
