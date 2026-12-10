// Tests unitaires de scripts/htb-season.mjs : `npm run test:unit` (node:test, sans navigateur ni appel à l'API HTB).
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { apiTime, pickSeason, publicSeason } from '../scripts/htb-season.mjs'

// Saisons factices au format de `/season/list` (seuls les champs utilisés).
const s11 = { id: 20, name: 'Season 11', active: false, start_date: '2026-05-30 19:00:00', end_date: '2026-08-29 19:00:01' }
const s12 = { id: 21, name: 'Season 12', active: false, start_date: '2026-08-29T19:00:00.000000Z', end_date: '2026-11-28T19:00:01.000000Z' }
const s13 = { id: 22, name: 'Season 13', active: false, start_date: '2027-01-09T19:00:00Z', end_date: '2027-04-10T19:00:00Z' }
const at = (iso) => Date.parse(iso)

test('apiTime lit les dates sans fuseau en UTC et rejette les valeurs illisibles', () => {
  assert.equal(apiTime('2026-11-28 19:00:01'), at('2026-11-28T19:00:01Z'))
  assert.equal(apiTime('2026-11-28T19:00:01.000000Z'), at('2026-11-28T19:00:01Z'))
  assert.equal(apiTime(null), null)
  assert.equal(apiTime(''), null)
  assert.equal(apiTime('bientôt'), null)
})

test('une saison marquée active est retenue, même si ses dates manquent', () => {
  const live = { ...s12, active: true, start_date: null, end_date: null }
  assert.deepEqual(pickSeason([s11, live], at('2026-10-01T00:00:00Z')), { season: live, ended: false })
})

test('entre deux saisons, la dernière commencée est retenue et marquée terminée', () => {
  const picked = pickSeason([s12, s11, s13], at('2026-12-10T09:00:00Z'))
  assert.equal(picked.season.id, 21)
  assert.equal(picked.ended, true)
})

test('une saison annoncée mais pas encore commencée n\'est jamais retenue', () => {
  assert.equal(pickSeason([s13], at('2026-12-10T09:00:00Z')), null)
})

test('sans indicateur active, une saison dans ses dates est en cours', () => {
  assert.deepEqual(pickSeason([s11, s12], at('2026-10-01T00:00:00Z')), { season: s12, ended: false })
})

test('sans date de fin, la dernière saison commencée n\'est pas considérée terminée', () => {
  const open = { ...s12, end_date: null }
  assert.deepEqual(pickSeason([open], at('2026-12-10T09:00:00Z')), { season: open, ended: false })
})

test('liste vide, absente ou sans dates lisibles : aucune saison', () => {
  assert.equal(pickSeason([]), null)
  assert.equal(pickSeason(undefined), null)
  assert.equal(pickSeason([{ id: 1, name: 'X', start_date: 'n/a' }]), null)
})

// Rang brut au format de `/season/user/rank/<id>`.
const rank = {
  league: 'Ruby',
  rank: 1963,
  total_ranks: 6672,
  total_season_points: 290,
  next_rank: { title: 'Platinum' },
  total_season_flags: { obtained: 9, total: 18 },
  total_season_bloods: 0,
}

test('le bloc publié d\'une saison terminée n\'a plus de prochaine ligue', () => {
  assert.deepEqual(publicSeason(s12, true, rank), {
    id: 21,
    name: 'Season 12',
    endsAt: '2026-11-28T19:00:01.000Z',
    ended: true,
    league: 'Ruby',
    rank: 1963,
    totalPlayers: 6672,
    points: 290,
    nextLeague: null,
    flags: { obtained: 9, total: 18 },
    bloods: 0,
  })
})

test('le bloc publié d\'une saison en cours garde la prochaine ligue', () => {
  const pub = publicSeason(s12, false, { ...rank, total_season_bloods: undefined })
  assert.equal(pub.ended, false)
  assert.equal(pub.nextLeague, 'Platinum')
  assert.equal(pub.bloods, 0)
  assert.equal(publicSeason({ ...s12, end_date: null }, false, rank).endsAt, null)
})
