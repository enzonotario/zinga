<script lang="ts" setup>
import type { RouteLocationRaw } from 'vue-router';
import { computed } from 'vue';
import useBottomBar from '~/composables/useBottomBar';
import { useGlobalImageFullscreen } from '~/composables/useImageFullscreen';
import useProviderNavigation from '~/composables/useProviderNavigation';
import { turntableSkinStyle } from '~/utils/turntable';

interface Props {
  coverUrl?: string
  alt?: string
  title?: string
  titleLink?: RouteLocationRaw
}

withDefaults(defineProps<Props>(), {
  coverUrl: '',
  alt: 'Album cover',
  title: '',
});

const { t } = useI18n();

const { turntableSkin } = useSettings();
const { currentTrack } = useBottomBar();
const { artistRoute } = useProviderNavigation();
const { open: openFullscreen } = useGlobalImageFullscreen();
const rawArtistName = computed(() => currentTrack.value?.artist || '');
const artistName = computed(() => {
  const name = rawArtistName.value;
  if (!name || name === t('artist.unknown')) return '';
  return name;
});
const artistPicture = computed(() => currentTrack.value?.artistPicture || null);
const hasValidArtist = computed(() => !!artistName.value);
const standStyle = computed(() => {
  const plankRise = artistPicture.value ? 31 : 9;
  return {
    ...turntableSkinStyle(turntableSkin.value),
    '--plank-rise': hasValidArtist.value ? plankRise : 0,
  };
});
function handleArtistClick() {
  if (artistPicture.value) {
    openFullscreen(artistPicture.value, artistName.value, artistName.value);
  }
}
</script>

<template>
  <div class="stand">
    <div class="stage" :style="standStyle">
      <div class="scene">
        <div class="ground-shadow" />
        <div class="base-top" />
        <div class="base-front">
          <div v-if="title" class="plate title-plate">
            <UiMarquee :key="title">
              <NuxtLink v-if="titleLink" :to="titleLink" class="hover:underline">
                {{ title }}
              </NuxtLink>
              <template v-else>
                {{ title }}
              </template>
            </UiMarquee>
          </div>
        </div>
        <div v-if="hasValidArtist" class="plank">
          <div v-if="artistPicture" class="frame">
            <UiClickableImage
              :src="artistPicture"
              :alt="artistName"
              :title="artistName"
              shape="square"
              placeholder-icon="i-heroicons-user-circle"
              use-fade-image
              class="w-full h-full"
              @click="handleArtistClick"
            />
          </div>
          <div class="plate artist-plate">
            <UiMarquee :key="artistName">
              <NuxtLink v-if="artistRoute" :to="artistRoute" class="hover:underline">
                {{ artistName }}
              </NuxtLink>
              <template v-else>
                {{ artistName }}
              </template>
            </UiMarquee>
          </div>
        </div>
        <div class="sleeve">
          <UiClickableImage
            :src="coverUrl"
            :alt="alt"
            :title="title"
            shape="square"
            placeholder-icon="i-heroicons-musical-note"
            use-fade-image
            class="w-full h-full"
          />
        </div>
        <div class="rail-top" />
        <div class="rail-front" />
      </div>
    </div>
  </div>
</template>

<style scoped>
.stand {
  display: flex;
  align-items: center;
  justify-content: center;
  width: 100%;
  min-width: 0;
  min-height: 0;
  container-type: size;
}
/* Lengths inside the scene are percentages of the base width. The near edge renders wider than the base, plus its shadow, hence 1.14. */
.stage {
  --stage-ratio: calc((107 + var(--plank-rise)) / 100);
  --stand-width: min(100cqw / 1.14, 100cqh / var(--stage-ratio), 640px);
  container-type: inline-size;
  flex-shrink: 0;
  width: var(--stand-width);
  aspect-ratio: 1 / var(--stage-ratio);
  perspective: calc(var(--stand-width) * 2.2);
  perspective-origin: 50% 45%;
}
.scene {
  position: absolute;
  pointer-events: none;
  inset: 0 0 9cqw;
  transform: rotateX(-20deg);
  transform-origin: 50% 100%;
  transform-style: preserve-3d;
}
/* The leaning sleeve and plank sit behind the scene's own plane, which would otherwise take their clicks. */
.scene > * {
  pointer-events: auto;
  position: absolute;
}
.ground-shadow {
  left: 0;
  bottom: 0;
  width: 100cqw;
  height: 32cqw;
  transform: translateZ(17cqw) rotateX(90deg);
  transform-origin: 50% 100%;
  border-radius: 4cqw;
  background: #000000a6;
  filter: blur(2cqw);
}
.base-top {
  bottom: 11cqw;
  left: 0;
  width: 100cqw;
  height: 26cqw;
  transform: translateZ(13cqw) rotateX(90deg);
  transform-origin: 50% 100%;
  border-radius: 1.4cqw 1.4cqw 0 0;
  background:
    linear-gradient(#0000 34%, #000000b3 46%, #00000059 62%, #0000 78%),
    linear-gradient(105deg, #ffffff40, #fff0 40%, #0000 62%, #0003),
    var(--tt-case),
    var(--tt-texture) center / cover;
  box-shadow: inset 0 -0.35cqw 0.15cqw -0.1cqw #ffffff80;
}
.base-front {
  bottom: 0;
  left: 0;
  display: flex;
  align-items: center;
  justify-content: center;
  width: 100cqw;
  height: 11cqw;
  transform: translateZ(13cqw);
  border-radius: 0 0 0.9cqw 0.9cqw;
  background:
    linear-gradient(#ffffff26, #0000 12%, #00000080),
    var(--tt-case) 0 100% / 100% 300%,
    var(--tt-texture) 50% 100% / cover;
}
.plate {
  position: relative;
  z-index: 0;
  overflow: hidden;
  max-width: 88%;
  color: #24160f;
  font-weight: 600;
  text-align: center;
  text-shadow: 0 1px #ffffff80;
  white-space: nowrap;
}
.plate::before {
  content: '';
  position: absolute;
  z-index: -1;
  inset: 0;
  border-radius: inherit;
  background: linear-gradient(100deg, #d9ab9b, #f8e3da 28%, #dcb3a4 55%, #f3d8cd 78%, #c99a8a);
  box-shadow: inset 0 0 0 1px #ffffff59, inset 0 -1px 2px #0006;
  filter: var(--tt-hardware-filter);
}
.title-plate {
  padding: 1cqw 3.4cqw;
  border-radius: 0.7cqw;
  box-shadow: 0 0.3cqw 0.6cqw #0009;
  font-size: max(11px, 3.7cqw);
  line-height: 1.3;
}
.artist-plate {
  padding: 0.4cqw 2cqw;
  border-radius: 0.5cqw;
  box-shadow: 0 0.2cqw 0.5cqw #0009;
  font-size: max(9px, 2.9cqw);
  line-height: 1.3;
}
/* The sleeve and the plank lean back a little more than the scene tilts forward, so the cover stays readable. */
.plank,
.sleeve {
  bottom: 11cqw;
  transform-origin: 50% 100%;
}
.plank {
  left: 31cqw;
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 1.4cqw;
  width: 38cqw;
  height: calc((84 + var(--plank-rise)) * 1cqw);
  padding-top: 2cqw;
  transform: translateZ(-4cqw) rotateX(25deg);
  border-radius: 1.4cqw 1.4cqw 0 0;
  background:
    linear-gradient(90deg, #ffffff2e, #0000 7%, #0000 93%, #00000059),
    linear-gradient(#0000 calc(var(--plank-rise) * 1cqw - 5cqw), #000000a6 calc(var(--plank-rise) * 1cqw)),
    var(--tt-case),
    var(--tt-texture) center / cover;
  box-shadow: inset 0 0.5cqw 0.2cqw -0.1cqw #ffffff73, inset -0.5cqw 0 0.3cqw -0.1cqw #0006;
}
.frame {
  position: relative;
  width: 21cqw;
  height: 21cqw;
  padding: 0.9cqw;
  border-radius: 0.6cqw;
  box-shadow: 0 0.6cqw 1.4cqw #000000a6;
}
.frame::before {
  content: '';
  position: absolute;
  inset: 0;
  border-radius: inherit;
  background: linear-gradient(135deg, #f8e3da, #b98675 30%, #f0d0c3 52%, #8d5a4c 76%, #dcb3a4);
  filter: var(--tt-hardware-filter);
}
.sleeve {
  left: 8cqw;
  width: 84cqw;
  height: 84cqw;
  transform: translateZ(1cqw) rotateX(24deg);
  box-shadow: 0 0 1.6cqw #0000008c;
}
.sleeve::after {
  content: '';
  position: absolute;
  inset: 0;
  pointer-events: none;
  background: linear-gradient(112deg, #ffffff38, #fff0 32%, #fff0 68%, #0000002e);
  box-shadow: inset 0 0.25cqw 0.1cqw #ffffff4d, inset -0.35cqw 0 0.2cqw #0000004d, inset 0 -3cqw 3cqw -2cqw #000000a6;
}
.rail-top,
.rail-front {
  left: 5cqw;
  width: 90cqw;
}
.rail-top {
  bottom: 13.6cqw;
  height: 2.4cqw;
  transform: translateZ(5.4cqw) rotateX(90deg);
  transform-origin: 50% 100%;
  background: linear-gradient(#ffffff40, #ffffff1a), var(--tt-case), var(--tt-texture) center / cover;
}
.rail-front {
  bottom: 11cqw;
  height: 2.6cqw;
  transform: translateZ(5.4cqw);
  background: linear-gradient(#ffffff40, #0000 25%, #0000008c), var(--tt-case), var(--tt-texture) center / cover;
  box-shadow: 0 0.6cqw 1cqw #00000080;
}
</style>
