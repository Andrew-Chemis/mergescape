import { svelte } from '@sveltejs/vite-plugin-svelte';
import { svelteTesting } from '@testing-library/svelte/vite';
import { defineConfig } from 'vitest/config';

export default defineConfig({
  plugins: [svelte(), svelteTesting()],
  base: '/',
  build: { target: 'es2022', sourcemap: true },
  test: {
    name: 'client',
    environment: 'jsdom',
    include: ['src/**/*.test.ts'],
  },
});
