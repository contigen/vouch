// Copy lint (R26.1): primary-screen text must be plain English.
// Scans user-visible text (string literals and JSX text, not identifiers or comments)
// in src/components/primary/, src/components/shell/ and src/lib/copy.ts for protocol jargon.
import { readdirSync, readFileSync } from 'node:fs'
import path from 'node:path'
import ts from 'typescript'
import { describe, expect, it } from 'vitest'

const ROOT = path.resolve(__dirname, '..')
const PRIMARY_DIR = path.join(ROOT, 'src/components/primary')
const SHELL_DIR = path.join(ROOT, 'src/components/shell')

/** Proof_Drawer is the technical area, where protocol terms are allowed. */
const TECHNICAL_FILES = new Set(['ProofDrawer.tsx'])

/** Whole strings the design permits. Compared after trimming. */
const ALLOWED_TEXT = new Set([
  'Devnet test funds', // R26.9 badge, the only allowed network word on primary screens
  'Mainnet history (CoinGecko)', // network label, lives in copy.ts (R26.5, R31.5)
])

const FORBIDDEN: Array<[string, RegExp]> = [
  ['PDA', /\bPDAs?\b/],
  ['lamport', /lamport/i],
  ['ed25519', /ed25519/i],
  ['mainnet', /mainnet/i],
  ['devnet', /devnet/i],
  ['attestation', /attestation/i],
  ['nonce', /\bnonces?\b/i],
  ['signature', /signature/i],
  ['escrow', /escrow/i],
  ['stake', /\bstak(e|es|ed|ing)\b/i],
]

export function findJargon(text: string): string[] {
  if (ALLOWED_TEXT.has(text.trim())) return []
  return FORBIDDEN.filter(([, re]) => re.test(text)).map(([name]) => name)
}

/** Strings that are code (paths, URLs, identifiers), not text a person reads. */
function isCodeLike(text: string): boolean {
  if (/\s/.test(text)) return false
  return (
    /^[\w./:?=&#%@{}$-]+$/.test(text) &&
    (/[/:_]/.test(text) || /^[a-z]/.test(text))
  )
}

export function visibleText(source: string, fileName: string): string[] {
  const sf = ts.createSourceFile(
    fileName,
    source,
    ts.ScriptTarget.Latest,
    true,
    ts.ScriptKind.TSX,
  )
  const out: string[] = []
  const add = (t: string) => {
    if (t.trim() && !isCodeLike(t.trim())) out.push(t)
  }
  const visit = (node: ts.Node) => {
    if (ts.isImportDeclaration(node) || ts.isExportDeclaration(node)) return
    if (ts.isJsxText(node)) add(node.text)
    else if (
      ts.isStringLiteral(node) ||
      ts.isNoSubstitutionTemplateLiteral(node)
    ) {
      const p = node.parent
      const isKey = ts.isPropertyAssignment(p) && p.name === node
      const isIndex =
        ts.isElementAccessExpression(p) && p.argumentExpression === node
      const isTestId =
        ts.isJsxAttribute(p) &&
        /^(data-|href$|className$|id$|type$|name$)/.test(p.name.getText())
      if (!isKey && !isIndex && !isTestId) add(node.text)
    } else if (
      ts.isTemplateHead(node) ||
      ts.isTemplateMiddle(node) ||
      ts.isTemplateTail(node)
    ) {
      add(node.text)
    }
    ts.forEachChild(node, visit)
  }
  visit(sf)
  return out
}

function sourceFiles(dir: string): string[] {
  return readdirSync(dir)
    .filter(
      f =>
        /\.tsx?$/.test(f) &&
        !/\.test\.tsx?$/.test(f) &&
        !TECHNICAL_FILES.has(f),
    )
    .map(f => path.join(dir, f))
}

function scannedFiles(): string[] {
  return [
    ...sourceFiles(PRIMARY_DIR),
    ...sourceFiles(SHELL_DIR),
    path.join(ROOT, 'src/lib/copy.ts'),
  ]
}

describe('copy lint', () => {
  it('scans a non-trivial set of files', () => {
    expect(scannedFiles().length).toBeGreaterThan(4)
  })

  it('detects jargon in visible text', () => {
    expect(findJargon('Your PDA is ready')).toEqual(['PDA'])
    expect(findJargon('Paid on Devnet')).toEqual(['devnet'])
    expect(findJargon('Devnet test funds')).toEqual([])
    expect(findJargon('Put down a refundable deposit')).toEqual([])
    expect(
      visibleText(`const a = <p>Check the attestation</p>`, 'x.tsx').join(' '),
    ).toMatch(/attestation/)
    expect(visibleText(`const n = x['nonce'] // devnet`, 'x.ts')).toEqual([])
  })

  for (const file of scannedFiles()) {
    it(`${path.relative(ROOT, file)} has no protocol jargon`, () => {
      const hits = visibleText(readFileSync(file, 'utf8'), file).flatMap(t =>
        findJargon(t).map(
          w => `${w}: ${JSON.stringify(t.trim().slice(0, 80))}`,
        ),
      )
      expect(hits).toEqual([])
    })
  }
})
