import { defineConfig, globalIgnores } from 'eslint/config'
import nextVitals from 'eslint-config-next/core-web-vitals'
import nextTs from 'eslint-config-next/typescript'

const eslintConfig = defineConfig([
  ...nextVitals,
  ...nextTs,
  // Override default ignores of eslint-config-next.
  globalIgnores([
    // Default ignores of eslint-config-next:
    '.next/**',
    'out/**',
    'build/**',
    'next-env.d.ts',
    'agent/**',
    '.agents/**',
    '.claude/**',
    '.cursor/**',
    '.devin/**',
    '.kiro/**',
    '.tmp/**',
    'programs/**',
    'src/generated/**',
  ]),
  {
    // Vendored Glaze file (src/lib/glaze/portal.ts, from design.how). The ref is only read inside the
    // lock callbacks, never during render, so the rule's finding is a false positive. Edits to the
    // vendored file are avoided so it can be updated from upstream.
    files: ['src/lib/glaze/portal.ts'],
    rules: { 'react-hooks/refs': 'off' },
  },
])

export default eslintConfig
