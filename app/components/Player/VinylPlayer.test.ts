import type { VueWrapper } from '@vue/test-utils';
import { mount } from '@vue/test-utils';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ref } from 'vue';
import TurntableSkinPicker from '~/components/Settings/TurntableSkinPicker.vue';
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
  vi.stubGlobal('useBottomBar', () => ({ currentTrack: ref(null) }));
  vi.stubGlobal('useI18n', () => ({ t: (key: string) => key }));
  Element.prototype.animate = vi.fn(() => ({ cancel: vi.fn(), playbackRate: 1 }) as unknown as Animation);
});

afterEach(() => {
  wrapper?.unmount();
  wrapper = null;
  vi.unstubAllGlobals();
});

describe('turntable', () => {
  it('skips from the platter while there is a next track', async () => {
    const player = mountPlayer();
    await player.get('.skip').trigger('click');
    expect(player.emitted('next')).toHaveLength(1);
  });

  it.each([
    ['on the last track', { currentTrackNumber: 3 }],
    ['without a disc', { trackCount: 0, currentTrackNumber: 0 }],
  ])('does not skip %s', async (_, props) => {
    const player = mountPlayer(props);
    await player.get('.skip').trigger('click');
    expect(player.emitted('next')).toBeUndefined();
  });

  it('keeps the tonearm in place while the next track resolves', async () => {
    const player = mountPlayer({ currentTrackNumber: 2, progress: 50 });
    const position = player.get('.arm').attributes('style');
    await player.setProps({ currentTrackNumber: 0, progress: 0 });
    expect(player.get('.arm').attributes('style')).toBe(position);
    await player.setProps({ currentTrackNumber: 3 });
    expect(player.get('.arm').attributes('style')).not.toBe(position);
  });

  it('applies the selected skin', async () => {
    const player = mountPlayer();
    const picker = mount(TurntableSkinPicker);
    await picker.get('input[value="cedar"]').trigger('change');
    expect(player.get('.stage').attributes('style')).toContain('wood-cedar.jpg');
    expect(picker.get('.skin-preview .stage').attributes('style')).toContain('wood-cedar.jpg');
  });
});
