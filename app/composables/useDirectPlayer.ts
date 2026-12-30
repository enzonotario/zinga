import type { ComputedRef, Ref } from 'vue';
import type { RendererStatus } from './useLocalRenderer';
import type { PreparedSource, StreamFormat, StreamSource } from '~/utils/directStream';
import type { GaplessPlace, GaplessSpan } from '~/utils/gapless';
import type { QueueItem } from '~/utils/playQueue';
import type { AttachTarget, GaplessSessionInfo } from '~/utils/rendererAttach';
import { invoke } from '@tauri-apps/api/core';
import { computed, effectScope, ref, shallowRef, watch } from 'vue';
import { buildStreamUrl, getStreamSource, parseStreamUri } from '~/utils/directStream';
import { gaplessUrl, isGaplessUrl, locateGaplessTrack } from '~/utils/gapless';
import { gaplessSessionId, resolveAttachTarget } from '~/utils/rendererAttach';
import { canProbeSelfHeal, isStopConfirmed, selfHealTarget } from '~/utils/rendererHealth';
import { timeToSeconds } from '~/utils/time';
import useDevices, { isSelectedDeviceGoneError, LOCAL_DEVICE_ID } from './useDevices';
import useLocalRenderer from './useLocalRenderer';
import usePlayQueue from './usePlayQueue';
import useUpnpPlayer from './useUpnpPlayer';

interface DirectTrackMeta {
  title: string
  artist?: string
  album?: string
  durationSec?: number
  mime?: string
}

interface RendererAdapter {
  status: ComputedRef<RendererStatus>
  tick: Ref<number>
  play: (deviceId: string, uri: string, meta: DirectTrackMeta, trackUri?: string) => Promise<void>
  setNext: (deviceId: string, uri: string | null, meta: DirectTrackMeta | null, trackUri?: string | null) => Promise<void>
  pause: (deviceId: string) => Promise<void>
  resume: (deviceId: string) => Promise<void>
  stop: (deviceId: string) => Promise<void>
  release: (deviceId: string) => void
  ensurePolling: (deviceId: string) => void
  refresh: (deviceId: string) => Promise<boolean>
}

export type PlaybackState = 'playing' | 'paused' | 'stopped';

const DIRECT_START_TIMEOUT_MS = 15000;
const NATURAL_END_MARGIN_SEC = 3;
const GAPLESS_SWITCH_GRACE_MS = 500;
const FORMAT_MIME: Record<StreamFormat, string> = { flac: 'audio/flac', mp3: 'audio/mpeg' };
const FLAC_MIMES = ['audio/flac', 'audio/x-flac'];
const PAUSED_STATES = ['PAUSED_PLAYBACK', 'PAUSED'];

const directDeviceId = ref<string | null>(null);
const playingTlid = ref<number | null>(null);
const playingItemCache = shallowRef<QueueItem | null>(null);
const startOffsetSec = ref(0);
const anchorAt = ref(Number.POSITIVE_INFINITY);
const pending = ref<{ tlid: number, startSec: number, acked: boolean } | null>(null);
const pausedAtSec = ref<number | null>(null);
const stopAfterCurrent = ref(false);
const lastError = ref<string | null>(null);
let lastRelSec = -1;
let lastTrackUri = '';
let nextQueuedTlid: number | null | undefined;
let stoppedSince: number | null = null;
let userStoppedAt: number | null = null;
let seekedWhilePaused = false;
let selfHealInFlight = false;
let gaplessSession: { id: string, tracks: GaplessSpan[] } | null = null;
let baseUrl: string | null = null;
let watchersRegistered = false;
let startRequestId = 0;
let currentIndexHint = -1;
const deviceFormats = new Map<string, StreamFormat>();

function buildMeta(item: QueueItem, format: StreamFormat): DirectTrackMeta {
  const track = item.track;
  return {
    title: track.name || 'Unknown',
    artist: track.artists?.[0]?.name,
    album: track.album?.name,
    durationSec: track.length ? track.length / 1000 : undefined,
    mime: FORMAT_MIME[format],
  };
}

function hasStreamSource(item?: QueueItem) {
  return getStreamSource(item?.track.uri) != null;
}

function findPlayable(list: QueueItem[], fromIndex: number, step: 1 | -1) {
  for (let index = fromIndex; index >= 0 && index < list.length; index += step) {
    if (hasStreamSource(list[index])) return list[index];
  }
  return undefined;
}

async function getBaseUrl() {
  baseUrl ??= await invoke<string>('direct_stream_base_url');
  return baseUrl;
}

async function playbackTarget(deviceId: string, tlid: number, prepared: PreparedSource, startSec: number, format: StreamFormat, base: string) {
  const trackUri = buildStreamUrl(base, tlid, prepared, startSec, format);
  if (deviceId !== LOCAL_DEVICE_ID || startSec > 0 || prepared.kind === 'ytm') {
    return { playUri: trackUri, trackUri };
  }
  try {
    const playUri = await invoke<string>('direct_player_uri', prepared.kind === 'tidal'
      ? { kind: 'tidal', id: prepared.id }
      : { kind: 'file', id: prepared.token });
    return { playUri, trackUri };
  } catch (err) {
    console.warn('Native playback URI unavailable:', err);
    return { playUri: trackUri, trackUri };
  }
}

function playableTail(items: QueueItem[], startTlid: number) {
  const index = items.findIndex((item) => item.tlid === startTlid);
  const tail = index >= 0 ? items.slice(index) : [];
  return tail.filter((item) => hasStreamSource(item) && !!item.track.length);
}

async function gaplessRequests(items: QueueItem[]) {
  const tracks = [];
  for (const item of items) {
    const source = getStreamSource(item.track.uri);
    const durationMs = item.track.length;
    if (!source || !durationMs) continue;
    if (source.kind === 'ytm') return [];
    if (source.kind === 'file') {
      const prepared = await prepareSource(source);
      if (prepared.kind !== 'file') continue;
      tracks.push({ tlid: item.tlid, kind: 'file' as const, id: prepared.token, durationMs });
    } else {
      tracks.push({ tlid: item.tlid, kind: 'tidal' as const, id: source.id, durationMs });
    }
  }
  return tracks;
}

function closeGapless(id?: string) {
  if (!id) return;
  void invoke('direct_gapless_close', { id }).catch((err) => console.error('Gapless close error:', err));
}

async function warmStream(prepared: PreparedSource, format: StreamFormat) {
  if (prepared.kind === 'ytm') {
    await invoke('ytm_prepare_stream', { videoId: prepared.id });
    return;
  }
  const trackId = prepared.kind === 'tidal' ? prepared.id : prepared.token;
  await invoke('direct_warm_stream', { trackId, format });
}

async function prepareSource(source: StreamSource): Promise<PreparedSource> {
  if (source.kind === 'tidal') {
    await invoke('tidal_prepare_stream', { trackId: source.id });
    return source;
  }
  if (source.kind === 'ytm') {
    const durationSec = await invoke<number | null>('ytm_prepare_stream', { videoId: source.id });
    if (durationSec) usePlayQueue().setLength(`ytm:track:${source.id}`, durationSec * 1000);
    return source;
  }
  const token = await invoke<string>('direct_register_file', { path: source.path });
  return { kind: 'file', token };
}

async function getStreamFormat(deviceId: string): Promise<StreamFormat> {
  if (deviceId === LOCAL_DEVICE_ID) return 'flac';
  const cached = deviceFormats.get(deviceId);
  if (cached) return cached;
  try {
    const protocols = await invoke<string[]>('upnp_get_sink_protocols', { deviceId });
    const format = protocols.some((protocol) => FLAC_MIMES.some((mime) => protocol.includes(mime))) ? 'flac' : 'mp3';
    deviceFormats.set(deviceId, format);
    return format;
  } catch (err) {
    console.warn('Failed to read renderer protocols, assuming FLAC:', err);
    return 'flac';
  }
}

export default function useDirectPlayer() {
  const queue = usePlayQueue();
  const upnp = useUpnpPlayer();
  const local = useLocalRenderer();

  const devices = useDevices();
  const { t } = useI18n();
  const upnpAdapter: RendererAdapter = {
    status: computed(() => ({
      state: upnp.currentUpnpState.value.trim().toUpperCase(),
      trackUri: upnp.positionInfo.value.trackUri ?? '',
      positionSec: timeToSeconds(upnp.positionInfo.value.relTime),
    })),
    tick: upnp.uiTick,
    play: async (deviceId, uri, meta) => {
      try {
        await invoke('upnp_play_direct', { deviceId, uri, meta });
      } catch (err) {
        const message = err instanceof Error ? err.message : String(err);
        if (isSelectedDeviceGoneError(message)) {
          await devices.recoverSelectedDevice(t('devices.deviceUnreachable'));
        }
        throw err;
      }
    },
    setNext: async (deviceId, uri, meta) => {
      await invoke('upnp_set_next_direct', { deviceId, uri: uri ?? '', meta });
    },
    pause: async (deviceId) => {
      await upnp.pause(deviceId);
    },
    resume: async (deviceId) => {
      await invoke('upnp_resume', { deviceId });
    },
    stop: async (deviceId) => {
      await upnp.stop(deviceId);
    },
    release: (deviceId) => upnp.releaseSession(deviceId),
    ensurePolling: (deviceId) => upnp.ensureStatusPolling(deviceId),
    refresh: (deviceId) => upnp.refreshStatus(deviceId),
  };

  const localAdapter: RendererAdapter = {
    status: computed(() => local.status.value),
    tick: local.tick,
    play: (_deviceId, uri, _meta, trackUri) => local.play(uri, trackUri ?? uri),
    setNext: (_deviceId, uri, _meta, trackUri) => local.setNext(uri, trackUri ?? uri),
    pause: () => local.pause(),
    resume: () => local.resume(),
    stop: () => local.stop(),
    release: () => local.release(),
    ensurePolling: () => local.ensurePolling(),
    refresh: () => local.freshStatus(),
  };

  function adapterFor(deviceId: string | null) {
    return deviceId === LOCAL_DEVICE_ID ? localAdapter : upnpAdapter;
  }

  function adapter() {
    return adapterFor(directDeviceId.value);
  }

  const isActive = computed(() => directDeviceId.value != null);
  const isPaused = computed(() => pausedAtSec.value != null);
  const isDevicePlaying = computed(() =>
    isActive.value && !pending.value && !isPaused.value && adapter().status.value.state === 'PLAYING',
  );
  const state = computed<PlaybackState>(() => {
    if (!isActive.value) return 'stopped';
    return isPaused.value ? 'paused' : 'playing';
  });

  const positionSec = computed(() => {
    if (!isActive.value) return 0;
    if (pending.value) return pending.value.startSec;
    if (pausedAtSec.value != null) return pausedAtSec.value;
    const renderer = adapter();
    const status = renderer.status.value;
    if (status.state === 'PLAYING' && Number.isFinite(anchorAt.value)) {
      void renderer.tick.value;
      return trackPosition(startOffsetSec.value + (performance.now() - anchorAt.value) / 1000);
    }
    const parsed = parseStreamUri(status.trackUri);
    const matchesCurrent = parsed?.tlid === playingTlid.value
      && Math.abs(parsed.startSec - startOffsetSec.value) < 0.01;
    if (!matchesCurrent) return trackPosition(startOffsetSec.value);
    return trackPosition(startOffsetSec.value + status.positionSec);
  });

  function trackPosition(absolute: number) {
    if (!gaplessSession) return absolute;
    return locateGaplessTrack(gaplessSession.tracks, absolute)?.offsetSec ?? 0;
  }

  function findItem(tlid: number | null) {
    if (tlid == null) return undefined;
    return queue.items.value.find((item) => item.tlid === tlid);
  }

  const playingItem = computed(() => {
    if (!isActive.value) return null;
    return findItem(playingTlid.value) ?? playingItemCache.value;
  });

  function resolveCurrentIndex() {
    const index = queue.items.value.findIndex((item) => item.tlid === playingTlid.value);
    const item = queue.items.value[index];
    if (item) {
      currentIndexHint = index;
      playingItemCache.value = item;
    }
    return index;
  }

  function getNextItem() {
    const list = queue.items.value;
    const index = resolveCurrentIndex();
    if (index >= 0) return findPlayable(list, index + 1, 1);
    return currentIndexHint >= 0 ? findPlayable(list, currentIndexHint, 1) : undefined;
  }

  function getPreviousItem() {
    const list = queue.items.value;
    const index = resolveCurrentIndex();
    if (index >= 0) return findPlayable(list, index - 1, -1) ?? list[index];
    return findPlayable(list, currentIndexHint - 1, -1) ?? findPlayable(list, 0, 1);
  }

  function endSession() {
    startRequestId++;
    directDeviceId.value = null;
    playingTlid.value = null;
    playingItemCache.value = null;
    pending.value = null;
    pausedAtSec.value = null;
    stopAfterCurrent.value = false;
    anchorAt.value = Number.POSITIVE_INFINITY;
    lastTrackUri = '';
    lastRelSec = -1;
    nextQueuedTlid = undefined;
    stoppedSince = null;
    gaplessSession = null;
    currentIndexHint = -1;
  }

  // silent: the renderer already stopped on its own, so only the local session ends. The gapless session is left
  // to the server's idle reaper, which keeps it available for a re-attach if the renderer is in fact still reading it.
  async function stop(options: { silent?: boolean } = {}) {
    const deviceId = directDeviceId.value;
    const sessionId = gaplessSession?.id;
    endSession();
    if (options.silent === true) {
      if (deviceId) adapterFor(deviceId).release(deviceId);
      return;
    }
    userStoppedAt = performance.now();
    closeGapless(sessionId);
    if (!deviceId) return;
    try {
      await adapterFor(deviceId).stop(deviceId);
    } catch (err) {
      console.error('Renderer stop error:', err);
    }
  }

  function fail(err: unknown) {
    console.error('Direct playback error:', err);
    lastError.value = err instanceof Error ? err.message : String(err);
    stop().catch((stopErr) => console.error('Direct playback stop error:', stopErr));
  }

  async function appendGapless() {
    const session = gaplessSession;
    if (!session) return;
    const known = new Set(session.tracks.map((track) => track.tlid));
    const extra = queue.items.value.filter((item) => !known.has(item.tlid) && hasStreamSource(item) && item.track.length);
    if (!extra.length) return;
    try {
      const tracks = await gaplessRequests(extra);
      if (!tracks.length || gaplessSession?.id !== session.id) return;
      await invoke('direct_gapless_append', { id: session.id, tracks });
      session.tracks.push(...tracks.map((track) => ({ tlid: track.tlid, durationSec: track.durationMs / 1000 })));
    } catch (err) {
      console.warn('Gapless append failed:', err);
    }
  }

  function sameTlidList(left: number[], right: number[]) {
    return left.length === right.length && left.every((tlid, index) => tlid === right[index]);
  }

  function isAppendOnly(actual: number[], expected: number[]) {
    return expected.length >= actual.length && actual.every((tlid, index) => tlid === expected[index]);
  }

  async function reconcileGaplessQueue() {
    const session = gaplessSession;
    if (!session || !isActive.value || pending.value) return;

    const currentTlid = playingTlid.value;
    if (currentTlid == null) return;

    if (!queue.items.value.some((item) => item.tlid === currentTlid)) {
      const next = queue.currentItem.value ?? queue.items.value[0];
      if (!next) {
        await stop();
        return;
      }
      await restartAt(next, 0);
      return;
    }

    const from = session.tracks.findIndex((track) => track.tlid === currentTlid);
    if (from < 0) return;
    const actual = session.tracks.slice(from).map((track) => track.tlid);
    const expected = playableTail(queue.items.value, currentTlid).map((item) => item.tlid);
    if (sameTlidList(actual, expected)) return;
    if (isAppendOnly(actual, expected)) {
      await appendGapless();
    }
    // Any other edit only affects upcoming tracks: syncGapless leaves the stream when it reaches the first stale one
  }

  function nextGaplessItem() {
    return playableTail(queue.items.value, playingTlid.value ?? -1)[1] ?? getNextItem();
  }

  function followsQueue(session: { tracks: GaplessSpan[] }, place: GaplessPlace) {
    if (!findItem(place.tlid)) return false;
    const isAdjacent = session.tracks[place.index - 1]?.tlid === playingTlid.value;
    return !isAdjacent || nextGaplessItem()?.tlid === place.tlid;
  }

  async function queueNext() {
    if (gaplessSession) {
      await appendGapless();
      return;
    }
    const deviceId = directDeviceId.value;
    if (!deviceId) return;
    const renderer = adapterFor(deviceId);
    const currentSource = getStreamSource(playingItem.value?.track?.uri);
    const next = stopAfterCurrent.value ? undefined : getNextItem();
    const nextSource = getStreamSource(next?.track.uri);
    // YTM HTTP progressive streams fire GStreamer about-to-finish far too early.
    if (currentSource?.kind === 'ytm' || nextSource?.kind === 'ytm') {
      if (nextQueuedTlid != null) {
        nextQueuedTlid = undefined;
        try {
          await renderer.setNext(deviceId, null, null);
        } catch (err) {
          console.error('Direct playback clear next error:', err);
        }
      }
      return;
    }
    const targetTlid = next && nextSource ? next.tlid : null;
    if (targetTlid === nextQueuedTlid) return;
    nextQueuedTlid = targetTlid;
    try {
      if (!next || !nextSource) {
        await renderer.setNext(deviceId, null, null);
        return;
      }
      const [prepared, format, base] = await Promise.all([
        prepareSource(nextSource),
        getStreamFormat(deviceId),
        getBaseUrl(),
      ]);
      if (directDeviceId.value !== deviceId || nextQueuedTlid !== targetTlid) return;
      const target = await playbackTarget(deviceId, next.tlid, prepared, 0, format, base);
      if (directDeviceId.value !== deviceId || nextQueuedTlid !== targetTlid) return;
      if (target.playUri === target.trackUri) {
        try {
          await warmStream(prepared, format);
        } catch (err) {
          console.warn('Direct playback warm failed:', err);
        }
        if (directDeviceId.value !== deviceId || nextQueuedTlid !== targetTlid) return;
      }
      await renderer.setNext(deviceId, target.playUri, buildMeta(next, format), target.trackUri);
    } catch (err) {
      if (nextQueuedTlid === targetTlid) nextQueuedTlid = undefined;
      console.error('Direct playback next track error:', err);
    }
  }

  // Advancing to the next track at a natural end happens right away; anything that ends the session waits until
  // STOPPED has been confirmed, so a transient reading never detaches the engine from a renderer that keeps playing.
  function handleDeviceStopped(observedAt: number, confirmed: boolean) {
    const lengthMs = playingItem.value?.track.length;
    // Renderers often reset their position once stopped, so the anchored clock is the better end-of-track signal
    const clockSec = Number.isFinite(anchorAt.value)
      ? startOffsetSec.value + (observedAt - anchorAt.value) / 1000
      : 0;
    const endedNaturally = !!lengthMs
      && Math.max(positionSec.value, clockSec) >= lengthMs / 1000 - NATURAL_END_MARGIN_SEC;
    const nextItem = endedNaturally ? getNextItem() : undefined;
    if (nextItem && !stopAfterCurrent.value) {
      void restartAt(nextItem, 0);
      return true;
    }
    if (!confirmed) return false;
    if (nextItem) {
      queue.setCurrent(nextItem.tlid);
      void stop({ silent: true });
      return true;
    }
    void stop({ silent: true });
    if (endedNaturally) queue.clear();
    return true;
  }

  function syncGapless(rendererState: string, trackUri: string, rel: number, now: number) {
    const session = gaplessSession;
    if (!session) return;
    const request = pending.value;
    if (request) {
      // Right after a restart the renderer can still report the session it is leaving
      const reportedSession = gaplessSessionId(trackUri);
      const isPreviousStream = reportedSession != null && reportedSession !== session.id;
      if (!request.acked || rendererState !== 'PLAYING' || isPreviousStream) return;
      pending.value = null;
    }
    if (pausedAtSec.value != null) return;
    if (rendererState === 'STOPPED') {
      stoppedSince ??= now;
      const absolute = Number.isFinite(anchorAt.value)
        ? startOffsetSec.value + (stoppedSince - anchorAt.value) / 1000
        : 0;
      const total = session.tracks.reduce((sum, track) => sum + track.durationSec, 0);
      const endedNaturally = absolute >= total - NATURAL_END_MARGIN_SEC;
      // Tracks added after the stream was fully encoded are in the queue but not in the session
      const nextItem = endedNaturally ? nextGaplessItem() : undefined;
      if (nextItem && !stopAfterCurrent.value) {
        void restartAt(nextItem, 0);
        return;
      }
      if (!isStopConfirmed(stoppedSince, now)) return;
      stoppedSince = null;
      if (nextItem) queue.setCurrent(nextItem.tlid);
      else if (endedNaturally) queue.clear();
      void stop({ silent: true });
      return;
    }
    stoppedSince = null;
    if (rendererState === 'PLAYING' && rel !== lastRelSec && rel > 0) {
      anchorAt.value = Math.min(anchorAt.value, now - rel * 1000);
    }
    lastRelSec = rel;
    const absolute = Number.isFinite(anchorAt.value)
      ? startOffsetSec.value + (now - anchorAt.value) / 1000
      : rel;
    const place = locateGaplessTrack(session.tracks, absolute);
    if (!place || place.tlid === playingTlid.value) return;
    if (stopAfterCurrent.value) {
      void stop();
      return;
    }
    if (!followsQueue(session, place)) {
      const nextItem = nextGaplessItem();
      if (nextItem) {
        void restartAt(nextItem, 0);
        return;
      }
      void stop();
      queue.clear();
      return;
    }
    playingTlid.value = place.tlid;
    playingItemCache.value = findItem(place.tlid) ?? null;
    queue.setCurrent(place.tlid);
    resolveCurrentIndex();
  }

  function syncFromDevice() {
    if (!isActive.value) return;
    const { state: rendererState, trackUri, positionSec: rel } = adapter().status.value;
    const parsed = parseStreamUri(trackUri);
    const now = performance.now();

    if (gaplessSession && (isGaplessUrl(trackUri, gaplessSession.id) || rendererState === 'PLAYING' || rendererState === 'STOPPED')) {
      syncGapless(rendererState, trackUri, rel, now);
      return;
    }

    const request = pending.value;
    if (request) {
      const started = request.acked
        && parsed?.tlid === request.tlid
        && Math.abs(parsed.startSec - request.startSec) < 0.01
        && rendererState === 'PLAYING';
      if (!started) return;
      pending.value = null;
    }

    if (pausedAtSec.value != null) return;

    if (rendererState === 'STOPPED') {
      stoppedSince ??= now;
      // A gapless renderer can report STOPPED for a moment while it opens the queued track.
      const waitingForQueuedNext = nextQueuedTlid != null && !stopAfterCurrent.value;
      if (waitingForQueuedNext && !isStopConfirmed(stoppedSince, now, GAPLESS_SWITCH_GRACE_MS)) return;
      if (handleDeviceStopped(stoppedSince, isStopConfirmed(stoppedSince, now))) stoppedSince = null;
      return;
    }
    stoppedSince = null;

    if (!parsed) return;

    if (trackUri !== lastTrackUri) {
      if (stopAfterCurrent.value && lastTrackUri && parsed.tlid !== playingTlid.value) {
        queue.setCurrent(parsed.tlid);
        void stop();
        return;
      }
      lastTrackUri = trackUri;
      playingTlid.value = parsed.tlid;
      playingItemCache.value = findItem(parsed.tlid) ?? null;
      queue.setCurrent(parsed.tlid);
      resolveCurrentIndex();
      startOffsetSec.value = parsed.startSec;
      anchorAt.value = Number.POSITIVE_INFINITY;
      lastRelSec = rel;
      void queueNext();
    }

    if (rendererState === 'PLAYING' && rel !== lastRelSec && rel > 0) {
      // Renderer positions may be coarse (UPnP RelTime is whole seconds), so each change only bounds the start from above
      anchorAt.value = Math.min(anchorAt.value, now - rel * 1000);
    }
    lastRelSec = rel;
  }

  async function startTrack(deviceId: string, item: QueueItem, startSec = 0) {
    const source = getStreamSource(item.track.uri);
    if (!source) throw new Error(`No direct stream source: ${item.track.uri}`);

    const renderer = adapterFor(deviceId);
    const requestId = ++startRequestId;
    const isCurrentRequest = () => requestId === startRequestId && pending.value != null;
    directDeviceId.value = deviceId;
    playingTlid.value = item.tlid;
    playingItemCache.value = item;
    queue.setCurrent(item.tlid);
    startOffsetSec.value = startSec;
    pending.value = { tlid: item.tlid, startSec, acked: false };
    pausedAtSec.value = null;
    lastTrackUri = '';
    nextQueuedTlid = undefined;
    stoppedSince = null;
    userStoppedAt = null;
    seekedWhilePaused = false;
    anchorAt.value = Number.POSITIVE_INFINITY;
    currentIndexHint = -1;
    lastError.value = null;
    resolveCurrentIndex();
    const replacedSession = gaplessSession?.id;
    gaplessSession = null;
    closeGapless(replacedSession);

    try {
      const tail = playableTail(queue.items.value, item.tlid);
      if (tail.length > 1) {
        const [format, base] = await Promise.all([
          getStreamFormat(deviceId),
          getBaseUrl(),
        ]);
        if (!isCurrentRequest()) return;
        const tracks = await gaplessRequests(tail);
        if (!isCurrentRequest()) return;
        if (tracks.length > 1) {
          const startMs = Math.max(0, Math.round(startSec * 1000));
          if (startMs > 0) tracks[0] = { ...tracks[0], startMs };
          const opened = await invoke<{ id: string }>('direct_gapless_open', { tracks, format });
          if (!isCurrentRequest()) {
            closeGapless(opened.id);
            return;
          }
          gaplessSession = {
            id: opened.id,
            tracks: tracks.map((track) => ({
              tlid: track.tlid,
              durationSec: track.durationMs / 1000,
            })),
          };
          const url = gaplessUrl(base, opened.id, format);
          await renderer.play(deviceId, url, buildMeta(item, format), url);
          if (requestId !== startRequestId) {
            if (pausedAtSec.value != null && directDeviceId.value === deviceId) await renderer.pause(deviceId);
            return;
          }
          await invoke('direct_gapless_finish', { id: opened.id });
          const request = pending.value;
          if (!request) return;
          request.acked = true;
          renderer.ensurePolling(deviceId);
          setTimeout(() => {
            if (requestId === startRequestId && pending.value === request) fail(new Error('Playback start timed out'));
          }, DIRECT_START_TIMEOUT_MS);
          return;
        }
      }
      const [prepared, format, base] = await Promise.all([
        prepareSource(source),
        getStreamFormat(deviceId),
        getBaseUrl(),
      ]);
      if (!isCurrentRequest()) return;
      const target = await playbackTarget(deviceId, item.tlid, prepared, startSec, format, base);
      if (!isCurrentRequest()) return;
      await renderer.play(deviceId, target.playUri, buildMeta(item, format), target.trackUri);
      if (requestId !== startRequestId) {
        // The pause may have reached the renderer before this play
        if (pausedAtSec.value != null && directDeviceId.value === deviceId) await renderer.pause(deviceId);
        return;
      }
      const request = pending.value;
      if (!request) return;
      request.acked = true;
      renderer.ensurePolling(deviceId);
      setTimeout(() => {
        if (requestId === startRequestId && pending.value === request) fail(new Error('Playback start timed out'));
      }, DIRECT_START_TIMEOUT_MS);
    } catch (err) {
      if (requestId !== startRequestId) return;
      throw err;
    }
  }

  // The previous page most likely queued the next track already. Assuming so keeps the STOPPED grace window
  // during the renderer's own transition and avoids resending the same SetNext.
  function assumedQueuedNext(item: QueueItem) {
    const next = getNextItem();
    const nextSource = getStreamSource(next?.track.uri);
    if (getStreamSource(item.track.uri)?.kind === 'ytm' || nextSource?.kind === 'ytm') return undefined;
    return next && nextSource ? next.tlid : null;
  }

  function adopt(deviceId: string, item: QueueItem, target: AttachTarget, status: RendererStatus, paused: boolean) {
    startRequestId++;
    directDeviceId.value = deviceId;
    playingTlid.value = item.tlid;
    playingItemCache.value = item;
    queue.setCurrent(item.tlid);
    startOffsetSec.value = target.startOffsetSec;
    pending.value = null;
    pausedAtSec.value = paused ? target.trackPositionSec : null;
    seekedWhilePaused = false;
    stopAfterCurrent.value = false;
    anchorAt.value = paused ? Number.POSITIVE_INFINITY : performance.now() - status.positionSec * 1000;
    lastTrackUri = status.trackUri;
    lastRelSec = status.positionSec;
    stoppedSince = null;
    currentIndexHint = -1;
    lastError.value = null;
    gaplessSession = target.gapless;
    resolveCurrentIndex();
    nextQueuedTlid = target.gapless ? undefined : assumedQueuedNext(item);
  }

  async function readGaplessInfo(trackUri: string): Promise<GaplessSessionInfo | null> {
    const id = gaplessSessionId(trackUri);
    if (!id) return null;
    try {
      const info = await invoke<Omit<GaplessSessionInfo, 'id'>>('direct_gapless_info', { id });
      return { id, ...info };
    } catch {
      return null;
    }
  }

  async function readRendererStatus(deviceId: string) {
    const renderer = adapterFor(deviceId);
    const fresh = await renderer.refresh(deviceId);
    return { status: { ...renderer.status.value }, fresh };
  }

  function adoptTarget(deviceId: string, target: AttachTarget | null, status: RendererStatus, paused: boolean) {
    const item = findItem(target?.tlid ?? null);
    if (!target || !item) return false;
    adopt(deviceId, item, target, status, paused);
    adapterFor(deviceId).ensurePolling(deviceId);
    return true;
  }

  // Adopts a session the renderer is already playing (e.g. after a page reload) using read-only status calls only
  async function attachToRenderer(deviceId: string) {
    if (isActive.value) return false;
    try {
      const { status } = await readRendererStatus(deviceId);
      const paused = PAUSED_STATES.includes(status.state);
      if (status.state !== 'PLAYING' && !paused) return false;
      const [baseUrl, gapless] = await Promise.all([getBaseUrl(), readGaplessInfo(status.trackUri)]);
      if (isActive.value) return false;
      const target = resolveAttachTarget({
        trackUri: status.trackUri,
        streamPositionSec: status.positionSec,
        baseUrl,
        items: queue.items.value,
        gapless,
      });
      return adoptTarget(deviceId, target, status, paused);
    } catch (err) {
      console.warn('Renderer attach failed:', err);
      return false;
    }
  }

  function selfHealGate(isRemoteMode: boolean) {
    return {
      isRemoteMode,
      engineActive: isActive.value,
      hasPending: pending.value != null,
      isPaused: isPaused.value,
      userStoppedAt,
      now: performance.now(),
    };
  }

  // Periodic read-only re-attach for an idle engine whose renderer is still playing this host's stream.
  // Never sends play/stop/setNext/pause to the renderer.
  async function selfHealAttach(deviceId: string, isRemoteMode: boolean) {
    if (selfHealInFlight || !canProbeSelfHeal(selfHealGate(isRemoteMode))) return false;
    selfHealInFlight = true;
    try {
      // Only a successful read counts: a failed poll leaves the last known state, which may be stale
      const { status, fresh } = await readRendererStatus(deviceId);
      if (!fresh || status.state !== 'PLAYING') return false;
      const [baseUrl, gapless] = await Promise.all([getBaseUrl(), readGaplessInfo(status.trackUri)]);
      const target = selfHealTarget({
        ...selfHealGate(isRemoteMode),
        rendererState: status.state,
        trackUri: status.trackUri,
        positionSec: status.positionSec,
        baseUrl,
        items: queue.items.value,
        gapless,
      });
      if (!adoptTarget(deviceId, target, status, false)) return false;
      console.warn('Re-attached to a renderer that kept playing:', deviceId);
      return true;
    } catch (err) {
      console.warn('Renderer self-heal failed:', err);
      return false;
    } finally {
      selfHealInFlight = false;
    }
  }

  async function startItem(deviceId: string, item: QueueItem, startSec: number) {
    try {
      await startTrack(deviceId, item, startSec);
    } catch (err) {
      fail(err);
    }
  }

  async function restartAt(item: QueueItem, startSec: number) {
    const deviceId = directDeviceId.value;
    if (!deviceId) return;
    await startItem(deviceId, item, startSec);
  }

  async function start(deviceId: string, tlid: number, startSec = 0) {
    const item = findItem(tlid);
    if (!item) return;
    await startItem(deviceId, item, startSec);
  }

  async function pause() {
    const deviceId = directDeviceId.value;
    if (!deviceId) return;
    startRequestId++;
    pausedAtSec.value = positionSec.value;
    seekedWhilePaused = false;
    pending.value = null;
    stoppedSince = null;
    await adapterFor(deviceId).pause(deviceId);
  }

  async function resume() {
    const deviceId = directDeviceId.value;
    if (gaplessSession && deviceId && !seekedWhilePaused) {
      const offset = pausedAtSec.value ?? 0;
      pausedAtSec.value = null;
      anchorAt.value = Number.POSITIVE_INFINITY;
      lastRelSec = -1;
      try {
        await adapterFor(deviceId).resume(deviceId);
        return;
      } catch (err) {
        console.warn('Gapless resume failed:', err);
        pausedAtSec.value = offset;
      }
    }
    const item = playingItem.value;
    if (!item) return;
    await restartAt(item, pausedAtSec.value ?? 0);
  }

  async function seek(sec: number) {
    const target = Math.max(0, sec);
    if (pausedAtSec.value != null) {
      pausedAtSec.value = target;
      seekedWhilePaused = true;
      return;
    }
    const item = playingItem.value;
    if (!item) return;
    await restartAt(item, target);
  }

  async function next() {
    const target = getNextItem();
    if (!target) {
      await stop();
      queue.clear();
      return;
    }
    await restartAt(target, 0);
  }

  async function previous() {
    const target = getPreviousItem();
    if (!target) return;
    await restartAt(target, 0);
  }

  if (import.meta.client && !watchersRegistered) {
    watchersRegistered = true;
    effectScope(true).run(() => {
      watch([upnp.positionInfo, upnp.currentUpnpState, local.status], () => syncFromDevice(), { flush: 'sync' });
      watch(
        [() => queue.items.value.map((item) => item.tlid).join(','), stopAfterCurrent],
        () => {
          if (!isActive.value || pending.value) return;
          if (gaplessSession) void reconcileGaplessQueue();
          else void queueNext();
        },
      );
    });
  }

  return {
    deviceId: computed(() => directDeviceId.value),
    isActive,
    isPaused,
    isDevicePlaying,
    state,
    positionSec,
    playingItem,
    stopAfterCurrent,
    lastError,
    start,
    pause,
    resume,
    seek,
    next,
    previous,
    stop,
    attachToRenderer,
    selfHealAttach,
  };
}
