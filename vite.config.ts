import tailwindcss from '@tailwindcss/vite';
import adapter from '@sveltejs/adapter-node';
import { sveltekit } from '@sveltejs/kit/vite';
import { defineConfig } from 'vitest/config';

export default defineConfig({
  plugins: [tailwindcss(), sveltekit({ adapter: adapter() })],
  test: {
    include: ['src/**/*.test.ts'],
    environment: 'node',
    coverage: { reporter: ['text', 'lcov'], include: ['src/lib/server/**/*.ts'] }
  }
});
