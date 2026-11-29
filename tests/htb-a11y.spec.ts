import { test, expect, type Page } from '@playwright/test'
import AxeBuilder from '@axe-core/playwright'
import { portfolio } from '../data/portfolio'

// Accessibility of the HTB invite-code challenge (see tests/htb-challenge.spec.ts for its behaviour):
// - D10: WCAG A/AA in both themes and all three languages, on the terminal (restricted and granted states) and on
//   the unlocked notes section (Pwned chip, reset button). Dark mode had no violation, light mode did.
//   The terminal is also checked with the "invalid code" message shown (red small text, 4.5:1 in both themes).
// - D9: the running chrono is not a live region; the final time is announced once.
// - D11: closing a note opened from the terminal gives the focus back to the card that was clicked.

const PAGES = [
  ['/', 'fr'],
  ['/en/', 'en'],
  ['/tr/', 'tr'],
] as const
const THEMES = ['dark', 'light'] as const
type Lang = (typeof PAGES)[number][1]
type Theme = (typeof THEMES)[number]
const WCAG = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa']
const CODE = 'HTB-DENIZ-PWN3D-2027'

const firstCard = (page: Page) => page.locator('#htb-notes > .htb-notes-grid .htb-note-card').first()

/** Opens the page at the HTB notes in a theme, failing on any JS error. Cookie untouched unless `unlocked`. */
async function open(page: Page, path: string, theme: Theme, unlocked = false) {
  const errors: string[] = []
  page.on('pageerror', (e) => errors.push(e.message))
  page.on('console', (m) => {
    if (m.type() === 'error') errors.push(m.text())
  })
  await page.addInitScript((t) => localStorage.setItem('deniz-arena-theme', t), theme)
  if (unlocked) await page.context().addCookies([{ name: 'htb_unlocked', value: 'true', url: 'http://localhost:4173' }])
  await page.goto(path)
  await page.locator('#htb-notes').scrollIntoViewIfNeeded()
  return errors
}

/** Waits for the open animation of the terminal to end: axe reads the final colours, not the fade. */
async function settled(page: Page) {
  const modal = page.locator('.htb-terminal-modal')
  await expect(modal).toHaveClass(/is-open/)
  await expect(modal).not.toHaveClass(/is-animating/)
}

async function violations(page: Page, selector: string) {
  const { violations } = await new AxeBuilder({ page }).include(selector).withTags(WCAG).analyze()
  return violations.flatMap((v) => v.nodes.map((n) => `${v.id} | ${n.target.join(' ')} | ${n.failureSummary}`))
}

async function solve(page: Page, lang: Lang) {
  const t = portfolio[lang].htb.challenge
  const dialog = page.getByRole('dialog', { name: t.restrictedTitle, exact: true })
  await dialog.locator('#htbCode').fill(CODE)
  await dialog.getByRole('button', { name: t.submit }).click()
  const granted = page.getByRole('dialog', { name: t.grantedTitle, exact: true })
  await expect(granted).toBeVisible()
  return granted
}

test.describe('HTB challenge : axe (WCAG A/AA)', () => {
  for (const [path, lang] of PAGES) {
    for (const theme of THEMES) {
      test(`terminal, restricted then granted (${lang}, ${theme})`, async ({ page }) => {
        const errors = await open(page, path, theme)
        await firstCard(page).click()
        await settled(page)
        expect(await violations(page, '.htb-terminal-modal'), 'restricted').toEqual([])

        // The error message only exists after a wrong code: without this step axe never sees its colour.
        const t = portfolio[lang].htb.challenge
        const dialog = page.getByRole('dialog', { name: t.restrictedTitle, exact: true })
        await dialog.locator('#htbCode').fill('HTB-AAAA-BBBB-CCCC')
        await dialog.getByRole('button', { name: t.submit }).click()
        await expect(dialog.locator('#htbCodeError')).not.toBeEmpty()
        expect(await violations(page, '.htb-terminal-modal'), 'invalid code').toEqual([])

        // Granted with a measured time: the time, the personal best and « Copier mon temps » are all checked.
        await page.evaluate(() => (window as unknown as { HTB: { help(): void } }).HTB.help())
        await solve(page, lang)
        await settled(page)
        expect(await violations(page, '.htb-terminal-modal'), 'granted').toEqual([])
        expect(errors).toEqual([])
      })

      test(`unlocked section: Pwned chip and reset button (${lang}, ${theme})`, async ({ page }) => {
        const errors = await open(page, path, theme, true)
        await expect(page.locator('.htb-pwned-badge')).toBeVisible()
        await expect(page.locator('.htb-challenge-reset')).toBeVisible()
        // Axe skips elements still at opacity 0: show the animated blocks in their final state.
        await page.addStyleTag({ content: '.reveal { opacity: 1 !important; transform: none !important; transition: none !important; }' })
        await page.evaluate(() => document.fonts.ready)
        expect(await violations(page, '#htb-notes')).toEqual([])
        expect(errors).toEqual([])
      })
    }
  }
})

test.describe('HTB challenge : the chrono and screen readers', () => {
  for (const [path, lang] of PAGES) {
    test(`the running chrono is not announced, the final time is announced once (${lang})`, async ({ page }) => {
      const errors = await open(page, path, 'dark')
      await firstCard(page).click()
      const dialog = page.getByRole('dialog', { name: portfolio[lang].htb.challenge.restrictedTitle, exact: true })
      await expect(dialog).toBeVisible()
      await page.evaluate(() => (window as unknown as { HTB: { help(): void } }).HTB.help())

      // The visible chrono runs, but it is hidden from assistive technology and is no live region.
      const chrono = dialog.locator('.htb-terminal-chrono')
      await expect(chrono).toContainText(/\d{2}:\d{2}\.\d{2}/)
      await expect(chrono).toHaveAttribute('aria-hidden', 'true')
      expect(await chrono.evaluate((el) => [el.getAttribute('role'), el.getAttribute('aria-live')])).toEqual([null, null])

      // Records every change made inside a live region (role=status/alert or aria-live) that is not aria-hidden.
      await page.evaluate(() => {
        const w = window as unknown as { __live: string[]; __chronoChanges: number }
        w.__live = []
        w.__chronoChanges = 0
        const el = (n: Node) => (n.nodeType === 1 ? (n as Element) : n.parentElement)
        new MutationObserver((records) => {
          for (const r of records) {
            const e = el(r.target)
            if (!e) continue
            const region = e.closest('[role="status"],[role="alert"],[aria-live]')
            if (region && !region.closest('[aria-hidden="true"]')) w.__live.push(region.textContent?.trim() ?? '')
            if (e.closest('.htb-terminal-chrono')) w.__chronoChanges++
          }
        }).observe(document.body, { subtree: true, childList: true, characterData: true })
      })
      await page.waitForTimeout(1500)
      const running = await page.evaluate(() => {
        const w = window as unknown as { __live: string[]; __chronoChanges: number }
        return { live: w.__live, chrono: w.__chronoChanges }
      })
      expect(running.chrono, 'the chrono does run').toBeGreaterThan(5)
      expect(running.live, 'no live region is updated while the chrono runs').toEqual([])

      const granted = await solve(page, lang)
      await page.waitForTimeout(1500)
      const finalText = (await granted.locator('.htb-terminal-chrono--final').textContent())!.match(/\d{2}:\d{2}\.\d{2}/)![0]
      const after = await page.evaluate(() => (window as unknown as { __live: string[] }).__live)
      const announcements = after.filter((s) => /\d{2}:\d{2}\.\d{2}/.test(s))
      expect(announcements, 'the final time is announced exactly once').toHaveLength(1)
      expect(announcements[0]).toContain(finalText)
      // The final time does not move afterwards.
      await expect(granted.locator('.htb-terminal-chrono--final')).toContainText(finalText)
      expect(errors).toEqual([])
    })
  }
})

test.describe('HTB challenge : focus after a note opened from the terminal', () => {
  for (const [path, lang] of PAGES) {
    const t = portfolio[lang].htb.challenge
    const box = portfolio[lang].htb.notes.notes[0]!.box

    test(`direct access: Escape on the note gives the focus back to the clicked card (${lang})`, async ({ page, isMobile }) => {
      test.skip(!!isMobile, 'keyboard focus is a desktop concern')
      await open(page, path, 'dark')
      await firstCard(page).click()
      await page.getByRole('dialog', { name: t.restrictedTitle, exact: true }).getByRole('button', { name: t.fastUnlock }).click()
      await expect(page.getByRole('dialog', { name: box, exact: true })).toBeVisible()
      await page.keyboard.press('Escape')
      await expect(page.getByRole('dialog')).toHaveCount(0)
      await expect(firstCard(page)).toBeFocused()
    })

    test(`code: the close button of the note gives the focus back to the clicked card (${lang})`, async ({ page, isMobile }) => {
      test.skip(!!isMobile, 'keyboard focus is a desktop concern')
      await open(page, path, 'dark')
      // Not the first card: the focus must go back to the one that was clicked.
      const card = page.locator('#htb-notes > .htb-notes-grid .htb-note-card').nth(1)
      const second = portfolio[lang].htb.notes.notes[1]!.box
      await card.click()
      const granted = await solve(page, lang)
      await granted.getByRole('button', { name: t.continueToNote }).click()
      const note = page.getByRole('dialog', { name: second, exact: true })
      await expect(note).toBeVisible()
      await note.getByRole('button', { name: portfolio[lang].htb.notes.closeLabel }).click()
      await expect(page.getByRole('dialog')).toHaveCount(0)
      await expect(card).toBeFocused()
    })

    test(`a note opened directly (already unlocked) still gives the focus back (${lang})`, async ({ page, isMobile }) => {
      test.skip(!!isMobile, 'keyboard focus is a desktop concern')
      await open(page, path, 'dark', true)
      await firstCard(page).click()
      await expect(page.getByRole('dialog', { name: box, exact: true })).toBeVisible()
      await page.keyboard.press('Escape')
      await expect(page.getByRole('dialog')).toHaveCount(0)
      await expect(firstCard(page)).toBeFocused()
    })
  }
})
