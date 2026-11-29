<script setup lang="ts">
import { LANG_PATHS, SITE_URL } from '~/shared/site'
// Import explicite : utilisée dans le template, où vue-tsc ne résout pas toujours l'auto-import.
import { formatElapsed } from '~/composables/useHtbChallenge'

// Terminal d'accès des notes HTB : affiché tant que le challenge n'est pas résolu (voir HtbNotes.vue). Le code
// se trouve dans la vraie console du navigateur (plugins/htb-console.client.ts) ; cette modale ne fait que
// vérifier ce que le visiteur y a trouvé, afficher le chronomètre et, une fois le code bon, montrer le Hall of Fame
// et proposer d'y inscrire son temps. Le cadre (focus, Échap, defilement verrouillé) vient d'ArenaModal.
//
// Pas de serveur : « Proposer mon temps » ouvre une issue GitHub pré-remplie, vérifiée puis ajoutée au classement
// par .github/workflows/hall-of-fame.yml une fois approuvée (voir composables/useHallOfFame.ts).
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
const hallOfFame = await useHallOfFame()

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

const continueButton = ref<HTMLButtonElement | null>(null)
// Issue GitHub pré-remplie avec le temps réalisé (le pseudo se saisit dans le formulaire GitHub).
const submitUrl = computed(() => (finalElapsedMs.value === null ? '' : hallOfFameSubmitUrl(formatElapsed(finalElapsedMs.value))))

watch(
  () => props.open,
  async (isOpen) => {
    stopLiveTimer()
    if (!isOpen) return
    phase.value = 'locked'
    code.value = ''
    codeInvalid.value = false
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
  nextTick(() => continueButton.value?.focus())
}

function fastUnlock() {
  resetHtbTimer()
  unlock()
  emit('close', true)
}

function continueToNote() {
  emit('close', true)
}

const elapsedLabel = computed(() => formatElapsed(phase.value === 'granted' ? (finalElapsedMs.value ?? 0) : liveElapsed.value))
// Text of the only live region for the time, filled once access is granted.
const grantedAnnouncement = computed(() => {
  if (phase.value !== 'granted') return ''
  if (finalElapsedMs.value === null) return t.value.noTime
  return isNewBest.value ? `${t.value.elapsedLabel} ${elapsedLabel.value}. ${t.value.newPersonalBest}` : `${t.value.elapsedLabel} ${elapsedLabel.value}`
})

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

        <p class="htb-terminal-saved" role="status">{{ t.staticDone }}</p>
        <button ref="continueButton" type="button" class="htb-terminal-submit htb-terminal-continue" @click="continueToNote">
          {{ t.continueToNote }}
        </button>

        <div v-if="finalElapsedMs !== null" class="htb-terminal-share">
          <div class="htb-terminal-share-actions">
            <button type="button" class="htb-terminal-fast htb-terminal-copy" @click="copyTime">{{ t.copyTime }}</button>
            <!-- Hall of Fame: a pre-filled GitHub issue, checked then added once approved (no server). -->
            <a class="htb-terminal-fast htb-terminal-propose" :href="submitUrl" target="_blank" rel="noopener noreferrer">
              {{ t.submitTime }}<span class="visually-hidden"> {{ t.newTab }}</span> <span aria-hidden="true">↗</span>
            </a>
          </div>
          <p class="htb-terminal-share-note">{{ t.submitNote }}</p>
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

        <HtbHallOfFame :entries="hallOfFame" heading-id="htbTerminalHofTitle" />
      </template>
    </div>
  </ArenaModal>
</template>
