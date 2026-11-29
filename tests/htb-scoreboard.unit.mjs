// Tests unitaires de shared/htb-scoreboard.ts (règles du Hall of Fame) : `npm run test:unit` (node:test, sans navigateur).
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import {
  addEntry,
  findByPseudo,
  formField,
  FORM_PSEUDO_LABEL,
  FORM_TIME_LABEL,
  parseTime,
  pseudoError,
  rankOf,
  readProposal,
  sanitizeEntries,
  sortEntries,
  timeError,
} from '../shared/htb-scoreboard.ts'

test('accepte un pseudo alphanumérique simple', () => {
  assert.equal(pseudoError('Deniz_09'), null)
  assert.equal(pseudoError('a1'), null)
  assert.equal(pseudoError('seize-caracteres1'.slice(0, 16)), null)
})

for (const bad of ['', 'a', 'x'.repeat(17), 'avec espace', '<script>', 'nom"injection', "nom'injection", 'émoji😀', 'a;b', 'a\nb']) {
  test(`refuse la forme du pseudo : ${JSON.stringify(bad)}`, () => {
    assert.equal(pseudoError(bad), 'shape')
  })
}

test('refuse un pseudo non-string', () => {
  assert.equal(pseudoError(undefined), 'shape')
  assert.equal(pseudoError(42), 'shape')
  assert.equal(pseudoError(null), 'shape')
})

test('refuse les grossièretés (FR/EN), insensible à la casse et au leetspeak', () => {
  assert.equal(pseudoError('putain'), 'profanity')
  assert.equal(pseudoError('PUTAIN'), 'profanity')
  assert.equal(pseudoError('fuck-you'), 'profanity')
  assert.equal(pseudoError('put4in'), 'profanity')
})

test('un pseudo propre contenant un mot bloqué en sous-chaîne reste accepté si la forme est correcte', () => {
  // "classic" ne contient aucun mot de la liste : vérifie juste qu'on ne bloque pas au hasard.
  assert.equal(pseudoError('classic-player'), null)
})

test('accepte un temps réaliste (entier, en millisecondes)', () => {
  assert.equal(timeError(2000), null)
  assert.equal(timeError(38450), null)
  assert.equal(timeError(60 * 60 * 1000), null)
})

test('refuse un temps trop rapide pour être réaliste (< 2 s)', () => {
  assert.equal(timeError(1999), 'time-too-fast')
  assert.equal(timeError(0), 'time-too-fast')
  assert.equal(timeError(-5), 'time-too-fast')
})

test('refuse un temps trop long (> 1 h) : la page a probablement été laissée ouverte', () => {
  assert.equal(timeError(60 * 60 * 1000 + 1), 'time-too-slow')
})

test('refuse un temps qui ne serait pas un entier de millisecondes', () => {
  assert.equal(timeError('3000'), 'shape')
  assert.equal(timeError(3000.5), 'shape')
  assert.equal(timeError(Number.NaN), 'shape')
  assert.equal(timeError(undefined), 'shape')
})

// --- Hall of Fame par issue GitHub (scripts/hall-of-fame.mjs) ---

/** Corps d'issue tel que GitHub l'écrit pour le formulaire .github/ISSUE_TEMPLATE/hall-of-fame.yml. */
const issueBody = (pseudo, time, eol = '\n') =>
  [`### ${FORM_PSEUDO_LABEL}`, '', pseudo, '', `### ${FORM_TIME_LABEL}`, '', time, ''].join(eol)

test('lit le temps du chrono du site (minutes:secondes.centièmes)', () => {
  assert.equal(parseTime('00:38.45'), 38450)
  assert.equal(parseTime('0:38.45'), 38450)
  assert.equal(parseTime(' 12:05.07 '), 725070)
  for (const bad of ['38.45', '00:60.00', '00:38', '00:38.4', '1:2:3.00', 'abc', '', undefined, 38450]) {
    assert.equal(parseTime(bad), null, JSON.stringify(bad))
  }
})

test('lit les champs du formulaire, fins de ligne Windows comprises, et ignore « _No response_ »', () => {
  assert.equal(formField(issueBody('Neo_42', '00:38.45', '\r\n'), FORM_PSEUDO_LABEL), 'Neo_42')
  assert.equal(formField(issueBody('Neo_42', '00:38.45'), FORM_TIME_LABEL), '00:38.45')
  assert.equal(formField(issueBody('_No response_', '00:38.45'), FORM_PSEUDO_LABEL), null)
  assert.equal(formField('texte libre', FORM_PSEUDO_LABEL), null)
  assert.equal(formField(undefined, FORM_PSEUDO_LABEL), null)
})

test('vérifie une proposition complète et donne le motif du refus', () => {
  assert.deepEqual(readProposal(issueBody('Neo_42', '00:38.45')), { proposal: { pseudo: 'Neo_42', timeMs: 38450 }, error: null })
  assert.equal(readProposal(issueBody('_No response_', '00:38.45')).error, 'missing-pseudo')
  assert.equal(readProposal(issueBody('<script>', '00:38.45')).error, 'shape')
  assert.equal(readProposal(issueBody('putain', '00:38.45')).error, 'profanity')
  assert.equal(readProposal(issueBody('Neo_42', '38 s')).error, 'time-format')
  assert.equal(readProposal(issueBody('Neo_42', '00:01.99')).error, 'time-too-fast')
  assert.equal(readProposal(issueBody('Neo_42', '60:00.01')).error, 'time-too-slow')
})

const entry = (pseudo, timeMs, issue, date = '2026-11-29T10:00:00.000Z') => ({ pseudo, timeMs, date, issue })

test('une entrée par pseudo (sans tenir compte des majuscules), qui garde le meilleur temps', () => {
  const start = [entry('Trinity', 31200, 2), entry('Neo_42', 38450, 1)]
  const improved = addEntry(start, entry('neo_42', 30000, 3))
  assert.equal(improved.outcome, 'improved')
  assert.deepEqual(improved.entries.map((e) => [e.pseudo, e.timeMs]), [['neo_42', 30000], ['Trinity', 31200]])

  const slower = addEntry(start, entry('NEO_42', 40000, 4))
  assert.equal(slower.outcome, 'not-better')
  assert.deepEqual(slower.entries, start.slice().sort((a, b) => a.timeMs - b.timeMs))

  const added = addEntry(start, entry('Morpheus', 35000, 5))
  assert.equal(added.outcome, 'added')
  assert.deepEqual(added.entries.map((e) => e.pseudo), ['Trinity', 'Morpheus', 'Neo_42'])
  assert.equal(rankOf(added.entries, 'morpheus'), 2)
  assert.equal(rankOf(added.entries, 'Smith'), null)
  assert.equal(findByPseudo(added.entries, 'TRINITY')?.issue, 2)
})

test('à temps égal, la première entrée validée passe devant', () => {
  const sorted = sortEntries([entry('B', 31200, 2, '2026-11-29T12:00:00.000Z'), entry('A', 31200, 1, '2026-11-29T11:00:00.000Z')])
  assert.deepEqual(sorted.map((e) => e.pseudo), ['A', 'B'])
})

test('ne garde que les entrées bien formées du fichier publié', () => {
  const raw = [
    entry('Neo_42', 38450, 1),
    { pseudo: '<img src=x>', timeMs: 30000, date: '2026-11-29T10:00:00.000Z', issue: 2 },
    { pseudo: 'Fast', timeMs: 10, date: '2026-11-29T10:00:00.000Z', issue: 3 },
    { pseudo: 'NoIssue', timeMs: 30000, date: '2026-11-29T10:00:00.000Z' },
    null,
    'texte',
  ]
  assert.deepEqual(sanitizeEntries(raw).map((e) => e.pseudo), ['Neo_42'])
  assert.deepEqual(sanitizeEntries({ not: 'an array' }), [])
})

test('les libellés du formulaire GitHub sont ceux que le script lit', () => {
  const template = readFileSync(new URL('../.github/ISSUE_TEMPLATE/hall-of-fame.yml', import.meta.url), 'utf8')
  assert.match(template, new RegExp(`^\\s+label: ${FORM_PSEUDO_LABEL}$`, 'm'))
  assert.match(template, new RegExp(`^\\s+label: ${FORM_TIME_LABEL.replace('/', '\\/')}$`, 'm'))
  // L'id « time » est celui que le site pré-remplit dans l'URL (hallOfFameSubmitUrl).
  assert.match(template, /^\s+id: time$/m)
  assert.match(template, /^labels: \["hall-of-fame"\]$/m)
})

test('le fichier publié du Hall of Fame est un tableau d’entrées valides', () => {
  const raw = JSON.parse(readFileSync(new URL('../public/data/hall-of-fame.json', import.meta.url), 'utf8'))
  assert.ok(Array.isArray(raw))
  assert.deepEqual(sanitizeEntries(raw), sortEntries(raw))
})
