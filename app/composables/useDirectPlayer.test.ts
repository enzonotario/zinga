import type { QueueTrack } from '~/utils/playQueue';
import { invoke } from '@tauri-apps/api/core';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { nextTick } from 'vue';
import useDirectPlayer from './useDirectPlayer';
import usePlayQueue from './usePlayQueue';

vi.mock('@tauri-apps/api/core', () => ({ invoke: vi.fn() }));

const DEVICE = 'speaker';
const TRACK_SEC = 60;

const renderer = { state: 'STOPPED', uri: '', startedAt: 0, frozenSec: null as number | null };
let sessions = 0;
let appendFails = false;

function relTime() {
  const sec = renderer.frozenSec ?? Math.floor((performance.now() - renderer.startedAt) / 1000);
  return new Date(sec * 1000).toISOString().slice(11, 19);
}

function startRenderer(uri: string) {
  Object.assign(renderer, { state: 'PLAYING', uri, startedAt: performance.now(), frozenSec: null });
}

let onPlay = startRenderer;

function calls(command: string) {
  return vi.mocked(invoke).mock.calls.filter(([name]) => name === command).map(([, args]) => args as any);
}

function lastSession() {
  const { tracks } = calls('direct_gapless_open').at(-1);
  return { ids: tracks.map((track: any) => track.id), startMs: tracks[0].startMs ?? 0 };
}

function track(id: string): QueueTrack {
  return { uri: `tidal:track:${id}`, name: id, artists: [{ name: 'Artist' }], length: TRACK_SEC * 1000 };
}

async function play(ids: string[]) {
  const items = usePlayQueue().replace(ids.map(track));
  await useDirectPlayer().start(DEVICE, items[0]!.tlid);
  await vi.advanceTimersByTimeAsync(10_000);
  return items.map((item) => item.tlid);
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'performance', 'Date'] });
  vi.stubGlobal('useI18n', () => ({ t: (key: string) => key }));
  appendFails = false;
  onPlay = startRenderer;
  vi.mocked(invoke).mockReset().mockImplementation(async (command: string, args?: any) => {
    switch (command) {
      case 'direct_stream_base_url': return 'http://host:1';
      case 'upnp_get_sink_protocols': return ['http-get:*:audio/flac:*'];
      case 'direct_gapless_open': return { id: `${++sessions}`.padStart(4, 'a') };
      case 'direct_gapless_append':
        if (appendFails) throw new Error('Playlist already finished');
        return null;
      case 'upnp_play_direct': return onPlay(args.uri);
      case 'upnp_pause':
        renderer.frozenSec = Math.floor((performance.now() - renderer.startedAt) / 1000);
        renderer.state = 'PAUSED_PLAYBACK';
        return null;
      case 'upnp_stop':
        renderer.state = 'STOPPED';
        return null;
      case 'upnp_get_transport_info': return { currentTransportState: renderer.state };
      case 'upnp_get_position_info': return { trackUri: renderer.uri, relTime: relTime() };
      default: return null;
    }
  });
});

afterEach(async () => {
  await useDirectPlayer().stop();
  usePlayQueue().clear();
  await nextTick();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

it('keeps the stream untouched when an upcoming track is removed', async () => {
  const [first, , third] = await play(['1', '2', '3', '4']);
  usePlayQueue().remove(third!);
  await vi.advanceTimersByTimeAsync(10_000);

  const player = useDirectPlayer();
  expect(calls('upnp_play_direct')).toHaveLength(1);
  expect(calls('upnp_stop')).toHaveLength(0);
  expect(player.state.value).toBe('playing');
  expect(player.playingItem.value?.tlid).toBe(first);
  expect(player.positionSec.value).toBeCloseTo(20, 0);
});

it('skips the removed track when the stream reaches it', async () => {
  const [, second, third, fourth] = await play(['1', '2', '3', '4']);
  usePlayQueue().remove(third!);
  await vi.advanceTimersByTimeAsync(TRACK_SEC * 1000);
  expect(useDirectPlayer().playingItem.value?.tlid).toBe(second);
  expect(calls('upnp_play_direct')).toHaveLength(1);

  await vi.advanceTimersByTimeAsync(TRACK_SEC * 1000);
  expect(useDirectPlayer().playingItem.value?.tlid).toBe(fourth);
  expect(calls('upnp_play_direct')).toHaveLength(2);
});

it('ends the queue when only removed tracks are left in the stream', async () => {
  const [, second] = await play(['1', '2']);
  usePlayQueue().remove(second!);
  await vi.advanceTimersByTimeAsync(TRACK_SEC * 1000);
  expect(useDirectPlayer().state.value).toBe('stopped');
  expect(renderer.state).toBe('STOPPED');
  expect(usePlayQueue().items.value).toHaveLength(0);
});

it('plays tracks added after the stream was fully encoded', async () => {
  appendFails = true;
  await play(['1', '2']);
  const [added] = usePlayQueue().add([track('3')]);
  await vi.advanceTimersByTimeAsync((2 * TRACK_SEC - 10) * 1000);
  renderer.state = 'STOPPED';
  await vi.advanceTimersByTimeAsync(1000);
  expect(useDirectPlayer().playingItem.value?.tlid).toBe(added!.tlid);
  expect(useDirectPlayer().state.value).toBe('playing');
});

it('ignores the previous stream while a seek is starting', async () => {
  const [first] = await play(['1', '2', '3']);
  await vi.advanceTimersByTimeAsync(20_000);
  onPlay = (uri) => {
    setTimeout(() => {
      renderer.state = 'STOPPED';
    }, 1000);
    setTimeout(startRenderer, 8000, uri);
  };
  const player = useDirectPlayer();
  await player.seek(40);
  await vi.advanceTimersByTimeAsync(500);
  expect(player.positionSec.value).toBe(40);

  await vi.advanceTimersByTimeAsync(12_500);
  expect(player.state.value).toBe('playing');
  expect(player.playingItem.value?.tlid).toBe(first);
  expect(player.positionSec.value).toBeCloseTo(45, 0);
});

it('resumes at the position chosen while paused', async () => {
  await play(['1', '2']);
  const player = useDirectPlayer();
  await player.pause();
  await player.seek(30);
  await player.resume();
  expect(lastSession()).toEqual({ ids: ['1', '2'], startMs: 30_000 });
});
