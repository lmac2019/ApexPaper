import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync, readdirSync } from 'node:fs'
import { Hono } from 'hono'
import { getPlatformProxy, unstable_splitSqlQuery } from 'wrangler'
import type { Env } from '../worker/auth'
import { cadRoutes } from '../worker/cad'
import type { Quote } from '../shared'
test('CAD ledger charges a fee once per fill, protects balances, ownership and concurrent reviews', async (t) => {
  const proxy = await getPlatformProxy<Env>({ persist: false })
  t.after(() => proxy.dispose())
  const db = proxy.env.DB
  for (const f of readdirSync('migrations')
    .filter((n) => n.endsWith('.sql'))
    .sort())
    await db.batch(unstable_splitSqlQuery(readFileSync('migrations/' + f, 'utf8')).map((q) => db.prepare(q)))
  for (const u of ['a', 'b'])
    await db
      .prepare('INSERT INTO user(id,name,email,emailVerified,createdAt,updatedAt) VALUES(?,?,?,0,0,0)')
      .bind(u, u, u)
      .run()
  let eligible = true
  const app = new Hono<{ Bindings: Env; Variables: { owner: string } }>()
  app.use('*', async (c, next) => {
    c.set('owner', c.req.header('who')!)
    await next()
  })
  app.route(
    '/cad',
    cadRoutes(
      async (symbol) =>
        ({ symbol, eligible, exchange: 'TOR', currency: 'CAD', price: 10000, time: Date.now() }) as Quote,
    ),
  )
  async function req(path = '', body?: unknown, who = 'a') {
    return app.request(
      '/cad' + path,
      { headers: { who }, method: body ? 'POST' : 'GET', body: JSON.stringify(body) },
      proxy.env,
    )
  }
  const state = async (who = 'a') => ((await (await req('', undefined, who)).json()) as any).account
  const order = {
    quantity: 10,
    symbol: 'RY.TO',
    fee: 995,
    price: 10000,
    version: 0,
    requestId: crypto.randomUUID(),
  }
  assert.equal((await req('/trade', order)).status, 409)
  await req('/open', {})
  assert.equal((await state()).cash, 10000000)
  assert.equal(await state('b'), null)
  eligible = false
  assert.equal((await req('/trade', order)).status, 409)
  eligible = true
  for (const quantity of [-1, 1000]) assert.equal((await req('/trade', { ...order, quantity })).status, 409)
  const results = await Promise.all(
    [order, { ...order, requestId: crypto.randomUUID() }].map((o) => req('/trade', o)),
  )
  assert.deepEqual(results.map((r) => r.status).sort(), [200, 409])
  await req('/trade', order)
  await req('/open', {})
  const bought = await state()
  assert.equal(bought.cash, 9899005)
  assert.equal(bought.history.length, 1)
  assert.equal(
    (
      await req('/trade', {
        ...order,
        quantity: -10,
        version: bought.version,
        requestId: crypto.randomUUID(),
      })
    ).status,
    200,
  )
  const final = await state()
  assert.equal(final.fees, 1990)
  assert.equal(final.cash, 9998010)
  assert.equal(final.holdings.length, 0)
  assert.equal(await state('b'), null)
})
