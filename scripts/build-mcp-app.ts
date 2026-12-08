/**
 * Bundles `src/mcp/app/vouch-app.ts` (including `@modelcontextprotocol/ext-apps`) into a single
 * self-contained HTML string exported from `src/mcp/generated/vouch-app-html.ts`.
 *
 * Run via: `bun scripts/build-mcp-app.ts`
 */
import { execFileSync } from 'node:child_process'
import { mkdirSync, writeFileSync } from 'node:fs'
import { resolve } from 'node:path'

const ENTRY = resolve('src/mcp/app/vouch-app.ts')
const OUT_DIR = resolve('src/mcp/generated')
const OUT_TS = resolve(OUT_DIR, 'vouch-app-html.ts')

const CSS = `
:root {
  color-scheme: light dark;
  --bg: var(--color-background-primary, #f7f7f5);
  --surface: var(--color-background-secondary, #ffffff);
  --subtle: var(--color-background-tertiary, #f0f0ed);
  --ink: var(--color-text-primary, #171717);
  --muted: var(--color-text-secondary, #636360);
  --line: var(--color-border-primary, rgba(23, 23, 23, 0.12));
  --ok: var(--color-text-success, #16794f);
  --ok-bg: var(--color-background-success, rgba(22, 121, 79, 0.1));
  --warn: var(--color-text-warning, #9a6700);
  --warn-bg: var(--color-background-warning, rgba(154, 103, 0, 0.12));
  --fail: var(--color-text-danger, #c4314b);
  --fail-bg: var(--color-background-danger, rgba(196, 49, 75, 0.11));
  --sans: var(--font-sans, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif);
  --mono: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace;
}
[data-theme="dark"] {
  --bg: var(--color-background-primary, #111110);
  --surface: var(--color-background-secondary, #191918);
  --subtle: var(--color-background-tertiary, #222220);
  --ink: var(--color-text-primary, #f3f3f1);
  --muted: var(--color-text-secondary, #a1a19c);
  --line: var(--color-border-primary, rgba(243, 243, 241, 0.12));
}
* { box-sizing: border-box; }
html, body { margin: 0; padding: 0; background: transparent; color: var(--ink); font-family: var(--sans); font-size: 13px; line-height: 1.45; -webkit-font-smoothing: antialiased; }
#app { padding: 4px; }
.mono { font-family: var(--mono); font-variant-numeric: tabular-nums; }
.card { background: var(--surface); border: 1px solid var(--line); border-radius: 14px; overflow: hidden; }
.card-header { padding: 14px 16px 12px; border-bottom: 1px solid var(--line); display: flex; flex-direction: column; gap: 4px; }
.brand-row { display: flex; align-items: center; justify-content: space-between; gap: 10px; }
.brand-title { display: inline-flex; align-items: center; gap: 7px; font-weight: 600; font-size: 14px; letter-spacing: -0.01em; }
.subtitle { margin: 0; color: var(--muted); font-size: 12px; }
.card-body { padding: 14px 16px; display: flex; flex-direction: column; gap: 12px; }
.card-footer { padding: 9px 16px; border-top: 1px solid var(--line); background: var(--subtle); color: var(--muted); font-size: 11px; }
.pill { display: inline-flex; align-items: center; padding: 2px 9px; border-radius: 999px; font-size: 11px; font-weight: 600; letter-spacing: 0.01em; white-space: nowrap; }
.pill-ok { color: var(--ok); background: var(--ok-bg); }
.pill-warn { color: var(--warn); background: var(--warn-bg); }
.pill-fail { color: var(--fail); background: var(--fail-bg); }
.pill-neutral { color: var(--muted); background: var(--subtle); border: 1px solid var(--line); }
.score-row { display: flex; align-items: baseline; justify-content: space-between; gap: 12px; padding: 10px 12px; border-radius: 10px; background: var(--subtle); }
.score-block { display: inline-flex; align-items: baseline; gap: 4px; }
.score-value { font-size: 28px; font-weight: 600; letter-spacing: -0.03em; line-height: 1; }
.score-max { font-size: 12px; color: var(--muted); }
.score-meta { text-align: right; }
.meta-label { font-weight: 600; font-size: 12px; }
.meta-sub { color: var(--muted); font-size: 11px; }
.grid-3 { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 8px; }
.stat-box { padding: 8px 10px; border: 1px solid var(--line); border-radius: 9px; display: flex; flex-direction: column; gap: 2px; }
.stat-label { font-size: 11px; color: var(--muted); }
.stat-val { font-size: 13px; font-weight: 600; }
.proof-box { display: flex; flex-direction: column; gap: 6px; }
.section-label { font-size: 11px; font-weight: 600; color: var(--muted); text-transform: uppercase; letter-spacing: 0.04em; }
.proof-list { list-style: none; margin: 0; padding: 0; border: 1px solid var(--line); border-radius: 9px; overflow: hidden; }
.proof-row { display: flex; align-items: center; justify-content: space-between; gap: 8px; padding: 6px 10px; font-size: 11px; border-bottom: 1px solid var(--line); }
.proof-row:last-child { border-bottom: none; }
.proof-ep { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.proof-hash { color: var(--muted); shrink: 0; white-space: nowrap; }
.drops-list { display: flex; flex-direction: column; gap: 8px; }
.drop-item { padding: 10px 12px; border: 1px solid var(--line); border-radius: 10px; display: flex; flex-direction: column; gap: 6px; }
.drop-top { display: flex; align-items: center; justify-content: space-between; gap: 8px; }
.drop-title { font-weight: 600; font-size: 13px; }
.drop-meta { color: var(--muted); font-size: 12px; }
.kv-list { margin: 0; display: flex; flex-direction: column; border: 1px solid var(--line); border-radius: 10px; overflow: hidden; }
.kv-row { display: flex; align-items: center; justify-content: space-between; gap: 12px; padding: 8px 12px; border-bottom: 1px solid var(--line); }
.kv-row:last-child { border-bottom: none; }
.kv-k { color: var(--muted); font-size: 12px; }
.kv-v { margin: 0; font-size: 12px; font-weight: 500; }
.actions { display: flex; flex-wrap: wrap; gap: 8px; }
.actions.compact { margin-top: 2px; }
.btn { appearance: none; border-radius: 999px; font-family: inherit; font-size: 12px; font-weight: 500; padding: 6px 12px; cursor: pointer; border: 1px solid var(--line); transition: opacity 120ms ease; }
.btn:hover { opacity: 0.86; }
.btn-primary { background: var(--ink); color: var(--surface); border-color: var(--ink); }
.btn-secondary { background: var(--subtle); color: var(--ink); }
.muted { margin: 0; color: var(--muted); }
.skeleton { height: 14px; border-radius: 6px; background: var(--subtle); }
.skeleton.short { width: 62%; }
`.trim()

async function main() {
  const js = execFileSync(
    'bun',
    ['build', ENTRY, '--target=browser', '--format=esm', '--minify'],
    { encoding: 'utf8', maxBuffer: 10 * 1024 * 1024 },
  )
  // Escape closing script tags so inline <script type="module"> cannot terminate early.
  const safeJs = js.replace(/<\/script/gi, '<\\/script')
  const html = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width,initial-scale=1" />
<title>Vouch MCP App</title>
<style>${CSS}</style>
</head>
<body>
<div id="app"></div>
<script type="module">${safeJs}</script>
</body>
</html>`

  mkdirSync(OUT_DIR, { recursive: true })
  writeFileSync(
    OUT_TS,
    `/* eslint-disable */\n// Auto-generated by scripts/build-mcp-app.ts. Do not edit by hand.\nexport const VOUCH_MCP_APP_HTML = ${JSON.stringify(html)}\n`,
    'utf8',
  )
  console.log(`Built ${OUT_TS} (${Buffer.byteLength(html, 'utf8')} bytes)`)
}

main().catch(err => {
  console.error(err)
  process.exit(1)
})
