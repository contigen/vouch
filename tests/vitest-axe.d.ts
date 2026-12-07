import type { AxeMatchers } from 'vitest-axe/matchers'

// vitest-axe augments the legacy global `Vi` namespace, which Vitest 5 no longer reads.
declare module 'vitest' {
  interface Assertion<T = unknown> extends AxeMatchers {
    readonly __axe?: T
  }
  // eslint-disable-next-line @typescript-eslint/no-empty-object-type
  interface AsymmetricMatchersContaining extends AxeMatchers {}
}
