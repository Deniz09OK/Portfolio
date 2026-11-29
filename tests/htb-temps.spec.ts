import { test, expect, type Page } from '@playwright/test'
import { portfolio } from '../data/portfolio'

// Lot 4 of the HTB challenge audit: the time, kept and shared without any server.
// - D1: the timer survives a reload of the tab (sessionStorage).
// - D2: solved without the timer having run (no HTB.* call): no time, no personal best, no copy button.
// - D14: the reset button also resets the timer.
// - S2: personal best in this browser (localStorage) and « Copier mon temps » (a ready-to-post text).

const PAGES = [
  ['/', 'fr'],
  ['/en/', 'en'],
  ['/tr/', 'tr'],
] as const
type Lang = (typeof PAGES)[number][1]
const CODE = 'HTB-DENIZ-PWN3D-2027'
const BEST_KEY = 'htb-challenge-best'
const STARTED_KEY = 'htb-challenge-started'
const TIME = /^\d{2}:\d{2}\.\d{2}$/

const firstCard = (page: Page) => page.locator('#htb-notes > .htb-notes-grid .htb-note-card').first()
const challenge = (lang: Lang) => portfolio[lang].htb.challenge

/** Opens a page at the HTB notes, failing on any JS error. */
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

async function startTimer(page: Page) {
  await page.evaluate(() => (window as unknown as { HTB: { help(): void } }).HTB.help())
}

/** Opens the terminal from the first card, types the real code and returns the granted dialog. */
async function solve(page: Page, lang: Lang) {
  const t = challenge(lang)
  await firstCard(page).click()
  const dialog = page.getByRole('dialog', { name: t.restrictedTitle, exact: true })
  await dialog.locator('#htbCode').fill(CODE)
  await dialog.getByRole('button', { name: t.submit }).click()
  const granted = page.getByRole('dialog', { name: t.grantedTitle, exact: true })
  await expect(granted).toBeVisible()
  return granted
}

/** Replaces the clipboard with a recorder, or with one that refuses (as an insecure context or a denied permission would). */
async function stubClipboard(page: Page, mode: 'record' | 'refuse') {
  await page.addInitScript((m) => {
    const w = window as Window & { copied?: string[] }
    w.copied = []
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: {
        writeText: (text: string) => {
          if (m === 'refuse') return Promise.reject(new Error('denied'))
          w.copied!.push(text)
          return Promise.resolve()
        },
      },
    })
  }, mode)
}

const copiedTexts = (page: Page) => page.evaluate(() => (window as Window & { copied?: string[] }).copied ?? [])

test.describe('HTB challenge : time kept and shared without a server', () => {
  test('D1: the timer survives a reload of the tab', async ({ page }) => {
    const t = challenge('fr')
    const errors = await open(page, '/')
    await startTimer(page)
    await page.waitForTimeout(1200)
    await page.reload()
    await page.locator('#htb-notes').scrollIntoViewIfNeeded()

    await firstCard(page).click()
    const chrono = page.getByRole('dialog', { name: t.restrictedTitle, exact: true }).locator('.htb-terminal-chrono')
    await expect(chrono).toHaveText(TIME)
    const [minutes, seconds] = (await chrono.innerText()).split(/[:.]/).map(Number)
    expect(minutes! * 60 + seconds!, 'the time from before the reload is still counted').toBeGreaterThanOrEqual(1)
    expect(errors).toEqual([])
  })

  test('D2: solved without the timer, no time, no personal best and nothing to copy', async ({ page }) => {
    const t = challenge('fr')
    const errors = await open(page, '/')
    const granted = await solve(page, 'fr')

    await expect(granted.locator('.htb-terminal-notime')).toHaveText(t.noTime)
    await expect(granted.locator('.htb-terminal-notime')).toBeVisible()
    await expect(granted.locator('.htb-terminal-chrono--final')).toHaveCount(0)
    await expect(granted.locator('.htb-terminal-best')).toHaveCount(0)
    await expect(granted.getByRole('button', { name: t.copyTime })).toHaveCount(0)
    await expect(granted).not.toContainText('00:00.00')
    // Announced once, in the only live region of the terminal.
    await expect(granted.locator('p.visually-hidden[role="status"]')).toHaveText(t.noTime)
    expect(await page.evaluate((k) => localStorage.getItem(k), BEST_KEY)).toBeNull()
    expect(errors).toEqual([])
  })

  test('D14: the reset button also resets the timer', async ({ page }) => {
    const t = challenge('fr')
    await page.context().addCookies([{ name: 'htb_unlocked', value: 'true', url: 'http://localhost:4173' }])
    const errors = await open(page, '/')
    await startTimer(page)
    await page.getByRole('button', { name: t.resetButton }).click()
    expect(await page.evaluate((k) => sessionStorage.getItem(k), STARTED_KEY)).toBeNull()

    // Locked again, and the terminal shows no running time until the next HTB.* call.
    await firstCard(page).click()
    const dialog = page.getByRole('dialog', { name: t.restrictedTitle, exact: true })
    await expect(dialog).toBeVisible()
    await page.waitForTimeout(300)
    await expect(dialog.locator('.htb-terminal-chrono')).toHaveCount(0)
    expect(errors).toEqual([])
  })

  test('S2: the first measured time is a new personal best, kept in this browser', async ({ page }) => {
    const t = challenge('fr')
    const errors = await open(page, '/')
    await startTimer(page)
    const granted = await solve(page, 'fr')

    await expect(granted.locator('.htb-terminal-best')).toHaveText(t.newPersonalBest)
    await expect(granted.locator('p.visually-hidden[role="status"]')).toContainText(t.newPersonalBest)
    const final = (await granted.locator('.htb-terminal-chrono--final').innerText()).match(/\d{2}:\d{2}\.\d{2}/)![0]
    const stored = Number(await page.evaluate((k) => localStorage.getItem(k), BEST_KEY))
    expect(stored).toBeGreaterThan(0)
    const pad = (n: number) => String(n).padStart(2, '0')
    expect(`${pad(Math.floor(stored / 60000))}:${pad(Math.floor(stored / 1000) % 60)}.${pad(Math.floor(stored / 10) % 100)}`).toBe(final)
    expect(errors).toEqual([])
  })

  test('S2: a slower time keeps the previous best and shows it', async ({ page }) => {
    const t = challenge('fr')
    // 10 ms: unbeatable, so this run is slower.
    await page.addInitScript((k) => localStorage.setItem(k, '10'), BEST_KEY)
    const errors = await open(page, '/')
    await startTimer(page)
    const granted = await solve(page, 'fr')

    const best = granted.locator('.htb-terminal-best')
    await expect(best).toContainText(t.personalBest)
    await expect(best).toContainText('00:00.01')
    await expect(granted).not.toContainText(t.newPersonalBest)
    expect(await page.evaluate((k) => localStorage.getItem(k), BEST_KEY)).toBe('10')
    expect(errors).toEqual([])
  })

  for (const [path, lang] of PAGES) {
    test(`S2: « copy my time » puts a ready-to-post text with the time and the page link (${lang})`, async ({ page }) => {
      const t = challenge(lang)
      await stubClipboard(page, 'record')
      const errors = await open(page, path)
      await startTimer(page)
      const granted = await solve(page, lang)

      const final = (await granted.locator('.htb-terminal-chrono--final').innerText()).match(/\d{2}:\d{2}\.\d{2}/)![0]
      await granted.getByRole('button', { name: t.copyTime }).click()
      await expect(granted.locator('.htb-terminal-copy-status')).toHaveText(t.copied)
      const url = `https://portfolio-deniz.me${path}#htb-notes`
      expect(await copiedTexts(page)).toEqual([t.shareText.replace('{time}', final).replace('{url}', url)])
      // The primary action is still reading the note.
      await expect(granted.getByRole('button', { name: t.continueToNote })).toBeVisible()
      expect(errors).toEqual([])
    })
  }

  test('S2: when the clipboard is refused, the text is shown selected for a manual copy', async ({ page }) => {
    const t = challenge('fr')
    await stubClipboard(page, 'refuse')
    const errors = await open(page, '/')
    await startTimer(page)
    const granted = await solve(page, 'fr')

    await granted.getByRole('button', { name: t.copyTime }).click()
    await expect(granted.locator('.htb-terminal-copy-status')).toHaveText(t.copyFailed)
    const field = granted.getByRole('textbox', { name: t.copyTime })
    await expect(field).toBeFocused()
    await expect(field).toHaveValue(/portfolio-deniz\.me\/#htb-notes$/)
    const selected = await field.evaluate((el: HTMLTextAreaElement) => el.value.slice(el.selectionStart, el.selectionEnd))
    expect(selected).toBe(await field.inputValue())
    expect(errors).toEqual([])
  })
})
