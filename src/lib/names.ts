export const normalise = (s: string) =>
  s.toLowerCase().normalize('NFKD').replace(/[̀-ͯ]/g, '')
    .replace(/[^a-z0-9 ]+/g, ' ').replace(/\s+/g, ' ').trim()

export const tokens = (s: string) => normalise(s).split(' ').filter(Boolean)
const sortedKey = (s: string) => tokens(s).sort().join(' ')

/** "JOLENE QUEK" / "amy lau hui min " → "Jolene Quek" / "Amy Lau Hui Min". Mixed case is left alone. */
export function tidyName(s: string): string {
  const t = s.replace(/\s+/g, ' ').trim()
  if (t !== t.toUpperCase() && t !== t.toLowerCase()) return t
  return t.toLowerCase().replace(/(^|[\s(,'-])([a-z])/g, (_, p, c) => p + c.toUpperCase())
}

/** "Ong Jun Hao, Marcus" → name "Ong Jun Hao", nick "Marcus"; "Lee Zhi Hao (Leo)" → nick "Leo". */
export function splitNick(raw: string): { name: string; nick: string | null } {
  const s = raw.replace(/\s+/g, ' ').trim()
  const paren = s.match(/^(.*?)\s*\(([^)]+)\)\s*$/)
  if (paren) return { name: paren[1].trim(), nick: paren[2].trim() }
  const comma = s.match(/^(.*?),\s*([^,]+)$/)
  if (comma) return { name: comma[1].trim(), nick: comma[2].trim() }
  return { name: s, nick: null }
}

export function jaroWinkler(a: string, b: string): number {
  if (a === b) return 1
  if (!a.length || !b.length) return 0
  const range = Math.max(0, Math.floor(Math.max(a.length, b.length) / 2) - 1)
  const am = new Array(a.length).fill(false), bm = new Array(b.length).fill(false)
  let m = 0
  for (let i = 0; i < a.length; i++) {
    for (let j = Math.max(0, i - range); j < Math.min(b.length, i + range + 1); j++) {
      if (!bm[j] && a[i] === b[j]) { am[i] = bm[j] = true; m++; break }
    }
  }
  if (!m) return 0
  let t = 0, k = 0
  for (let i = 0; i < a.length; i++) {
    if (!am[i]) continue
    while (!bm[k]) k++
    if (a[i] !== b[k++]) t++
  }
  const jaro = (m / a.length + m / b.length + (m - t / 2) / m) / 3
  let p = 0
  while (p < 4 && a[p] === b[p]) p++
  return jaro + p * 0.1 * (1 - jaro)
}

/** Same words except at most one near-identical long word ("Fernandes"/"Fernandez"). Never "Min"/"Lin". */
export function fuzzyTokens(a: string[], b: string[]): boolean {
  if (a.length !== b.length || a.length < 2) return false
  const rest = [...b]
  const odd: string[] = []
  for (const t of a) {
    const i = rest.indexOf(t)
    if (i >= 0) rest.splice(i, 1)
    else odd.push(t)
  }
  return odd.length === 1 && odd[0].length >= 4 && rest[0].length >= 4 && jaroWinkler(odd[0], rest[0]) >= 0.9
}

export type Candidate = { id: string; names: string[] }
export type MatchMethod = 'exact' | 'tokens' | 'fuzzy' | 'partial' | 'none'
export type Match = { id: string | null; method: MatchMethod; suggestions: string[] }

/** Candidate names = full name + learned multi-word aliases. Single-word nicknames never auto-match. */
export function candidateNames(p: { full_name: string; aliases?: string[] | null }): string[] {
  return [p.full_name, ...(p.aliases ?? []).filter(a => tokens(a).length >= 2)]
}

export function matchName(name: string, candidates: Candidate[]): Match {
  const n = normalise(name), key = sortedKey(name), toks = tokens(name)
  const pick = (method: MatchMethod, test: (c: string) => boolean): Match | null => {
    const hits = candidates.filter(c => c.names.some(test)).map(c => c.id)
    const uniq = [...new Set(hits)]
    if (uniq.length === 1) return { id: uniq[0], method, suggestions: uniq }
    if (uniq.length > 1) return { id: null, method: 'none', suggestions: uniq.slice(0, 5) }
    return null
  }
  const squash = n.replace(/ /g, '')
  return (
    pick('exact', c => normalise(c) === n) ??
    // same words in any order, or same letters with different spacing ("Chua huixin" = "Chua Hui Xin")
    pick('tokens', c => sortedKey(c) === key || normalise(c).replace(/ /g, '') === squash) ??
    pick('fuzzy', c => fuzzyTokens(toks, tokens(c))) ??
    partial(toks, candidates)
  )
}

const tokEq = (a: string, b: string) => a === b || (a.length >= 4 && b.length >= 4 && jaroWinkler(a, b) >= 0.92)

/**
 * Most of the name matches: every word of the shorter name is in the longer one
 * ("Arjun Nair" = "Arjun Nair Menon", "rachel ng" = "Ng Wan Ting Rachel").
 * Applied automatically when it's 2+ words and only one person fits; a single word ("Darren") is only suggested.
 */
function partial(toks: string[], candidates: Candidate[]): Match {
  const strong = new Set<string>(), weak = new Set<string>()
  for (const c of candidates) {
    for (const name of c.names) {
      const ct = tokens(name)
      const [small, big] = toks.length <= ct.length ? [toks, ct] : [ct, toks]
      if (!small.length || (small.length === 1 && small[0].length < 3)) continue
      if (small.every(t => big.some(b => tokEq(t, b)))) (small.length >= 2 ? strong : weak).add(c.id)
    }
  }
  if (strong.size === 1) { const [id] = strong; return { id, method: 'partial', suggestions: [id] } }
  const ids = [...strong, ...[...weak].filter(id => !strong.has(id))]
  return { id: null, method: ids.length ? 'partial' : 'none', suggestions: ids.slice(0, 5) }
}
