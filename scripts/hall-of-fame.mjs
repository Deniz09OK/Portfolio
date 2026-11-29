// Hall of Fame du challenge HTB : vérifie une proposition faite par issue et, une fois approuvée, l'ajoute à
// public/data/hall-of-fame.json. Lancé par .github/workflows/hall-of-fame.yml, jamais à la main.
//
//   node scripts/hall-of-fame.mjs check   issue ouverte ou modifiée : écrit un commentaire (valide ou motif du refus)
//   node scripts/hall-of-fame.mjs add     label « approuvé » posé : revérifie, puis ajoute l'entrée au JSON
//
// Le contenu de l'issue est une donnée saisie par n'importe qui : il n'est lu que depuis le fichier d'événement
// (GITHUB_EVENT_PATH), jamais passé à un shell, et le pseudo n'est écrit nulle part avant d'avoir passé
// pseudoError (alphanumérique, ., _, -).
//
// Variables : GITHUB_EVENT_PATH, GITHUB_REPOSITORY, GH_TOKEN (lecture des issues), COMMENT_FILE (texte du
// commentaire à poster), GITHUB_OUTPUT (sorties de l'étape).
import { appendFileSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { addEntry, findByPseudo, rankOf, readProposal, sanitizeEntries } from '../shared/htb-scoreboard.ts'

const ROOT = join(fileURLToPath(import.meta.url), '..', '..')
const DATA_FILE = join(ROOT, 'public', 'data', 'hall-of-fame.json')

/** Messages en français puis en anglais : les visiteurs viennent des trois versions du site. */
const REFUSALS = {
  'missing-pseudo': ['le champ « Pseudo » est vide.', 'the "Pseudo" field is empty.'],
  shape: [
    'le pseudo doit faire 2 à 16 caractères : lettres, chiffres, `.`, `_` ou `-`.',
    'the pseudo must be 2 to 16 characters: letters, digits, `.`, `_` or `-`.',
  ],
  profanity: ['ce pseudo n’est pas accepté.', 'this pseudo is not accepted.'],
  'time-format': [
    'le temps doit avoir la forme `00:38.45` (minutes:secondes.centièmes), comme sur le site.',
    'the time must look like `00:38.45` (minutes:seconds.hundredths), as shown on the site.',
  ],
  'time-too-fast': ['un temps sous 2 secondes n’est pas réaliste.', 'a time under 2 seconds is not realistic.'],
  'time-too-slow': ['au-delà d’une heure, ce n’est plus un speedrun.', 'over an hour, this is no longer a speedrun.'],
  taken: [
    'ce pseudo est déjà au Hall of Fame pour un autre compte GitHub.',
    'this pseudo is already in the Hall of Fame for another GitHub account.',
  ],
}

function fmt(ms) {
  const centis = Math.floor(ms / 10)
  const pad = (n) => String(n).padStart(2, '0')
  return `${pad(Math.floor(centis / 6000))}:${pad(Math.floor((centis % 6000) / 100))}.${pad(centis % 100)}`
}

function output(name, value) {
  if (process.env.GITHUB_OUTPUT) appendFileSync(process.env.GITHUB_OUTPUT, `${name}=${value}\n`)
}

function comment(fr, en) {
  writeFileSync(process.env.COMMENT_FILE, `${fr}\n\n---\n\n${en}\n`)
}

function readEntries() {
  try {
    return sanitizeEntries(JSON.parse(readFileSync(DATA_FILE, 'utf8')))
  } catch {
    return []
  }
}

/** Login du compte qui a ouvert une issue (null si elle n'existe plus ou si l'API ne répond pas). */
async function issueAuthor(number) {
  const res = await fetch(`https://api.github.com/repos/${process.env.GITHUB_REPOSITORY}/issues/${number}`, {
    headers: { Accept: 'application/vnd.github+json', Authorization: `Bearer ${process.env.GH_TOKEN}` },
  })
  if (!res.ok) return null
  return (await res.json()).user?.login ?? null
}

/** Proposition vérifiée, ou motif du refus (y compris un pseudo déjà pris par un autre compte). */
async function verify(issue, entries) {
  const { proposal, error } = readProposal(issue.body)
  if (error) return { error }
  const existing = findByPseudo(entries, proposal.pseudo)
  if (existing && existing.issue !== issue.number) {
    const owner = await issueAuthor(existing.issue)
    // Propriétaire introuvable : le pseudo reste réservé, plutôt que de laisser quelqu'un le reprendre.
    if (!owner || owner.toLowerCase() !== issue.user.login.toLowerCase()) return { error: 'taken' }
  }
  return { proposal, existing }
}

function refuse(error) {
  const [fr, en] = REFUSALS[error]
  comment(
    `Proposition refusée : ${fr} Vous pouvez modifier l’issue (le formulaire est revérifié à chaque modification).`,
    `Entry refused: ${en} You can edit the issue (it is checked again on every edit).`,
  )
}

const mode = process.argv[2]
const issue = JSON.parse(readFileSync(process.env.GITHUB_EVENT_PATH, 'utf8')).issue
const entries = readEntries()
const result = await verify(issue, entries)

if (mode === 'check') {
  output('valid', result.error ? 'false' : 'true')
  if (result.error) refuse(result.error)
  else {
    const { pseudo, timeMs } = result.proposal
    comment(
      `Proposition valide : **${pseudo}** en **${fmt(timeMs)}**. Elle sera ajoutée au Hall of Fame après validation par Deniz.`,
      `Valid entry: **${pseudo}** in **${fmt(timeMs)}**. It will be added to the Hall of Fame once Deniz approves it.`,
    )
  }
} else if (mode === 'add') {
  if (result.error) {
    output('changed', 'false')
    output('outcome', 'refused')
    refuse(result.error)
  } else {
    const { pseudo, timeMs } = result.proposal
    const entry = { pseudo, timeMs, date: new Date().toISOString(), issue: issue.number }
    const { entries: next, outcome } = addEntry(entries, entry)
    output('outcome', outcome)
    if (outcome === 'not-better') {
      output('changed', 'false')
      comment(
        `Le record de **${pseudo}** est déjà de **${fmt(result.existing.timeMs)}** : ce temps (${fmt(timeMs)}) ne change pas le classement.`,
        `**${pseudo}**'s record is already **${fmt(result.existing.timeMs)}**: this time (${fmt(timeMs)}) does not change the leaderboard.`,
      )
    } else {
      writeFileSync(DATA_FILE, `${JSON.stringify(next, null, 2)}\n`)
      output('changed', 'true')
      output('pseudo', pseudo)
      const rank = rankOf(next, pseudo)
      comment(
        `Ajouté au Hall of Fame : **${pseudo}** en **${fmt(timeMs)}**, ${rank}${rank === 1 ? 'er' : 'e'}. Le site sera à jour d’ici quelques minutes.`,
        `Added to the Hall of Fame: **${pseudo}** in **${fmt(timeMs)}**, rank ${rank}. The site will be up to date in a few minutes.`,
      )
    }
  }
} else {
  console.error('Usage : node scripts/hall-of-fame.mjs check|add')
  process.exit(2)
}
