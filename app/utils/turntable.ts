export type TurntableSkinId = 'red' | 'graphite' | 'ivory' | 'blue' | 'green' | 'cedar' | 'red-cedar' | 'charred';

export interface TurntableSkin {
  id: TurntableSkinId
  labelKey: string
  caseGradient: string
  faceGradient: string
  texture?: string
  hardwareFilter: string
  accent: string
  trim: string
}

const WOOD_CASE = 'linear-gradient(180deg, #ffffff1f, #0000001f 45%, #00000059)';
const WOOD_FACE = 'linear-gradient(180deg, #ffffff14, #00000040 40%, #00000080)';

export const TURNTABLE_SKINS: readonly TurntableSkin[] = [
  {
    id: 'red',
    labelKey: 'turntable.skins.red',
    caseGradient: 'linear-gradient(180deg, #f13a47, #ca0e2e 33%, #a70727 67%, #7c0924)',
    faceGradient: 'linear-gradient(180deg, #ed354b, #b81433 33%, #960923 67%, #790821)',
    hardwareFilter: 'saturate(1)',
    accent: '#ff9b9e',
    trim: '#ffe4d6',
  },
  {
    id: 'graphite',
    labelKey: 'turntable.skins.graphite',
    caseGradient: 'linear-gradient(180deg, #5a5d63, #3d4045 33%, #2c2e33 67%, #1e2024)',
    faceGradient: 'linear-gradient(180deg, #53565c, #36393e 33%, #282a2f 67%, #1c1e22)',
    hardwareFilter: 'saturate(0.12)',
    accent: '#dfe6ee',
    trim: '#a9aeb6',
  },
  {
    id: 'ivory',
    labelKey: 'turntable.skins.ivory',
    caseGradient: 'linear-gradient(180deg, #faf5ea, #ece4d3 33%, #dcd2bd 67%, #c4b89f)',
    faceGradient: 'linear-gradient(180deg, #f4eddf, #e2d8c4 33%, #d0c4ac 67%, #b9ac92)',
    hardwareFilter: 'saturate(0.35) hue-rotate(20deg)',
    accent: '#ffd9a0',
    trim: '#6b5438',
  },
  {
    id: 'blue',
    labelKey: 'turntable.skins.blue',
    caseGradient: 'linear-gradient(180deg, #3f77c9, #1f4f9c 33%, #153b7a 67%, #0f2a5a)',
    faceGradient: 'linear-gradient(180deg, #3a6fbd, #1c478d 33%, #13356d 67%, #0e2752)',
    hardwareFilter: 'saturate(0.2)',
    accent: '#a5ccff',
    trim: '#a9cbff',
  },
  {
    id: 'green',
    labelKey: 'turntable.skins.green',
    caseGradient: 'linear-gradient(180deg, #4f8a6b, #2c6248 33%, #1f4a36 67%, #163527)',
    faceGradient: 'linear-gradient(180deg, #488063, #285941 33%, #1c4331 67%, #143023)',
    hardwareFilter: 'saturate(0.55) hue-rotate(25deg)',
    accent: '#b5efcb',
    trim: '#b7dfc8',
  },
  {
    id: 'cedar',
    labelKey: 'turntable.skins.cedar',
    caseGradient: WOOD_CASE,
    faceGradient: WOOD_FACE,
    texture: '/textures/wood-cedar.jpg',
    hardwareFilter: 'saturate(0.5) hue-rotate(20deg)',
    accent: '#ffcf96',
    trim: '#ffe3bd',
  },
  {
    id: 'red-cedar',
    labelKey: 'turntable.skins.redCedar',
    caseGradient: WOOD_CASE,
    faceGradient: WOOD_FACE,
    texture: '/textures/wood-red-cedar.jpg',
    hardwareFilter: 'saturate(0.65) hue-rotate(12deg)',
    accent: '#ffb994',
    trim: '#ffd2b0',
  },
  {
    id: 'charred',
    labelKey: 'turntable.skins.charred',
    caseGradient: WOOD_CASE,
    faceGradient: WOOD_FACE,
    texture: '/textures/wood-charred.jpg',
    hardwareFilter: 'saturate(0.15)',
    accent: '#e8dfd6',
    trim: '#b9b2aa',
  },
];

export const DEFAULT_TURNTABLE_SKIN: TurntableSkinId = 'red';

export function isTurntableSkin(value: unknown): value is TurntableSkinId {
  return TURNTABLE_SKINS.some((skin) => skin.id === value);
}

export function turntableSkinStyle(id: TurntableSkinId): Record<string, string> {
  const skin = TURNTABLE_SKINS.find((item) => item.id === id) ?? TURNTABLE_SKINS[0]!;
  return {
    '--tt-case': skin.caseGradient,
    '--tt-face': skin.faceGradient,
    '--tt-texture': skin.texture ? `url('${skin.texture}')` : 'none',
    '--tt-hardware-filter': skin.hardwareFilter,
    '--tt-accent': skin.accent,
    '--tt-trim': skin.trim,
  };
}

// Coordinates of the 520x382 artwork in public/turntable.
export const PLATTER_CENTER = { x: 199, y: 188 };
export const RECORD_RADIUS = 166;
export const TONEARM_PIVOT = { x: 451, y: 85 };
export const STYLUS_AT_ZERO = { x: 312, y: 243.7 };
export const TONEARM_REST_DEG = -20;

const OUTER_GROOVE = 0.92;
const INNER_GROOVE = 0.44;

function clamp01(value: number) {
  return Math.min(Math.max(value, 0), 1);
}

export function grooveRadius(position: number) {
  return OUTER_GROOVE - position * (OUTER_GROOVE - INNER_GROOVE);
}

function distance(a: { x: number, y: number }, b: { x: number, y: number }) {
  return Math.hypot(a.x - b.x, a.y - b.y);
}

const pivotToCenter = distance(TONEARM_PIVOT, PLATTER_CENTER);
const pivotToStylus = distance(TONEARM_PIVOT, STYLUS_AT_ZERO);

function pivotAngle(stylusToCenter: number) {
  const cosine = (pivotToCenter ** 2 + pivotToStylus ** 2 - stylusToCenter ** 2) / (2 * pivotToCenter * pivotToStylus);
  return Math.acos(cosine) * 180 / Math.PI;
}

const angleAtZero = pivotAngle(distance(STYLUS_AT_ZERO, PLATTER_CENTER));

interface TonearmState {
  hasDisc: boolean
  trackCount: number
  currentTrackNumber: number
  progress: number
}

function recordPosition({ trackCount, currentTrackNumber, progress }: TonearmState) {
  const trackProgress = clamp01(progress / 100);
  const track = Math.max(currentTrackNumber, 1);
  if (trackCount <= 1) return trackProgress;
  if (track >= trackCount) return 1;
  return (track - 1 + trackProgress) / (trackCount - 1);
}

export function tonearmRotation(state: TonearmState) {
  if (!state.hasDisc) return TONEARM_REST_DEG;
  return angleAtZero - pivotAngle(grooveRadius(recordPosition(state)) * RECORD_RADIUS);
}
