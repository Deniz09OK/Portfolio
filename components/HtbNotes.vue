<script setup lang="ts">
import type { CaseStudyListSection, CaseStudySection } from '~/types/portfolio'
import { diffClass, pad } from '~/shared/format'

// Notes on retired HTB machines, under the HTB stats: one card (a button) per note, opening a modal that reuses the
// dialog frame of the off-court modal (ArenaModal) and the case study block of the project cards (CaseStudy).
//
// The retired notes (the real write-ups, kill-chain included) sit behind the invite-code challenge: see
// composables/useHtbChallenge.ts, plugins/htb-console.client.ts and HtbTerminalModal.vue. Active machines (below)
// are never gated and never documented: a plain tile with the name, the difficulty and a status, no modal, no
// technical detail (HTB rule: a machine only gets a note once it is retired).
const content = usePortfolio()
const notes = computed(() => content.value.htb.notes)
const challenge = computed(() => content.value.htb.challenge)

const { unlocked, reset } = useHtbUnlock()
// Hall of Fame visible de tous, sous les cartes (même donnée que dans le terminal, voir useHallOfFame).
const hallOfFame = await useHallOfFame()
// D14 : le reset remet aussi le chrono à zéro, sinon un HTB.* tapé avant le clic faisait repartir l'énigme suivante
// avec du temps déjà écoulé. Le record perso, lui, est gardé : il sert justement à rejouer.
function resetChallenge() {
  reset()
  resetHtbTimer()
}
// The button name comes from the same key as the button in the terminal (fastUnlock): the two cannot drift apart.
const intro = computed(() => challenge.value.intro.replace('{fastUnlock}', challenge.value.fastUnlock))

const active = ref<number | null>(null)
// The card the visitor clicked. A note opened from the terminal is not opened from the card itself: the dialog
// frame would remember an element of the terminal, which is gone by then, so the focus is given back by hand.
let originCard: HTMLElement | null = null
function restoreFocus() {
  const card = originCard
  originCard = null
  nextTick(() => {
    if (card?.isConnected) card.focus()
  })
}
const note = computed(() => (active.value === null ? null : notes.value.notes[active.value] ?? null))

// A locked click opens the terminal instead of the note; the note itself opens once the terminal closes
// (after a successful code, or the recruiter's fast-unlock), so only one modal is ever on screen at a time.
const terminalOpen = ref(false)
const pendingIndex = ref<number | null>(null)
function openNote(i: number, e?: Event) {
  originCard = e?.currentTarget instanceof HTMLElement ? e.currentTarget : null
  if (!unlocked.value) {
    pendingIndex.value = i
    terminalOpen.value = true
    return
  }
  active.value = i
}
function onTerminalClose(granted?: boolean) {
  terminalOpen.value = false
  // Only hand off to the note if the terminal closed because access was actually granted (a solved code, or the
  // recruiter's fast-unlock) — dismissing the restricted terminal with Escape or the backdrop must not open it.
  if (pendingIndex.value !== null && granted) {
    active.value = pendingIndex.value
  } else {
    originCard = null
  }
  pendingIndex.value = null
}
function onNoteClose() {
  active.value = null
  restoreFocus()
}


const eyebrow = computed(() =>
  active.value === null ? '' : `${pad(active.value + 1)} / ${pad(notes.value.notes.length)} · ${notes.value.eyebrow}`,
)

const sections = computed<(CaseStudySection | CaseStudyListSection)[]>(() => {
  const n = note.value
  if (!n) return []
  const r = notes.value.rubrics
  return [
    { label: r.chain, items: n.chain, ordered: true },
    { label: r.flaws, items: n.flaws },
    ...(n.pitfalls.length ? [{ label: r.pitfalls, items: n.pitfalls }] : []),
    { label: r.defense, items: n.defense },
    { label: r.takeaway, text: n.takeaway },
  ]
})
</script>

<template>
  <section id="htb-notes" class="htb-notes" aria-labelledby="htbNotesTitle" data-allow-mismatch="children">
    <span class="htb-box-title htb-notes-label">{{ notes.label }}</span>
    <h3 id="htbNotesTitle" class="display-sub htb-notes-title">{{ notes.title }}</h3>
    <!-- The intro line (locked), the Pwned chip and the reset button (unlocked) are always rendered: the prerendered
         HTML cannot know the visitor's cookie, so a v-if would add or remove them at hydration and move the cards.
         Which ones show is decided in CSS by the htb-unlocked class of <html>, set before first paint by the head
         script in nuxt.config.ts and kept in line with the cookie by useHtbUnlock (assets/css/htb.css). -->
    <p class="htb-notes-intro">{{ intro }}</p>
    <p class="htb-notes-credit">
      {{ notes.credit }}
      <span class="htb-pwned-badge">{{ challenge.pwnedBadge }}</span>
    </p>
    <!-- The arrow is decorative: kept out of the button's accessible name. -->
    <button type="button" class="htb-challenge-reset" @click="resetChallenge"><span aria-hidden="true">↺ </span>{{ challenge.resetButton }}</button>

    <ul v-reveal class="htb-notes-grid">
      <li v-for="(n, i) in notes.notes" :key="n.id">
        <button type="button" class="htb-tile htb-note-card" aria-haspopup="dialog" @click="openNote(i, $event)">
          <span class="htb-name htb-note-box" lang="en">{{ n.box }}</span>
          <span class="htb-note-meta">
            <span v-if="n.difficulty" class="htb-diff" :class="diffClass(n.difficulty)" lang="en">{{ n.difficulty }}</span>
            <span class="htb-os" lang="en">{{ n.os }}</span>
          </span>
          <span class="htb-note-tags">
            <span v-for="k in n.keywords" :key="k" class="htb-flag" lang="en">{{ k }}</span>
          </span>
          <span class="off-cta">
            <span class="off-cta-label">{{ notes.cta }}</span>
            <span class="off-cta-arr" aria-hidden="true">→</span>
          </span>
        </button>
      </li>
    </ul>

    <HtbHallOfFame class="htb-notes-hof" :entries="hallOfFame" heading-id="htbNotesHofTitle" heading-tag="h4">
      <p class="htb-scoreboard-intro">{{ challenge.hallOfFameIntro }}</p>
    </HtbHallOfFame>

    <ArenaModal
      :open="note !== null"
      labelledby="htbNoteModalTitle"
      :close-label="notes.closeLabel"
      root-class="htb-note-modal"
      @close="onNoteClose"
    >
      <template v-if="note">
        <div class="off-modal-meta">
          <span class="off-modal-eyebrow">{{ eyebrow }}</span>
        </div>

        <div class="off-modal-head">
          <h3 id="htbNoteModalTitle" class="off-modal-title" lang="en">{{ note.box }}</h3>
          <div class="htb-note-meta">
            <span v-if="note.difficulty" class="htb-diff" :class="diffClass(note.difficulty)" lang="en">{{ note.difficulty }}</span>
            <span class="htb-os" lang="en">{{ note.os }}</span>
          </div>
          <div class="htb-note-tags">
            <span v-for="k in note.keywords" :key="k" class="htb-flag" lang="en">{{ k }}</span>
          </div>
        </div>

        <CaseStudy :sections="sections" class="htb-note-case" />
      </template>
    </ArenaModal>

    <HtbTerminalModal :open="terminalOpen" @close="onTerminalClose" />

    <section v-if="notes.activeNotes.length" class="htb-active-boxes" aria-labelledby="htbActiveTitle">
      <span class="htb-box-title htb-notes-label">{{ notes.activeLabel }}</span>
      <h4 id="htbActiveTitle" class="htb-notes-active-title">{{ notes.activeTitle }}</h4>

      <ul v-reveal class="htb-notes-grid">
        <li v-for="n in notes.activeNotes" :key="n.id">
          <div class="htb-tile htb-active-card">
            <span class="htb-name htb-note-box" lang="en">{{ n.box }}</span>
            <span class="htb-note-meta">
              <span v-if="n.difficulty" class="htb-diff" :class="diffClass(n.difficulty)" lang="en">{{ n.difficulty }}</span>
              <span class="htb-active-status">{{ notes.activeStatus }}</span>
            </span>
            <span class="htb-active-summary">{{ n.summary }}</span>
          </div>
        </li>
      </ul>
    </section>
  </section>
</template>
