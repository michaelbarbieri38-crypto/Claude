/// <reference types="vitest/config" />
import { defineConfig } from 'vite';

export default defineConfig({
  base: './',
  build: { chunkSizeWarningLimit: 900 },
  // One test file at a time, so the step timings are not measured against other tests.
  test: { fileParallelism: false },
});
