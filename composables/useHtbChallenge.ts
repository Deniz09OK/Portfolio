import { pad } from '~/shared/format'

/**
 * État du challenge d'invitation des notes HTB : un cookie pour l'accès débloqué (persistant ; le site est généré
 * en statique, donc aucun serveur ne le lit : le script du <head> dans nuxt.config.ts pose la classe `htb-unlocked`
 * sur <html> avant le premier affichage) et un état partagé pour le chronomètre de speedrun, démarré
 * par l'énigme console (plugins/htb-console.client.ts) et lu/arrêté par la modale terminal (HtbTerminalModal.vue).
 */

const UNLOCK_COOKIE = 'htb_unlocked'
const UNLOCK_MAX_AGE = 60 * 60 * 24 * 365 // 1 an

/** Keeps the `htb-unlocked` class of <html> (set before first paint, see nuxt.config.ts) in line with the cookie. */
function syncUnlockClass(unlocked: boolean) {
  document.documentElement.classList.toggle('htb-unlocked', unlocked)
}

export function useHtbUnlock() {
  // Boolean, not the string '1': useCookie decodes the raw cookie text with destr, which would otherwise turn
  // back into the number 1 and silently break a strict '1' comparison.
  const cookie = useCookie<true | null>(UNLOCK_COOKIE, { maxAge: UNLOCK_MAX_AGE, sameSite: 'lax' })
  // Each component's own useCookie('htb_unlocked') call holds its own ref: writing it here does not reach the
  // ref read by another component (e.g. the terminal unlocking while HtbNotes decides whether to hand off to
  // the clicked note). refreshCookie forces every such ref to re-read the browser cookie that was just written.
  function set(value: true | null) {
    cookie.value = value
    if (import.meta.client) {
      refreshCookie(UNLOCK_COOKIE)
      syncUnlockClass(value === true)
    }
  }
  return {
    unlocked: computed(() => cookie.value === true),
    unlock: () => set(true),
    reset: () => set(null),
  }
}

interface HtbChallengeState {
  /** Horodatage du tout premier appel à une fonction HTB.* dans la console, ou null si l'énigme n'a pas commencé. */
  startedAt: number | null
}

// D1 : le départ du chrono survit à un rechargement de l'onglet (sessionStorage, propre à l'onglet), sinon un F5 en
// pleine énigme remettait le temps à zéro. Le record perso (S2) dure, lui, d'une visite à l'autre (localStorage).
// Les deux accès sont dans un try/catch : navigation privée stricte ou stockage bloqué ne doivent rien casser.
const STARTED_KEY = 'htb-challenge-started'
const BEST_KEY = 'htb-challenge-best'

function readNumber(storage: () => Storage, key: string): number | null {
  try {
    const raw = storage().getItem(key)
    const n = raw === null ? NaN : Number(raw)
    return Number.isFinite(n) && n > 0 ? n : null
  } catch {
    return null
  }
}

function writeNumber(storage: () => Storage, key: string, value: number | null) {
  try {
    if (value === null) storage().removeItem(key)
    else storage().setItem(key, String(value))
  } catch {
    // Stockage indisponible : le chrono et le record restent valables pour la page en cours.
  }
}

const session = () => sessionStorage
const local = () => localStorage

function htbChallengeState() {
  return useState<HtbChallengeState>('htbChallenge', () => ({ startedAt: null }))
}

function setStartedAt(value: number | null) {
  htbChallengeState().value.startedAt = value
  if (import.meta.client) writeNumber(session, STARTED_KEY, value)
}

/** Reprend un chrono démarré avant un rechargement de l'onglet (appelé au chargement par le plugin console). */
export function restoreHtbTimer() {
  const startedAt = readNumber(session, STARTED_KEY)
  // Un horodatage dans le futur (horloge changée, valeur bricolée) n'est pas repris.
  if (startedAt !== null && startedAt <= Date.now()) htbChallengeState().value.startedAt = startedAt
  else writeNumber(session, STARTED_KEY, null)
}

/** Démarre le chronomètre une seule fois (appels suivants sans effet), au premier HTB.* tapé dans la console. */
export function markHtbStarted() {
  if (htbChallengeState().value.startedAt === null) setStartedAt(Date.now())
}

export function htbTimerRunning(): boolean {
  return htbChallengeState().value.startedAt !== null
}

/** Temps écoulé en millisecondes depuis le premier appel HTB.*, ou 0 si l'énigme n'a pas commencé. */
export function htbElapsedMs(): number {
  const startedAt = htbChallengeState().value.startedAt
  return startedAt === null ? 0 : Date.now() - startedAt
}

/** Arrête le chronomètre et renvoie le temps final en millisecondes. */
export function stopHtbTimer(): number {
  const elapsed = htbElapsedMs()
  setStartedAt(null)
  return elapsed
}

/** Remet le chronomètre à zéro sans renvoyer de temps (accès direct, bouton « Réinitialiser le challenge »). */
export function resetHtbTimer() {
  setStartedAt(null)
}

/** Meilleur temps perso enregistré dans ce navigateur, ou null. */
export function htbPersonalBest(): number | null {
  return import.meta.client ? readNumber(local, BEST_KEY) : null
}

/**
 * Enregistre un temps réalisé. Renvoie le record d'avant (null s'il n'y en avait pas) et si ce temps le bat :
 * le premier temps réalisé compte comme un record.
 */
export function recordHtbTime(ms: number): { previousBest: number | null; isNewBest: boolean } {
  const previousBest = htbPersonalBest()
  const isNewBest = previousBest === null || ms < previousBest
  if (isNewBest) writeNumber(local, BEST_KEY, ms)
  return { previousBest, isNewBest }
}

/** "00:38.45" (minutes:secondes.centièmes), tabulaire pour ne pas sauter pendant le défilement. */
export function formatElapsed(ms: number): string {
  const totalCentis = Math.floor(ms / 10)
  const minutes = Math.floor(totalCentis / 6000)
  const seconds = Math.floor((totalCentis % 6000) / 100)
  const centis = totalCentis % 100
  return `${pad(minutes)}:${pad(seconds)}.${pad(centis)}`
}
