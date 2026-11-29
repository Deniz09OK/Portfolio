<script setup lang="ts">
import { INTL_LOCALES } from '~/shared/site'
import type { HallOfFameEntry } from '~/shared/htb-scoreboard'
// Import explicite : utilisée dans le template, où vue-tsc ne résout pas toujours l'auto-import.
import { formatElapsed } from '~/composables/useHtbChallenge'

// Top du Hall of Fame (useHallOfFame) : dans la section des notes HTB, visible de tous, et dans le terminal une fois
// l'accès accordé. Les entrées viennent de public/data/hall-of-fame.json, validées à la main (voir scripts/hall-of-fame.mjs).
const props = defineProps<{
  entries: HallOfFameEntry[]
  headingId: string
  headingTag?: 'h3' | 'h4'
}>()

const content = usePortfolio()
const { lang } = useLang()
const t = computed(() => content.value.htb.challenge)

// Fuseau UTC fixe : le HTML prérendu et le navigateur doivent afficher le même texte.
function entryDate(iso: string) {
  return new Intl.DateTimeFormat(INTL_LOCALES[lang.value], { day: '2-digit', month: 'short', timeZone: 'UTC' }).format(new Date(iso))
}
</script>

<template>
  <div class="htb-scoreboard-wrap">
    <component :is="props.headingTag ?? 'h4'" :id="headingId" class="htb-box-title htb-scoreboard-title">{{ t.scoreboardTitle }}</component>
    <slot />
    <table v-if="entries.length" class="htb-scoreboard" :aria-labelledby="headingId">
      <thead>
        <tr>
          <th scope="col">{{ t.colRank }}</th>
          <th scope="col">{{ t.colPseudo }}</th>
          <th scope="col">{{ t.colTime }}</th>
          <th scope="col">{{ t.colDate }}</th>
        </tr>
      </thead>
      <tbody>
        <tr v-for="(e, i) in entries" :key="e.pseudo">
          <td>{{ i + 1 }}</td>
          <td>{{ e.pseudo }}</td>
          <td class="htb-scoreboard-time">{{ formatElapsed(e.timeMs) }}</td>
          <td>{{ entryDate(e.date) }}</td>
        </tr>
      </tbody>
    </table>
    <p v-else class="htb-scoreboard-empty">{{ t.hallOfFameEmpty }}</p>
  </div>
</template>
