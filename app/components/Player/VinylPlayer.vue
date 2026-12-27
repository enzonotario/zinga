<script lang="ts" setup>
import { usePreferredReducedMotion } from '@vueuse/core';
import { computed, onBeforeUnmount, ref, useId, useTemplateRef, watch } from 'vue';
import TurntableSkinPicker from '~/components/Player/TurntableSkinPicker.vue';
import { grooveRadius, tonearmRotation, turntableSkinStyle } from '~/utils/turntable';

interface Props {
  coverUrl?: string
  title?: string
  trackTitle?: string
  artist?: string
  year?: number | string
  isPlaying?: boolean
  motorOn?: boolean
  progress?: number
  trackCount?: number
  currentTrackNumber?: number
  plinthMaxPx?: number
}
const props = withDefaults(defineProps<Props>(), {
  coverUrl: '',
  title: '',
  trackTitle: '',
  artist: '',
  year: '',
  isPlaying: false,
  motorOn: false,
  progress: 0,
  trackCount: 0,
  currentTrackNumber: 0,
  plinthMaxPx: 620,
});
const emit = defineEmits<{
  togglePlay: []
  next: []
}>();

const MAX_RINGS = 24;
const REVOLUTION_MS = 11000;
const SPEED_RAMP_MS = 320;

const { t } = useI18n();
const { turntableSkin } = useSettings();
const reducedMotion = usePreferredReducedMotion();
const skinPanelId = useId();
const label = useTemplateRef<HTMLElement>('label');
const arm = useTemplateRef<HTMLElement>('arm');
const skinButton = useTemplateRef<HTMLButtonElement>('skinButton');
const isOpen = ref(false);
const isFast = ref(false);
let spin: Animation | null = null;
let cue: Animation | null = null;
let rampFrame = 0;

const hasDisc = computed(() => props.trackCount > 0 || !!props.coverUrl);
const hasNextTrack = computed(() => hasDisc.value && props.currentTrackNumber < props.trackCount);
const prefersReducedMotion = computed(() => reducedMotion.value === 'reduce');
const machineStyle = computed(() => ({
  ...turntableSkinStyle(turntableSkin.value),
  '--plinth-max': `${Math.round(props.plinthMaxPx)}px`,
}));
const armStyle = computed(() => ({
  transform: `rotate(${tonearmRotation({
    hasDisc: hasDisc.value,
    trackCount: props.trackCount,
    currentTrackNumber: props.currentTrackNumber,
    progress: props.progress,
  })}deg)`,
}));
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
const displayNumber = computed(() => {
  return props.currentTrackNumber > 0 ? String(props.currentTrackNumber).padStart(2, '0') : '--';
});
const displayTitle = computed(() => props.trackTitle || props.title || t('player.noTrack'));
const spinRate = computed(() => {
  if (!props.isPlaying || isOpen.value || prefersReducedMotion.value) return 0;
  return isFast.value ? 45 / 33 : 1;
});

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

function closeSkins() {
  if (!isOpen.value) return;
  isOpen.value = false;
  skinButton.value?.focus();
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
watch(() => props.currentTrackNumber, () => {
  if (!hasDisc.value || isOpen.value || prefersReducedMotion.value) return;
  cue?.cancel();
  cue = arm.value?.animate(
    [{ rotate: '0deg' }, { rotate: '-10deg', offset: 0.34 }, { rotate: '0deg' }],
    { duration: 480, easing: 'ease-in-out' },
  ) ?? null;
});
onBeforeUnmount(() => {
  stopSpin();
  cue?.cancel();
});
</script>

<template>
  <div class="turntable">
    <div class="machine" :class="{ 'is-open': isOpen }" :style="machineStyle" @keydown.esc="closeSkins">
      <div class="bay">
        <TurntableSkinPicker :id="skinPanelId" class="skins" :inert="!isOpen" />
        <div class="lid-shadow" />
        <div class="lid" :inert="isOpen">
          <div class="case" />
          <div class="mark" />
          <img class="hardware" alt="" src="/turntable/hardware.svg">
          <svg class="scale" viewBox="0 0 520 382" aria-hidden="true">
            <rect
              v-for="step in 9"
              :key="step"
              x="474.4"
              y="297"
              width="1.2"
              :height="step % 4 === 1 ? 4 : 2"
              :transform="`rotate(${(step - 5) * 12} 475 326)`"
            />
            <text x="452" y="297">33</text>
            <text x="498" y="297">45</text>
          </svg>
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
          <div ref="arm" class="arm" :style="armStyle">
            <img alt="" src="/turntable/arm.svg">
          </div>
          <button
            type="button"
            class="knob motor"
            :class="{ 'is-paused': !motorOn }"
            :aria-label="motorOn ? t('turntable.pause') : t('turntable.play')"
            :title="motorOn ? t('turntable.pause') : t('turntable.play')"
            @click="emit('togglePlay')"
          />
          <button
            type="button"
            class="knob speed"
            :class="{ 'is-fast': isFast }"
            :aria-label="isFast ? t('turntable.speed33') : t('turntable.speed45')"
            :title="isFast ? t('turntable.speed33') : t('turntable.speed45')"
            @click="isFast = !isFast"
          />
          <span class="led motor-led" :class="{ 'is-lit': isPlaying }" />
          <span class="led speed-led" :class="{ 'is-lit': isFast }" />
        </div>
      </div>
      <div class="fascia">
        <div class="grille" />
        <div class="display" :title="displayTitle">
          <span>{{ displayNumber }}</span>
          <span class="display-title">{{ displayTitle }}</span>
        </div>
        <button
          ref="skinButton"
          type="button"
          class="switch"
          :aria-controls="skinPanelId"
          :aria-expanded="isOpen"
          @click="isOpen = !isOpen"
        >
          <UIcon :name="isOpen ? 'i-heroicons-x-mark' : 'i-lucide-palette'" class="switch-icon" />
          <span>{{ isOpen ? t('turntable.close') : t('turntable.skin') }}</span>
        </button>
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
  width: min(100cqw, 100cqh * 544 / 456, var(--plinth-max));
  aspect-ratio: 544 / 456;
  isolation: isolate;
  border-radius: 8px;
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
.bay {
  position: absolute;
  inset: 0;
  height: 87.72%;
  border-radius: 1.7cqw;
  background: linear-gradient(#0009, #0003 6%, #0006), var(--tt-face), var(--tt-texture) center / cover;
  perspective: 1500cqw;
  perspective-origin: 50% 0;
}
.skins {
  position: absolute;
  inset: 5.25% 2.206% 3.25%;
  background: #1d1518;
  box-shadow: 0 0 0 0.55cqw #0008;
}
.lid,
.lid-shadow,
.case,
.hardware,
.scale,
.arm {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
}
.lid {
  z-index: 2;
  transform-origin: 50% 0;
  transition: transform 560ms cubic-bezier(0.45, 0, 0.4, 1);
}
.lid-shadow {
  top: 2%;
  height: 98%;
  border-radius: 1.7cqw;
  background: #0a0508b5;
  box-shadow: 0 3cqw 6cqw #09010799;
  pointer-events: none;
  transform-origin: 50% 0;
  transition: transform 560ms, opacity 560ms;
}
.is-open .lid {
  transform: rotateX(90deg);
  transition-delay: 90ms;
}
.is-open .lid-shadow {
  opacity: 0;
  transform: scaleY(0);
  transition-delay: 90ms;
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
.mark {
  position: absolute;
  left: 3.6%;
  top: 3.6%;
  width: 6.4%;
  aspect-ratio: 1;
  background: var(--tt-trim);
  mask: url('/logo.png') center / contain no-repeat;
}
.hardware {
  filter: var(--tt-hardware-filter);
}
.scale {
  fill: var(--tt-trim);
  font: 10px monospace;
  text-anchor: middle;
  pointer-events: none;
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
.knob {
  position: absolute;
  top: 85.34%;
  display: grid;
  place-items: center;
  width: max(24px, 9cqw);
  aspect-ratio: 1;
  border-radius: 50%;
  transform: translate(-50%, -50%);
}
.knob::before {
  content: '';
}
.knob:hover::before {
  filter: drop-shadow(0 0 0.7cqw var(--tt-accent));
}
.motor {
  left: 78.65%;
}
.motor::before {
  width: 2.73cqw;
  height: 2.6cqw;
  border-inline: 0.76cqw solid #ffe6ce;
}
.motor.is-paused::before {
  width: 0;
  height: 0;
  border: 1.35cqw solid transparent;
  border-right-width: 0;
  border-left: 2.3cqw solid #ffe6ce;
  translate: 0.3cqw 0;
}
.speed {
  left: 91.35%;
}
.speed::before {
  width: 0.46cqw;
  height: 1.7cqw;
  border-radius: 0.2cqw;
  background: #ffe6ce;
  transform: translateY(-110%) rotate(-46deg);
  transform-origin: 50% 160%;
  transition: transform 350ms cubic-bezier(0.2, 0.8, 0.2, 1);
}
.speed.is-fast::before {
  transform: translateY(-110%) rotate(46deg);
}
.led {
  position: absolute;
  top: 93.7%;
  width: 1.9%;
  height: 0.8%;
  border-radius: 1cqw;
  background: #0009;
  transform: translateX(-50%);
  transition: background 200ms, box-shadow 200ms;
}
.led.is-lit {
  background: #ffdbab;
  box-shadow: 0 0 0.9cqw #ffb45e;
}
.motor-led {
  left: 78.65%;
}
.speed-led {
  left: 91.35%;
}
.fascia {
  position: absolute;
  bottom: 0;
  z-index: 3;
  width: 100%;
  height: 12.72%;
  border-radius: 1.1cqw;
  background: var(--tt-face), var(--tt-texture) center / cover;
  box-shadow: inset 0 0.55cqw #0006, inset 0 0.75cqw #ffffff40, inset 0 -0.4cqw #0006;
}
.grille,
.display,
.switch {
  position: absolute;
  top: 18.97%;
  height: 62.07%;
}
.grille {
  top: 24%;
  left: 4%;
  width: 24.4%;
  height: 38%;
  background: repeating-linear-gradient(90deg, #0009 0 0.55cqw, #ffffff40 0.55cqw 0.74cqw, #0000 0.74cqw 1.12cqw);
}
.display {
  left: 32%;
  width: 40.44%;
  display: flex;
  align-items: center;
  gap: 1.8cqw;
  padding-inline: 2.4cqw;
  border-radius: 1px;
  background: #160d11;
  box-shadow: 0 0 0 0.37cqw #0006;
  color: var(--tt-accent);
  font: 500 clamp(9px, 3cqw, 14px) monospace;
  text-shadow: 0 0 6px color-mix(in srgb, var(--tt-accent) 35%, transparent);
  white-space: nowrap;
}
.display-title {
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
}
.switch {
  left: 74.45%;
  width: 23.53%;
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 1.35cqw;
  border: 1px solid #0b0608;
  background: linear-gradient(#3a2a30, #1c1216);
  box-shadow: inset 0 1px #ffffff2e;
  font-size: clamp(10px, 3.2cqw, 15px);
  font-weight: 550;
  white-space: nowrap;
  transition: translate 80ms;
}
.switch:hover {
  filter: brightness(1.2);
}
.switch:active {
  translate: 0 1px;
}
.switch-icon {
  width: 3.4cqw;
  height: 3.4cqw;
}
@container (max-width: 320px) {
  .switch-icon {
    display: none;
  }
}
@media (prefers-reduced-motion: reduce) {
  .machine * {
    transition: none !important;
  }
}
</style>
