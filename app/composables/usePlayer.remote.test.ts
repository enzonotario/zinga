import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import usePlayer from './usePlayer';
import useRemoteClient from './useRemoteClient';

beforeEach(async () => {
  vi.stubGlobal('useI18n', () => ({ t: (key: string) => key }));
  vi.stubGlobal('WebSocket', class {
    close() {}
  });
  vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ token: 'tok-1' }))));
  await useRemoteClient().connect('10.0.0.8', 9632, '123456');
});

afterEach(() => {
  useRemoteClient().disconnect();
  vi.unstubAllGlobals();
});

it('asks the server to play the chosen queue item in client mode', async () => {
  await usePlayer().playTlid(7);
  expect(fetch).toHaveBeenCalledWith('http://10.0.0.8:9632/api/queue/play', expect.objectContaining({
    method: 'POST',
    body: JSON.stringify({ tlid: 7 }),
  }));
});
