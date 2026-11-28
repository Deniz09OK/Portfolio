<script setup lang="ts">
import { CERTS } from '~/data/certs'
const content = usePortfolio()
const career = computed(() => content.value.career)
const edu = computed(() => content.value.edu)
const exp = computed(() => content.value.exp)
// Cyber d'abord : c'est la piste visée (alternance cyber / cloud). L'ordre des cartes est celui de data/certs.ts.
const TRACKS = ['cyber', 'ai'] as const
const certGroups = computed(() =>
  TRACKS.map((track) => ({
    track,
    label: career.value.certsTracks[track],
    items: CERTS.filter((c) => c.track === track),
  })).filter((g) => g.items.length > 0),
)
</script>

<template>
  <section class="career" id="career">
    <div class="container">
      <span class="section-label">{{ content.sectionLabels.career }}</span>
      <h2 class="display">{{ career.title }}</h2>

      <div class="career-grid">
        <div class="career-col">
          <div class="career-col-head">
            <span class="career-col-num">A</span>
            <h3>{{ career.eduLabel }}</h3>
          </div>
          <ol class="timeline">
            <li v-for="(it, i) in edu" :key="i" :class="{ 'is-current': it.current }">
              <div class="timeline-year">{{ it.year }}</div>
              <div class="timeline-school">{{ it.school }}</div>
              <div class="timeline-title">{{ it.title }}</div>
              <div class="timeline-desc">{{ it.desc }}</div>
            </li>
          </ol>
        </div>

        <div class="career-col">
          <div class="career-col-head">
            <span class="career-col-num">B</span>
            <h3>{{ career.expLabel }}</h3>
          </div>
          <ol class="timeline">
            <li v-for="(it, i) in exp" :key="i" :class="{ 'is-current': it.current }">
              <div class="timeline-year">{{ it.year }}</div>
              <div class="timeline-school">{{ it.company }}</div>
              <div class="timeline-title">{{ it.title }}</div>
              <div class="timeline-desc">{{ it.desc }}</div>
            </li>
          </ol>
        </div>
      </div>

      <div class="certs" id="certs">
        <div class="career-col-head">
          <span class="career-col-num">C</span>
          <h3>{{ career.certsLabel }}</h3>
        </div>
        <section v-for="g in certGroups" :key="g.track" class="certs-group" :aria-labelledby="`certs-${g.track}`">
          <h4 :id="`certs-${g.track}`" class="certs-track">{{ g.label }}</h4>
          <ul class="certs-list">
            <li v-for="c in g.items" :key="c.id" v-reveal class="cert">
              <div class="timeline-year">{{ c.year }}</div>
              <div class="timeline-school">{{ c.issuer }}</div>
              <div class="cert-kind">{{ career.certsKinds[c.kind] }}</div>
              <ul class="cert-items">
                <li v-for="it in c.items" :key="it.url" class="cert-item">
                  <span class="timeline-title">{{ it.name }}</span>
                  <span v-if="it.date" class="cert-date">{{ it.date }}</span>
                  <a class="cert-link" :href="it.url" target="_blank" rel="noopener noreferrer">
                    {{ career.certsVerify }}<span class="visually-hidden"> : {{ it.name }} {{ career.certsNewTab }}</span> <span aria-hidden="true">↗</span>
                  </a>
                </li>
              </ul>
              <div v-if="c.handle" class="cert-handle">{{ career.certsHandle }} : <strong>{{ c.handle }}</strong></div>
              <p v-if="career.certsNotes[c.id]" class="cert-note">{{ career.certsNotes[c.id] }}</p>
            </li>
          </ul>
        </section>
      </div>
    </div>
  </section>
</template>
