export type Commitment = 'adhoc' | 'long_term' | 'both' | 'unsure'
export type Stage =
  | 'new' | 'contacted' | 'in_telegram' | 'grl_interested' | 'pa_form_submitted'
  | 'pa_approved' | 'observer' | 'coffee_chat_done' | 'grl'
export type OffRamp = 'declined' | 'no_reply' | 'not_eligible' | 'dropped' | 'other_yn' | 'moved_to_grm'

export const STAGES: Stage[] = [
  'new', 'contacted', 'in_telegram', 'grl_interested', 'pa_form_submitted',
  'pa_approved', 'observer', 'coffee_chat_done', 'grl',
]

/** A person as known from the meeting minutes. */
export type PersonLite = {
  id: string
  full_name: string
  role_title: string | null
  roster_joined_on: string | null
  roster_left_on: string | null
}

export type Meeting = { id: string; date: string; ordinal: number | null; source_file: string | null }
export type AttStatus = 'present' | 'absent_apologies' | 'absent' | 'not_expected'
export type Attendance = { meeting_id: string; person_id: string; status: AttStatus; role_title: string | null; raw_line: string | null }
