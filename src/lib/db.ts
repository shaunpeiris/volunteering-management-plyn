import { createClient, type SupabaseClient } from '@supabase/supabase-js'
import { localClient } from './local'
import { withDefaults, type Settings } from './settings'
import type { AppUser, Attendance, ContactLog, FlagState, ImportBatch, Meeting, Person, PersonLite } from './types'

const url = import.meta.env.VITE_SUPABASE_URL as string | undefined
const key = import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined
/** Without Supabase settings the app runs in local mode: data stays in this browser. */
export const configured = !!(url && key)
export const sb: SupabaseClient = configured ? createClient(url!, key!) : (localClient as unknown as SupabaseClient)

/** Throw on Supabase errors so callers can show one message. */
export function must<T>(r: { data: T; error: { message: string } | null }): T {
  if (r.error) throw new Error(r.error.message)
  return r.data
}

/** PostgREST returns at most 1000 rows per request; page through. */
export async function selectAll<T>(table: string, columns = '*'): Promise<T[]> {
  const out: T[] = []
  for (let from = 0; ; from += 1000) {
    const rows = must(await sb.from(table).select(columns).range(from, from + 999)) as T[]
    out.push(...rows)
    if (rows.length < 1000) return out
  }
}

export type Data = {
  settings: Settings
  people: (Person | PersonLite)[]
  meetings: (Meeting & { created_at: string })[]
  attendance: Attendance[]
  contacts: ContactLog[]
  flagStates: FlagState[]
  formResponses: { person_id: string; submitted_at: string | null }[]
  batches: ImportBatch[]
  users: AppUser[]
  pipelineCounts: { stage: string; off_ramp: string | null; n: number }[]
}

export async function loadData(me: AppUser): Promise<Data> {
  const vm = me.role !== 'viewer'
  const none = async () => [] as any[]
  const [settingsRow, people, meetings, attendance, contacts, flagStates, formResponses, batches, users, pipelineCounts] = await Promise.all([
    sb.from('settings').select('data').eq('id', 1).maybeSingle().then(must),
    vm ? selectAll<Person>('person') : selectAll<PersonLite>('person_viewer'),
    selectAll<Meeting & { created_at: string }>('meeting'),
    selectAll<Attendance>('attendance'),
    vm ? selectAll<ContactLog>('contact_log') : none(),
    vm ? selectAll<FlagState>('flag_state') : none(),
    vm ? selectAll<{ person_id: string; submitted_at: string | null }>('form_response', 'person_id,submitted_at') : none(),
    vm ? sb.from('import_batch').select('*').order('created_at', { ascending: false }).limit(30).then(must) : none(),
    vm ? selectAll<AppUser>('app_user') : none(),
    selectAll<{ stage: string; off_ramp: string | null; n: number }>('pipeline_counts'),
  ])
  return {
    settings: withDefaults((settingsRow as any)?.data), people, meetings, attendance,
    contacts, flagStates, formResponses, batches: batches as ImportBatch[], users, pipelineCounts,
  }
}

export const audit = (action: string, detail?: unknown) =>
  sb.from('audit_log').insert({ action, detail: detail ?? null }).then(() => undefined)

export async function saveSettings(s: Settings) {
  must(await sb.from('settings').update({ data: s }).eq('id', 1))
}
