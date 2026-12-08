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
    'src/mcp/generated/**',
    // Vendored Glaze files (from design.how). Edits are avoided so they can be updated from
    // upstream; the Glaze lint (glaze.eslint.config.mjs) ignores them too.
    'src/components/glaze/**',
    'src/lib/glaze/**',
  ]),
])

export default eslintConfig
