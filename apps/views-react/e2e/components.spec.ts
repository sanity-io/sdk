import {expect, test} from '@repo/e2e'

test('opens an AppPanel from the dock, and closes it from its header', async ({page}) => {
  await page.goto('./')
  const regions = page.getByRole('complementary')
  const regionsWithoutPanel = await regions.count()
  await page
    .getByRole('navigation')
    .locator('li:not(:has(a))')
    .getByRole('button', {name: /^Watchlist(, .+)?$/})
    .click()

  const panel = regions.filter({has: page.getByRole('heading', {name: 'Watchlist'})})
  await expect(panel).toBeVisible({timeout: 30_000})
  await expect(panel.getByRole('button', {name: 'Trailhead Shell Jacket'})).toBeVisible()

  await panel.getByRole('button', {name: 'Close panel'}).click()
  await expect(regions).toHaveCount(regionsWithoutPanel)
})

test('shows an AppTile on Home at its declared size, styled by Sanity UI', async ({page}) => {
  await page.goto('./')

  const tile = page.getByRole('main').locator('[data-tile="release-status"]')
  await expect(tile.getByRole('heading', {level: 3, name: 'Release status'})).toBeVisible({
    timeout: 30_000,
  })
  await expect(tile.getByText('Spring drop: 3 documents left to review')).toBeVisible()

  const root = tile.locator('[data-size="small"]')
  await expect(root).toBeVisible()
  await expect(root).toHaveCSS('display', 'flex')
})
