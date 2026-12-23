<script setup lang="ts">
defineProps<{ mood: 'idle' | 'robbed' | 'ajar' | 'held' | 'ran'; label: string }>();
const notes = [0, 1, 2, 3, 4, 5];
</script>

<template>
  <svg class="safe" :class="mood" viewBox="0 0 300 232" role="img" :aria-label="label">
    <ellipse cx="150" cy="221" rx="128" ry="9" class="shade" />
    <rect x="42" y="205" width="34" height="14" rx="4" class="foot" /><rect x="224" y="205" width="34" height="14" rx="4" class="foot" />
    <rect x="26" y="10" width="248" height="200" rx="20" class="body" />
    <path d="M26 30a20 20 0 0 1 20-20h208a20 20 0 0 1 20 20v8H26z" class="lit" />
    <rect x="48" y="32" width="204" height="156" rx="10" class="inside" />
    <path d="M48 122h204" class="shelf" />
    <g class="money">
      <g v-for="n in notes" :key="n" :transform="`translate(${62 + (n % 3) * 62} ${n < 3 ? 82 : 146})`">
        <rect v-for="k in 4" :key="k" x="0" :y="28 - k * 9" width="52" height="8" rx="1.5" class="note" />
        <rect x="20" y="-8" width="12" height="35" class="band" />
      </g>
    </g>
    <g class="door">
      <rect x="48" y="32" width="204" height="156" rx="10" class="leaf" />
      <rect x="60" y="44" width="180" height="132" rx="6" class="rim" />
      <g class="wheel">
        <circle cx="150" cy="110" r="38" class="ring" />
        <path v-for="a in [0, 60, 120]" :key="a" d="M104 110h92" class="spoke" :transform="`rotate(${a} 150 110)`" />
        <circle cx="150" cy="110" r="13" class="hub" />
      </g>
      <circle v-for="p in [[72, 56], [228, 56], [72, 164], [228, 164]]" :key="p.join()" :cx="p[0]" :cy="p[1]" r="4" class="rivet" />
    </g>
    <rect x="38" y="58" width="13" height="30" rx="4" class="hinge" /><rect x="38" y="132" width="13" height="30" rx="4" class="hinge" />
  </svg>
</template>
