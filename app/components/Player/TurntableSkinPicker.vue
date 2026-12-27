<script lang="ts" setup>
import { useId } from 'vue';
import { TURNTABLE_SKINS, turntableSkinStyle } from '~/utils/turntable';

const { t } = useI18n();
const { turntableSkin, setTurntableSkin } = useSettings();
const groupName = useId();
</script>

<template>
  <div class="skin-picker" role="radiogroup" :aria-label="t('turntable.chooseSkin')">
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
  grid-template-columns: repeat(4, minmax(0, 1fr));
  grid-template-rows: repeat(2, minmax(0, 1fr));
  gap: 2.4cqw;
  padding: 3.2cqw;
}
.skin-option {
  position: relative;
  display: flex;
  flex-direction: column;
  min-width: 0;
  gap: 1.2cqw;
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
  flex: 1;
  min-height: 0;
  border-radius: 1cqw;
  background: var(--tt-case), var(--tt-texture) center / cover;
  box-shadow: inset 0 1px #ffffff40, 0 0.6cqw 1.4cqw #0008;
  transition: transform 160ms;
}
.skin-swatch::before {
  content: '';
  position: absolute;
  left: 50%;
  top: 50%;
  height: 62%;
  aspect-ratio: 1;
  transform: translate(-50%, -50%);
  border-radius: 50%;
  background: radial-gradient(circle, var(--tt-accent) 0 22%, #0c0810 24% 100%);
  box-shadow: 0 0 0 0.35cqw #0004;
}
.skin-option:hover .skin-swatch {
  transform: translateY(-0.4cqw);
}
.skin-input:checked ~ .skin-swatch {
  outline: max(2px, 0.45cqw) solid #fff7f5;
  outline-offset: max(1px, 0.35cqw);
}
.skin-input:focus-visible ~ .skin-swatch {
  outline: max(2px, 0.45cqw) solid var(--tt-accent);
  outline-offset: max(3px, 0.7cqw);
}
.skin-name {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  text-align: center;
  font-size: clamp(9px, 2.4cqw, 13px);
  line-height: 1.3;
  color: #d8ccd0;
}
.skin-input:checked ~ .skin-name {
  color: #fff;
}
@media (prefers-reduced-motion: reduce) {
  .skin-swatch {
    transition: none;
  }
}
</style>
