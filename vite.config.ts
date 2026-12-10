import { defineConfig } from 'vitest/config';
import react from '@vitejs/plugin-react';

// base './' so the build works under any GitHub Pages sub-path
export default defineConfig({
  base: './',
  plugins: [react()],
  test: { environment: 'node', include: ['tests/**/*.test.ts'] },
});
