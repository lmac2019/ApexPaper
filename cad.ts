export const cadStart = 10_000_000
export type CadFill = {
  id: number
  symbol: string
  quantity: number
  price: number
  fee: number
  cash: number
  created: number
}
export type CadBook = {
  cash: number
  version: number
  fees: number
  holdings: { symbol: string; shares: number }[]
  history: CadFill[]
}
