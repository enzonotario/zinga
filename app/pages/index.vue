<script lang="ts" setup>
import { useResizeObserver } from '@vueuse/core';
import { computed, ref, useTemplateRef, watch } from 'vue';
import LyricsPanelBody from '~/components/Player/LyricsPanelBody.vue';
import LyricsPanelFloatingCard from '~/components/Player/LyricsPanelFloatingCard.vue';
import LyricsPanelFullscreenCard from '~/components/Player/LyricsPanelFullscreenCard.vue';
import LyricsPanelToolbar from '~/components/Player/LyricsPanelToolbar.vue';
import QueueList from '~/components/Queue/QueueList.vue';
import useBottomBar from '~/composables/useBottomBar';
import useLyrics from '~/composables/useLyrics';
import useLyricsFontSize from '~/composables/useLyricsFontSize';
import useLyricsPanelMode from '~/composables/useLyricsPanelMode';
import usePlayer from '~/composables/usePlayer';
import usePlayQueue from '~/composables/usePlayQueue';
import useProviderNavigation from '~/composables/useProviderNavigation';
import useRemoteClient from '~/composables/useRemoteClient';
import { getCurrentProvider } from '~/providers';
import { parsePlaybackSnapshot, remoteLyricsView } from '~/utils/remoteSnapshot';

const { t } = useI18n();

definePageMeta({
  fixedLayout: true,
});
const { currentTrack, hasQueue, progress, playbackPositionSec } = useBottomBar();
const remote = useRemoteClient();
const queue = usePlayQueue();
const player = usePlayer();
const { albumRoute } = useProviderNavigation();
const lyricsState = useLyrics();
const remotePlayback = computed(() => parsePlaybackSnapshot(remote.lastPlaybackState.value));
const remoteLyrics = computed(() => remoteLyricsView(remotePlayback.value.lyrics, Boolean(currentTrack.value)));
const lyricsLoading = computed(() => remote.isRemoteMode.value ? remoteLyrics.value.loading : lyricsState.loading.value);
const lyricsError = computed(() => {
  if (!remote.isRemoteMode.value) return lyricsState.error.value;
  return remoteLyrics.value.missing ? t('lyrics.notFound') : null;
});
const plainLyrics = computed(() => remote.isRemoteMode.value ? remoteLyrics.value.plain : lyricsState.lyrics.value);
const syncedLyrics = computed(() => remote.isRemoteMode.value ? remoteLyrics.value.synced : lyricsState.syncedLyrics.value);
const {
  lyricsFontSizePx,
  lyricsFontMinPx,
  lyricsFontMaxPx,
  bumpLyricsFontSize,
  applyLyricsFontInput,
  registerLyricsWheelScroll,
  lyricsBodyStyle,
} = useLyricsFontSize();
const { lyricsPanelMode } = useLyricsPanelMode();
const provider = getCurrentProvider();
const queueCard = useTemplateRef<{ $el: HTMLElement }>('queueCard');
const queueExpanded = ref(false);
const queueCollapsedHeight = ref(0);
const queueCollapsing = ref(false);
const queueCardHeight = ref(0);
const isPlaying = computed(() => player.isDevicePlaying.value);
const isVinylSpinning = computed(() => (remote.isRemoteMode.value ? remotePlayback.value.state === 'playing' : isPlaying.value));
useResizeObserver(() => queueCard.value?.$el, (entries) => {
  queueCardHeight.value = entries[0]?.contentRect.height ?? 0;
});
const isCurrentVideo = computed(() => player.currentItem.value?.track.isVideo === true);
const currentVideoId = computed(() => {
  if (!isCurrentVideo.value) return null;
  const uri = player.currentItem.value?.track.uri;
  if (!uri?.startsWith('ytm:track:')) return null;
  const id = uri.slice('ytm:track:'.length);
  return /^[\w-]{11}$/.test(id) ? id : null;
});
const tidalAlbum = computed(() => {
  const album = currentTrack.value?.tidalData?.album;
  if (album) {
    if (album.data && album.included) {
      const albumData = {
        ...album.data,
        included: album.included,
      };
      if (album.data.relationships) {
        albumData.relationships = album.data.relationships;
      }
      return albumData;
    }
    if (album.included) {
      return album;
    }
    return album;
  }
  const track = currentTrack.value?.tidalData?.track;
  if (track?.included) {
    const albumRef = track.relationships?.albums?.data?.[0];
    if (albumRef) {
      const albumIncluded = track.included.find(
        (item: any) => item.type === 'albums' && item.id === albumRef.id,
      );
      if (albumIncluded) {
        const artworkInTrackIncluded = track.included.find((item: any) => item.type === 'artworks');
        if (artworkInTrackIncluded) {
          return {
            ...albumIncluded,
            relationships: {
              ...albumIncluded.relationships,
              coverArt: {
                ...(albumIncluded.relationships?.coverArt || {}),
                data: [{ id: artworkInTrackIncluded.id, type: 'artworks' }],
              },
            },
            included: track.included,
          };
        }
        return {
          ...albumIncluded,
          included: track.included,
        };
      }
    }
  }
  return undefined;
});
const tidalArtist = computed(() => {
  const artist = currentTrack.value?.tidalData?.artist;
  if (artist) {
    if (artist.data && artist.included) {
      return {
        ...artist.data,
        included: artist.included,
      };
    }
    if (artist.included) {
      return artist;
    }
    return artist;
  }
  const track = currentTrack.value?.tidalData?.track;
  if (track?.included) {
    const artistRef = track.relationships?.artists?.data?.[0];
    if (artistRef) {
      const artistIncluded = track.included.find(
        (item: any) => item.type === 'artists' && item.id === artistRef.id,
      );
      if (artistIncluded) {
        const artworkInTrackIncluded = track.included.find((item: any) => item.type === 'artworks');
        if (artworkInTrackIncluded) {
          return {
            ...artistIncluded,
            relationships: {
              ...artistIncluded.relationships,
              profileArt: {
                ...(artistIncluded.relationships?.profileArt || {}),
                data: [{ id: artworkInTrackIncluded.id, type: 'artworks' }],
              },
            },
            included: track.included,
          };
        }
        return {
          ...artistIncluded,
          included: track.included,
        };
      }
    }
  }
  return undefined;
});
const albumTitle = computed(() => tidalAlbum.value?.attributes?.title || currentTrack.value?.album);
const albumReleaseDate = computed(() => tidalAlbum.value?.attributes?.releaseDate || (currentTrack.value as any)?.date);
const albumNumberOfItems = computed(() => tidalAlbum.value?.attributes?.numberOfItems);
const tidalTrack = computed(() => currentTrack.value?.tidalData?.track);
const albumInlineCredits = computed(() => {
  const album = tidalAlbum.value?.attributes ?? (tidalAlbum.value as any)?.attributes;
  const trackAttrs = tidalTrack.value?.attributes ?? (tidalTrack.value as any)?.data?.attributes;
  const releaseDate = album?.releaseDate;
  const copyright = trackAttrs?.copyright?.text ?? (trackAttrs?.copyright as string) ?? album?.copyright;
  const mediaTags = album?.mediaTags ?? trackAttrs?.mediaTags ?? [];
  if (!releaseDate && !copyright && mediaTags.length === 0) return null;
  return { releaseDate, copyright, mediaTags: mediaTags.length ? mediaTags : undefined };
});
const trackNumber = computed(() => (currentTrack.value as any)?.trackNumber);
function getQueueCurrentTrackNumber(): number {
  const currentTlid = player.currentItem.value?.tlid;
  return queue.items.value.findIndex((item) => item.tlid === currentTlid) + 1;
}
const vinylTrackCount = computed(() => {
  const queueLength = queue.items.value.length;
  if (hasQueue.value) return queueLength;
  return albumNumberOfItems.value || queueLength;
});
const vinylCurrentTrackNumber = computed(() => {
  if (hasQueue.value) return getQueueCurrentTrackNumber();
  return trackNumber.value || 0;
});
const artistName = computed(() => tidalArtist.value?.attributes?.name || currentTrack.value?.artist);
const asyncAlbumCover = ref<string | null>(null);
const lastLoadedAlbumId = ref<string | null>(null);
function setQueueExpanded(value: boolean) {
  if (value) {
    queueCollapsedHeight.value = queueCard.value?.$el?.offsetHeight ?? 0;
    queueCollapsing.value = false;
    queueExpanded.value = true;
    return;
  }
  if (queueExpanded.value) queueCollapsing.value = true;
}
function finishQueueCollapse(event: AnimationEvent) {
  if (!event.animationName.startsWith('queue-collapse') || !queueCollapsing.value) return;
  queueCollapsing.value = false;
  queueExpanded.value = false;
}
watch(
  () => tidalAlbum.value,
  async (album) => {
    if (!album) {
      asyncAlbumCover.value = null;
      lastLoadedAlbumId.value = null;
      return;
    }
    const albumId = album.id || album.data?.id;
    if (albumId && albumId === lastLoadedAlbumId.value) {
      return;
    }
    if (!albumId) {
      return;
    }
    try {
      const cover = await provider.getAlbumCover(albumId);
      if (cover) {
        asyncAlbumCover.value = cover;
        lastLoadedAlbumId.value = albumId;
      }
    } catch (error) {
      console.warn('Error cargando portada del álbum:', error);
    }
  },
  { immediate: true },
);
const albumCover = computed(() => {
  if (asyncAlbumCover.value) return asyncAlbumCover.value;
  return currentTrack.value?.coverUrl || null;
});
const currentTrackTitle = computed(() => currentTrack.value?.title || '');
const currentTrackArtist = computed(() => currentTrack.value?.artist || '');
const lyricsCurrentTimeSec = playbackPositionSec;
const lyricsToolbarTrackTitle = computed(() => currentTrack.value?.title?.trim() || t('player.noTrack'));
const lyricsIdleNoTrack = computed(() => !currentTrack.value);
const showLyricsPanel = computed(() => lyricsPanelMode.value === 'fullscreen');
const showFloatingLyrics = computed(() => lyricsPanelMode.value === 'floating');
const showDockedLyricsToggle = computed(() => lyricsPanelMode.value === 'docked');
const pageGridClass = computed(() => {
  if (showLyricsPanel.value) {
    return 'flex-1 grid grid-cols-1 md:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_minmax(0,0.9fr)] gap-4 md:min-h-0 md:min-w-0 md:overflow-hidden';
  }
  return 'flex-1 grid grid-cols-1 md:grid-cols-2 gap-4 md:min-h-0 md:min-w-0 md:overflow-hidden';
});
watch(
  () => {
    if (remote.isRemoteMode.value) return '';
    const title = currentTrackTitle.value.trim();
    const artist = currentTrackArtist.value.trim();
    if (!title || !artist) return '';
    return `${title}\0${artist}`;
  },
  async (key) => {
    if (!key || remote.isRemoteMode.value) {
      if (!remote.isRemoteMode.value) lyricsState.clearLyrics();
      return;
    }
    const [title, artist] = key.split('\0');
    await lyricsState.fetchLyrics(title ?? '', artist ?? '');
  },
  { immediate: true },
);
</script>

<template>
  <div class="md:h-full flex flex-col md:overflow-hidden relative">
    <div :class="pageGridClass">
      <div
        v-if="!currentVideoId"
        class="md:min-h-0 min-w-0 flex flex-col justify-center items-center gap-3 px-2 py-2"
      >
        <NowPlayingDisplay
          :cover-url="albumCover || currentTrack?.coverUrl || undefined"
          :alt="albumTitle || currentTrack?.title"
          :title="albumTitle"
          :title-link="albumRoute || undefined"
          class="aspect-[1/1.3] md:aspect-auto md:flex-1"
        />
        <UiTrackCredits
          v-if="albumInlineCredits"
          :inline-credits="albumInlineCredits"
          class="shrink-0"
        />
      </div>
      <div
        class="player-column relative flex flex-col gap-4 md:min-h-0 md:min-w-0 overflow-visible py-2"
        :class="{ 'md:col-span-2': currentVideoId }"
      >
        <div
          v-if="currentVideoId"
          class="hidden md:flex absolute left-0 top-2 w-[calc(50%-0.5rem)] flex-col justify-end gap-1 min-w-0 px-2"
          :style="{ height: `${queueCardHeight}px` }"
        >
          <p class="text-2xl font-semibold truncate">
            {{ currentTrack?.title }}
          </p>
          <p class="text-sm text-muted truncate">
            {{ [currentTrack?.artist, currentTrack?.album].filter(Boolean).join(' · ') }}
          </p>
        </div>
        <UCard
          ref="queueCard"
          class="overflow-hidden flex flex-col z-10"
          :class="[
            queueExpanded
              ? [queueCollapsing ? 'queue-card-collapsing' : 'queue-card-expanded', 'max-h-[80vh] md:absolute md:inset-x-0 md:top-2 md:bottom-2 md:max-h-none md:z-20']
              : currentVideoId ? 'shrink-0 md:max-h-[40%] max-h-[60vh]' : 'shrink-0 md:shrink md:min-h-0 max-h-[60vh] md:max-h-none',
            currentVideoId ? 'md:w-[calc(50%-0.5rem)] md:self-end md:left-auto!' : '',
          ]"
          :style="queueExpanded ? { '--queue-collapsed-height': `${queueCollapsedHeight}px` } : undefined"
          :ui="{ body: 'p-0! flex-1 min-h-0 flex flex-col overflow-hidden' }"
          @animationend="finishQueueCollapse"
        >
          <QueueList
            class="flex-1 min-h-0"
            expandable
            :expanded="queueExpanded && !queueCollapsing"
            @update:expanded="setQueueExpanded"
          />
        </UCard>
        <div
          v-if="queueExpanded"
          class="hidden md:block shrink-0"
          :style="{ height: `${queueCollapsedHeight}px` }"
          aria-hidden="true"
        />
        <PlayerVideoView
          v-if="currentVideoId"
          :video-id="currentVideoId"
          :poster="albumCover || currentTrack?.coverUrl || undefined"
          :playing="isPlaying"
          :position-sec="playbackPositionSec"
          class="flex-1 min-h-[40vh] md:min-h-0"
        />
        <div
          v-else
          class="deck-slot min-w-0 w-full flex items-center justify-center px-1 md:px-2"
        >
          <PlayerVinylPlayer
            :cover-url="albumCover || currentTrack?.coverUrl || undefined"
            :title="albumTitle"
            :artist="artistName"
            :year="albumReleaseDate"
            :is-playing="isVinylSpinning"
            :progress="progress"
            :track-count="vinylTrackCount"
            :current-track-number="vinylCurrentTrackNumber"
            @next="player.next()"
          />
        </div>
      </div>
      <LyricsPanelFullscreenCard v-if="showLyricsPanel">
        <template #header>
          <LyricsPanelToolbar
            :track-title="lyricsToolbarTrackTitle"
            :artist="currentTrackArtist"
            :provider="lyricsState.provider.value ?? null"
            :lyrics-font-size-px="lyricsFontSizePx"
            :lyrics-font-min-px="lyricsFontMinPx"
            :lyrics-font-max-px="lyricsFontMaxPx"
            @bump-font="bumpLyricsFontSize"
            @apply-font-input="applyLyricsFontInput"
          >
            <template #actions>
              <UButton
                icon="i-heroicons-arrows-pointing-in"
                variant="ghost"
                color="neutral"
                size="xs"
                :aria-label="t('player.minimizeLyrics')"
                @click="lyricsPanelMode = 'floating'"
              />
            </template>
          </LyricsPanelToolbar>
        </template>

        <LyricsPanelBody
          :loading="lyricsLoading"
          :error="lyricsError"
          :plain-lyrics="plainLyrics"
          :synced-lrc="syncedLyrics"
          :current-time-sec="lyricsCurrentTimeSec"
          :lyrics-body-style="lyricsBodyStyle"
          :register-lyrics-wheel-scroll="registerLyricsWheelScroll"
          :idle-no-track="lyricsIdleNoTrack"
          layout="fullscreen"
        />
      </LyricsPanelFullscreenCard>
    </div>
    <LyricsPanelFloatingCard v-if="showFloatingLyrics">
      <template #header>
        <LyricsPanelToolbar
          :track-title="lyricsToolbarTrackTitle"
          :artist="currentTrackArtist"
          :provider="lyricsState.provider.value ?? null"
          :lyrics-font-size-px="lyricsFontSizePx"
          :lyrics-font-min-px="lyricsFontMinPx"
          :lyrics-font-max-px="lyricsFontMaxPx"
          @bump-font="bumpLyricsFontSize"
          @apply-font-input="applyLyricsFontInput"
        >
          <template #actions>
            <UButton
              icon="i-heroicons-arrows-pointing-out"
              variant="ghost"
              color="neutral"
              size="xs"
              :aria-label="t('player.expandLyrics')"
              @click="lyricsPanelMode = 'fullscreen'"
            />
            <UButton
              icon="i-heroicons-chevron-down"
              variant="ghost"
              color="neutral"
              size="xs"
              :aria-label="t('player.hideLyrics')"
              @click="lyricsPanelMode = 'docked'"
            />
          </template>
        </LyricsPanelToolbar>
      </template>
      <LyricsPanelBody
        :loading="lyricsLoading"
        :error="lyricsError"
        :plain-lyrics="plainLyrics"
        :synced-lrc="syncedLyrics"
        :current-time-sec="lyricsCurrentTimeSec"
        :lyrics-body-style="lyricsBodyStyle"
        :register-lyrics-wheel-scroll="registerLyricsWheelScroll"
        :idle-no-track="lyricsIdleNoTrack"
        layout="floating"
      />
    </LyricsPanelFloatingCard>
    <UButton
      v-if="showDockedLyricsToggle"
      icon="i-heroicons-musical-note"
      color="neutral"
      variant="soft"
      size="sm"
      class="fixed right-4 bottom-24 md:right-6 md:bottom-24 z-30 shadow-lg"
      :aria-label="t('player.showLyrics')"
      @click="lyricsPanelMode = 'floating'"
    >
      {{ t('lyrics.lyrics') }}
    </UButton>
  </div>
</template>

<style scoped>
.player-column {
  container-type: inline-size;
}

/* The deck keeps the height its width needs and the queue takes the rest. */
.deck-slot {
  flex: 1 0 min(55%, 62cqw, 500px);
}

@media (width < 48rem) {
  .deck-slot {
    flex: none;
    height: 62cqw;
  }
}

.queue-card-expanded {
  animation: queue-expand 280ms ease-out;
}

.queue-card-collapsing {
  animation: queue-collapse 240ms ease-in forwards;
}

@keyframes queue-collapse {
  from {
    clip-path: inset(0 0 0 0 round var(--radius-xl));
  }
  to {
    clip-path: inset(0 0 calc(100% - var(--queue-collapsed-height, 40%)) 0 round var(--radius-xl));
  }
}

@keyframes queue-expand {
  from {
    clip-path: inset(0 0 calc(100% - var(--queue-collapsed-height, 40%)) 0 round var(--radius-xl));
  }
  to {
    clip-path: inset(0 0 0 0 round var(--radius-xl));
  }
}
</style>
