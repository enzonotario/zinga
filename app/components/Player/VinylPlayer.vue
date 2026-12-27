<script lang="ts" setup>
import { usePreferredReducedMotion } from '@vueuse/core';
import { computed, onBeforeUnmount, useTemplateRef, watch } from 'vue';
import { grooveRadius, tonearmRotation, turntableSkinStyle } from '~/utils/turntable';

interface Props {
  coverUrl?: string
  title?: string
  artist?: string
  year?: number | string
  isPlaying?: boolean
  progress?: number
  trackCount?: number
  currentTrackNumber?: number
  plinthMaxPx?: number
}
const props = withDefaults(defineProps<Props>(), {
  coverUrl: '',
  title: '',
  artist: '',
  year: '',
  isPlaying: false,
  progress: 0,
  trackCount: 0,
  currentTrackNumber: 0,
  plinthMaxPx: 620,
});
const emit = defineEmits<{
  next: []
}>();

const MAX_RINGS = 24;
const REVOLUTION_MS = 11000;
const SPEED_RAMP_MS = 320;

const { t } = useI18n();
const { turntableSkin } = useSettings();
const reducedMotion = usePreferredReducedMotion();
const label = useTemplateRef<HTMLElement>('label');
let spin: Animation | null = null;
let rampFrame = 0;

const hasDisc = computed(() => props.trackCount > 0 || !!props.coverUrl);
const hasNextTrack = computed(() => hasDisc.value && props.currentTrackNumber < props.trackCount);
const prefersReducedMotion = computed(() => reducedMotion.value === 'reduce');
const machineStyle = computed(() => ({
  ...turntableSkinStyle(turntableSkin.value),
  '--plinth-max': `${Math.round(props.plinthMaxPx)}px`,
}));
const armRotation = computed<number>((previous) => {
  const isBetweenTracks = hasDisc.value && props.currentTrackNumber <= 0;
  if (isBetweenTracks && previous !== undefined) return previous;
  return tonearmRotation({
    hasDisc: hasDisc.value,
    trackCount: props.trackCount,
    currentTrackNumber: props.currentTrackNumber,
    progress: props.progress,
  });
});
const trackRings = computed(() => {
  const total = Math.min(Math.max(props.trackCount, 0), MAX_RINGS);
  const lastRing = total - 1;
  const track = Math.max(props.currentTrackNumber, 1);
  const activeIndex = props.trackCount > 1
    ? Math.round((track - 1) / (props.trackCount - 1) * lastRing)
    : 0;
  return Array.from({ length: total }, (_, index) => ({
    size: `${grooveRadius(lastRing > 0 ? index / lastRing : 0) * 100}%`,
    isActive: index === activeIndex,
  }));
});
const spinRate = computed(() => props.isPlaying && !prefersReducedMotion.value ? 1 : 0);

function rampSpin(target: number) {
  cancelAnimationFrame(rampFrame);
  const start = spin?.playbackRate ?? 0;
  const startedAt = performance.now();
  function step(now: number) {
    if (!spin) return;
    const elapsed = Math.min(1, Math.max(0, (now - startedAt) / SPEED_RAMP_MS));
    spin.playbackRate = start + (target - start) * elapsed * elapsed * (3 - 2 * elapsed);
    if (elapsed < 1) rampFrame = requestAnimationFrame(step);
  }
  rampFrame = requestAnimationFrame(step);
}

function stopSpin() {
  cancelAnimationFrame(rampFrame);
  spin?.cancel();
  spin = null;
}

watch(label, (element) => {
  stopSpin();
  if (!element) return;
  spin = element.animate(
    [{ transform: 'rotate(0deg)' }, { transform: 'rotate(360deg)' }],
    { duration: REVOLUTION_MS, iterations: Infinity },
  );
  spin.playbackRate = spinRate.value;
}, { flush: 'post' });
watch(spinRate, rampSpin);
onBeforeUnmount(stopSpin);
</script>

<template>
  <div class="turntable">
    <div class="machine" :style="machineStyle">
      <div class="case" />
      <img class="hardware" alt="" src="/turntable/hardware.svg">
      <button
        type="button"
        class="platter"
        :disabled="!hasNextTrack"
        :aria-label="t('turntable.next')"
        :title="t('turntable.next')"
        @click="emit('next')"
      >
        <template v-if="hasDisc">
          <img class="record" alt="" src="/turntable/record.svg">
          <span
            v-for="(ring, index) in trackRings"
            :key="index"
            class="track-ring"
            :class="{ 'is-active': ring.isActive }"
            :style="{ width: ring.size, height: ring.size }"
          />
          <span ref="label" class="label">
            <UiFadeImage v-if="coverUrl" :src="coverUrl" :alt="title" :duration="400" />
            <span v-else class="label-text">
              <span class="label-artist">{{ artist }}</span>
              <span class="label-album">{{ title }}<br>{{ year }}</span>
            </span>
          </span>
        </template>
        <span class="spindle" />
      </button>
      <div class="arm" :style="{ transform: `rotate(${armRotation}deg)` }">
        <img alt="" src="/turntable/arm.svg">
      </div>
    </div>
  </div>
</template>

<style scoped>
.turntable {
  display: flex;
  align-items: center;
  justify-content: center;
  width: 100%;
  height: 100%;
  min-width: 0;
  min-height: 0;
  container-type: size;
}
.machine {
  position: relative;
  container-type: inline-size;
  flex-shrink: 0;
  width: min(100cqw, 100cqh * 520 / 382, var(--plinth-max));
  aspect-ratio: 520 / 382;
  isolation: isolate;
  border-radius: 10px;
  background: #1a1013;
  box-shadow: 0 16px 27px #06000660;
  color: #fff7f5;
}
.machine img {
  display: block;
  width: 100%;
  height: 100%;
  pointer-events: none;
  -webkit-user-drag: none;
}
.machine button {
  padding: 0;
  cursor: pointer;
  touch-action: manipulation;
}
.machine button:disabled {
  cursor: default;
}
.machine button:focus-visible {
  outline: 2px solid var(--tt-accent);
  outline-offset: 3px;
}
.case,
.hardware,
.arm {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
}
.case {
  height: 98.4%;
  border-radius: 1.7cqw;
  background:
    repeating-linear-gradient(#0000 0 0.65cqw, #ffebd30f 0.65cqw 0.74cqw),
    var(--tt-case),
    var(--tt-texture) center / cover;
  box-shadow: inset 0 0.4cqw 0.1cqw -0.1cqw #ffffff73, 0 1.1cqw 0 #0006;
}
.hardware {
  filter: var(--tt-hardware-filter);
}
.platter {
  position: absolute;
  left: 6.154%;
  top: 5.5%;
  width: 64.23%;
  aspect-ratio: 1;
  border-radius: 50%;
}
.record {
  filter: var(--tt-hardware-filter);
}
.track-ring {
  position: absolute;
  inset: 0;
  margin: auto;
  border: max(1px, 0.2cqw) solid #fff;
  border-radius: 50%;
  opacity: 0.28;
  transition: opacity 400ms, border-color 400ms;
}
.track-ring.is-active {
  border-color: var(--tt-accent);
  box-shadow: 0 0 1.2cqw var(--tt-accent);
  opacity: 0.85;
}
.label {
  position: absolute;
  inset: 33.835%;
  overflow: hidden;
  border-radius: 50%;
  background: #f4efe8;
}
.label :deep(img) {
  border-radius: 50%;
}
.label-text {
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: space-between;
  width: 100%;
  height: 100%;
  padding: 16% 12%;
  color: #1d1518;
  font-size: max(6px, 1.7cqw);
  font-weight: 600;
  line-height: 1.2;
  text-align: center;
  text-transform: uppercase;
}
.label-artist,
.label-album {
  display: -webkit-box;
  overflow: hidden;
  max-width: 100%;
  -webkit-box-orient: vertical;
  -webkit-line-clamp: 2;
}
.label-album {
  font-size: 0.85em;
  -webkit-line-clamp: 3;
}
.spindle {
  position: absolute;
  inset: 48.6%;
  border-radius: 50%;
  background: radial-gradient(at 25% 15%, white, #fbd7bd 33%, #804441 75%);
  box-shadow: 0 0.4cqw 0.6cqw #100407bf;
  filter: var(--tt-hardware-filter);
}
.arm {
  pointer-events: none;
  transform-origin: 86.73% 22.25%;
  transition: transform 900ms ease;
  filter: var(--tt-hardware-filter) drop-shadow(0.45cqw 0.65cqw 0.4cqw #0a020588);
}
@media (prefers-reduced-motion: reduce) {
  .machine * {
    transition: none !important;
  }
}
</style>
