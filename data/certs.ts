import type { CertCard } from '~/types/portfolio'

/**
 * Badges de formation : une seule source pour les trois langues.
 * Les intitulés des cours restent en anglais, tels que délivrés ; les textes traduits
 * (étiquettes, ligne de contexte) vivent dans `career` de chaque langue (`certsKinds`, `certsNotes`).
 *
 * Ordre d'affichage : cyber d'abord (le groupe est choisi par `track`, l'ordre des cartes est celui de ce tableau).
 */
export const CERTS: CertCard[] = [
  {
    id: 'htb-academy',
    track: 'cyber',
    kind: 'completion',
    issuer: 'HACK THE BOX ACADEMY',
    year: '11/2026',
    handle: 'Sorouto',
    items: [
      { name: 'Pentest in a Nutshell', url: 'https://academy.hackthebox.com/achievement/badge/589aaab5-e9c1-11f1-8591-0affe7dfeb45' }
    ]
  },
  {
    id: 'anthropic-academy',
    track: 'ai',
    kind: 'completion',
    issuer: 'ANTHROPIC ACADEMY',
    year: '11/2026',
    items: [
      { name: 'Claude Code 101', date: '19/11/2026', url: 'https://academy.claude.com/verify/03d6ba78be62571ba463d9056184ceae' },
      { name: 'Building with the Claude API', date: '23/11/2026', url: 'https://academy.claude.com/verify/1e1a718051738e60e7ec630e22e2a368' },
      { name: 'Introduction to Model Context Protocol', date: '23/11/2026', url: 'https://academy.claude.com/verify/308c6bb8c6dd3c8091d2fc27eeb7e83d' }
    ]
  }
]
