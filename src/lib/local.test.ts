import { expect, it } from 'vitest'

it('local store: insert, upsert, update, cascade delete, single', async () => {
  const mem = new Map<string, string>()
  Object.defineProperty(globalThis, 'localStorage', {
    configurable: true,
    value: { getItem: (k: string) => mem.get(k) ?? null, setItem: (k: string, v: string) => mem.set(k, v) },
  })
  const { localClient: sb } = await import('./local')
  const p = (await sb.from('person').insert({ full_name: 'A' }).select('id').single()).data
  expect(p.aliases).toEqual([])
  const m = (await sb.from('meeting').insert({ date: '2026-11-05' }).select('id').single()).data
  await sb.from('attendance').upsert({ meeting_id: m.id, person_id: p.id, status: 'absent' })
  await sb.from('attendance').upsert({ meeting_id: m.id, person_id: p.id, status: 'present' })
  expect((await sb.from('attendance').select()).data).toHaveLength(1)
  expect((await sb.from('attendance').select()).data[0].status).toBe('present')
  await sb.from('person').update({ full_name: 'B' }).eq('id', p.id)
  expect((await sb.from('person').select().eq('id', p.id).maybeSingle()).data.full_name).toBe('B')
  expect((await sb.from('pipeline_counts').select()).data).toEqual([])
  await sb.from('meeting').delete().eq('date', '2026-11-05')
  expect((await sb.from('attendance').select()).data).toHaveLength(0)
  expect((await sb.from('settings').select('data').eq('id', 1).maybeSingle()).data).toEqual({ id: 1, data: {} })
  expect((await sb.from('person').select().eq('id', 'nope').single()).error).not.toBeNull()
  expect(JSON.parse(mem.get('plyn-vm-hub-db')!).person[0].full_name).toBe('B')
})
