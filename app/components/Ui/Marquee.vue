<script lang="ts" setup>
import { useResizeObserver } from '@vueuse/core';
import { computed, ref, useTemplateRef } from 'vue';

const GAP_PX = 48;
const SPEED_PX_PER_SEC = 32;
const MOVING_FRACTION = 0.8;

const viewport = useTemplateRef<HTMLElement>('viewport');
const content = useTemplateRef<HTMLElement>('content');
const contentWidth = ref(0);
const isOverflowing = ref(false);
const style = computed(() => ({
  '--marquee-gap': `${GAP_PX}px`,
  '--marquee-duration': `${(contentWidth.value + GAP_PX) / SPEED_PX_PER_SEC / MOVING_FRACTION}s`,
}));

useResizeObserver([viewport, content], () => {
  if (!viewport.value || !content.value) return;
  contentWidth.value = content.value.offsetWidth;
  isOverflowing.value = contentWidth.value > viewport.value.clientWidth + 1;
});
</script>

<template>
  <div ref="viewport" class="marquee" :class="{ 'is-overflowing': isOverflowing }" :style="style">
    <div class="marquee-track">
      <span ref="content" class="marquee-item"><slot /></span>
      <span v-if="isOverflowing" class="marquee-item marquee-copy" aria-hidden="true" inert><slot /></span>
    </div>
  </div>
</template>

<style>
@property --marquee-fade {
  syntax: '<length>';
  inherits: false;
  initial-value: 0px;
}
</style>

<style scoped>
.marquee {
  overflow: hidden;
  min-width: 0;
  max-width: 100%;
  white-space: nowrap;
}
.marquee-track {
  display: flex;
  width: max-content;
}
.marquee-item {
  flex-shrink: 0;
}
.is-overflowing {
  mask-image: linear-gradient(90deg, #0000, #000 var(--marquee-fade), #000 calc(100% - 1.25em), #0000);
  animation: marquee-fade var(--marquee-duration) linear infinite;
}
.is-overflowing .marquee-track {
  animation: marquee-scroll var(--marquee-duration) linear infinite;
}
.is-overflowing .marquee-item {
  margin-right: var(--marquee-gap);
}
.is-overflowing:hover,
.is-overflowing:hover .marquee-track {
  animation-play-state: paused;
}
/* Each cycle rests on the start of the text for the first 20%, matching MOVING_FRACTION. */
@keyframes marquee-scroll {
  0%,
  20% {
    transform: translateX(0);
  }
  100% {
    transform: translateX(-50%);
  }
}
@keyframes marquee-fade {
  0%,
  20%,
  100% {
    --marquee-fade: 0px;
  }
  24%,
  96% {
    --marquee-fade: 1.25em;
  }
}
@media (prefers-reduced-motion: reduce) {
  .is-overflowing,
  .is-overflowing .marquee-track {
    animation: none;
  }
  .marquee-copy {
    display: none;
  }
}
</style>
