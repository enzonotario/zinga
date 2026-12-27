<script lang="ts" setup>
import { useId } from 'vue';
import { TURNTABLE_SKINS, turntableSkinStyle } from '~/utils/turntable';

const { t } = useI18n();
const { turntableSkin, setTurntableSkin } = useSettings();
const groupName = useId();
</script>

<template>
  <div class="skin-picker" role="radiogroup" :aria-label="t('turntable.skin')">
    <label
      v-for="skin in TURNTABLE_SKINS"
      :key="skin.id"
      class="skin-option"
      :style="turntableSkinStyle(skin.id)"
    >
      <input
        class="skin-input"
        type="radio"
        :name="groupName"
        :value="skin.id"
        :checked="turntableSkin === skin.id"
        @change="setTurntableSkin(skin.id)"
      >
      <span class="skin-swatch" />
      <span class="skin-name">{{ t(skin.labelKey) }}</span>
    </label>
  </div>
</template>

<style scoped>
.skin-picker {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(104px, 1fr));
  gap: 16px;
}
.skin-option {
  position: relative;
  display: flex;
  flex-direction: column;
  gap: 8px;
  cursor: pointer;
}
.skin-input {
  position: absolute;
  inset: 0;
  opacity: 0;
  cursor: pointer;
}
.skin-swatch {
  position: relative;
  aspect-ratio: 520 / 382;
  border-radius: 8px;
  background: var(--tt-case), var(--tt-texture) center / cover;
  box-shadow: inset 0 1px #ffffff40, 0 2px 6px #0005;
}
.skin-swatch::before {
  content: '';
  position: absolute;
  left: 38%;
  top: 50%;
  height: 84%;
  aspect-ratio: 1;
  transform: translate(-50%, -50%);
  border-radius: 50%;
  background: radial-gradient(circle, var(--tt-accent) 0 22%, #0c0810 24% 100%);
}
.skin-input:checked ~ .skin-swatch {
  outline: 2px solid var(--ui-primary);
  outline-offset: 2px;
}
.skin-input:focus-visible ~ .skin-swatch {
  outline: 3px solid var(--ui-primary);
  outline-offset: 3px;
}
.skin-name {
  text-align: center;
  font-size: 13px;
  color: var(--ui-text-muted);
}
.skin-input:checked ~ .skin-name {
  font-weight: 600;
  color: var(--ui-text);
}
</style>
