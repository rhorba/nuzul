import { defineConfig } from 'vitest/config';

// Loaded by the Angular unit-test builder (angular.json: test.options.runnerConfig). Under the full suite's parallel
// load the first test of some specs (cold TestBed + PrimeNG) can outlast Vitest's 5 s default: give each test 15 s.
export default defineConfig({
  test: {
    testTimeout: 15_000,
  },
});
