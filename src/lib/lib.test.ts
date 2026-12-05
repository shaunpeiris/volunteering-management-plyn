import { describe, expect, it } from 'vitest'
import { docxXmlToText, parseMinutesText, roleCat } from './minutes'
import { matchName } from './names'
import { parseContactedBy, parseFormRows } from './form'
import { driveFileName, idFromUrl } from './google'
import { DEFAULT_SETTINGS as S } from './settings'
import { buildCtx, classifyGrl, computeFlags, grlStats, monthState, observerStats, plannedMeetings, termRange, termYearOf, termYears } from './rules'
import { buildRoster, type ParsedMeeting } from './members'
import { buildSignups, colLetter, sheetCellLink } from './signups'
import { cleanTitle, eventDate, pptxSlides, projectsFrom, type Deck } from './events'
import type { Attendance, Meeting, PersonLite } from './types'

// Synthetic fixture mirroring the real 10th-meeting quirks (no real names: the repo is public).
const MINUTES = `PAYA LEBAR YOUTH NETWORK
(4
TH TERM OF OFFICE: 01 OCTOBER 2025 TO 30 SEPTEMBER 2026)
NOTES OF THE 10TH MEETING HELD ON THURSDAY, 5
TH NOVEMBER 2026
AT 8.00 PM AT PAYA LEBAR KOVAN CC CONFERENCE ROOM
PRESENT
Ms Alice Tan Mei Ling Chairman
MsBetty Ong Assistant Secretary
Mr Carl Lee, Charlie Member
Ms Dana Goh Grassroots Member
Ms Eve Lim Wan
Ting Observer
IN ATTENDANCE
Ms Staff Person CM, Paya Lebar CO
ABSENT WITH APOLOGIES
Mr Frank Teo (Fizz) Vice-Chairman
MrGeorge Ng Member
Ms Hana Koh Assistant Treasurer
Remarks Presenter
1 COMMENCEMENT OF MEETING -
Proposer: Mr Ivan Ho Member`

describe('minutes parser', () => {
  const p = parseMinutesText(MINUTES, '10th Meeting Minutes (05 Nov 2026).docx')
  it('reads date and ordinal', () => {
    expect(p.date).toBe('2026-11-05')
    expect(p.ordinal).toBe(10)
    expect(p.warnings).toEqual([])
  })
  it('splits sections and excludes staff', () => {
    expect(p.lines.filter(l => l.section === 'present')).toHaveLength(5)
    expect(p.lines.filter(l => l.section === 'apologies')).toHaveLength(3)
    expect(p.staff).toHaveLength(1)
  })
  it('handles quirks', () => {
    const by = (n: string) => p.lines.find(l => l.name === n)!
    expect(by('Betty Ong').role).toBe('Assistant Secretary')     // no space after title, longest role
    expect(by('Carl Lee').nick).toBe('Charlie')                  // ", Alias"
    expect(by('Eve Lim Wan Ting').role).toBe('Observer')         // wrapped line joined
    expect(by('Frank Teo').nick).toBe('Fizz')                    // "(Alias)"
    expect(by('Frank Teo').role).toBe('Vice-Chairman')
    expect(by('George Ng').section).toBe('apologies')
    expect(by('Dana Goh').role).toBe('Grassroots Member')
    expect(p.lines.find(l => l.name.includes('Ivan'))).toBeUndefined() // stops at agenda
  })
  it('keys wrong ordinals by date, parses Fridays', () => {
    expect(parseMinutesText('NOTES OF THE 4TH MEETING HELD ON THURSDAY, 07 MAY 2026').date).toBe('2026-05-07')
    expect(parseMinutesText('NOTES OF THE 4TH MEETING HELD ON FRIDAY, 10TH APRIL 2026').date).toBe('2026-04-10')
    expect(parseMinutesText('no header', '5th Meeting (07_May_2026).pdf').date).toBe('2026-05-07')
  })
  it('flags header/filename disagreement', () => {
    expect(parseMinutesText('HELD ON THURSDAY, 7 MAY 2026', 'x (10 Apr 2026).pdf').warnings).toHaveLength(1)
  })
  it('turns docx table rows into lines', () => {
    const xml = '<w:tbl><w:tr><w:tc><w:p><w:r><w:t>Ms A B</w:t></w:r></w:p></w:tc><w:tc><w:p><w:r><w:t>Chairman</w:t></w:r></w:p></w:tc></w:tr></w:tbl><w:p><w:r><w:t>X</w:t></w:r><w:r><w:tab/><w:t>Member</w:t></w:r></w:p>'
    expect(docxXmlToText(xml).split('\n').map(s => s.trim())).toEqual(['Ms A B \tChairman', 'X\tMember', ''].map(s => s.trim()))
  })
  it('never merges a person into the next line when a role is unknown', () => {
    const p = parseMinutesText('HELD ON THURSDAY, 5 NOVEMBER 2026\nPRESENT\nMs A Tan Advisor\nMr B Lim Member\nMs C Ng Vice-Chairman (Events)\nPage 1 of 2\nMs D Ho\nKai Wen Member\nRemarks Presenter')
    expect(p.lines.map(l => [l.name, l.role])).toEqual([['A Tan Advisor', 'Unknown'], ['B Lim', 'Member'], ['C Ng', 'Vice-Chairman'], ['D Ho Kai Wen', 'Member']])
  })
  it('handles heading variants: "1. COMMENCEMENT", singular APOLOGY, heading in the same row as a name', () => {
    const p = parseMinutesText('HELD ON THURSDAY, 5 NOVEMBER 2026\nPRESENT\tMs A Tan\tChairman\nABSENT WITH APOLOGY\nMr B Lim Member\n1. COMMENCEMENT OF MEETING\nProposer: Mr C Ng Member')
    expect(p.lines.map(l => [l.name, l.section])).toEqual([['A Tan', 'present'], ['B Lim', 'apologies']])
  })
  it('reads full or short month names only', () => {
    expect(parseMinutesText('HELD ON THURSDAY, 5 SEPT 2026').date).toBe('2026-09-05')
    expect(parseMinutesText('', '10 Decisions 2026.docx').date).toBeNull()
  })
  it('maps roles to categories', () => {
    expect(roleCat('Auditor')).toBe('kob')
    expect(roleCat('GRM')).toBe('grm')
    expect(roleCat('Member')).toBe('grl')
  })
})

describe('name matching', () => {
  const people = [
    { id: '1', names: ['Adam Fernandes'] },
    { id: '2', names: ['Tay Hui Min'] },
    { id: '3', names: ['Darren Raj Pillai'] },
    { id: '4', names: ['Ng Wan Ting Rachel'] },
  ]
  it('exact / token-set / fuzzy', () => {
    expect(matchName('adam fernandes', people).id).toBe('1')
    expect(matchName('Fernandes Adam', people)).toMatchObject({ id: '1', method: 'tokens' })
    expect(matchName('Adam Fernandez', people)).toMatchObject({ id: '1', method: 'fuzzy' })
  })
  it('never auto-matches different Chinese given names', () => {
    expect(matchName('Tay Hui Lin', people).id).toBeNull()
  })
  it('mostly-matching names match; single words are only suggested', () => {
    expect(matchName('Darren', people)).toMatchObject({ id: null, method: 'partial', suggestions: ['3'] })
    expect(matchName('rachel ng', people)).toMatchObject({ id: '4', method: 'partial' })
    expect(matchName('Darren Pillai', people)).toMatchObject({ id: '3', method: 'partial' })
    expect(matchName('Chua huixin', [{ id: '9', names: ['Chua Hui Xin'] }])).toMatchObject({ id: '9', method: 'tokens' })
    // two people fit → ask
    expect(matchName('Jia En', [{ id: 'a', names: ['Lim Jia En'] }, { id: 'b', names: ['Koh Jia En'] }])).toMatchObject({ id: null, suggestions: ['a', 'b'] })
  })
})

describe('form import', () => {
  const H = ['Timestamp', 'Name', 'Contact number ', 'Email', 'Commitment level/availability', 'By submitting… Personal Data Protection Act…',
    'PA VR Form Received & Processed?', 'PA VR Form Passed?', 'Contacted?', 'Contacted by? (+last date of contact)', 'Attended volunteer brief?', 'Conversion', '', 'Remarks']
  const table = [
    H,
    ['DATA BEFORE 2024 DELETED FOR PDPA PURPOSES', '', '', '', '', '', '', '', '', '', '', '', '', ''],
    ['2-Jan-2024', 'JOLENE TEST', '91234567', 'z@x.com', 'I want to help out at events (Ad-hoc basis), I want to organise and plan community events (Long-term basis)', 'I agree', 'FALSE', 'FALSE', 'Yes', 'Sam (Add to Ad Hoc Tele)', 'Yes (April 2026)', '', '', ''],
    ['10/30/2024 11:37:35', 'amy test ', '81234567', 'e@x.com', 'I want to help out at events (Ad-hoc basis)', 'I agree', 'TRUE', 'TRUE', 'Yes ', 'Alex (260125)', '', 'Decided not to continue', 'Observer with Serangoon YN - no need to engage further', ''],
    ['', 'Scratch', '9', 'In WA GC', '', '', '', '', '', '', '', '', '', ''],
  ]
  const r = parseFormRows(table)
  it('skips markers and scratch rows', () => {
    expect(r.rows).toHaveLength(2)
    expect(r.skipped).toBe(2)
  })
  it('cleans legacy columns', () => {
    const [a, b] = r.rows
    expect(a).toMatchObject({ name: 'Jolene Test', submittedAt: '2024-01-02', commitment: 'both', stage: 'in_telegram', briefingOn: '2026-04-01', phone: '+6591234567' })
    expect(b).toMatchObject({ name: 'Amy Test', submittedAt: '2024-10-30', offRamp: 'other_yn', paApproved: true })
    expect(b.contact).toMatchObject({ by: 'Alex', on: '2025-01-26' })
  })
  it('parses DDMMYYYY contact dates', () => {
    expect(parseContactedBy('Sam 23022026')).toMatchObject({ by: 'Sam', on: '2026-02-23' })
  })
})

describe('google links', () => {
  it('extracts ids from sheet/folder/file links', () => {
    const id = '1AbCdEfGhIjKlMnOpQrStUvWxYz0123456789'
    expect(idFromUrl(`https://docs.google.com/spreadsheets/d/${id}/edit#gid=0`)).toBe(id)
    expect(idFromUrl(`https://drive.google.com/drive/folders/${id}?usp=sharing`)).toBe(id)
    expect(idFromUrl(`https://drive.google.com/open?id=${id}`)).toBe(id)
    expect(idFromUrl('not a link')).toBeNull()
    expect(driveFileName({ id, name: '10th Meeting (05 Nov 2026)', mimeType: 'application/vnd.google-apps.document' })).toBe('10th Meeting (05 Nov 2026).docx')
  })
})

describe('roster from minutes', () => {
  const line = (name: string, role: string, section: 'present' | 'apologies' = 'present', nick: string | null = null) => ({ section, raw: name, name, nick, role })
  const meeting = (date: string, lines: ReturnType<typeof line>[]): ParsedMeeting => ({ fileId: date, file: `${date}.docx`, date, ordinal: null, lines, staff: [], warnings: [] })
  const r = buildRoster([
    meeting('2026-11-05', [line('Teo Yixin', 'Member'), line('Kai Wen Goh', 'Assistant Treasurer', 'apologies')]),
    meeting('2026-10-01', [line('Teo Yixin', 'Member', 'apologies'), line('Goh Kai Wen', 'Assistant Treasurer'), line('Old Member', 'Member')]),
    meeting('2026-12-03', [line('Goh Kai Wen', 'Auditor'), line('Teo Yixin', 'Member'), line('Teo Yixin', 'Member', 'apologies')]),
  ])
  const byName = (n: string) => r.people.find(p => p.full_name === n)!
  it('same words in any order = same person; latest role wins', () => {
    expect(r.people).toHaveLength(3)
    expect(byName('Goh Kai Wen').role_title).toBe('Auditor')
  })
  it('not listed after their last appearance = absent, until missing from 3 minutes in a row', () => {
    const old = byName('Old Member')
    expect(old.roster_left_on).toBeNull() // only 2 meetings since
    expect(r.attendance.filter(a => a.person_id === old.id).map(a => a.status)).toEqual(['present', 'absent', 'absent'])
    const gone = buildRoster([
      meeting('2026-10-01', [line('Old Member', 'Member')]), meeting('2026-11-05', [line('Teo Yixin', 'Member')]),
      meeting('2026-12-03', [line('Teo Yixin', 'Member')]), meeting('2027-01-07', [line('Teo Yixin', 'Member')]),
    ])
    const p = gone.people.find(x => x.full_name === 'Old Member')!
    expect(p.roster_left_on).toBe('2026-11-05')
    const ctx = buildCtx({ settings: S, people: gone.people, meetings: gone.meetings, attendance: gone.attendance }, '2027-01-10')
    expect(computeFlags(ctx).find(f => f.personId === p.id)?.code).toBe('NOT_LISTED')
  })
  it('treats one slightly different spelling between minutes as the same person, and says so', () => {
    const v = buildRoster([meeting('2026-10-01', [line('Adam Fernandes', 'Member', 'apologies')]), meeting('2026-11-05', [line('Adam Fernandez', 'Member')])])
    expect(v.people).toHaveLength(1)
    expect(v.people[0].spellings).toEqual(['Adam Fernandes', 'Adam Fernandez'])
    expect(v.warnings).toHaveLength(1)
  })
  it('warns when the exact same name is listed twice in one meeting, counts Present', () => {
    expect(r.warnings).toHaveLength(1)
    const dec = r.attendance.find(a => a.person_id === byName('Teo Yixin').id && a.meeting_id === '2026-12-03')!
    expect(dec.status).toBe('present')
  })
})

describe('sign-ups', () => {
  const base = parseFormRows([
    ['Timestamp', 'Name', 'Contact number', 'Email', 'Commitment level', 'Personal Data Protection', 'PA VR Form Received & Processed?', 'PA VR Form Passed?', 'Contacted?', 'Contacted by? (+last date of contact)', 'Attended volunteer brief?', 'Conversion'],
    ['11/15/2025', 'Dan', '91110000', 'd@x.com', 'Long-term basis', 'I agree', 'FALSE', 'FALSE', 'Yes', 'Sam (Add to Ad Hoc Tele)', '', ''],
    ['12/31/2025', 'Res', '92220000', 'r@x.com', 'Ad-hoc basis, Long-term basis', 'I agree', 'TRUE', 'FALSE', 'Yes', 'Alex', 'Yes (April 2026)', ''],
    ['1/7/2026', 'Res Again', '92220000', 'r@x.com', 'Ad-hoc basis, Long-term basis', 'I agree', 'TRUE', 'FALSE', 'Yes (same as above)', 'Alex', 'Yes (April 2026)', ''],
    ['11/29/2026', 'Nic', '94440000', 'n@x.com', 'Ad-hoc basis only', 'I agree', 'FALSE', 'FALSE', '', '', '', ''],
  ])
  const list = buildSignups(base.rows, S, '2026-12-05', [])
  it('merges repeat sign-ups and sorts newest first', () => {
    expect(list.map(x => x.name)).toEqual(['Nic', 'Res Again', 'Dan'])
    expect(list[1].rows).toHaveLength(2)
  })
  it('flags follow-ups', () => {
    expect(list.map(x => x.flag?.code)).toEqual(['NEW_UNCONTACTED', 'BRIEF_NO_PA', 'GRL_INTEREST_UNACTIONED'])
  })
  it('links to the right sheet cell', () => {
    expect(colLetter(0)).toBe('A'); expect(colLetter(26)).toBe('AA'); expect(colLetter(27)).toBe('AB')
    expect(list[0].latest.rowNumber).toBe(5)
    expect(sheetCellLink('https://docs.google.com/spreadsheets/d/1zxvr4jHg-yAo3Gy-qXG7t2rdKskXEuET2lPZ9Nm/edit#gid=2087', 5, base.colOf.contacted))
      .toBe('https://docs.google.com/spreadsheets/d/1zxvr4jHg-yAo3Gy-qXG7t2rdKskXEuET2lPZ9Nm/edit#gid=2087&range=I5')
  })
})

describe('event participation', () => {
  const people = [
    { id: 'p', name: 'Priscilla Goh Li Ting' }, { id: 's', name: 'Chong Kai Wen' }, { id: 'w', name: 'Lim Jia En' },
    { id: 'k', name: 'Koh Jia En' }, { id: 'j', name: 'Ong Jun Hao', nick: 'Marcus' }, { id: 't', name: 'Teo Yixin' },
  ]
  const b = (lines: string[], size = 1800, title = false) => ({ lines, size, title })
  const nov: Deck = {
    name: 'Nov Monthly Meeting', slides: [
      { blocks: [b(['CHAPTER 05: OUR PROJECTS'], 4000, true)] }, // divider
      { blocks: [b(['CHAPTER 05: OUR PROJECTS']), b(['Drone Discovery Workshop'], 6000), b(['Priscilla, Kai Wen, Jia En & Marcus'], 2400), b(['SIGN UPS ARE FULL!'], 3600), b(['Date: Saturday, 31 October 2026', 'Venue: PLKCC Hall 1'])] },
      { blocks: [b(['Budget'], 5000), b(['Priscilla'], 2000)] },  // supporting slide, same chapter
      { blocks: [b(['CHAPTER 06: ANY OTHER MATTERS']), b(['Bus fares'], 5000), b(['Priscilla'])] },
    ],
  }
  const dec: Deck = { name: 'Dec Monthly Meeting', slides: [{ blocks: [b(['CHAPTER 05: OUR PROJECTS']), b(['Drone Discovery Workshop'], 6000, true), b(['Teo Yixin'])] }] }
  const projects = projectsFrom([nov, dec], people)
  it('reads each project slide: title = event, names box = people in charge; merges across months', () => {
    expect(projects.map(p => p.name)).toEqual(['Drone Discovery Workshop'])
    const p = projects[0]
    expect(p.date).toBe('2026-10-31')
    expect([...p.people.keys()].sort()).toEqual(['j', 'p', 's', 't'])
    expect(p.decks).toEqual(['Nov Monthly Meeting', 'Dec Monthly Meeting'])
  })
  it('flags names that fit more than one person instead of guessing', () => {
    expect(projects[0].unmatched).toEqual(['Jia En (more than one person)'])
  })
  it('handles a two-line chapter heading, a labelled names box, and a title + names in one box', () => {
    const d: Deck = { name: 'Jan', slides: [
      { blocks: [b(['CHAPTER 05', 'OUR PROJECTS'], 4000)] },
      { blocks: [b(['PULSE', 'ICs: Priscilla & Marcus'], 6000), b(['Date: 16 January 2027'])] },
    ] }
    const [p] = projectsFrom([d], people)
    expect(p).toMatchObject({ name: 'PULSE', date: '2027-01-16' })
    expect([...p.people.keys()].sort()).toEqual(['j', 'p'])
  })
  it('cleans event names and merges repeats across decks', () => {
    expect(cleanTitle('3. Hay Dairies')).toBe('Hay Dairies')
    expect(cleanTitle('Post event: Pickleball Clinic')).toBe('Pickleball Clinic')
    expect(cleanTitle('SIGN LANGUAGE WORKSHOP')).toBe('Sign Language Workshop')
    expect(cleanTitle('Past Event Report: Lim Kopi')).toBe('Lim Kopi')
    expect(cleanTitle('Post-event recap – Games Day')).toBe('Games Day')
    expect(cleanTitle('New Year Party')).toBe('New Year Party')
    expect(cleanTitle('KCUTS')).toBe('KCUTS')
    expect(cleanTitle('2026 Flagship Carnival')).toBe('2026 Flagship Carnival')
    const slide = (title: string, names: string, date = '') => ({ blocks: [b(['CHAPTER 05: OUR PROJECTS']), b([title], 6000), b([names]), ...(date ? [b([`Date: ${date}`])] : [])] })
    const ps = projectsFrom([
      { name: 'May', slides: [slide('4. Hay Dairies', 'Priscilla'), slide('Bouquet Making Workshop', 'Priscilla, Marcus', '23 May 2026')] },
      { name: 'Jun', slides: [slide('5. Hay Dairies', 'Kai Wen'), slide('Flower Arrangement Workshop', 'Marcus, Priscilla', '23 May 2026')] },
    ], people)
    expect(ps.map(p => [p.name, p.aka])).toEqual([['Bouquet Making Workshop', ['Flower Arrangement Workshop']], ['Hay Dairies', []]])
    expect([...ps[1].people.keys()].sort()).toEqual(['p', 's'])
  })
  it('a title slide starts a project; its detail slides ("Build", "Fly") count toward it', () => {
    const d: Deck = { name: 'Oct', slides: [
      { blocks: [b(['CHAPTER 05: OUR PROJECTS'], 4000)] },
      { blocks: [b(['2. Drone Workshop x CAAS'], 6000), b(['39'])] },                                          // title slide
      { blocks: [b(['Build'], 5000), b(['Priscilla, Kai Wen & Marcus']), b(['Assembly of drones', 'Date: 31 October 2026'])] },
      { blocks: [b(['Fly'], 5000), b(['Priscilla, Kai Wen & Marcus']), b(['Flight test', 'Competition'])] },
      { blocks: [b(['3. Games Day'], 6000)] },                                                                  // next title slide
      { blocks: [b(['Details'], 5000), b(['Teo Yixin'])] },
    ] }
    const ps = projectsFrom([d], people)
    expect(ps.map(p => p.name)).toEqual(['Drone Workshop x CAAS', 'Games Day'])
    expect(ps[0].date).toBe('2026-10-31')
    expect([...ps[0].people.keys()].sort()).toEqual(['j', 'p', 's'])
    expect([...ps[1].people.keys()]).toEqual(['t'])
  })
  it('ignores the "‹#›" slide-number placeholder and merges a shorter undated name into the dated event', () => {
    const oct: Deck = { name: 'Oct', slides: [
      { blocks: [b(['CHAPTER 05: OUR PROJECTS'], 4000)] },
      { blocks: [b(['2. Drone Workshop x CAAS'], 6000), b(['‹#›'], 7000)] },   // title slide; the slide number box has the biggest font
      { blocks: [b(['Build'], 5000), b(['Priscilla, Kai Wen & Marcus']), b(['Date: 31 October 2026'])] },
    ] }
    const nov: Deck = { name: 'Nov', slides: [
      { blocks: [b(['CHAPTER 05: OUR PROJECTS'], 4000)] },
      { blocks: [b(['Drone Workshop'], 6000), b(['Priscilla, Kai Wen & Marcus'])] },
    ] }
    const ps = projectsFrom([oct, nov], people)
    expect(ps.map(p => p.name)).toEqual(['Drone Workshop x CAAS'])
    expect(ps[0].aka).toEqual(['Drone Workshop'])
    expect(ps.flatMap(p => [p.name, ...p.aka]).join()).not.toContain('#')
  })
  it('without a title slide, a next slide with the same names box is the same project', () => {
    const d: Deck = { name: 'Nov', slides: [
      { blocks: [b(['CHAPTER 05: OUR PROJECTS'], 4000)] },
      { blocks: [b(['Drone Workshop'], 6000), b(['Priscilla, Kai Wen & Marcus'])] },
      { blocks: [b(['Fly'], 6000), b(['Priscilla, Kai Wen & Marcus'])] },
      { blocks: [b(['Games Day'], 6000), b(['Teo Yixin'])] },
    ] }
    expect(projectsFrom([d], people).map(p => p.name)).toEqual(['Drone Workshop', 'Games Day'])
    // Same people written differently, and the detail slide in another deck without a date.
    const oct: Deck = { name: 'Oct', slides: [
      { blocks: [b(['CHAPTER 05: OUR PROJECTS'], 4000)] },
      { blocks: [b(['Drone Workshop'], 6000), b(['ICs: Priscilla, Kai Wen & Marcus']), b(['Date: 31 October 2026'])] },
      { blocks: [b(['Build'], 6000), b(['Marcus, Priscilla and Kai Wen'])] },
    ] }
    const nov: Deck = { name: 'Nov', slides: [{ blocks: [b(['CHAPTER 05: OUR PROJECTS']), b(['Fly'], 6000), b(['Priscilla, Kai Wen & Marcus'])] }] }
    const ps = projectsFrom([nov, oct], people)
    expect(ps.map(p => [p.name, p.date, p.aka])).toEqual([['Drone Workshop', '2026-10-31', ['Fly']]])
  })
  it('merges a near-identical spelling across decks and reads "Kai Wen. Marcus" as two names', () => {
    const slide = (title: string, names: string, date = '') => ({ blocks: [b(['CHAPTER 05: OUR PROJECTS']), b([title], 6000), b([names]), ...(date ? [b([`Date: ${date}`])] : [])] })
    const ps = projectsFrom([
      { name: 'May', slides: [slide('HayDiaries', 'Kai Wen. Marcus, Priscilla, Teo Yixin', '30 May 2026')] },
      { name: 'Jun', slides: [slide('Hay Dairies', 'Kai Wen. Marcus, Priscilla')] },
    ], people)
    expect(ps.map(p => [p.name, p.date, p.aka])).toEqual([['Hay Dairies', '2026-05-30', ['HayDiaries']]])
    expect([...ps[0].people.keys()].sort()).toEqual(['j', 'p', 's', 't'])
    expect(ps[0].unmatched).toEqual([])
  })
  it('matches committee members first, sign-ups only as a fallback', () => {
    const d: Deck = { name: 'Feb', slides: [{ blocks: [b(['CHAPTER 05: OUR PROJECTS']), b(['Games Day'], 6000), b(['Kai Wen, Wei Jie'])] }] }
    const [p] = projectsFrom([d], people, [{ id: 'x', name: 'Ang Kai Wen' }, { id: 'y', name: 'Tan Wei Jie' }])
    expect([...p.people.keys()].sort()).toEqual(['s', 'y'])
  })
  it('reads event dates', () => {
    expect(eventDate('Drone Workshop', ['Date: Saturday, 31 October 2026'])).toBe('2026-10-31')
    expect(eventDate('PULSE 16/01/2027', [])).toBe('2027-01-16')
  })
  it('reads pptx slides with text boxes, sizes and titles', async () => {
    const { zipSync, strToU8 } = await import('fflate')
    const sp = (text: string, extra = '') => `<p:sp>${extra}<p:txBody><a:p><a:r><a:rPr sz="2400"/><a:t>${text}</a:t></a:r></a:p></p:txBody></p:sp>`
    const slide = (body: string) => strToU8(`<p:sld><p:cSld><p:spTree>${body}</p:spTree></p:cSld></p:sld>`)
    const zip = zipSync({
      'ppt/slides/slide3.xml': slide(`<p:sp><p:txBody><a:p><a:r><a:t>Drone Discovery</a:t></a:r><a:br><a:rPr lang="en"/></a:br><a:r><a:t>Workshop</a:t></a:r></a:p></p:txBody></p:sp>`),
      'ppt/slides/slide2.xml': slide(sp('Second')),
      'ppt/slides/slide1.xml': slide(sp('PULSE', '<p:nvSpPr><p:nvPr><p:ph type="title"/></p:nvPr></p:nvSpPr>') + sp('Fun &amp; games')),
    })
    const slides = await pptxSlides(zip.buffer as ArrayBuffer)
    expect(slides[0].blocks).toEqual([{ lines: ['PULSE'], size: 2400, title: true }, { lines: ['Fun & games'], size: 2400, title: false }])
    expect(slides[1].blocks[0].lines).toEqual(['Second'])
    expect(slides[2].blocks[0].lines).toEqual(['Drone Discovery Workshop']) // soft line break with run properties
  })
})

// ── Rules ──
const Y1_DATES = ['2025-11-06', '2026-01-08', '2026-02-05', '2026-04-10', '2026-05-07', '2026-06-04', '2026-07-02', '2026-09-10']
const mtg = (dates: string[]): Meeting[] => dates.map((date, i) => ({ id: 'm' + i, date, ordinal: i + 1, source_file: null, batch_id: null }))
const person = (id: string, role: string, joined = '2025-09-30'): PersonLite => ({ id, full_name: id, role_title: role, roster_joined_on: joined, roster_left_on: null })
const att = (ms: Meeting[], pid: string, statuses: Attendance['status'][], role = 'Member'): Attendance[] =>
  statuses.map((status, i) => ({ meeting_id: ms[i].id, person_id: pid, status, role_title: role, raw_line: null }))

describe('rules', () => {
  it('term-year boundary is 30 Sep', () => {
    expect(termYears(S).map(t => [t.start, t.end])).toEqual([['2025-09-30', '2026-09-29'], ['2026-09-30', '2027-09-30']])
    expect(termYearOf('2026-09-30', S)!.index).toBe(2)
    expect(termYearOf('2026-09-29', S)!.index).toBe(1)
  })
  it('full year has 11 meetings; August excluded', () => {
    expect(plannedMeetings('2026-09-30', '2026-09-30', '2027-09-30', new Set(), S)).toBe(11)
    expect(plannedMeetings('2027-07-08', '2026-09-30', '2027-09-30', new Set(), S)).toBe(2) // Jul + Sep
    expect(plannedMeetings('2027-07-01', '2026-09-30', '2027-09-30', new Set(), S)).toBe(3) // June minutes still due
  })
  it('P = 11, misses 3/4/5/6 → on track / nudge / at limit / below 50%', () => {
    expect([3, 4, 5, 6].map(m => classifyGrl(m, 11 - Math.ceil(11 * 0.5)))).toEqual(['on_track', 'watch', 'at_limit', 'not_met'])
  })
  it('year 2 projection = 2 held + 9 planned', () => {
    const ms = mtg(['2026-10-01', '2026-11-05'])
    const ctx = buildCtx({ settings: S, people: [person('a', 'Member')], meetings: ms, attendance: att(ms, 'a', ['present', 'absent']) }, '2026-12-03')
    expect(grlStats(ctx.people[0], termYears(S)[1], ctx)).toMatchObject({ H: 2, A: 1, P: 11, allowed: 5, missesLeft: 4, status: 'on_track' })
  })
  it('counts the whole term (both years together) against meetings held so far', () => {
    const ms = mtg([...Y1_DATES, '2026-10-01', '2026-11-05'])
    const ctx = buildCtx({ settings: S, people: [person('a', 'Member')], meetings: ms, attendance: att(ms, 'a', ['present', 'present', 'present', 'absent', 'present', 'absent', 'absent', 'present', 'absent_apologies', 'absent_apologies']) }, '2026-12-05')
    // 10 held + 9 still expected (Dec–Sep, no August) = 19; needs 10, so 9 misses allowed; 5 used.
    expect(grlStats(ctx.people[0], termRange(S), ctx)).toMatchObject({ H: 10, A: 5, P: 19, required: 10, missesLeft: 4, status: 'on_track' })
    expect(computeFlags(ctx)).toEqual([])
  })
  it('year-1 final uses the 8 actually held; apologies count as absent', () => {
    const ms = mtg(Y1_DATES)
    const four = att(ms, 'a', ['present', 'present', 'present', 'present', 'absent_apologies', 'absent', 'absent_apologies', 'absent'])
    const three = att(ms, 'b', ['present', 'present', 'present', 'absent_apologies', 'absent_apologies', 'absent', 'absent', 'absent'])
    const ctx = buildCtx({ settings: S, people: [person('a', 'Member'), person('b', 'Member')], meetings: ms, attendance: [...four, ...three] }, '2026-12-03')
    const y1 = termYears(S)[0]
    expect(grlStats(ctx.people[0], y1, ctx)).toMatchObject({ P: 8, required: 4, status: 'met' })
    expect(grlStats(ctx.people[1], y1, ctx)).toMatchObject({ status: 'not_met' })
  })
  it('mid-year joiner from 7 May 2026 → P = 4, needs 2', () => {
    const ms = mtg(Y1_DATES.slice(0, 5))
    const rows = [...att(ms.slice(0, 4), 'a', ['present', 'absent', 'present', 'absent'], 'Observer'), ...att(ms.slice(4), 'a', ['present'])]
    const ctx = buildCtx({ settings: S, people: [person('a', 'Member')], meetings: ms, attendance: rows }, '2026-05-08')
    expect(grlStats(ctx.people[0], termYears(S)[0], ctx)).toMatchObject({ H: 1, P: 4, required: 2, allowed: 2 })
  })
  it('once GRL, a meeting listed with another role (e.g. in apologies) still counts', () => {
    const ms = mtg(Y1_DATES.slice(0, 4))
    const rows = [...att(ms.slice(0, 2), 'a', ['present', 'present']), ...att(ms.slice(2, 3), 'a', ['absent_apologies'], 'Volunteer'), ...att(ms.slice(3), 'a', ['present'])]
    const ctx = buildCtx({ settings: S, people: [person('a', 'Member')], meetings: ms, attendance: rows }, '2026-02-10')
    expect(grlStats(ctx.people[0], termYears(S)[0], ctx)).toMatchObject({ H: 4, A: 3 })
  })
  it('observer window starts at the first Observer meeting and is inclusive: 15 Jan → 15 Jul; 16 Jul does not count', () => {
    const ms = mtg(['2026-01-15', '2026-07-15', '2026-07-16'])
    const p = person('o', 'Observer', '2026-01-15')
    const ctx = buildCtx({ settings: S, people: [p], meetings: ms, attendance: att(ms, 'o', ['absent_apologies', 'present', 'present'], 'Observer') }, '2026-08-01')
    expect(observerStats(p, ctx)).toMatchObject({ start: '2026-01-15', end: '2026-07-15', attended: 1, status: 'expired' })
  })
  it('no minutes by the 7th of the next month = no meeting; you can override', () => {
    const held = new Set(['2026-10'])
    expect(monthState('2026-10-01', held, S, '2026-12-05')).toBe('held')
    expect(monthState('2026-11-01', held, S, '2026-12-05')).toBe('pending')
    expect(monthState('2026-11-01', held, S, '2026-12-08')).toBe('none_auto')
    expect(monthState('2026-11-01', held, { ...S, meetingExpected: ['2026-11'] }, '2026-12-08')).toBe('pending')
    expect(monthState('2027-01-01', held, S, '2026-12-05')).toBe('planned')
    expect(monthState('2027-01-01', held, { ...S, noMeetingSpecific: ['2027-01'] }, '2026-12-05')).toBe('none')
    expect(monthState('2027-08-01', held, S, '2026-12-05')).toBe('none')
  })
  it('GRMs get no negative flags', () => {
    const ms = mtg(Y1_DATES)
    const ctx = buildCtx({ settings: S, people: [person('g', 'Grassroots Member')], meetings: ms, attendance: att(ms, 'g', Array(8).fill('absent'), 'Grassroots Member') }, '2026-09-20')
    expect(computeFlags(ctx)).toEqual([])
  })
  it('three misses in a row → inactive', () => {
    const ms = mtg(['2026-10-01', '2026-11-05', '2026-12-03', '2027-01-07'])
    const ctx = buildCtx({ settings: S, people: [person('a', 'Member')], meetings: ms, attendance: att(ms, 'a', ['present', 'absent', 'absent_apologies', 'absent']) }, '2027-01-10')
    expect(computeFlags(ctx).map(f => f.code)).toContain('CONSECUTIVE_MISSES')
  })
})
