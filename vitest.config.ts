import path from 'node:path';
import vue from '@vitejs/plugin-vue';
import { defineConfig } from 'vitest/config';

// Nuxt sets this flag at build time; without it useDirectPlayer never follows the renderer
const nuxtClientFlag = {
  name: 'nuxt-client-flag',
  enforce: 'pre' as const,
  transform: (code: string, id: string) => id.endsWith('/useDirectPlayer.ts') ? code.replaceAll('import.meta.client', 'true') : undefined,
};

export default defineConfig({
  plugins: [nuxtClientFlag, vue()],
  test: {
    environment: 'happy-dom',
    globals: true,
    alias: {
      '~': path.resolve(__dirname, './app'),
      '@': path.resolve(__dirname, './app'),
    },
    coverage: {
      provider: 'v8',
      reporter: ['text', 'json', 'html'],
      include: ['app/**/*.{ts,vue}'],
      exclude: ['app/**/*.d.ts', 'app/**/*.test.ts'],
    },
  },
});
