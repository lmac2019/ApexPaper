import { test } from 'node:test'
import assert from 'node:assert/strict'
import { nextMarketOpen } from '../src/marketCalendar'
test('next US equity open follows New York time, holidays and daylight saving', () => {
  for (const [input, expected] of [
    ['2026-12-26T16:00', '2026-12-28T14:30'],
    ['2026-12-28T14:29', '2026-12-28T14:30'],
    ['2026-12-28T14:30', '2026-12-29T14:30'],
    ['2026-03-06T21:00', '2026-03-09T13:30'],
    ['2026-10-30T21:00', '2026-11-02T14:30'],
    ['2026-04-02T21:00', '2026-04-06T13:30'],
    ['2026-07-02T21:00', '2026-07-06T13:30'],
    ['2026-11-25T22:00', '2026-11-27T14:30'],
    ['2026-12-24T19:00', '2026-12-28T14:30'],
    ['2026-12-31T22:00', '2027-01-04T14:30'],
    ['2027-12-30T22:00', '2027-12-31T14:30'],
    ['2027-06-17T20:00', '2027-06-21T13:30'],
    ['2028-01-14T21:00', '2028-01-18T14:30'],
  ])
    assert.equal(nextMarketOpen(Date.parse(input + 'Z')), Date.parse(expected + 'Z'), input)
})
