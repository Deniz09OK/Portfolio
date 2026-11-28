import { test, expect, type Page } from '@playwright/test'
import AxeBuilder from '@axe-core/playwright'
import { portfolio } from '../data/portfolio'
import { CERTS } from '../data/certs'

const LANGS = ['fr', 'en', 'tr'] as const
type Lang = (typeof LANGS)[number]
const THEMES = ['dark', 'light'] as const

/** Pages publiques de vérification : Anthropic Academy (IA) et Hack The Box Academy (cyber). */
const VERIFY_URLS = [
  /^https:\/\/academy\.claude\.com\/verify\/[0-9a-f]{32}$/,
  /^https:\/\/academy\.hackthebox\.com\/achievement\/badge\/[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/,
]
/** Tous les badges vérifiables, à plat (une carte peut en regrouper plusieurs). */
const ITEMS = CERTS.flatMap((c) => c.items)

/** Téléphone, tablette (portrait et paysage) et ordinateur, quel que soit le projet Playwright qui exécute le test. */
const VIEWPORTS = [
  { name: 'téléphone', width: 390, height: 844 },
  { name: 'tablette portrait', width: 712, height: 1138 },
  { name: 'tablette iPad portrait', width: 834, height: 1194 },
  { name: 'tablette paysage', width: 1138, height: 712 },
  { name: 'ordinateur', width: 1280, height: 800 },
]

/** Ouvre le site dans une langue, descend jusqu'au bloc des certifications et échoue sur toute erreur JS. */
async function openCerts(page: Page, lang: Lang = 'fr', theme: (typeof THEMES)[number] = 'dark') {
  const errors: string[] = []
  page.on('pageerror', (e) => errors.push(e.message))
  page.on('console', (m) => {
    if (m.type() === 'error') errors.push(m.text())
  })
  await page.addInitScript(
    ([l, t]) => {
      localStorage.setItem('deniz-arena-lang', l)
      localStorage.setItem('deniz-arena-theme', t)
    },
    [lang, theme],
  )
  await page.goto('/')
  await expect(page.locator('html')).toHaveAttribute('lang', lang)
  await page.locator('.certs').scrollIntoViewIfNeeded()
  return errors
}

/** Attend la fin de l'animation d'entrée : la classe `reveal` est retirée une fois la transition terminée. */
async function waitRevealed(page: Page) {
  // L'animation se déclenche au défilement : chaque carte (le groupe cyber est plus bas) est amenée dans la vue.
  for (const card of await page.locator('.cert').all()) {
    await card.scrollIntoViewIfNeeded()
    await expect(card).not.toHaveClass(/reveal/)
  }
}

test.describe('certifications : données', () => {
  test('deux cartes (cyber puis IA), une seule source de données pour les trois langues', () => {
    expect(CERTS).toHaveLength(2)
    expect(ITEMS).toHaveLength(4)
    expect(CERTS.map((c) => c.track), 'la piste cyber précède la piste IA').toEqual(['cyber', 'ai'])
    expect(CERTS[0].items.map((i) => i.name), 'le badge HTB est en tête').toEqual(['Pentest in a Nutshell'])
    expect(CERTS[1].items, 'les trois cours Anthropic sont regroupés sur une carte').toHaveLength(3)
    expect(CERTS.every((c) => c.kind === 'completion'), 'ce sont des badges de fin de cours').toBe(true)
    expect(CERTS[0].handle, 'pseudo HTB affiché près du badge HTB').toBe('Sorouto')
    for (const lang of LANGS) {
      const { career } = portfolio[lang]
      expect(Object.keys(portfolio[lang]), `${lang} : pas de copie des badges`).not.toContain('certs')
      expect(career.certsLabel.trim(), `${lang} : titre du bloc`).not.toBe('')
      expect(career.certsVerify.trim(), `${lang} : libellé du lien`).not.toBe('')
      expect(career.certsNewTab.trim(), `${lang} : mention nouvel onglet`).not.toBe('')
      expect(career.certsHandle.trim(), `${lang} : libellé du pseudo`).not.toBe('')
      expect(career.certsTracks.ai.trim(), `${lang} : titre du groupe IA`).not.toBe('')
      expect(career.certsTracks.cyber.trim(), `${lang} : titre du groupe cyber`).not.toBe('')
      expect(career.certsKinds.completion.trim(), `${lang} : étiquette fin de cours`).not.toBe('')
      expect(career.certsKinds.exam.trim(), `${lang} : étiquette examen`).not.toBe('')
      expect(career.certsNotes['anthropic-academy']?.trim(), `${lang} : ligne de contexte Anthropic`).toBeTruthy()
      expect(career.certsNotes['htb-academy'], `${lang} : pas de ligne de contexte sur la carte HTB`).toBeUndefined()
    }
    for (const key of ['certsLabel', 'certsVerify', 'certsNewTab', 'certsHandle'] as const) {
      expect(new Set(LANGS.map((l) => portfolio[l].career[key])).size, `${key} traduit`).toBe(3)
    }
    expect(portfolio.fr.career.certsKinds.completion).toBe('Fin de cours')
    expect(new Set(LANGS.map((l) => portfolio[l].career.certsKinds.completion)).size, 'étiquette traduite').toBe(3)
  })

  test('chaque carte a un organisme, une date MM/AAAA, un id unique ; chaque badge un nom et un lien de vérification unique', () => {
    for (const c of CERTS) {
      expect(c.issuer.trim(), `organisme de ${c.id}`).not.toBe('')
      expect(c.year, `date de ${c.id}`).toMatch(/^(0[1-9]|1[0-2])\/20\d{2}$/)
      expect(['completion', 'exam']).toContain(c.kind)
    }
    expect(new Set(CERTS.map((c) => c.id)).size, 'ids uniques').toBe(CERTS.length)
    for (const i of ITEMS) {
      expect(i.name.trim(), 'nom').not.toBe('')
      expect(VERIFY_URLS.some((re) => re.test(i.url)), `lien de ${i.name}`).toBe(true)
    }
    // Dates exactes : seulement celles relevées sur les pages de vérification ; « Building with the Claude API » reste sans date.
    expect(Object.fromEntries(ITEMS.map((i) => [i.name, i.date ?? null]))).toEqual({
      'Pentest in a Nutshell': null,
      'Claude Code 101': '19/11/2026',
      'Building with the Claude API': null,
      'Introduction to Model Context Protocol': '23/11/2026',
    })
    for (const i of ITEMS) if (i.date) expect(i.date, `date de ${i.name}`).toMatch(/^(0[1-9]|[12]\d|3[01])\/(0[1-9]|1[0-2])\/20\d{2}$/)
    expect(new Set(ITEMS.map((i) => i.url)).size, 'liens uniques').toBe(ITEMS.length)
    expect(new Set(ITEMS.map((i) => i.name)).size, 'noms uniques').toBe(ITEMS.length)
  })
})

test.describe('certifications : entrée de menu', () => {
  test('les trois langues ont un libellé de menu, et le lien mène au bloc', async ({ page }) => {
    for (const lang of LANGS) {
      expect(portfolio[lang].nav.certs.trim(), `${lang} : libellé`).not.toBe('')
      expect(portfolio[lang].nav.certsSub.trim(), `${lang} : sous-titre`).not.toBe('')
    }
    expect(new Set(LANGS.map((l) => portfolio[l].nav.certs)).size, 'libellé traduit').toBe(3)
    expect(new Set(LANGS.map((l) => portfolio[l].nav.certsSub)).size, 'sous-titre traduit').toBe(3)

    await page.goto('/')
    // Burger ouvert quand la barre desktop est masquée (<= 1319 px), sinon lien direct de la barre.
    const burger = page.locator('.nav-toggle')
    if (await burger.isVisible()) await burger.click()
    const link = page.locator('a[href="#certs"]:visible').first()
    await expect(link).toContainText(portfolio.fr.nav.certs)
    await link.click()
    await expect(page).toHaveURL(/#certs$/)
    await expect(page.locator('#certs')).toBeInViewport()
  })
})

for (const lang of LANGS) {
  test(`affiche les certifications en ${lang.toUpperCase()} sans erreur`, async ({ page }) => {
    const errors = await openCerts(page, lang)
    const { career } = portfolio[lang]

    await expect(page.locator('.certs h3')).toHaveText(career.certsLabel)
    await expect(page.locator('.certs-track')).toHaveText([career.certsTracks.cyber, career.certsTracks.ai])
    const cards = page.locator('.cert')
    await expect(cards).toHaveCount(CERTS.length)

    for (const [i, c] of CERTS.entries()) {
      const card = cards.nth(i)
      await expect(card).toContainText(c.year)
      await expect(card).toContainText(c.issuer)
      await expect(card.locator('.cert-kind')).toHaveText(career.certsKinds[c.kind])
      const note = career.certsNotes[c.id]
      if (note) await expect(card.locator('.cert-note')).toHaveText(note)
      else await expect(card.locator('.cert-note')).toHaveCount(0)
      const dated = c.items.filter((it) => it.date)
      await expect(card.locator('.cert-date')).toHaveText(dated.map((it) => it.date as string))
      for (const it of c.items) await expect(card).toContainText(it.name)
      if (c.handle) await expect(card.locator('.cert-handle')).toHaveText(`${career.certsHandle} : ${c.handle}`)
      else await expect(card.locator('.cert-handle')).toHaveCount(0)
      await expect(card).toBeVisible()
    }
    await waitRevealed(page)
    for (const card of await cards.all()) await expect(card).toHaveCSS('opacity', '1')
    expect(errors).toEqual([])
  })

  test(`liens de vérification en ${lang.toUpperCase()} : nom accessible, nouvel onglet sûr`, async ({ page }) => {
    await openCerts(page, lang)
    const { career } = portfolio[lang]

    for (const c of ITEMS) {
      const link = page.getByRole('link', { name: `${career.certsVerify} : ${c.name} ${career.certsNewTab}`, exact: true })
      await expect(link, c.name).toHaveCount(1)
      await expect(link).toHaveAttribute('href', c.url)
      await expect(link).toHaveAttribute('target', '_blank')
      await expect(link).toHaveAttribute('rel', 'noopener noreferrer')
    }
  })
}

test.describe('certifications : mise en page sur tous les écrans', () => {
  for (const v of VIEWPORTS) {
    test(`${v.name} (${v.width}×${v.height})`, async ({ page }) => {
      await page.setViewportSize({ width: v.width, height: v.height })
      await openCerts(page)
      await waitRevealed(page)

      // Groupe cyber (une carte) en premier, groupe IA (une carte regroupant trois cours) dessous.
      const cyber = await page.locator('.certs-group').first().locator('.cert').boundingBox()
      const ai = await page.locator('.certs-group').last().locator('.cert').boundingBox()
      expect(cyber, 'la carte cyber est rendue').not.toBeNull()
      expect(ai, 'la carte IA est rendue').not.toBeNull()
      expect(ai!.y, 'la carte IA est sous la carte cyber').toBeGreaterThanOrEqual(cyber!.y + cyber!.height - 1)
      for (const box of [cyber!, ai!]) {
        expect(box.x, 'ne dépasse pas à gauche').toBeGreaterThanOrEqual(0)
        expect(box.x + box.width, 'ne dépasse pas à droite').toBeLessThanOrEqual(v.width)
      }
      // Les trois cours Anthropic sont empilés dans leur carte, sans chevauchement.
      const rows = await Promise.all((await page.locator('.certs-group').last().locator('.cert-item').all()).map((r) => r.boundingBox()))
      expect(rows).toHaveLength(3)
      const [r1, r2, r3] = rows as NonNullable<(typeof rows)[number]>[]
      expect(r1.y + r1.height).toBeLessThanOrEqual(r2.y + 1)
      expect(r2.y + r2.height).toBeLessThanOrEqual(r3.y + 1)

      const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)
      expect(overflow, 'aucun défilement horizontal de la page').toBeLessThanOrEqual(1)
    })
  }

  test('les longs intitulés ne débordent pas, même en turc sur téléphone', async ({ page }) => {
    await page.setViewportSize({ width: 320, height: 640 })
    await openCerts(page, 'tr')
    await waitRevealed(page)
    for (const card of await page.locator('.cert').all()) {
      const overflowing = await card.evaluate((el) => el.scrollWidth > el.clientWidth + 1)
      expect(overflowing, await card.innerText()).toBe(false)
    }
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)
    expect(overflow).toBeLessThanOrEqual(1)
  })
})

test.describe('certifications : accessibilité et usage au doigt ou au clavier', () => {
  test('cible du lien assez grande (24 px au minimum, 44 px sur appareil tactile)', async ({ page, isMobile }) => {
    await openCerts(page)
    await waitRevealed(page)
    const min = isMobile ? 44 : 24
    for (const link of await page.locator('.cert-link').all()) {
      const box = await link.boundingBox()
      expect(box?.height, (await link.textContent())?.trim() ?? '').toBeGreaterThanOrEqual(min)
    }
  })

  test('les liens prennent le focus clavier avec un contour visible, dans l’ordre', async ({ page }) => {
    await openCerts(page)
    await waitRevealed(page)
    const links = await page.locator('.cert-link').all()
    expect(links).toHaveLength(ITEMS.length)
    for (const link of links) {
      await link.focus()
      await expect(link).toBeFocused()
      const outline = await link.evaluate((el) => getComputedStyle(el).outlineStyle)
      expect(outline, 'contour de focus').not.toBe('none')
    }
  })

  for (const lang of LANGS) {
    for (const theme of THEMES) {
      test(`axe : aucune violation WCAG A/AA dans le bloc (${lang.toUpperCase()}, thème ${theme})`, async ({ page }) => {
        await openCerts(page, lang, theme)
        // Axe ignore les éléments encore à opacité 0 : on montre les blocs animés dans leur état final.
        await page.addStyleTag({
          content: '.reveal { opacity: 1 !important; transform: none !important; transition: none !important; }',
        })
        await page.evaluate(() => document.fonts.ready)

        const { violations } = await new AxeBuilder({ page })
          .include('.certs')
          .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'])
          .analyze()
        const report = violations.flatMap((v) => v.nodes.map((n) => `${v.id} | ${n.target.join(' ')} | ${n.failureSummary}`))
        expect(report, report.join('\n')).toEqual([])
      })
    }
  }
})
