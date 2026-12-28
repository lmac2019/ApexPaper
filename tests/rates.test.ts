import { test } from 'node:test'
import assert from 'node:assert/strict'
import { csv } from '../worker/rates'
import { parseFacts } from '../worker/facts'
import { aligned, delta } from '../rates'
test('sort Treasury observations and use shared dates for the curve', () => {
  const rows = csv('Date,"10 Yr"\n01/05/2024,4.15\n01/04/2024,N/A\n01/03/2024,4.20', '10 Yr')
  assert.equal(delta(rows), -5)
  assert.equal(delta([]), null)
  assert.deepEqual(aligned({ '3M': rows, '2Y': rows.slice(0, 1), '10Y': rows, '30Y': rows }), [
    { date: '2024-01-03', values: [4.2, 4.2, 4.2, 4.2] },
  ])
})
test('require a dated matching issuer disclosure', () => {
  const html = 'TLT <b>Effective Duration</b> as of Dec 4, 2025 15.32 yrs'
  assert.equal(parseFacts(html, 'TLT')[0].value, 15.32)
  assert.equal(parseFacts('TLT Effective Duration (yrs) as of Dec 4, 2025 15.32', 'TLT')[0].value,15.32)
  assert.deepEqual(parseFacts(html, 'SHY'), [])
  assert.deepEqual(parseFacts('TLT Effective Duration 15.32 yrs', 'TLT'), [])
})
