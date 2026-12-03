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
  google: { clientId: string; sheetUrl: string; folderUrl: string; ignored: string[] }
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
  google: { clientId: '', sheetUrl: '', folderUrl: '', ignored: [] },
}

export const withDefaults = (data: Partial<Settings> | null | undefined): Settings => ({
  ...DEFAULT_SETTINGS,
  ...(data ?? {}),
  links: { ...DEFAULT_SETTINGS.links, ...(data?.links ?? {}) },
  templates: { ...(data?.templates ?? {}) },
  google: { ...DEFAULT_SETTINGS.google, ...(data?.google ?? {}) },
})
