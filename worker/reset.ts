import type { Feed } from '../shared'

export async function resetAccount(db: D1Database, owner: string, account: Feed | 'cad') {
  // CAD balances derive entirely from fills. Keep account membership and watchlists.
  if (account === 'cad') {
    await db.prepare('DELETE FROM cad_fills WHERE owner=?').bind(owner).run()
  } else {
    await db.batch([
      ...(account === 'market'
        ? [
            db.prepare('DELETE FROM market_orders WHERE owner=?').bind(owner),
            db.prepare('DELETE FROM income WHERE owner=?').bind(owner),
          ]
        : []),
      ...['shorts', 'positions', 'trades', 'wallets'].map((table) =>
        db.prepare(`DELETE FROM ${table} WHERE owner=? AND feed=?`).bind(owner, account),
      ),
    ])
  }
}
