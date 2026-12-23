import vue from '@vitejs/plugin-vue';
import { defineConfig } from 'vitest/config';

export default defineConfig({ plugins: [vue()], test: { include: ['test/**/*.test.ts'], testTimeout: 20_000, hookTimeout: 30_000 } });
