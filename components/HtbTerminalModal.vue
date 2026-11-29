<script setup lang="ts">
import { INTL_LOCALES, LANG_PATHS, SITE_URL } from '~/shared/site'
import type { ScoreboardEntry } from '~/shared/htb-scoreboard'
import { pseudoError } from '~/shared/htb-scoreboard'
// Import explicite : utilisée dans le template, où vue-tsc ne résout pas toujours l'auto-import.
import { formatElapsed } from '~/composables/useHtbChallenge'

// Terminal d'accès des notes HTB : affiché tant que le challenge n'est pas résolu (voir HtbNotes.vue). Le code
// se trouve dans la vraie console du navigateur (plugins/htb-console.client.ts) ; cette modale ne fait que
// vérifier ce que le visiteur y a trouvé, afficher le chronomètre et, une fois le code bon, proposer d'inscrire
// son temps au Hall of Fame. Le cadre (focus, Échap, defilement verrouillé) vient d'ArenaModal.
//
// Le Hall of Fame a besoin de /api/scoreboard, qui n'existe qu'avec un serveur Nitro. Sur le site statique
// (`nuxt generate`), scoreboardApi vaut false (voir nuxt.config.ts) : aucun appel à la route, ni formulaire de
// pseudo ni classement, seulement le temps réalisé et un message pour le visiteur.
const props = defineProps<{ open: boolean }>()
// `granted` tells HtbNotes.vue whether to hand off to the note that was originally clicked: true once access
// was actually granted (a solved code, or the recruiter's fast-unlock), never on an abandoned Escape/backdrop
// close. Passed directly rather than left for the caller to re-derive from the unlock cookie: useCookie() gives
// each component its own ref, and the write made here would not be visible synchronously to HtbNotes' own.
const emit = defineEmits<{ close: [granted?: boolean] }>()

const content = usePortfolio()
const { lang } = useLang()
const t = computed(() => content.value.htb.challenge)

const { unlock } = useHtbUnlock()
const scoreboardApi = useRuntimeConfig().public.scoreboardApi === true

// Sous ce seuil, pas de clavier physique fiable pour F12 : l'indice console serait un cul-de-sac, on pointe
// directement vers le bouton de déverrouillage recruteur à la place (cf. décision mobile/tablette du 2026-11-08).
const MOBILE_QUERY = '(max-width: 920px)'
const isMobile = ref(false)
let mobileQuery: MediaQueryList | undefined
function syncIsMobile() {
  isMobile.value = mobileQuery?.matches ?? false
}
onMounted(() => {
  mobileQuery = window.matchMedia(MOBILE_QUERY)
  syncIsMobile()
  mobileQuery.addEventListener('change', syncIsMobile)
})
onBeforeUnmount(() => mobileQuery?.removeEventListener('change', syncIsMobile))

const hintText = computed(() => (isMobile.value ? t.value.hintMobile : t.value.hint))
const invalidCodeText = computed(() => (isMobile.value ? t.value.invalidCodeMobile : t.value.invalidCode))

const ACCESS_CODE = 'HTB-DENIZ-PWN3D-2027'

type Phase = 'locked' | 'granted'
const phase = ref<Phase>('locked')
const code = ref('')
const codeInvalid = ref(false)
const codeInput = ref<HTMLInputElement | null>(null)

// Chrono affiché en direct tant que la modale est ouverte et verrouillée : un setInterval local (pas de boucle de
// fond quand la modale est fermée), relu depuis l'état partagé démarré par la console.
const liveElapsed = ref(0)
let liveTimer: ReturnType<typeof setInterval> | undefined
function stopLiveTimer() {
  clearInterval(liveTimer)
  liveTimer = undefined
}
function startLiveTimer() {
  stopLiveTimer()
  liveElapsed.value = htbElapsedMs()
  liveTimer = setInterval(() => { liveElapsed.value = htbElapsedMs() }, 97)
}
// null when the code was right but the timer never ran (no HTB.* call in the console, D2): no time is shown, no
// score is proposed, and nothing is compared with the personal best.
const finalElapsedMs = ref<number | null>(null)
// Personal best before this run (S2), and whether this run beats it (the first run always does).
const previousBest = ref<number | null>(null)
const isNewBest = ref(false)

// « Copier mon temps » (S2): a ready-to-post text. If the clipboard is refused (insecure context, permission), the
// text is shown in a read-only field, selected, so it can still be copied by hand.
const copyState = ref<'idle' | 'copied' | 'failed'>('idle')
const shareField = ref<HTMLTextAreaElement | null>(null)
const shareText = computed(() =>
  finalElapsedMs.value === null
    ? ''
    : t.value.shareText
        .replace('{time}', formatElapsed(finalElapsedMs.value))
        .replace('{url}', `${SITE_URL}${LANG_PATHS[lang.value]}#htb-notes`),
)
async function copyTime() {
  try {
    await navigator.clipboard.writeText(shareText.value)
    copyState.value = 'copied'
  } catch {
    copyState.value = 'failed'
    await nextTick()
    shareField.value?.focus()
    shareField.value?.select()
  }
}

const pseudo = ref('')
const pseudoInput = ref<HTMLInputElement | null>(null)
const continueButton = ref<HTMLButtonElement | null>(null)
const submitError = ref<'shape' | 'profanity' | 'spam' | 'time' | null>(null)
const submitting = ref(false)
const scoreSaved = ref(false)
const scoreboard = ref<ScoreboardEntry[] | null>(null)
const scoreboardOffline = ref(false)

watch(
  () => props.open,
  async (isOpen) => {
    stopLiveTimer()
    if (!isOpen) return
    phase.value = 'locked'
    code.value = ''
    codeInvalid.value = false
    pseudo.value = ''
    submitError.value = null
    submitting.value = false
    scoreSaved.value = false
    scoreboard.value = null
    scoreboardOffline.value = false
    finalElapsedMs.value = null
    previousBest.value = null
    isNewBest.value = false
    copyState.value = 'idle'
    // Toujours démarré, même si le chrono n'a pas encore commencé (0 affiché) : le visiteur peut ouvrir la
    // console et lancer HTB.help() après avoir ouvert cette modale, le chrono doit alors apparaître sans qu'il
    // ait besoin de la refermer et la rouvrir.
    startLiveTimer()
    await nextTick()
    // Pas de focus automatique en dessous du seuil mobile : il ouvrirait le clavier virtuel sur le champ et
    // masquerait le bouton d'accès direct. Le dialogue reçoit alors le focus (voir ArenaModal).
    if (!isMobile.value) codeInput.value?.focus()
  },
)
onBeforeUnmount(stopLiveTimer)

function submitCode() {
  if (code.value.trim().toUpperCase() !== ACCESS_CODE) {
    codeInvalid.value = true
    return
  }
  codeInvalid.value = false
  stopLiveTimer()
  finalElapsedMs.value = htbTimerRunning() ? stopHtbTimer() : null
  if (finalElapsedMs.value !== null) {
    const record = recordHtbTime(finalElapsedMs.value)
    previousBest.value = record.previousBest
    isNewBest.value = record.isNewBest
  }
  phase.value = 'granted'
  unlock()
  if (scoreboardApi && showsScoreForm.value) loadScoreboard()
  nextTick(() => (showsScoreForm.value ? pseudoInput.value : continueButton.value)?.focus())
}

function fastUnlock() {
  resetHtbTimer()
  unlock()
  emit('close', true)
}

async function loadScoreboard() {
  try {
    scoreboard.value = await $fetch<ScoreboardEntry[]>('/api/scoreboard')
    scoreboardOffline.value = false
  } catch {
    scoreboard.value = null
    scoreboardOffline.value = true
  }
}

function fetchErrorReason(e: unknown): string | undefined {
  const err = e as { data?: { statusMessage?: string }; statusMessage?: string }
  return err?.data?.statusMessage ?? err?.statusMessage
}

async function submitScore() {
  if (finalElapsedMs.value === null) return
  submitError.value = null
  const shapeErr = pseudoError(pseudo.value.trim())
  if (shapeErr) {
    submitError.value = shapeErr === 'profanity' ? 'profanity' : 'shape'
    return
  }
  submitting.value = true
  try {
    scoreboard.value = await $fetch<ScoreboardEntry[]>('/api/scoreboard', {
      method: 'POST',
      body: { pseudo: pseudo.value.trim(), timeMs: finalElapsedMs.value },
    })
    scoreSaved.value = true
    scoreboardOffline.value = false
  } catch (e) {
    const reason = fetchErrorReason(e)
    if (reason === 'profanity') submitError.value = 'profanity'
    else if (reason === 'shape') submitError.value = 'shape'
    // D2: a time refused by the server is not the pseudo's fault, it gets its own message.
    else if (reason === 'time-too-fast' || reason === 'time-too-slow') submitError.value = 'time'
    else if (reason === 'spam') submitError.value = 'spam'
    // Aucun motif reconnu (serveur injoignable, erreur 5xx) : classement indisponible pour l'instant.
    else scoreboardOffline.value = true
  } finally {
    submitting.value = false
  }
}

function skipSave() {
  emit('close', true)
}

const elapsedLabel = computed(() => formatElapsed(phase.value === 'granted' ? (finalElapsedMs.value ?? 0) : liveElapsed.value))
// The pseudo form and the leaderboard only make sense with a measured time (D2).
const showsScoreForm = computed(() => scoreboardApi && finalElapsedMs.value !== null)
// Text of the only live region for the time, filled once access is granted.
const grantedAnnouncement = computed(() => {
  if (phase.value !== 'granted') return ''
  if (finalElapsedMs.value === null) return t.value.noTime
  return isNewBest.value ? `${t.value.elapsedLabel} ${elapsedLabel.value}. ${t.value.newPersonalBest}` : `${t.value.elapsedLabel} ${elapsedLabel.value}`
})

function entryDate(iso: string) {
  return new Intl.DateTimeFormat(INTL_LOCALES[lang.value], { day: '2-digit', month: 'short', timeZone: 'UTC' }).format(new Date(iso))
}
</script>

<template>
  <ArenaModal
    :open="open"
    labelledby="htbTerminalTitle"
    :close-label="t.closeLabel"
    root-class="htb-terminal-modal"
    @close="emit('close', phase === 'granted')"
  >
    <div class="htb-terminal">
      <!-- The only live region for the time: always in the page (a region created together with its text is
           often not announced), empty until access is granted, then filled once with the final time. -->
      <p class="visually-hidden" role="status">{{ grantedAnnouncement }}</p>
      <template v-if="phase === 'locked'">
        <h3 id="htbTerminalTitle" class="htb-terminal-head">{{ t.restrictedTitle }}</h3>
        <p class="htb-terminal-hint">{{ hintText }}</p>
        <!-- Running chrono: aria-hidden, it changes ten times a second and must never be announced. -->
        <p v-if="liveElapsed > 0" class="htb-terminal-chrono" aria-hidden="true">{{ elapsedLabel }}</p>

        <!-- Sous le seuil mobile, l'accès direct passe avant le champ de code (l'indice pointe déjà vers lui). -->
        <button v-if="isMobile" type="button" class="htb-terminal-fast" @click="fastUnlock">{{ t.fastUnlock }}</button>

        <form class="htb-terminal-form" @submit.prevent="submitCode">
          <label class="htb-terminal-label" for="htbCode">{{ t.codeLabel }}</label>
          <div class="htb-terminal-row">
            <input
              id="htbCode"
              ref="codeInput"
              :data-autofocus="isMobile ? undefined : ''"
              v-model="code"
              type="text"
              autocomplete="off"
              autocapitalize="off"
              spellcheck="false"
              class="htb-terminal-input"
              :class="{ 'is-invalid': codeInvalid }"
              :placeholder="t.codePlaceholder"
              :aria-invalid="codeInvalid"
              aria-describedby="htbCodeError"
            />
            <button type="submit" class="htb-terminal-submit">{{ t.submit }}</button>
          </div>
          <p id="htbCodeError" class="htb-terminal-error" role="alert">{{ codeInvalid ? invalidCodeText : '' }}</p>
        </form>

        <button v-if="!isMobile" type="button" class="htb-terminal-fast" @click="fastUnlock">{{ t.fastUnlock }}</button>
      </template>

      <template v-else>
        <h3 id="htbTerminalTitle" class="htb-terminal-head htb-terminal-head--granted">{{ t.grantedTitle }}</h3>
        <template v-if="finalElapsedMs !== null">
          <p class="htb-terminal-chrono htb-terminal-chrono--final">
            <span class="htb-terminal-chrono-k">{{ t.elapsedLabel }}</span> {{ elapsedLabel }}
          </p>
          <!-- Already in the live region above: hidden from screen readers to avoid reading it twice. -->
          <p v-if="isNewBest" class="htb-terminal-best is-new" aria-hidden="true">{{ t.newPersonalBest }}</p>
          <p v-else-if="previousBest !== null" class="htb-terminal-best">
            <span class="htb-terminal-chrono-k">{{ t.personalBest }}</span> {{ formatElapsed(previousBest) }}
          </p>
        </template>
        <p v-else class="htb-terminal-notime" aria-hidden="true">{{ t.noTime }}</p>

        <template v-if="!showsScoreForm">
          <p class="htb-terminal-saved" role="status">{{ t.staticDone }}</p>
          <button ref="continueButton" type="button" class="htb-terminal-submit htb-terminal-continue" @click="skipSave">
            {{ t.continueToNote }}
          </button>
        </template>

        <form v-else-if="!scoreSaved" class="htb-terminal-form" @submit.prevent="submitScore">
          <label class="htb-terminal-label" for="htbPseudo">{{ t.pseudoLabel }}</label>
          <div class="htb-terminal-row">
            <input
              id="htbPseudo"
              ref="pseudoInput"
              v-model="pseudo"
              type="text"
              maxlength="16"
              autocomplete="off"
              class="htb-terminal-input"
              :class="{ 'is-invalid': submitError }"
              :placeholder="t.pseudoPlaceholder"
              :aria-invalid="!!submitError"
              aria-describedby="htbPseudoError"
            />
            <button type="submit" class="htb-terminal-submit" :disabled="submitting">{{ t.saveScore }}</button>
          </div>
          <p id="htbPseudoError" class="htb-terminal-error" role="alert">
            {{ submitError === 'profanity' ? t.rejectedProfanity : submitError === 'spam' ? t.rejectedSpam : submitError === 'shape' ? t.rejectedShape : submitError === 'time' ? t.rejectedTime : '' }}
          </p>
          <button type="button" class="htb-terminal-fast" @click="skipSave">{{ t.skipSave }}</button>
        </form>
        <p v-else class="htb-terminal-saved" role="status">{{ t.savedLocally }}</p>

        <div v-if="finalElapsedMs !== null" class="htb-terminal-share">
          <button type="button" class="htb-terminal-fast htb-terminal-copy" @click="copyTime">{{ t.copyTime }}</button>
          <p class="htb-terminal-copy-status" role="status">
            {{ copyState === 'copied' ? t.copied : copyState === 'failed' ? t.copyFailed : '' }}
          </p>
          <textarea
            v-if="copyState === 'failed'"
            ref="shareField"
            class="htb-terminal-share-text"
            readonly
            rows="3"
            :value="shareText"
            :aria-label="t.copyTime"
          />
        </div>

        <div v-if="showsScoreForm" class="htb-scoreboard-wrap">
          <h4 class="htb-box-title">{{ t.scoreboardTitle }}</h4>
          <p v-if="scoreboardOffline" class="htb-scoreboard-offline">{{ t.scoreboardOffline }}</p>
          <table v-else-if="scoreboard && scoreboard.length" class="htb-scoreboard">
            <caption class="visually-hidden">{{ t.scoreboardTitle }}</caption>
            <thead>
              <tr>
                <th scope="col">{{ t.colRank }}</th>
                <th scope="col">{{ t.colPseudo }}</th>
                <th scope="col">{{ t.colTime }}</th>
                <th scope="col">{{ t.colDate }}</th>
              </tr>
            </thead>
            <tbody>
              <tr v-for="(e, i) in scoreboard" :key="`${e.pseudo}-${e.date}`">
                <td>{{ i + 1 }}</td>
                <td>{{ e.pseudo }}</td>
                <td class="htb-scoreboard-time">{{ formatElapsed(e.timeMs) }}</td>
                <td>{{ entryDate(e.date) }}</td>
              </tr>
            </tbody>
          </table>
        </div>
      </template>
    </div>
  </ArenaModal>
</template>
