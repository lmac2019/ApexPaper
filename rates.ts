export const terms = ['3M', '2Y', '10Y', '30Y'] as const
export type Term = (typeof terms)[number]
export type Observation = { date: string; value: number }
export type Rates = {
  curve: Record<Term, Observation[]>
  fed: Observation[]
  treasurySource: string
  fedSource: string
}
export function delta(rows: Observation[]) {
  return rows.length < 2 ? null : Math.round((rows.at(-1)!.value - rows.at(-2)!.value) * 100)
}
export function aligned(curve: Rates['curve']) {
  const common = curve['10Y'].filter((p) => terms.every((t) => curve[t].some((r) => r.date === p.date)))
  return common
    .slice(-2)
    .map((p) => ({ date: p.date, values: terms.map((t) => curve[t].find((r) => r.date === p.date)!.value) }))
}
