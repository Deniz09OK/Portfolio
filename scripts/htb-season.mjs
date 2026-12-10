// Saison Hack The Box telle qu'elle est publiée dans public/data/htb.json.
//
// Entre deux saisons, `/season/list` ne contient plus aucune saison `active` : on affiche alors la dernière saison
// commencée, marquée terminée, avec le résultat final du joueur, jusqu'au début de la suivante. Une saison annoncée
// mais pas encore commencée n'est jamais retenue. Fonctions pures : testées sans appel à l'API (tests/htb-season.unit.mjs).

/**
 * Date de l'API en millisecondes, ou null si elle est absente ou illisible.
 * Une date sans fuseau (« 2026-11-28 19:00:01 ») est lue en UTC, comme les dates des machines.
 */
export function apiTime(value) {
  if (!value) return null
  const s = String(value).trim()
  const iso = /^\d{4}-\d\d-\d\d[ T]\d\d:\d\d(:\d\d(\.\d+)?)?$/.test(s) ? s.replace(' ', 'T') + 'Z' : s
  const t = Date.parse(iso)
  return Number.isNaN(t) ? null : t
}

/**
 * Saison à afficher : celle marquée active, sinon la dernière commencée (terminée si sa date de fin est passée).
 * @param seasons tableau `data` de `/season/list`, @param now instant de référence (ms)
 * @returns {{ season: object, ended: boolean } | null}
 */
export function pickSeason(seasons, now = Date.now()) {
  const list = Array.isArray(seasons) ? seasons : []
  const active = list.find((s) => s?.active === true)
  if (active) return { season: active, ended: false }

  let last = null
  for (const s of list) {
    const start = apiTime(s?.start_date)
    if (start === null || start > now) continue
    if (!last || start > apiTime(last.start_date)) last = s
  }
  if (!last) return null
  const end = apiTime(last.end_date)
  return { season: last, ended: end !== null && end <= now }
}

/**
 * Bloc publié pour la saison retenue.
 * @param season entrée de `/season/list`, @param ended saison terminée, @param r `data` de `/season/user/rank/<id>`
 */
export function publicSeason(season, ended, r) {
  const end = apiTime(season.end_date)
  return {
    id: season.id,
    name: season.name,
    endsAt: end === null ? null : new Date(end).toISOString(),
    ended,
    league: r.league,
    rank: r.rank,
    totalPlayers: r.total_ranks,
    points: r.total_season_points,
    // Une saison terminée n'a plus de ligue à atteindre.
    nextLeague: ended ? null : (r.next_rank?.title ?? null),
    flags: r.total_season_flags,
    bloods: r.total_season_bloods ?? 0,
  }
}
