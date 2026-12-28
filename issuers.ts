const funds: Record<string, string> = {
  SGOV: '314116/ishares-0-3-month-treasury-bond-etf',
  SHY: '239452/ishares-13-year-treasury-bond-etf',
  IEF: '239456/ishares-710-year-treasury-bond-etf',
  TLT: '239454/ishares-20-year-treasury-bond-etf',
  AGG: '239458/ishares-core-total-us-bond-market-etf',
  TIP: '239467/ishares-tips-bond-etf',
  LQD: '239566/ishares-iboxx-investment-grade-corporate-bond-etf',
  HYG: '239565/ishares-iboxx-high-yield-corporate-bond-etf',
  MUB: '239766/ishares-national-amtfree-muni-bond-etf',
}
export function issuer(id: string) {
  if (Object.hasOwn(funds, id)) return 'https://www.ishares.com/us/products/' + funds[id]
  if (['BND', 'BNDX', 'VCIT'].includes(id))
    return 'https://investor.vanguard.com/investment-products/etfs/profile/' + id.toLowerCase()
}
export type Fact = { label: string; value: number; date: string }
