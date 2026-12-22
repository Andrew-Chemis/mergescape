import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    name: 'backend',
    include: ['src/**/*.test.ts', 'test/**/*.test.ts'],
    setupFiles: ['./test/setup.ts'],
    // With AWS_EMULATOR_ENDPOINT set, every table call also crosses the network (test/emulator.ts).
    ...(process.env['AWS_EMULATOR_ENDPOINT'] ? { testTimeout: 60_000, hookTimeout: 60_000 } : {}),
  },
});
