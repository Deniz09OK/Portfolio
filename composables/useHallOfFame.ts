import { HALL_OF_FAME_SIZE, sanitizeEntries, type HallOfFameEntry } from '~/shared/htb-scoreboard'

/** Dépôt qui reçoit les propositions (issues) et publie public/data/hall-of-fame.json. */
export const HALL_OF_FAME_REPO = 'https://github.com/Deniz09OK/Portfolio'

/**
 * Top du Hall of Fame du challenge HTB. Le fichier est écrit par .github/workflows/hall-of-fame.yml ; il est lu sur le
 * disque pendant le prérendu (comme public/data/htb.json dans HtbStats.vue) et récupéré par le navigateur sinon.
 * Un fichier absent ou illisible donne une liste vide. Même clé partout : la section et le terminal partagent la donnée.
 */
export async function useHallOfFame() {
  const { data } = await useAsyncData<HallOfFameEntry[]>('hall-of-fame', async () => {
    try {
      if (import.meta.server) {
        const { readFile } = await import('node:fs/promises')
        const { join } = await import('node:path')
        return sanitizeEntries(JSON.parse(await readFile(join(process.cwd(), 'public', 'data', 'hall-of-fame.json'), 'utf8')))
      }
      return sanitizeEntries(await $fetch<unknown>('/data/hall-of-fame.json'))
    } catch {
      return []
    }
  })
  return computed(() => (data.value ?? []).slice(0, HALL_OF_FAME_SIZE))
}

/**
 * Lien qui ouvre le formulaire d'issue avec le temps pré-rempli (l'`id` « time » du formulaire
 * .github/ISSUE_TEMPLATE/hall-of-fame.yml). Le pseudo reste à saisir par le visiteur.
 */
export function hallOfFameSubmitUrl(time: string): string {
  const params = new URLSearchParams({ template: 'hall-of-fame.yml', title: `Hall of Fame : ${time}`, time })
  return `${HALL_OF_FAME_REPO}/issues/new?${params.toString()}`
}
