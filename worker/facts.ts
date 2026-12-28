import { issuer, type Fact } from '../issuers'
export function parseFacts(html: string, id: string) {
  const facts: Fact[] = []
  const text = html
    .replace(/<(script|style)\b[^>]*>[\s\S]*?<\/\1>/gi, ' ')
    .replace(/<[^>]+>|&nbsp;|&#160;/g, ' ')
    .replace(/\s+/g, ' ')
  if (!new RegExp('\\b' + id + '\\b').test(text)) return facts
  for (const [label, pattern] of [
    ['30-day SEC yield', '30 Day SEC Yield'],
    ['Yield to maturity', '(?:Weighted Avg |Average )?Yield to Maturity'],
    ['Effective duration', 'Effective Duration(?: \\((?:yrs|years)\\))?'],
  ]) {
    const match = text.match(
      new RegExp(
        '(?:^| )' +
          pattern +
          ' (?:as of )?([A-Z][a-z]{2,8} \\d{1,2}, \\d{4}) (-?\\d{1,2}\\.\\d+) ?' +
          (label === 'Effective duration' ? '(?:yrs|years|(?=[A-Z]|$))' : '%'),
        'i',
      ),
    )
    if (match) facts.push({ label, date: match[1], value: Number(match[2]) })
  }
  return facts
}
export async function issuerFacts(id: string) {
  const url = issuer(id)
  if (!url || !url.includes('ishares.com')) return []
  const r = await fetch(url, {
    headers: { 'User-Agent': 'ApexPaper/1.0 (+https://apexpaper.tradepractice.workers.dev)' },
    signal: AbortSignal.timeout(8000),
    cf: { cacheEverything: true, cacheTtl: 21600 },
  })
  if (!r.ok) throw Error('Issuer unavailable')
  return parseFacts(await r.text(), id)
}
