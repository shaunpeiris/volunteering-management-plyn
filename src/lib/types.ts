export type Role = 'admin' | 'vm' | 'viewer'
export type AppUser = { email: string; name: string; role: Role }

export type Commitment = 'adhoc' | 'long_term' | 'both' | 'unsure'
export type Stage =
  | 'new' | 'contacted' | 'in_telegram' | 'grl_interested' | 'pa_form_submitted'
  | 'pa_approved' | 'observer' | 'coffee_chat_done' | 'grl'
export type OffRamp = 'declined' | 'no_reply' | 'not_eligible' | 'dropped' | 'other_yn' | 'moved_to_grm'

export const STAGES: Stage[] = [
  'new', 'contacted', 'in_telegram', 'grl_interested', 'pa_form_submitted',
  'pa_approved', 'observer', 'coffee_chat_done', 'grl',
]
export const OFF_RAMPS: OffRamp[] = ['declined', 'no_reply', 'not_eligible', 'dropped', 'other_yn', 'moved_to_grm']

/** Full person row (VM/admin). Viewers only get the PersonLite fields. */
export type PersonLite = {
  id: string
  full_name: string
  role_title: string | null
  roster_joined_on: string | null
  roster_left_on: string | null
}

export type Person = PersonLite & {
  preferred_name: string | null
  aliases: string[]
  phone: string | null
  email: string | null
  telegram_handle: string | null
  age: number | null
  gender: string | null
  occupation: string | null
  languages: string | null
  interests: string | null
  motivation: string | null
  experience: string | null
  heard_from: string | null
  commitment_pref: Commitment
  signed_up_on: string | null
  pdpa_consent: boolean | null
  left_reason: string | null
  stage: Stage | null
  off_ramp: OffRamp | null
  briefing_attended_on: string | null
  pa_submitted_on: string | null
  pa_approved_on: string | null
  observer_window_ends: string | null
  observer_window_note: string | null
  observers_brief_on: string | null
  coffee_chat_on: string | null
  buddy_email: string | null
  claimed_by: string | null
  claimed_at: string | null
  notes: string | null
}

export type Meeting = { id: string; date: string; ordinal: number | null; source_file: string | null; batch_id: string | null }
export type AttStatus = 'present' | 'absent_apologies' | 'absent' | 'not_expected'
export type Attendance = { meeting_id: string; person_id: string; status: AttStatus; role_title: string | null; raw_line: string | null }

export type ContactLog = {
  id: string; person_id: string; user_email: string | null; sender_name: string | null; at: string
  channel: string | null; template_key: string | null; outcome: string; next_follow_up_on: string | null; note: string | null
}
export type FlagState = {
  person_id: string; code: string; snoozed_until: string | null; resolved_on: string | null
  resolved_by: string | null; note: string | null
}
export type ImportBatch = { id: string; kind: string; created_by: string | null; created_at: string; summary: any; undone_at: string | null }
