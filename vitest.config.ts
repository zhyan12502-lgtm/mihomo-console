import { defineConfig } from 'vitest/config';
export default defineConfig({
  cacheDir: '.cache/vitest',
  define: { __CONTROLLER_TARGET__: JSON.stringify('http://127.0.0.1:9090') },
  test: {
    environment: 'node',
    restoreMocks: true,
    environmentOptions: { jsdom: { pretendToBeVisual: true } },
  },
});
