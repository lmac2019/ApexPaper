import { canadianBonds } from '../cad'
import { canadianSymbol, marketBatch, screenPage } from './market'

// Seed listings from M33 supplement the live volume screener.
const seeds = `ANTH SPCX NVDA TSLA GOOG AMZN MSFT META AAPL AMD AVGO PLTR COST NFLX BRK DIS UBER JPM ZNQ
QQC QQC-F XSP XWD VUS ZUE TEC XCH ZEA XIN ZWC ZWU XDG VGG VGH XDU ZWH VRE ZGQ
ZLB ZUT ZWB ZWK ZWE ZWT XMA XMD HOU HND HNU BTCC-B ETHH-B BTCX-B PSA CBIL
CMR ZMMK XDV XST XHC XUT HBNK HTA HYLD HDIV BANK HMAX USCL QQCL AAV ACO-X ADEN ALA
ALS ARE AQN ARIS ATS BIR BYD CAE CCL-B CEF CFP CG CGY CHR CIA CJ CJT CRR-UN CRT-UN
CSH-UN DBM DFY DIR-UN DOO DNG ELD EFN EFR EFX EQX EXE FCR-UN FSV FTT GEI GFL HBM
HR-UN IFP KEY KXS LIF LNR LUG MDA MFI MTL MX NPI NWC NXE ONEX OR
PEY POU PRL PXT QBR-B RBA RUS SAP SKE STN TA TCL-A TFII TIH
TLRY TVE TVK WCP WDO WPK WELL WTE AIF BBD-B BLDP BTE CIGI CPX DML DRX
EDV ERO FEC FRU GMIN GRT-UN HPS-A LAC LAR OGC PD PRQ PSK SII SVI TSU
VET VNP XTC
XIC VFV XQQ XEQT VEQT VCN XIU XEI VDY XGRO VGRO ZSP ZQQ XEF XUU VUN XUS XDIV XBAL CASH
RY TD BNS BMO CM NA MFC SLF GWO IFC POW FFH EQB BN BAM BIP-UN BEP-UN GSY IAG CNR
SHOP CSU WCN TRI CP ATD L DOL MRU CTC-A WN QSR WSP GIB-A DSG OTEX CLS BB LSPD CCO
ENB TRP CNQ SU TOU CVE IMO ARX PPL FTS EMA H BIP-UN BCE T RCI-B AEM ABX WPM K TECK-B
FM NTR FNV BTO AGI DPM PAAS IVN LUN BHC ATZ GIL AC WFG MG CTC D-UN REI-UN CAR-UN SRU-UN
VFV HXT HXQ HXS ZEB ZRE XRE XEG XIT XFN XGD ZCN XAW VXC ZDV XEC VEE XBAL VBAL ZBAL`
  .split(/\s+/)
  .map((s) => s + '.TO')
const symbols = [...new Set([...seeds, ...canadianBonds])]
function batches(ids: string[]) {
  return Array.from({ length: Math.ceil(ids.length / 20) }, (_, i) =>
    marketBatch(ids.slice(i * 20, i * 20 + 20), true),
  )
}
export function canadianSources() {
  return [screenPage('most_actives_ca', 200, 0, true).then((p) => p.stocks), ...batches(symbols)]
}

const letters = [...'ABCDEFGHIJKLMNOPQRSTUVWXYZ', '0-9']
async function directory(group: number) {
  const exchange = group < letters.length ? 'tsx' : 'tsxv'
  const response = await fetch(
    'https://www.tsx.com/json/company-directory/search/' + exchange + '/' + letters[group % letters.length],
    {
      signal: AbortSignal.timeout(6000),
      cf: { cacheEverything: true, cacheTtlByStatus: { '200-299': 21600, '400-599': -1 } },
    },
  )
  if (!response.ok) throw new Error('Directory unavailable')
  const raw = await response.json<{ results: unknown[] } | unknown[]>()
  const rows = Array.isArray(raw) ? raw : raw.results
  const ids = new Set<string>()
  for (const row of rows) {
    if (!row || typeof row !== 'object' || !('symbol' in row) || typeof row.symbol !== 'string') continue
    const id = row.symbol.trim().toUpperCase().replaceAll('.', '-') + (exchange === 'tsx' ? '.TO' : '.V')
    if (canadianSymbol.safeParse(id).success) ids.add(id)
  }
  if (rows.length && !ids.size) throw new Error('Invalid directory')
  return [...ids].sort()
}

export async function discoverCanada(page: number, session: number) {
  let next: number | null, rows
  if (page < 100) {
    const result = await screenPage('most_actives_ca', 200, (page + 1) * 200, true)
    rows = result.stocks
    next = result.hasMore ? page + 1 : 100
  } else {
    const group = Math.floor(page / 100) - 1
    const offset = (page % 100) * 120
    const list = await directory(group)
    rows = (await Promise.all(batches(list.slice(offset, offset + 120)))).flat()
    next = offset + 120 < list.length ? page + 1 : group + 1 < letters.length * 2 ? (group + 2) * 100 : null
  }
  const stocks = rows
    .filter((s) => Math.floor(s.time / 86400000) === session && s.time <= Date.now() + 60000)
    .sort((a, b) => b.volume - a.volume || a.symbol.localeCompare(b.symbol))
  return { stocks, next, more: next !== null, moreStocks: next !== null }
}
