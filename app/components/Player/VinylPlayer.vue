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
  plinthMaxPx: 680,
});
const emit = defineEmits<{
  next: []
}>();

const MAX_RINGS = 24;
const PLATTER_LAYERS = [0.5, 1, 1.5, 2, 2.5];
const PIVOT_LAYERS = [0.6, 1.2, 1.8, 2.4, 3, 3.6, 4.2, 4.8];
const REST_POST_LAYERS = [0.6, 1.1, 1.6, 2.1, 2.6, 3.1, 3.6];
const REST_CRADLE_LAYERS = [3.9, 4.2, 4.5];
const REST_STOP_LAYERS = [4.8, 5.1, 5.4, 5.7, 6];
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
const armStyle = computed(() => ({ '--arm-rotation': `${armRotation.value}deg` }));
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
    <div class="stage" :style="machineStyle">
      <div class="machine">
        <div class="ground-shadow" />
        <div class="front" />
        <div class="case" />
        <img class="hardware" alt="" src="/turntable/hardware.svg">
        <div class="platter">
          <span
            v-for="height in PLATTER_LAYERS"
            :key="height"
            class="platter-layer"
            :style="{ '--z': `${height}cqw` }"
          />
          <img class="platter-top" alt="" src="/turntable/platter.svg">
          <div class="record">
            <template v-if="hasDisc">
              <img alt="" src="/turntable/record.svg">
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
          </div>
          <span class="spindle" />
          <button
            type="button"
            class="skip"
            :disabled="!hasNextTrack"
            :aria-label="t('turntable.next')"
            :title="t('turntable.next')"
            @click="emit('next')"
          />
        </div>
        <div class="arm-rest">
          <span class="rest-base" />
          <span
            v-for="height in REST_POST_LAYERS"
            :key="height"
            class="rest-post"
            :style="{ '--z': `${height}cqw` }"
          />
          <span
            v-for="height in REST_CRADLE_LAYERS"
            :key="height"
            class="rest-cradle"
            :style="{ '--z': `${height}cqw` }"
          />
          <span
            v-for="height in REST_STOP_LAYERS"
            :key="height"
            class="rest-stop"
            :style="{ '--z': `${height}cqw` }"
          />
        </div>
        <img class="arm arm-shadow" :style="armStyle" alt="" src="/turntable/arm.svg">
        <span
          v-for="height in PIVOT_LAYERS"
          :key="height"
          class="pivot-layer"
          :style="{ '--z': `${height}cqw` }"
        />
        <img class="arm" :style="armStyle" alt="" src="/turntable/arm.svg">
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
/* The near edge renders wider than the deck and the tilt shortens it, hence the 1.16 and 0.7 factors. */
.stage {
  container-type: inline-size;
  flex-shrink: 0;
  --deck-width: min(100cqw / 1.16, 100cqh / 0.7, var(--plinth-max));
  width: var(--deck-width);
  aspect-ratio: 1 / 0.7;
  perspective: calc(var(--deck-width) * 1.9);
}
.machine {
  position: relative;
  width: 100cqw;
  height: 73.46cqw;
  margin-top: -4.5cqw;
  transform: rotateX(42deg);
  transform-style: preserve-3d;
}
.machine img {
  display: block;
  max-width: none;
  pointer-events: none;
  -webkit-user-drag: none;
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
  border-radius: 1.4cqw 1.4cqw 0.5cqw 0.5cqw;
  background:
    linear-gradient(105deg, #ffffff2e, #fff0 38%, #0000 62%, #0003),
    var(--tt-case),
    var(--tt-texture) center / cover;
  box-shadow: inset 0 -0.35cqw 0.15cqw -0.1cqw #ffffff80, inset 0 0 0 0.12cqw #ffffff24;
}
.front {
  position: absolute;
  top: 100%;
  left: 0;
  width: 100%;
  height: 8cqw;
  transform: rotateX(-90deg);
  transform-origin: 50% 0;
  border-radius: 0 0 0.9cqw 0.9cqw;
  background:
    linear-gradient(#ffffff26, #0000 12%, #00000080),
    var(--tt-case) 0 100% / 100% 300%,
    var(--tt-texture) 50% 100% / cover;
}
.ground-shadow {
  position: absolute;
  inset: 2% -1% -3%;
  transform: translateZ(-9.8cqw);
  border-radius: 3cqw;
  background: #000000a6;
  filter: blur(2.4cqw);
}
.hardware {
  transform: translateZ(0.15cqw);
  filter: var(--tt-hardware-filter);
}
.platter {
  position: absolute;
  left: 4.23%;
  top: 2.88%;
  width: 68.08cqw;
  height: 68.08cqw;
  transform-style: preserve-3d;
}
.platter-layer,
.platter-top {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
  border-radius: 50%;
  filter: var(--tt-hardware-filter);
}
.platter-layer {
  transform: translateZ(var(--z));
  background: linear-gradient(90deg, #45131c, #c97f74 18%, #7b2b35 38%, #e8b09d 55%, #7b2b35 74%, #b86f66 88%, #3d1019);
}
.platter-top {
  transform: translateZ(3cqw);
}
.record {
  position: absolute;
  inset: 2.83%;
  transform: translateZ(3.5cqw);
  border-radius: 50%;
}
.record > img {
  width: 100%;
  height: 100%;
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
  inset: 48.7%;
  transform: translateZ(4.4cqw);
  border-radius: 50%;
  background: radial-gradient(at 25% 15%, white, #fbd7bd 33%, #804441 75%);
  box-shadow: 0 0.4cqw 0.6cqw #100407bf;
  filter: var(--tt-hardware-filter);
}
.skip {
  position: absolute;
  inset: 2.83%;
  transform: translateZ(4.6cqw);
  border-radius: 50%;
  cursor: pointer;
  touch-action: manipulation;
}
.skip:disabled {
  cursor: default;
}
.skip:focus-visible {
  outline: 2px solid var(--tt-accent);
  outline-offset: 3px;
}
.pivot-layer {
  position: absolute;
  left: calc(86.73% - 4.2cqw);
  top: calc(22.25% - 4.2cqw);
  width: 8.4cqw;
  height: 8.4cqw;
  transform: translateZ(var(--z));
  border-radius: 50%;
  background: linear-gradient(90deg, #2a0f17, #c98b7c 28%, #6b2c36 52%, #dca592 74%, #2a0f17);
  filter: var(--tt-hardware-filter);
}
/* Sits under the arm tube at TONEARM_REST_DEG. Only the outer side has a stop, so the arm swings in and out freely. */
.arm-rest {
  position: absolute;
  left: 85.77%;
  top: 47.35%;
  width: 0;
  height: 0;
  transform: rotate(3deg);
  transform-style: preserve-3d;
}
.arm-rest > span {
  position: absolute;
  transform: translate(-50%, -50%) translateZ(var(--z));
  background: linear-gradient(90deg, #2a0f17, #c98b7c 28%, #6b2c36 52%, #dca592 74%, #2a0f17);
  filter: var(--tt-hardware-filter);
}
.arm-rest > .rest-base {
  --z: 0.3cqw;
  width: 4.6cqw;
  height: 4.6cqw;
  border-radius: 50%;
  box-shadow: 0.3cqw 0.6cqw 0.8cqw #00000080;
}
.arm-rest > .rest-post {
  width: 2.2cqw;
  height: 2.2cqw;
  border-radius: 50%;
}
.arm-rest > .rest-cradle {
  width: 5.4cqw;
  height: 1.9cqw;
  border-radius: 0.5cqw;
  background: linear-gradient(#6b2c36, #2c101b);
}
.arm-rest > .rest-stop {
  background: linear-gradient(#dca592, #6b2c36);
  left: 2.05cqw;
  width: 1.1cqw;
  height: 1.9cqw;
  border-radius: 0.4cqw;
}
/* The last rotation dips the headshell from the pivot height down to the record. */
.arm {
  pointer-events: none;
  transform: translateZ(5.6cqw) rotate(var(--arm-rotation)) rotate3d(0.752, 0.659, 0, -2.2deg);
  transform-origin: 86.73% 22.25%;
  transition: transform 900ms ease;
  filter: var(--tt-hardware-filter);
}
.arm-shadow {
  transform: translate3d(1cqw, 1.3cqw, 3.8cqw) rotate(var(--arm-rotation));
  opacity: 0.5;
  filter: brightness(0) blur(0.5cqw);
}
@media (prefers-reduced-motion: reduce) {
  .machine * {
    transition: none !important;
  }
}
</style>
