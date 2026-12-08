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

/**
 * Self-contained Glaze visual system matching Vouch's web platform (`src/components/glaze/tokens.css`
 * and `styles.css`), adapting smoothly to host light/dark theme tokens.
 */
const CSS = `
:root {
  color-scheme: light dark;
  --page: var(--color-background-primary, #fbfbfa);
  --paper: #ffffff;
  --shell: var(--color-background-secondary, #f1f1f0);
  --field: var(--color-background-tertiary, #efefef);
  --hover: rgba(5, 5, 5, 0.06);
  --pressed: rgba(5, 5, 5, 0.10);
  --text-1: var(--color-text-primary, rgba(5, 5, 5, 0.84));
  --text-2: var(--color-text-secondary, rgba(5, 5, 5, 0.60));
  --text-3: rgba(5, 5, 5, 0.44);
  --line-faint: var(--color-border-secondary, rgba(5, 5, 5, 0.07));
  --line: var(--color-border-primary, rgba(5, 5, 5, 0.11));
  --line-control: rgba(5, 5, 5, 0.16);
  --line-focus: rgba(5, 5, 5, 0.34);
  --ok: #2c9a59;
  --ok-text: #1a7640;
  --ok-tint: #e6f4ea;
  --warn: #d98a0b;
  --warn-text: #8a5a00;
  --warn-tint: #fbf0d9;
  --fail: #e35e49;
  --fail-text: #b23c29;
  --fail-tint: #fbe9e5;
  --glass-base: rgba(0, 0, 0, 0.68);
  --glass-text: rgba(255, 255, 255, 0.94);
  --glass-ring: rgba(0, 0, 0, 0.54);
  --glass-sheen: 0.12;
  --glass-sheen-hover: 0.17;
  --glass-core: 0.32;
  --glass-gloss: 0.28;
  --glaze-sm-top: #4b4b4a;
  --glaze-sm-mid: #2a2a29;
  --glaze-sm-bottom: #111110;
  --sans: "Glaze Sans", var(--font-sans, -apple-system, BlinkMacSystemFont, "Inter", "Segoe UI", sans-serif);
  --mono: "Glaze Mono", ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace;
}

[data-theme="dark"] {
  --page: var(--color-background-primary, #0c0c0c);
  --paper: #1f1f1f;
  --shell: var(--color-background-secondary, #161616);
  --field: var(--color-background-tertiary, #2a2a2a);
  --hover: rgba(244, 244, 243, 0.06);
  --pressed: rgba(244, 244, 243, 0.11);
  --text-1: var(--color-text-primary, #f4f4f3);
  --text-2: var(--color-text-secondary, rgba(244, 244, 243, 0.62));
  --text-3: rgba(244, 244, 243, 0.45);
  --line-faint: rgba(244, 244, 243, 0.07);
  --line: rgba(244, 244, 243, 0.11);
  --line-control: rgba(244, 244, 243, 0.16);
  --line-focus: rgba(244, 244, 243, 0.36);
  --ok: #3fbf75;
  --ok-text: #6fd69a;
  --ok-tint: #13261a;
  --warn: #f0a531;
  --warn-text: #f5c065;
  --warn-tint: #2a2010;
  --fail: #ec6f5a;
  --fail-text: #f2917f;
  --fail-tint: #2c1714;
  --glass-base: rgba(255, 255, 255, 0.68);
  --glass-text: rgba(5, 5, 5, 0.92);
  --glass-ring: rgba(255, 255, 255, 0.24);
  --glass-sheen: 0.16;
  --glass-sheen-hover: 0.24;
  --glass-core: 0;
  --glass-gloss: 0.56;
  --glaze-sm-top: #fbfbfa;
  --glaze-sm-mid: #dcdcdb;
  --glaze-sm-bottom: #bdbdbc;
}

* { box-sizing: border-box; }
html, body {
  margin: 0;
  padding: 0;
  background: var(--page);
  color: var(--text-1);
  font-family: var(--sans);
  font-size: 13px;
  line-height: 1.45;
  -webkit-font-smoothing: antialiased;
}
#app {
  width: 100%;
  max-width: 820px;
  margin: 0 auto;
  padding: 14px 16px 16px;
}
.mono {
  font-family: var(--mono);
  font-variant-numeric: tabular-nums;
  font-size: 0.92em;
}
.min-w-0 { min-width: 0; }
.truncate { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.text-right { text-align: right; }
.stack-2xs { display: flex; flex-direction: column; gap: 2px; }
.stack-xs { display: flex; flex-direction: column; gap: 6px; }
.stack-sm { display: flex; flex-direction: column; gap: 10px; }
.stack-md { display: flex; flex-direction: column; gap: 12px; }
.frame { display: flex; flex-direction: column; gap: 14px; }

/* Header bar */
.topbar {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 10px 14px;
  padding-bottom: 12px;
  border-bottom: 1px solid var(--line-faint);
}
.topbar-brand { display: flex; flex-direction: column; gap: 4px; min-width: 0; }
.brand-mark-row { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }
.mark-chip {
  width: 24px;
  height: 24px;
  border-radius: 7px;
  background: var(--paper);
  border: 1px solid var(--line);
  display: inline-flex;
  align-items: center;
  justify-content: center;
  color: var(--text-1);
}
.brand-name {
  font-size: 15px;
  font-weight: 600;
  letter-spacing: -0.02em;
  color: var(--text-1);
}
.topbar-sub {
  margin: 0;
  font-size: 12px;
  color: var(--text-2);
}
.topbar-controls {
  display: flex;
  align-items: center;
  gap: 8px;
}

/* Segmented view switcher (Glaze recessed field + raised paper thumb) */
.segmented {
  display: inline-flex;
  align-items: center;
  gap: 2px;
  padding: 2px;
  border-radius: 999px;
  background: var(--shell);
  border: 1px solid var(--line-faint);
}
.seg-btn {
  appearance: none;
  border: 0;
  background: transparent;
  color: var(--text-2);
  font-family: inherit;
  font-size: 12px;
  font-weight: 500;
  padding: 4px 10px;
  border-radius: 999px;
  cursor: pointer;
  transition: color 120ms ease, background-color 120ms ease;
}
.seg-btn:hover { color: var(--text-1); }
.seg-active {
  background: var(--paper);
  color: var(--text-1);
  box-shadow: 0 0 0 1px var(--line-faint);
}

/* Glaze concentric Shell -> Panel -> Shell-foot */
.drops-grid {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(268px, 1fr));
  gap: 12px;
}
.shell {
  display: flex;
  flex-direction: column;
  min-width: 0;
  background: var(--shell);
  border: 1px solid var(--line-faint);
  border-radius: 16px;
  padding: 3px;
}
.panel {
  min-width: 0;
  flex: 1;
  overflow: clip;
  background: var(--paper);
  border: 1px solid var(--line-faint);
  border-radius: 13px;
  display: flex;
  flex-direction: column;
}
.pad-card { padding: 14px; }
.card-head {
  padding: 14px 14px 10px;
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 10px;
}
.card-heading {
  margin: 0;
  font-size: 14px;
  font-weight: 600;
  letter-spacing: -0.015em;
  color: var(--text-1);
}
.card-desc {
  margin: 0;
  font-size: 12px;
  color: var(--text-2);
}
.card-section {
  padding: 0 14px 12px;
}
.shell-foot {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  padding: 7px 9px 5px 11px;
  font-size: 11px;
  color: var(--text-2);
}

/* Badges & status dots */
.badge {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  padding: 2px 8px;
  border-radius: 999px;
  font-size: 11px;
  font-weight: 500;
  white-space: nowrap;
  flex-shrink: 0;
}
.badge-neutral {
  background: var(--shell);
  color: var(--text-2);
  border: 1px solid var(--line-faint);
}
.badge-ok { background: var(--ok-tint); color: var(--ok-text); }
.badge-warn { background: var(--warn-tint); color: var(--warn-text); }
.badge-fail { background: var(--fail-tint); color: var(--fail-text); }
.dot { width: 6px; height: 6px; border-radius: 999px; flex-shrink: 0; }
.dot-ok { background: var(--ok); }
.dot-warn { background: var(--warn); }
.dot-fail { background: var(--fail); }
.dot-neutral { background: var(--text-2); }

/* Supply progress meter (Glaze small glaze bar) */
.supply-row {
  display: flex;
  align-items: baseline;
  gap: 6px;
}
.supply-num {
  font-size: 20px;
  font-weight: 600;
  letter-spacing: -0.03em;
  color: var(--text-1);
  line-height: 1.1;
}
.supply-of {
  font-size: 12px;
  color: var(--text-2);
}
.meter-track {
  height: 6px;
  border-radius: 999px;
  background: var(--field);
  overflow: hidden;
  border: 1px solid var(--line-faint);
}
.meter-fill {
  height: 100%;
  border-radius: 999px;
  background: linear-gradient(90deg, var(--glaze-sm-top), var(--glaze-sm-mid) 50%, var(--glaze-sm-bottom));
  transition: width 240ms ease;
}
.meter-ok { background: var(--ok); }
.meter-warn { background: var(--warn); }
.meter-fail { background: var(--fail); }

/* Hairline key-value list */
.data-list {
  margin: 0;
  padding: 0 14px;
  border-top: 1px solid var(--line-faint);
}
.data-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  padding: 8px 0;
  border-bottom: 1px solid var(--line-faint);
  font-size: 12px;
}
.data-row:last-child { border-bottom: none; }
.data-label { color: var(--text-2); margin: 0; }
.data-val { color: var(--text-1); font-weight: 500; margin: 0; white-space: nowrap; }

/* Wallet score & pillars */
.score-hero {
  padding: 16px 14px 12px;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
}
.score-num-wrap { display: inline-flex; align-items: baseline; gap: 4px; }
.score-big {
  font-size: 32px;
  font-weight: 600;
  letter-spacing: -0.04em;
  line-height: 1;
  color: var(--text-1);
}
.score-denom { font-size: 13px; color: var(--text-2); }
.pillars-grid {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  border-top: 1px solid var(--line-faint);
}
.pillar-box {
  padding: 10px 14px;
  display: flex;
  flex-direction: column;
  gap: 2px;
  border-right: 1px solid var(--line-faint);
}
.pillar-box:last-child { border-right: none; }
.pillar-top { font-size: 11px; color: var(--text-2); }
.pillar-val { font-size: 14px; font-weight: 600; color: var(--text-1); }
.pillar-hint { font-size: 10.5px; color: var(--text-3); }
.proof-section {
  border-top: 1px solid var(--line-faint);
}
.proof-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 10px 14px 6px;
}
.section-kicker {
  font-size: 11px;
  font-weight: 600;
  color: var(--text-2);
}
.proof-count { font-size: 11px; color: var(--text-3); }

/* Lookup form */
.lookup-form {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
}
.input {
  flex: 1 1 220px;
  height: 32px;
  padding: 0 12px;
  border-radius: 999px;
  border: 1px solid var(--line-control);
  background: var(--paper);
  color: var(--text-1);
  outline: none;
  transition: border-color 120ms ease;
}
.input:focus { border-color: var(--line-focus); }
.input::placeholder { color: var(--text-3); }

/* Glaze Press Buttons: Glass Primary + Flat Secondary */
.actions {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 6px;
}
.btn {
  position: relative;
  isolation: isolate;
  appearance: none;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 5px;
  height: 28px;
  padding: 0 11px;
  border-radius: 999px;
  border: 0;
  font-family: inherit;
  font-size: 12px;
  font-weight: 500;
  letter-spacing: -0.005em;
  cursor: pointer;
  white-space: nowrap;
  transition: transform 110ms ease, background-color 120ms ease, opacity 120ms ease;
}
.btn:active { transform: scale(0.98); }

.btn-glass {
  color: var(--glass-text);
  background-color: var(--glass-base);
  background-image:
    radial-gradient(60% 70% at 50% 58%, rgba(0, 0, 0, var(--glass-core)), transparent),
    linear-gradient(180deg, rgba(255, 255, 255, var(--glass-sheen)), transparent 55%);
  box-shadow:
    inset 0 1px 0 rgba(255, 255, 255, 0.24),
    0 0 0 0.75px var(--glass-ring);
}
.btn-glass::after {
  content: "";
  position: absolute;
  z-index: -1;
  pointer-events: none;
  inset-inline: 8px;
  top: 1.5px;
  height: 44%;
  border-radius: 999px;
  background-image: linear-gradient(rgba(255, 255, 255, var(--glass-gloss)), transparent);
}
.btn-glass:hover {
  background-image:
    radial-gradient(60% 70% at 50% 58%, rgba(0, 0, 0, var(--glass-core)), transparent),
    linear-gradient(180deg, rgba(255, 255, 255, var(--glass-sheen-hover)), transparent 55%);
}

.btn-flat {
  color: var(--text-1);
  background: var(--paper);
  box-shadow: 0 0 0 1px var(--line-faint);
}
.btn-flat:hover {
  background-image: linear-gradient(var(--hover), var(--hover));
}
.btn-flat:active {
  background-image: linear-gradient(var(--pressed), var(--pressed));
}

.btn-icon {
  appearance: none;
  width: 28px;
  height: 28px;
  border-radius: 999px;
  border: 0;
  background: var(--paper);
  color: var(--text-2);
  box-shadow: 0 0 0 1px var(--line-faint);
  display: inline-flex;
  align-items: center;
  justify-content: center;
  cursor: pointer;
  transition: color 120ms ease, background-color 120ms ease, transform 110ms ease;
}
.btn-icon:hover {
  color: var(--text-1);
  background-image: linear-gradient(var(--hover), var(--hover));
}
.btn-icon:active { transform: scale(0.96); }

/* Alert & Skeletons */
.alert {
  padding: 10px 12px;
  border-radius: 10px;
  display: flex;
  flex-direction: column;
  gap: 2px;
}
.alert-warn { background: var(--warn-tint); color: var(--warn-text); }
.alert-title { font-weight: 600; font-size: 12px; }
.alert-desc { margin: 0; font-size: 12px; opacity: 0.92; }

.skel {
  border-radius: 6px;
  background: var(--field);
  margin-bottom: 8px;
}
.skel-title { height: 15px; width: 56%; }
.skel-sub { height: 12px; width: 34%; }
.skel-bar { height: 6px; width: 100%; border-radius: 999px; margin: 12px 0; }
.skel-row { height: 12px; width: 82%; margin-bottom: 0; }

/* Footer */
.app-footer {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  padding-top: 2px;
}
.foot-meta { font-size: 11px; color: var(--text-2); }

@media (max-width: 480px) {
  .pillars-grid { grid-template-columns: 1fr; }
  .pillar-box { border-right: none; border-bottom: 1px solid var(--line-faint); }
  .pillar-box:last-child { border-bottom: none; }
}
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
