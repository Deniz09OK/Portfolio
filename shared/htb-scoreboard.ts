// Règles du Hall of Fame du challenge HTB, partagées par l'Action GitHub qui gère les propositions
// (scripts/hall-of-fame.mjs, .github/workflows/hall-of-fame.yml), le site qui affiche le classement et les tests
// unitaires (tests/htb-scoreboard.unit.mjs). Des fonctions pures : aucun accès au disque, au réseau ni au DOM.
//
// Parcours : le visiteur propose son temps dans une issue GitHub (formulaire .github/ISSUE_TEMPLATE/hall-of-fame.yml),
// l'Action la vérifie, Deniz l'approuve avec un label, l'Action l'ajoute à public/data/hall-of-fame.json.

export interface HallOfFameEntry {
  pseudo: string
  timeMs: number
  /** ISO 8601 : date de l'approbation (jamais fournie par le visiteur). */
  date: string
  /** Numéro de l'issue d'origine : l'Action y retrouve le compte GitHub qui a proposé ce pseudo. */
  issue: number
}

/** Nombre d'entrées affichées (le fichier garde toutes les entrées, une par pseudo). */
export const HALL_OF_FAME_SIZE = 10

/** Alphanumérique strict + "_", "-", "." : aucun caractère HTML, aucune injection possible. */
export const PSEUDO_PATTERN = /^[a-zA-Z0-9_\-.]{2,16}$/

// Temps minimum réaliste pour taper le code trouvé (anti triche par script qui soumettrait un temps à 0).
const MIN_TIME_MS = 2000
// Au-delà, ce n'est plus un speedrun : la page a probablement été laissée ouverte entre deux sessions.
const MAX_TIME_MS = 60 * 60 * 1000

/** Grossièretés et insultes courantes (FR/EN), comparées sur un pseudo normalisé (minuscules, chiffres repliés sur
 * les lettres qu'ils imitent). Liste volontairement courte : un filtre strict mais permissif sur les faux positifs. */
const BLOCKLIST = [
  'merde', 'putain', 'connard', 'conard', 'salope', 'enculé', 'encule', 'batard', 'bâtard', 'pute', 'nazi',
  'fuck', 'shit', 'bitch', 'cunt', 'asshole', 'nigger', 'nigga', 'faggot', 'whore', 'slut',
]

function normalize(pseudo: string): string {
  return pseudo
    .toLowerCase()
    .replace(/0/g, 'o')
    .replace(/1/g, 'i')
    .replace(/3/g, 'e')
    .replace(/4/g, 'a')
    .replace(/5/g, 's')
    .replace(/7/g, 't')
}

export type ScoreboardRejection = 'shape' | 'profanity' | 'time-too-fast' | 'time-too-slow'
/** Motifs propres à une proposition par issue, en plus de ceux de pseudoError et timeError. */
export type ProposalRejection = ScoreboardRejection | 'missing-pseudo' | 'time-format'

/** `null` si le pseudo est recevable, sinon le motif du rejet (jamais le détail exact du mot bloqué). */
export function pseudoError(pseudo: unknown): ScoreboardRejection | null {
  if (typeof pseudo !== 'string' || !PSEUDO_PATTERN.test(pseudo)) return 'shape'
  const n = normalize(pseudo)
  if (BLOCKLIST.some((bad) => n.includes(bad))) return 'profanity'
  return null
}

export function timeError(timeMs: unknown): ScoreboardRejection | null {
  if (typeof timeMs !== 'number' || !Number.isFinite(timeMs) || !Number.isInteger(timeMs)) return 'shape'
  if (timeMs < MIN_TIME_MS) return 'time-too-fast'
  if (timeMs > MAX_TIME_MS) return 'time-too-slow'
  return null
}

// Libellés des champs du formulaire d'issue : GitHub les écrit en titres « ### » dans le corps de l'issue.
// Ils doivent rester identiques aux `label` de .github/ISSUE_TEMPLATE/hall-of-fame.yml.
export const FORM_PSEUDO_LABEL = 'Pseudo'
export const FORM_TIME_LABEL = 'Temps / Time'
/** Ce que GitHub écrit à la place d'un champ laissé vide. */
const NO_RESPONSE = '_No response_'

/** Valeur d'un champ du formulaire d'issue (texte sous son titre « ### »), ou null s'il manque ou est vide. */
export function formField(body: unknown, label: string): string | null {
  if (typeof body !== 'string') return null
  const lines = body.replace(/\r\n?/g, '\n').split('\n')
  const start = lines.findIndex((l) => l.trim() === `### ${label}`)
  if (start === -1) return null
  const value: string[] = []
  for (const line of lines.slice(start + 1)) {
    if (line.startsWith('### ')) break
    value.push(line)
  }
  const text = value.join('\n').trim()
  return text === '' || text === NO_RESPONSE ? null : text
}

/** "00:38.45" ou "0:38.45" (minutes:secondes.centièmes, comme le chrono du site) en millisecondes, sinon null. */
export function parseTime(text: unknown): number | null {
  if (typeof text !== 'string') return null
  const m = /^(\d{1,2}):([0-5]\d)\.(\d{2})$/.exec(text.trim())
  if (!m) return null
  return (Number(m[1]) * 60 + Number(m[2])) * 1000 + Number(m[3]) * 10
}

export interface Proposal {
  pseudo: string
  timeMs: number
}

/** Lit et vérifie une proposition à partir du corps de l'issue. */
export function readProposal(body: unknown): { proposal: Proposal; error: null } | { proposal: null; error: ProposalRejection } {
  const pseudo = formField(body, FORM_PSEUDO_LABEL)
  if (pseudo === null) return { proposal: null, error: 'missing-pseudo' }
  const pErr = pseudoError(pseudo)
  if (pErr) return { proposal: null, error: pErr }
  const timeMs = parseTime(formField(body, FORM_TIME_LABEL))
  if (timeMs === null) return { proposal: null, error: 'time-format' }
  const tErr = timeError(timeMs)
  if (tErr) return { proposal: null, error: tErr }
  return { proposal: { pseudo, timeMs }, error: null }
}

/** Entrée déjà enregistrée sous ce pseudo, sans tenir compte des majuscules. */
export function findByPseudo(entries: readonly HallOfFameEntry[], pseudo: string): HallOfFameEntry | undefined {
  const key = pseudo.toLowerCase()
  return entries.find((e) => e.pseudo.toLowerCase() === key)
}

/** Tri du classement : temps croissant, puis la plus ancienne date d'abord à temps égal. */
export function sortEntries(entries: readonly HallOfFameEntry[]): HallOfFameEntry[] {
  return [...entries].sort((a, b) => a.timeMs - b.timeMs || a.date.localeCompare(b.date))
}

/**
 * Ajoute une entrée approuvée : une seule entrée par pseudo, qui garde le meilleur temps. La vérification que le
 * pseudo appartient au même compte GitHub se fait avant (scripts/hall-of-fame.mjs), elle demande l'API GitHub.
 */
export function addEntry(
  entries: readonly HallOfFameEntry[],
  entry: HallOfFameEntry,
): { entries: HallOfFameEntry[]; outcome: 'added' | 'improved' | 'not-better' } {
  const existing = findByPseudo(entries, entry.pseudo)
  if (existing && existing.timeMs <= entry.timeMs) return { entries: sortEntries(entries), outcome: 'not-better' }
  const others = entries.filter((e) => e !== existing)
  return { entries: sortEntries([...others, entry]), outcome: existing ? 'improved' : 'added' }
}

/** Rang (à partir de 1) d'un pseudo dans le classement complet, ou null. */
export function rankOf(entries: readonly HallOfFameEntry[], pseudo: string): number | null {
  const key = pseudo.toLowerCase()
  const i = sortEntries(entries).findIndex((e) => e.pseudo.toLowerCase() === key)
  return i === -1 ? null : i + 1
}

/** Garde seulement les entrées bien formées d'un fichier lu sur le disque ou sur le réseau. */
export function sanitizeEntries(raw: unknown): HallOfFameEntry[] {
  if (!Array.isArray(raw)) return []
  return sortEntries(
    raw.filter(
      (e): e is HallOfFameEntry =>
        !!e &&
        typeof e === 'object' &&
        pseudoError((e as HallOfFameEntry).pseudo) === null &&
        timeError((e as HallOfFameEntry).timeMs) === null &&
        typeof (e as HallOfFameEntry).date === 'string' &&
        Number.isInteger((e as HallOfFameEntry).issue),
    ),
  )
}
