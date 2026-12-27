import type { VueWrapper } from '@vue/test-utils';
import { mount } from '@vue/test-utils';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ref } from 'vue';
import { useSettings } from '~/composables/useSettings';
import VinylPlayer from './VinylPlayer.vue';

let wrapper: VueWrapper | null = null;

function mountPlayer(props = {}) {
  wrapper = mount(VinylPlayer, {
    attachTo: document.body,
    props: { trackCount: 3, currentTrackNumber: 1, ...props },
    global: { stubs: { UIcon: true, UiFadeImage: true } },
  });
  return wrapper;
}

beforeEach(() => {
  const states = new Map<string, unknown>();
  vi.stubGlobal('useState', (key: string, init: () => unknown) => {
    if (!states.has(key)) states.set(key, ref(init()));
    return states.get(key);
  });
  vi.stubGlobal('useSettings', useSettings);
  vi.stubGlobal('useI18n', () => ({ t: (key: string) => key }));
  Element.prototype.animate = vi.fn(() => ({ cancel: vi.fn(), playbackRate: 1 }) as unknown as Animation);
});

afterEach(() => {
  wrapper?.unmount();
  wrapper = null;
  vi.unstubAllGlobals();
});

describe('turntable controls', () => {
  it('skips from the platter while there is a next track', async () => {
    const player = mountPlayer();
    await player.get('.platter').trigger('click');
    expect(player.emitted('next')).toHaveLength(1);
  });

  it.each([
    ['on the last track', { currentTrackNumber: 3 }],
    ['without a disc', { trackCount: 0, currentTrackNumber: 0 }],
  ])('does not skip %s', async (_, props) => {
    const player = mountPlayer(props);
    await player.get('.platter').trigger('click');
    expect(player.emitted('next')).toBeUndefined();
  });

  it('labels the motor by transport state, not by device state', async () => {
    const player = mountPlayer({ isPlaying: false, motorOn: true });
    const motor = player.get('.motor');
    expect(motor.attributes('aria-label')).toBe('turntable.pause');
    await motor.trigger('click');
    expect(player.emitted('togglePlay')).toHaveLength(1);
  });

  it('opens the lid and returns focus on Escape', async () => {
    const player = mountPlayer();
    const button = player.get('.switch');
    await button.trigger('click');
    expect(button.attributes('aria-expanded')).toBe('true');
    await player.get('.machine').trigger('keydown', { key: 'Escape' });
    expect(button.attributes('aria-expanded')).toBe('false');
    expect(document.activeElement).toBe(button.element);
  });

  it('applies the selected skin', async () => {
    const player = mountPlayer();
    await player.get('input[value="cedar"]').trigger('change');
    expect(player.get('.machine').attributes('style')).toContain('wood-cedar.jpg');
  });
});
