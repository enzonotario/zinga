import { describe, expect, it } from 'vitest';
import {
  isTurntableSkin,
  PLATTER_CENTER,
  RECORD_RADIUS,
  STYLUS_AT_ZERO,
  TONEARM_PIVOT,
  TONEARM_REST_DEG,
  tonearmRotation,
  turntableSkinStyle,
} from './turntable';

function stylusRadius(rotation: number) {
  const angle = rotation * Math.PI / 180;
  const dx = STYLUS_AT_ZERO.x - TONEARM_PIVOT.x;
  const dy = STYLUS_AT_ZERO.y - TONEARM_PIVOT.y;
  const x = TONEARM_PIVOT.x + dx * Math.cos(angle) - dy * Math.sin(angle);
  const y = TONEARM_PIVOT.y + dx * Math.sin(angle) + dy * Math.cos(angle);
  return Math.hypot(x - PLATTER_CENTER.x, y - PLATTER_CENTER.y) / RECORD_RADIUS;
}

function rotationAt(currentTrackNumber: number, progress: number, trackCount = 5) {
  return tonearmRotation({ hasDisc: true, trackCount, currentTrackNumber, progress });
}

describe('tonearmRotation', () => {
  it('puts the stylus on the outer groove at the start and the inner groove at the end', () => {
    expect(stylusRadius(rotationAt(1, 0))).toBeCloseTo(0.92);
    expect(stylusRadius(rotationAt(1, 100, 1))).toBeCloseTo(0.44);
  });

  it('puts the stylus on the ring of the current track', () => {
    expect(stylusRadius(rotationAt(3, 0))).toBeCloseTo(0.68);
  });

  it('moves inward as the record plays', () => {
    const rotations = [rotationAt(1, 0), rotationAt(1, 50), rotationAt(2, 0), rotationAt(4, 90), rotationAt(5, 0)];
    expect(rotations).toEqual([...rotations].sort((a, b) => a - b));
    expect(new Set(rotations).size).toBe(rotations.length);
  });

  it('clamps progress outside 0-100', () => {
    expect(rotationAt(1, -20)).toBe(rotationAt(1, 0));
    expect(rotationAt(1, 150, 1)).toBe(rotationAt(1, 100, 1));
  });

  it('rests outside the record without a disc', () => {
    const rest = tonearmRotation({ hasDisc: false, trackCount: 0, currentTrackNumber: 0, progress: 40 });
    expect(rest).toBe(TONEARM_REST_DEG);
    expect(stylusRadius(rest)).toBeGreaterThan(1);
  });
});

describe('turntable skins', () => {
  it('rejects unknown skins', () => {
    expect(isTurntableSkin('ivory')).toBe(true);
    expect(isTurntableSkin('neon')).toBe(false);
    expect(isTurntableSkin(null)).toBe(false);
  });

  it('exposes the texture only on textured skins', () => {
    expect(turntableSkinStyle('cedar')['--tt-texture']).toContain('/textures/wood-cedar.jpg');
    expect(turntableSkinStyle('red')['--tt-texture']).toBe('none');
  });
});
