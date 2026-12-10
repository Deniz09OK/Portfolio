import { readFileSync } from 'node:fs'
import { test, expect, type Page } from '@playwright/test'
import { portfolio } from '../data/portfolio'
import { HALL_OF_FAME_SIZE, sanitizeEntries } from '../shared/htb-scoreboard'

// Lot 5 of the HTB challenge audit: the Hall of Fame without a server. The leaderboard is public/data/hall-of-fame.json,
// written by .github/workflows/hall-of-fame.yml from approved GitHub issues; the site shows it and links to the issue
// form with the time pre-filled. The rules themselves (pseudo, time, merge) are unit-tested in tests/htb-scoreboard.unit.mjs.
// The expected leaderboard is read from the published file (the build is made from it): empty state or table rows.

/** Top of the published leaderboard, as the site must show it. */
const TOP = sanitizeEntries(JSON.parse(readFileSync(new URL('../public/data/hall-of-fame.json', import.meta.url), 'utf8'))).slice(
  0,
  HALL_OF_FAME_SIZE,
)
const fmt = (ms: number) => {
  const c = Math.floor(ms / 10)
  const pad = (n: number) => String(n).padStart(2, '0')
  return `${pad(Math.floor(c / 6000))}:${pad(Math.floor((c % 6000) / 100))}.${pad(c % 100)}`
}

const PAGES = [
  ['/', 'fr'],
  ['/en/', 'en'],
  ['/tr/', 'tr'],
] as const
type Lang = (typeof PAGES)[number][1]
const challenge = (lang: Lang) => portfolio[lang].htb.challenge
const firstCard = (page: Page) => page.locator('#htb-notes > .htb-notes-grid .htb-note-card').first()

async function open(page: Page, path: string) {
  const errors: string[] = []
  page.on('pageerror', (e) => errors.push(e.message))
  page.on('console', (m) => {
    if (m.type() === 'error') errors.push(m.text())
  })
  await page.goto(path)
  await page.locator('#htb-notes').scrollIntoViewIfNeeded()
  return errors
}

async function solve(page: Page, lang: Lang, withTimer: boolean) {
  const t = challenge(lang)
  if (withTimer) await page.evaluate(() => (window as unknown as { HTB: { help(): void } }).HTB.help())
  await firstCard(page).click()
  const dialog = page.getByRole('dialog', { name: t.restrictedTitle, exact: true })
  await dialog.locator('#htbCode').fill('HTB-DENIZ-PWN3D-2027')
  await dialog.getByRole('button', { name: t.submit }).click()
  const granted = page.getByRole('dialog', { name: t.grantedTitle, exact: true })
  await expect(granted).toBeVisible()
  return granted
}

test.describe('HTB challenge : Hall of Fame without a server', () => {
  for (const [path, lang] of PAGES) {
    test(`the Hall of Fame is under the note cards, for everyone, and shows the published leaderboard (${lang})`, async ({ page }) => {
      const t = challenge(lang)
      const errors = await open(page, path)
      const hof = page.locator('#htb-notes .htb-notes-hof')
      await expect(hof.getByRole('heading', { name: t.scoreboardTitle, exact: true })).toBeVisible()
      await expect(hof.locator('.htb-scoreboard-intro')).toHaveText(t.hallOfFameIntro)
      // The real file: it grows with every approved issue, so the test follows it instead of assuming it is empty.
      if (TOP.length === 0) {
        await expect(hof.locator('.htb-scoreboard-empty')).toHaveText(t.hallOfFameEmpty)
        await expect(hof.locator('table')).toHaveCount(0)
      } else {
        await expect(hof.locator('.htb-scoreboard-empty')).toHaveCount(0)
        const rows = hof.locator('tbody tr')
        await expect(rows).toHaveCount(TOP.length)
        for (const [i, e] of TOP.entries()) {
          await expect(rows.nth(i).locator('td')).toHaveText([String(i + 1), e.pseudo, fmt(e.timeMs), /.+/])
        }
      }

      // Still there once the challenge is solved.
      await page.context().addCookies([{ name: 'htb_unlocked', value: 'true', url: 'http://localhost:4173' }])
      await page.reload()
      await expect(page.locator('#htb-notes .htb-notes-hof').getByRole('heading', { name: t.scoreboardTitle, exact: true })).toBeVisible()
      expect(errors).toEqual([])
    })

    test(`with a measured time, the terminal links to the GitHub issue form with the time pre-filled (${lang})`, async ({ page }) => {
      const t = challenge(lang)
      const apiCalls: string[] = []
      page.on('request', (r) => {
        if (new URL(r.url()).pathname.startsWith('/api/')) apiCalls.push(r.url())
      })
      const errors = await open(page, path)
      const granted = await solve(page, lang, true)

      const final = (await granted.locator('.htb-terminal-chrono--final').innerText()).match(/\d{2}:\d{2}\.\d{2}/)![0]
      const link = granted.getByRole('link', { name: `${t.submitTime} ${t.newTab}` })
      await expect(link).toBeVisible()
      await expect(link).toHaveAttribute('target', '_blank')
      await expect(link).toHaveAttribute('rel', 'noopener noreferrer')
      const url = new URL((await link.getAttribute('href'))!)
      expect(`${url.origin}${url.pathname}`).toBe('https://github.com/Deniz09OK/Portfolio/issues/new')
      expect(url.searchParams.get('template')).toBe('hall-of-fame.yml')
      expect(url.searchParams.get('time')).toBe(final)
      await expect(granted.getByText(t.submitNote)).toBeVisible()

      // The leaderboard is in the terminal too, and the focus stays on reading the note.
      await expect(granted.getByRole('heading', { name: t.scoreboardTitle, exact: true })).toBeVisible()
      await expect(granted.getByRole('button', { name: t.continueToNote })).toBeFocused()
      expect(apiCalls).toEqual([])
      expect(errors).toEqual([])
    })
  }

  test('without a measured time (no HTB.* call), nothing to submit', async ({ page }) => {
    const t = challenge('fr')
    const errors = await open(page, '/')
    const granted = await solve(page, 'fr', false)
    await expect(granted.locator('.htb-terminal-notime')).toBeVisible()
    await expect(granted.getByRole('link', { name: new RegExp(t.submitTime) })).toHaveCount(0)
    expect(errors).toEqual([])
  })
})
