// Local mode: a tiny stand-in for the Supabase query builder, saved in this browser's localStorage.
// Used when no Supabase URL/key is configured. Supports only the calls this app makes.
// ponytail: single device, ~5 MB localStorage cap (plenty for <1000 people); move to Supabase for team sharing.

type Row = Record<string, any>
type Db = Record<string, Row[]>
const KEY = 'plyn-vm-hub-db'

const PK: Record<string, string[]> = {
  person: ['id'], form_response: ['person_id', 'submitted_at'], import_batch: ['id'], meeting: ['id'],
  attendance: ['meeting_id', 'person_id'], contact_log: ['id'], flag_state: ['person_id', 'code'],
  settings: ['id'], app_user: ['email'], audit_log: ['id'],
}
const CASCADE: Record<string, [string, string][]> = {
  person: [['form_response', 'person_id'], ['attendance', 'person_id'], ['contact_log', 'person_id'], ['flag_state', 'person_id']],
  meeting: [['attendance', 'meeting_id']],
}
const now = () => new Date().toISOString()
const DEFAULTS: Record<string, () => Row> = {
  person: () => ({ aliases: [], commitment_pref: 'unsure', created_at: now() }),
  meeting: () => ({ created_at: now() }),
  import_batch: () => ({ created_at: now() }),
  contact_log: () => ({ at: now(), outcome: 'sent' }),
  audit_log: () => ({ at: now() }),
}

function load(): Db {
  try { return JSON.parse(localStorage.getItem(KEY) ?? '') } catch { return { settings: [{ id: 1, data: {} }] } }
}
let db: Db = load()
const save = () => localStorage.setItem(KEY, JSON.stringify(db))
const table = (t: string) => (db[t] ??= [])

export const exportLocal = () => JSON.stringify(db)
export function importLocal(json: string) {
  const parsed = JSON.parse(json)
  if (!parsed || typeof parsed !== 'object' || !Array.isArray(parsed.person ?? [])) throw new Error('Not a PLYN VM Hub backup file')
  db = parsed
  save()
}

class Query implements PromiseLike<{ data: any; error: { message: string } | null }> {
  private op: 'select' | 'insert' | 'update' | 'upsert' | 'delete' = 'select'
  private filters: [string, unknown][] = []
  private payload: Row[] | Row = []
  private opts: { onConflict?: string; ignoreDuplicates?: boolean } = {}
  private one: 'single' | 'maybe' | null = null
  private from = 0
  private to = Infinity
  private sort: [string, boolean] | null = null
  constructor(private t: string) {}

  select(_columns?: string) { return this }
  insert(rows: Row[] | Row) { this.op = 'insert'; this.payload = rows; return this }
  update(patch: Row) { this.op = 'update'; this.payload = patch; return this }
  upsert(rows: Row[] | Row, opts = {}) { this.op = 'upsert'; this.payload = rows; this.opts = opts; return this }
  delete() { this.op = 'delete'; return this }
  eq(col: string, val: unknown) { this.filters.push([col, val]); return this }
  match(obj: Row) { Object.entries(obj).forEach(([k, v]) => this.filters.push([k, v])); return this }
  order(col: string, o?: { ascending?: boolean }) { this.sort = [col, o?.ascending !== false]; return this }
  range(a: number, b: number) { this.from = a; this.to = b + 1; return this }
  limit(n: number) { this.to = this.from + n; return this }
  single() { this.one = 'single'; return this }
  maybeSingle() { this.one = 'maybe'; return this }

  then<A = any, B = never>(ok?: ((v: { data: any; error: { message: string } | null }) => A | PromiseLike<A>) | null, fail?: ((e: any) => B | PromiseLike<B>) | null) {
    let result: { data: any; error: { message: string } | null }
    try { result = { data: this.run(), error: null } } catch (e: any) { result = { data: null, error: { message: e.message } } }
    return Promise.resolve(result).then(ok, fail)
  }

  private hit = (r: Row) => this.filters.every(([c, v]) => r[c] === v)
  private keyOf = (r: Row, cols: string[]) => cols.map(c => String(r[c] ?? '')).join('|')

  private add(r: Row): Row {
    const row = { ...(DEFAULTS[this.t]?.() ?? {}), ...r }
    if (PK[this.t]?.[0] === 'id' && row.id == null) row.id = this.t === 'audit_log' ? Date.now() : crypto.randomUUID()
    if (this.t === 'meeting' && table('meeting').some(m => m.date === row.date)) throw new Error(`A meeting on ${row.date} already exists`)
    table(this.t).push(row)
    return row
  }

  private run(): any {
    const rows = table(this.t)
    let out: Row[]
    if (this.op === 'select') {
      out = this.t === 'pipeline_counts' ? pipelineCounts() : rows.filter(this.hit)
      if (this.sort) { const [c, asc] = this.sort; out = [...out].sort((a, b) => String(a[c]).localeCompare(String(b[c])) * (asc ? 1 : -1)) }
      out = out.slice(this.from, this.to).map(r => structuredClone(r))
    } else {
      if (this.op === 'insert') out = [this.payload].flat().map(r => this.add(r))
      else if (this.op === 'update') { out = rows.filter(this.hit); out.forEach(r => Object.assign(r, this.payload)) }
      else if (this.op === 'upsert') {
        const cols = this.opts.onConflict?.split(',') ?? PK[this.t]
        out = [this.payload].flat().map(r => {
          const existing = rows.find(x => this.keyOf(x, cols) === this.keyOf(r, cols))
          if (!existing) return this.add(r)
          if (!this.opts.ignoreDuplicates) Object.assign(existing, r)
          return existing
        })
      } else {
        out = rows.filter(this.hit)
        db[this.t] = rows.filter(r => !this.hit(r))
        for (const [child, col] of CASCADE[this.t] ?? []) {
          const ids = new Set(out.map(r => r.id))
          db[child] = table(child).filter(r => !ids.has(r[col]))
        }
      }
      save()
      out = out.map(r => structuredClone(r))
    }
    if (this.one === 'single') { if (!out[0]) throw new Error('Row not found'); return out[0] }
    if (this.one === 'maybe') return out[0] ?? null
    return out
  }
}

function pipelineCounts(): Row[] {
  const counts = new Map<string, Row>()
  for (const p of table('person')) {
    if (!p.stage) continue
    const k = `${p.stage}|${p.off_ramp ?? ''}`
    if (!counts.has(k)) counts.set(k, { stage: p.stage, off_ramp: p.off_ramp ?? null, n: 0 })
    counts.get(k)!.n++
  }
  return [...counts.values()]
}

export const localClient = { from: (t: string) => new Query(t) }
