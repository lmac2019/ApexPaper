import { test, expect } from '@playwright/test'
test('ranked sells show signed realized dollars and percentages on mobile', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 800 })
  await page.route('**/api/rankings', (r) =>
    r.fulfill({
      json: [{ name: 'Demo', rank: 1, historyKey: 'fixture', netWorth: 10000000, symbols: [], rules: [] }],
    }),
  )
  await page.route('**/api/rankings/fixture/trades?*', (r) =>
    r.fulfill({
      json: {
        more: false,
        trades: [
          { realized: 1250, realizedReturn: 0.125 },
          { realized: -500, realizedReturn: -0.05 },
          { realized: 0, realizedReturn: 0 },
          {},
          { side: 'Buy' },
        ].map((extra) => ({ symbol: 'BND', price: 1000, side: 'Sell', created: 1000, ...extra })),
      },
    }),
  )
  await page.goto('/#rankings')
  await page.getByRole('button', { name: 'View trade history' }).click()
  const results = page.locator('.sell-result')
  await expect(results).toHaveCount(3)
  await expect(results.nth(0)).toContainText('+$12.50 (+12.50%)')
  await expect(results.nth(1)).toContainText('-$5.00 (-5.00%)')
  await expect(results.nth(2)).toContainText('$0.00 (0.00%)')
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(320)
})
