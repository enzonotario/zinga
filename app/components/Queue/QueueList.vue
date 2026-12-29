<script lang="ts" setup>
import type { AccordionItem } from '@nuxt/ui';
import type { NormalizedCredit } from '~/providers/types';
import { useResizeObserver } from '@vueuse/core';
import { computed, nextTick, ref, watch } from 'vue';
import useBottomBar from '~/composables/useBottomBar';
import usePlayer from '~/composables/usePlayer';
import usePlayQueue from '~/composables/usePlayQueue';
import useProvider from '~/composables/useProvider';
import useQueueProgress from '~/composables/useQueueProgress';
import useTidalArtwork from '~/composables/useTidalArtwork';
import useTidalAuth from '~/composables/useTidalAuth';
import { extractTidalIdsFromUri } from '~/utils/tidal';
import { fetchTidalMetadata } from '~/utils/tidalMetadata';
import { formatTime } from '~/utils/time';

interface Props {
  compact?: boolean
  maxItems?: number
  expandable?: boolean
  expanded?: boolean
}
interface Emits {
  (e: 'update:expanded', value: boolean): void
}
const props = withDefaults(defineProps<Props>(), {
  compact: false,
  maxItems: 0,
  expandable: false,
  expanded: false,
});
const emit = defineEmits<Emits>();
const { t } = useI18n();
const queue = usePlayQueue();
const {
  totalDuration,
  progressPercentage,
  formattedRemainingDuration,
} = useQueueProgress();
useBottomBar();
const player = usePlayer();
const provider = useProvider();
const tidalArtwork = useTidalArtwork();
const tidalAuth = useTidalAuth();
const scrollContainer = ref<HTMLElement | null>(null);
const queueContent = ref<HTMLElement | null>(null);
const openedTrack = ref<string | undefined>(undefined);
interface TrackCreditsData {
  loading: boolean
  inlineCredits?: {
    releaseDate?: string
    copyright?: string
    isrc?: string
    mediaTags?: string[]
  }
  creditsByRole?: Record<string, string[]>
}
const trackCreditsByTlid = ref<Record<string, TrackCreditsData>>({});
function groupCreditsByRole(credits: NormalizedCredit[]): Record<string, string[]> {
  const grouped: Record<string, string[]> = {};
  for (const credit of credits) {
    const role = credit.role || t('artist.other');
    if (!grouped[role]) grouped[role] = [];
    if (credit.name && !grouped[role].includes(credit.name)) {
      grouped[role].push(credit.name);
    }
  }
  return grouped;
}
async function loadTrackCredits(tlid: number, uri: string) {
  const key = String(tlid);
  if (trackCreditsByTlid.value[key]) return;
  trackCreditsByTlid.value[key] = { loading: true };
  trackCreditsByTlid.value = { ...trackCreditsByTlid.value };
  const { trackId } = extractTidalIdsFromUri(uri);
  try {
    const [metadata, credits] = await Promise.all([
      fetchTidalMetadata(uri, tidalArtwork, tidalAuth),
      trackId ? provider.getTrackCredits(trackId) : Promise.resolve([]),
    ]);
    const trackData = metadata?.track;
    const attrs = trackData?.attributes ?? (trackData as any)?.attributes;
    const releaseDate = attrs?.releaseDate ?? metadata?.album?.data?.attributes?.releaseDate ?? (metadata?.album as any)?.attributes?.releaseDate;
    const copyright = attrs?.copyright?.text ?? (attrs?.copyright as string);
    const isrc = attrs?.isrc;
    const mediaTags = attrs?.mediaTags ?? [];
    trackCreditsByTlid.value[key] = {
      loading: false,
      inlineCredits: (releaseDate || copyright || isrc || mediaTags.length > 0)
        ? { releaseDate, copyright, isrc, mediaTags }
        : undefined,
      creditsByRole: credits.length > 0 ? groupCreditsByRole(credits) : undefined,
    };
  } catch (err) {
    console.error('Error loading track credits:', err);
    trackCreditsByTlid.value[key] = { loading: false };
  }
  trackCreditsByTlid.value = { ...trackCreditsByTlid.value };
}
function getTrackCreditsForItem(item: any): TrackCreditsData | undefined {
  return trackCreditsByTlid.value[item.value];
}
const currentTrackTlid = computed(() => player.currentItem.value?.tlid);
const pinnedTrack = computed(() => props.compact || currentTrackTlid.value === undefined ? undefined : String(currentTrackTlid.value));
const expandedTracks = computed<string[]>({
  get: () => [pinnedTrack.value, openedTrack.value].filter((value) => value !== undefined),
  set: (values) => {
    openedTrack.value = values.filter((value) => value !== pinnedTrack.value).at(-1);
  },
});
const displayedTracks = computed(() => {
  const tracks = queue.items.value;
  return props.maxItems > 0 && tracks.length > props.maxItems ? tracks.slice(0, props.maxItems) : tracks;
});
const validTracksCount = computed(() => queue.items.value.length);
const hasMoreTracks = computed(() => props.maxItems > 0 && validTracksCount.value > props.maxItems);
const remainingTracksCount = computed(() => props.maxItems > 0 ? validTracksCount.value - props.maxItems : 0);
const hasMixedCovers = computed(() => new Set(displayedTracks.value.map((item) => item.track.coverUrl)).size > 1);
const currentIndex = computed(() => displayedTracks.value.findIndex((item) => item.tlid === currentTrackTlid.value));
const accordionItems = computed<AccordionItem[]>(() => {
  return displayedTracks.value.map((tlTrack: any, index: number) => {
    const isCurrentTrack = currentTrackTlid.value === tlTrack.tlid;
    return {
      value: String(tlTrack.tlid),
      label: tlTrack.track?.name || t('player.unknownTrack'),
      icon: isCurrentTrack ? (player.isPlaying.value ? 'i-heroicons-play-solid' : 'i-heroicons-pause-solid') : undefined,
      tlTrack,
      index,
      artistName: tlTrack.track?.artists?.map((a: any) => a.name).join(', ') || t('player.unknownArtist'),
      duration: tlTrack.track?.length ? formatTime(tlTrack.track.length / 1000) : '--:--',
      isCurrentTrack,
      isPlayed: index < currentIndex.value,
      ui: isCurrentTrack && !props.compact ? { trigger: 'cursor-default', trailingIcon: 'invisible' } : undefined,
    };
  });
});
watch(openedTrack, (newValue) => {
  if (!newValue) return;
  const item = accordionItems.value.find((i: any) => i.value === newValue);
  const uri = item?.tlTrack?.track?.uri;
  if (item?.tlTrack && uri) loadTrackCredits(item.tlTrack.tlid, uri);
});
watch(displayedTracks, (tracks) => {
  for (const tlTrack of tracks as any[]) {
    const uri = tlTrack?.track?.uri;
    if (uri && tlTrack?.tlid !== undefined) loadTrackCredits(tlTrack.tlid, uri);
  }
}, { immediate: true });
watch(pinnedTrack, (value) => {
  if (openedTrack.value === value) openedTrack.value = undefined;
});
const FOLLOW_MS = 800;
let followUntil = 0;
async function scrollToCurrentTrack() {
  await nextTick();
  const container = scrollContainer.value;
  const item = container?.querySelector('[data-current]')?.closest<HTMLElement>('[data-slot="item"]');
  if (!container || !item) return;
  const offset = item.getBoundingClientRect().top - container.getBoundingClientRect().top;
  const centered = Math.max(0, (container.clientHeight - item.offsetHeight) / 2);
  container.scrollTo({ top: container.scrollTop + offset - centered });
}
function followCurrentTrack() {
  followUntil = performance.now() + FOLLOW_MS;
  scrollToCurrentTrack();
}
const currentCreditsLoading = computed(() => trackCreditsByTlid.value[String(currentTrackTlid.value)]?.loading);
watch([currentTrackTlid, currentCreditsLoading], followCurrentTrack, { flush: 'post' });
useResizeObserver(scrollContainer, scrollToCurrentTrack);
// Rows opening and closing on a track change keep moving the current one until they settle.
useResizeObserver(queueContent, () => {
  if (performance.now() < followUntil) scrollToCurrentTrack();
});
async function playTrack(tlid: number) {
  try {
    await player.playTlid(tlid);
  } catch (err) {
    console.error('Error playing track:', err);
  }
}
function removeTrack(tlid: number) {
  queue.remove(tlid);
}
async function clearQueue() {
  try {
    await player.clear();
  } catch (err) {
    console.error('Error clearing queue:', err);
  }
}
</script>

<template>
  <div class="queue-list h-full flex flex-col overflow-hidden min-w-0">
    <div v-if="!displayedTracks.length" class="text-center py-8 text-muted flex flex-col items-center gap-2">
      <UIcon name="i-heroicons-queue-list" class="w-12 h-12 opacity-50" />
      <p>{{ $t('queue.empty') }}</p>
    </div>
    <div v-else class="flex flex-col h-full overflow-hidden">
      <div v-if="!compact" class="shrink-0">
        <div class="flex items-center justify-between gap-2 py-1.5 pl-4 pr-2">
          <p class="min-w-0 truncate text-sm">
            <span class="font-semibold">{{ $t('pages.queue.songCount', { count: validTracksCount }) }}</span>
            <span v-if="totalDuration > 0" class="text-muted tabular-nums">
              · {{ $t('pages.queue.remaining', { time: formattedRemainingDuration }) }}
            </span>
          </p>
          <div class="flex shrink-0 items-center gap-1">
            <UButton
              :aria-label="$t('pages.queue.clearQueue')"
              :title="$t('pages.queue.clearQueue')"
              icon="i-heroicons-trash"
              size="xs"
              variant="ghost"
              color="error"
              @click="clearQueue"
            />
            <UButton
              v-if="expandable"
              :icon="expanded ? 'i-heroicons-arrows-pointing-in' : 'i-heroicons-arrows-pointing-out'"
              :aria-label="expanded ? $t('pages.queue.collapse') : $t('pages.queue.expand')"
              size="xs"
              variant="ghost"
              color="neutral"
              @click="emit('update:expanded', !expanded)"
            />
          </div>
        </div>
        <UProgress
          v-if="totalDuration > 0"
          v-model="progressPercentage"
          size="2xs"
        />
      </div>
      <div
        ref="scrollContainer"
        class="overflow-y-auto overflow-x-hidden flex-1 scroll-smooth"
      >
        <div ref="queueContent">
          <UAccordion
            v-model="expandedTracks"
            type="multiple"
            :items="accordionItems"
            :unmount-on-hide="false"
            :ui="{
              root: 'overflow-hidden',
              item: compact ? undefined : 'border-b-0 md:py-0',
              trigger: compact ? 'py-2 px-1 overflow-hidden' : 'gap-2 py-1.5 pl-2 pr-3 overflow-hidden hover:bg-elevated/50',
              label: 'w-full min-w-0 overflow-hidden',
            }"
          >
            <template #leading="{ item }">
              <div class="w-6 text-center shrink-0">
                <UIcon
                  v-if="(item as any).isCurrentTrack && player.isPlaying.value"
                  name="i-heroicons-play-solid"
                  class="w-4 h-4 text-primary animate-pulse"
                />
                <UIcon
                  v-else-if="(item as any).isCurrentTrack && player.isPaused.value"
                  name="i-heroicons-pause-solid"
                  class="w-4 h-4 text-primary"
                />
                <span v-else class="text-sm text-muted">
                  {{ (item as any).index + 1 }}
                </span>
              </div>
            </template>
            <template #default="{ item }">
              <div
                class="flex items-center gap-3 flex-1 min-w-0"
                :class="{ 'opacity-55': !compact && (item as any).isPlayed }"
                :data-current="(item as any).isCurrentTrack || undefined"
              >
                <img
                  v-if="!compact && hasMixedCovers && (item as any).tlTrack.track.coverUrl"
                  :src="(item as any).tlTrack.track.coverUrl"
                  alt=""
                  loading="lazy"
                  class="size-9 shrink-0 rounded object-cover"
                >
                <div class="flex-1 min-w-0">
                  <div
                    class="font-medium truncate text-sm" :class="[
                      (item as any).isCurrentTrack ? 'text-primary' : '',
                    ]"
                  >
                    <UiMarquee v-if="(item as any).isCurrentTrack">
                      {{ item.label }}
                    </UiMarquee>
                    <template v-else>
                      {{ item.label }}
                    </template>
                  </div>
                  <div v-if="!compact" class="text-xs text-muted truncate">
                    <template v-if="getTrackCreditsForItem((item as any))?.loading">
                      <USkeleton class="h-3 w-20 inline-block" />
                    </template>
                    <template v-else-if="getTrackCreditsForItem((item as any))?.creditsByRole?.Composer?.length">
                      {{ getTrackCreditsForItem((item as any))?.creditsByRole?.Composer?.join(', ') }}
                    </template>
                    <span v-else>{{ (item as any).artistName }}</span>
                  </div>
                </div>
                <span class="shrink-0 text-xs text-muted tabular-nums">
                  {{ (item as any).duration }}
                </span>
              </div>
            </template>
            <template #body="{ item }">
              <div class="px-3 space-y-3 overflow-hidden">
                <UiTrackCredits
                  v-if="!compact"
                  :loading="!getTrackCreditsForItem((item as any)) || getTrackCreditsForItem((item as any))?.loading"
                  :credits-by-role="getTrackCreditsForItem((item as any))?.creditsByRole"
                />
                <div class="flex items-center gap-2 flex-wrap">
                  <UButton
                    v-if="!(item as any).isCurrentTrack"
                    icon="i-heroicons-play"
                    :label="compact ? undefined : $t('queue.play')"
                    size="xs"
                    @click="playTrack((item as any).tlTrack.tlid)"
                  />
                  <UButton
                    v-else
                    icon="i-heroicons-speaker-wave"
                    :label="compact ? undefined : $t('queue.playing')"
                    size="xs"
                    variant="soft"
                    disabled
                  />
                  <UButton
                    icon="i-heroicons-trash"
                    :label="compact ? undefined : $t('queue.remove')"
                    size="xs"
                    color="error"
                    variant="ghost"
                    @click="removeTrack((item as any).tlTrack.tlid)"
                  />
                </div>
              </div>
            </template>
          </UAccordion>
        </div>
      </div>
    </div>
    <div v-if="hasMoreTracks" class="text-center py-2 text-sm text-muted">
      {{ $t('common.more', { count: remainingTracksCount }) }}
    </div>
  </div>
</template>
