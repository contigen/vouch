import {
  App,
  applyDocumentTheme,
  applyHostStyleVariables,
  type McpUiHostContext,
} from '@modelcontextprotocol/ext-apps'

interface WalletCheckPayload {
  kind: 'wallet_check'
  wallet: string
  walletShort: string
  score: number
  verdict: 'VERIFIED_HUMAN' | 'NEW_EXPLORER' | 'SUSPECTED_BOT'
  plainStatus: string
  reused: boolean
  proofId: string
  completedAt: string
  pillars: {
    holdings: number
    activity: number
    trading: number
  }
  calls: {
    seq: number
    endpoint: string
    httpStatus: number
    sha256Short: string
    durationMs: number
  }[]
  links: {
    proofUrl: string
    vouchUrl: string
  }
}

interface DropSummaryItem {
  slug: string
  title: string
  type: 'EVENT_PASS' | 'WAITLIST'
  priceSummary: string
  maxSupply: number
  remaining: number | null
  humans: number | null
  bots: number | null
  dropUrl: string
  actionUrl: string
  blinkUrl: string
}

interface DropsFeedPayload {
  kind: 'drops_feed'
  totalActive: number
  drops: DropSummaryItem[]
  vouchUrl: string
}

interface PassReceiptPayload {
  kind: 'pass_receipt'
  valid: boolean
  receiptAddress: string
  dropTitle?: string
  dropSlug?: string
  wallet?: string
  walletShort?: string
  verdict?: string
  plainStatus?: string
  priceClass?: string
  claimedAt?: string
  reason?: string
  links: {
    checkUrl: string
    dropUrl?: string
  }
}

type VouchAppPayload =
  | WalletCheckPayload
  | DropsFeedPayload
  | PassReceiptPayload

type ActiveTab = 'drops' | 'wallet' | 'pass'

const app = new App({ name: 'Vouch', version: '1.0.0' }, {}, { autoResize: true })
const root = document.getElementById('app') as HTMLElement

let lastPayload: VouchAppPayload | null = null
let activeTab: ActiveTab = 'drops'
let walletDraft = ''
let passDraft = ''

function applyContext(ctx?: McpUiHostContext) {
  if (!ctx) return
  if (ctx.theme) applyDocumentTheme(ctx.theme)
  if (ctx.styles?.variables) applyHostStyleVariables(ctx.styles.variables)
}

function el<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  className?: string,
  text?: string,
): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag)
  if (className) node.className = className
  if (text !== undefined) node.textContent = text
  return node
}

function createSvg(
  size: number,
  viewBox: string,
  paths: Array<{ d: string; strokeWidth?: string; opacity?: string }>,
): SVGSVGElement {
  const ns = 'http://www.w3.org/2000/svg'
  const svg = document.createElementNS(ns, 'svg')
  svg.setAttribute('width', String(size))
  svg.setAttribute('height', String(size))
  svg.setAttribute('viewBox', viewBox)
  svg.setAttribute('fill', 'none')
  svg.setAttribute('aria-hidden', 'true')
  for (const p of paths) {
    const path = document.createElementNS(ns, 'path')
    path.setAttribute('d', p.d)
    path.setAttribute('stroke', 'currentColor')
    path.setAttribute('stroke-width', p.strokeWidth ?? '1.6')
    path.setAttribute('stroke-linecap', 'round')
    path.setAttribute('stroke-linejoin', 'round')
    if (p.opacity) path.setAttribute('opacity', p.opacity)
    svg.append(path)
  }
  return svg
}

function createVouchMark(): SVGSVGElement {
  return createSvg(16, '0 0 18 18', [
    { d: 'M3.25 4.25L7.9 13.75L14.75 4.25', strokeWidth: '1.85' },
    { d: 'M10.8 4.25L7.9 8.6', strokeWidth: '1.45', opacity: '0.42' },
  ])
}

function createArrowUpRight(): SVGSVGElement {
  return createSvg(12, '0 0 16 16', [
    { d: 'M5 11L11 5', strokeWidth: '1.5' },
    { d: 'M6 5H11V10', strokeWidth: '1.5' },
  ])
}

function createRefreshIcon(): SVGSVGElement {
  return createSvg(13, '0 0 16 16', [
    { d: 'M13 8a5 5 0 1 1-1.46-3.54L13 6', strokeWidth: '1.5' },
    { d: 'M13 2.75V6H9.75', strokeWidth: '1.5' },
  ])
}

function createBoltIcon(): SVGSVGElement {
  return createSvg(12, '0 0 16 16', [
    { d: 'M8.8 2L3.8 9H8L7.2 14L12.2 7H8L8.8 2Z', strokeWidth: '1.45' },
  ])
}

function canOpenLinks(): boolean {
  return Boolean(app.getHostCapabilities()?.openLinks)
}

function canCallTools(): boolean {
  return Boolean(app.getHostCapabilities()?.serverTools)
}

function openExternal(url: string) {
  if (!/^https?:\/\//i.test(url)) return
  void app.openLink({ url }).catch(() => {})
}

function toneForVerdict(verdict?: string): 'ok' | 'warn' | 'fail' {
  if (verdict === 'VERIFIED_HUMAN') return 'ok'
  if (verdict === 'NEW_EXPLORER') return 'warn'
  return 'fail'
}

function statusPill(
  label: string,
  tone: 'ok' | 'warn' | 'fail' | 'neutral',
  withDot = false,
): HTMLElement {
  const pill = el('span', `badge badge-${tone}`)
  if (withDot) pill.append(el('span', `dot dot-${tone}`))
  pill.append(el('span', undefined, label))
  return pill
}

function glassButton(
  label: string,
  onClick: () => void,
  icon?: SVGSVGElement,
): HTMLButtonElement {
  const btn = el('button', 'btn btn-glass')
  btn.type = 'button'
  btn.append(el('span', undefined, label))
  if (icon) btn.append(icon)
  btn.addEventListener('click', onClick)
  return btn
}

function flatButton(
  label: string,
  onClick: () => void,
  icon?: SVGSVGElement,
): HTMLButtonElement {
  const btn = el('button', 'btn btn-flat')
  btn.type = 'button'
  if (icon) btn.append(icon)
  btn.append(el('span', undefined, label))
  btn.addEventListener('click', onClick)
  return btn
}

function iconButton(
  ariaLabel: string,
  icon: SVGSVGElement,
  onClick: () => void,
): HTMLButtonElement {
  const btn = el('button', 'btn-icon')
  btn.type = 'button'
  btn.setAttribute('aria-label', ariaLabel)
  btn.title = ariaLabel
  btn.append(icon)
  btn.addEventListener('click', onClick)
  return btn
}

function renderTopBar(options: {
  subtitle: string
  badge?: { label: string; tone: 'ok' | 'warn' | 'fail' | 'neutral'; dot?: boolean }
  onRefresh?: () => void
}): HTMLElement {
  const bar = el('header', 'topbar')

  const left = el('div', 'topbar-brand')
  const brandRow = el('div', 'brand-mark-row')
  const markWrap = el('span', 'mark-chip')
  markWrap.append(createVouchMark())
  brandRow.append(markWrap, el('span', 'brand-name', 'Vouch'))
  if (options.badge) {
    brandRow.append(
      statusPill(options.badge.label, options.badge.tone, options.badge.dot),
    )
  }
  left.append(brandRow, el('p', 'topbar-sub', options.subtitle))

  const right = el('div', 'topbar-controls')

  if (canCallTools()) {
    const seg = el('div', 'segmented')
    seg.setAttribute('role', 'tablist')
    seg.setAttribute('aria-label', 'Vouch views')

    const tabs: Array<{ id: ActiveTab; label: string }> = [
      { id: 'drops', label: 'Drops' },
      { id: 'wallet', label: 'Wallet' },
      { id: 'pass', label: 'Pass' },
    ]
    for (const t of tabs) {
      const tabBtn = el(
        'button',
        activeTab === t.id ? 'seg-btn seg-active' : 'seg-btn',
        t.label,
      )
      tabBtn.type = 'button'
      tabBtn.setAttribute('role', 'tab')
      tabBtn.setAttribute('aria-selected', String(activeTab === t.id))
      tabBtn.addEventListener('click', () => {
        activeTab = t.id
        if (t.id === 'drops') {
          if (lastPayload?.kind === 'drops_feed') {
            renderDropsFeed(lastPayload)
          } else {
            fetchDrops()
          }
        } else if (t.id === 'wallet') {
          if (lastPayload?.kind === 'wallet_check') {
            renderWalletCheck(lastPayload)
          } else {
            renderLookupPrompt('wallet')
          }
        } else if (lastPayload?.kind === 'pass_receipt') {
          renderPassReceipt(lastPayload)
        } else {
          renderLookupPrompt('pass')
        }
      })
      seg.append(tabBtn)
    }
    right.append(seg)

    if (options.onRefresh) {
      right.append(iconButton('Refresh', createRefreshIcon(), options.onRefresh))
    }
  }

  bar.append(left, right)
  return bar
}

function fetchDrops() {
  activeTab = 'drops'
  renderLoading('Reading live Solana drops…')
  void app
    .callServerTool({ name: 'list_live_drops', arguments: {} })
    .then(res => handleResult(res))
    .catch(() => renderError('Could not load live drops right now.'))
}

function fetchWallet(address: string) {
  const trimmed = address.trim()
  if (!trimmed) return
  walletDraft = trimmed
  activeTab = 'wallet'
  renderLoading(`Scoring ${trimmed.slice(0, 6)}…${trimmed.slice(-4)} via CoinGecko…`)
  void app
    .callServerTool({
      name: 'check_wallet_reputation',
      arguments: { wallet: trimmed },
    })
    .then(res => handleResult(res))
    .catch(() => renderError('Could not check wallet reputation right now.'))
}

function fetchPass(receipt: string) {
  const trimmed = receipt.trim()
  if (!trimmed) return
  passDraft = trimmed
  activeTab = 'pass'
  renderLoading(`Verifying pass ${trimmed.slice(0, 6)}…${trimmed.slice(-4)} on Solana…`)
  void app
    .callServerTool({
      name: 'inspect_vouch_pass',
      arguments: { receipt: trimmed },
    })
    .then(res => handleResult(res))
    .catch(() => renderError('Could not verify pass receipt right now.'))
}

function renderFrame(
  topBar: HTMLElement,
  content: HTMLElement,
  footerLeft: string,
  footerRight?: string,
) {
  root.replaceChildren()
  const wrap = el('div', 'frame')
  wrap.append(topBar, content)

  const foot = el('footer', 'app-footer')
  foot.append(el('span', 'foot-meta', footerLeft))
  if (footerRight) {
    foot.append(el('span', 'foot-meta mono', footerRight))
  }
  wrap.append(foot)
  root.append(wrap)
}

function renderLoading(message: string) {
  const top = renderTopBar({
    subtitle: message,
    badge: { label: 'Live', tone: 'neutral', dot: true },
  })
  const grid = el('div', 'drops-grid')
  for (let i = 0; i < 2; i++) {
    const shell = el('div', 'shell')
    const panel = el('div', 'panel pad-card')
    panel.append(
      el('div', 'skel skel-title'),
      el('div', 'skel skel-sub'),
      el('div', 'skel skel-bar'),
      el('div', 'skel skel-row'),
    )
    shell.append(panel)
    grid.append(shell)
  }
  renderFrame(top, grid, 'Onchain & market data powered by CoinGecko API')
}

function renderError(message: string) {
  const top = renderTopBar({
    subtitle: 'Request could not be completed',
    badge: { label: 'Unavailable', tone: 'warn', dot: true },
    onRefresh: canCallTools() ? () => fetchDrops() : undefined,
  })
  const shell = el('div', 'shell')
  const panel = el('div', 'panel pad-card stack-sm')
  const alert = el('div', 'alert alert-warn')
  alert.append(el('div', 'alert-title', 'Could not load Vouch data'), el('p', 'alert-desc', message))
  panel.append(alert)
  if (canCallTools()) {
    const actions = el('div', 'actions')
    actions.append(flatButton('Back to live drops', () => fetchDrops()))
    panel.append(actions)
  }
  shell.append(panel)
  renderFrame(top, shell, 'Vouch MCP App')
}

function renderLookupPrompt(mode: 'wallet' | 'pass') {
  const isWallet = mode === 'wallet'
  const top = renderTopBar({
    subtitle: isWallet
      ? 'Score any Solana wallet with live CoinGecko mainnet data'
      : 'Verify any on-chain Solana Vouch Pass receipt address',
    badge: { label: isWallet ? 'Mainnet read' : 'Devnet check', tone: 'neutral' },
  })

  const shell = el('div', 'shell')
  const panel = el('div', 'panel pad-card stack-md')

  const head = el('div', 'stack-xs')
  head.append(
    el(
      'h2',
      'card-heading',
      isWallet ? 'Check wallet authenticity' : 'Inspect a Vouch Pass',
    ),
    el(
      'p',
      'card-desc',
      isWallet
        ? 'Enter a Solana base58 wallet address to compute its 3-pillar Human Authenticity Score and SHA-256 CoinGecko proof.'
        : 'Paste a Solana ClaimReceipt account address to confirm its drop, holder wallet, tier, and claim timestamp.',
    ),
  )

  const form = el('form', 'lookup-form')
  const input = el('input', 'input mono')
  input.type = 'text'
  input.autocomplete = 'off'
  input.spellcheck = false
  input.placeholder = isWallet
    ? 'Solana wallet address (base58)…'
    : 'Solana receipt address (base58)…'
  input.value = isWallet ? walletDraft : passDraft

  const submit = el(
    'button',
    'btn btn-glass',
    isWallet ? 'Check wallet' : 'Verify pass',
  )
  submit.type = 'submit'

  form.addEventListener('submit', e => {
    e.preventDefault()
    if (isWallet) fetchWallet(input.value)
    else fetchPass(input.value)
  })

  form.append(input, submit)
  panel.append(head, form)
  shell.append(panel)

  const foot = el('div', 'shell-foot')
  foot.append(
    el(
      'span',
      undefined,
      isWallet
        ? 'Read-only check · no signing required'
        : 'Reads directly from the Vouch Solana program',
    ),
  )
  shell.append(foot)

  renderFrame(
    top,
    shell,
    'Onchain & market data powered by CoinGecko API',
    'MCP App',
  )
}

function renderDropsFeed(data: DropsFeedPayload) {
  activeTab = 'drops'
  const totalHumans = data.drops.reduce((acc, d) => acc + (d.humans ?? 0), 0)
  const totalBots = data.drops.reduce((acc, d) => acc + (d.bots ?? 0), 0)

  const top = renderTopBar({
    subtitle: `${data.totalActive} active ${data.totalActive === 1 ? 'drop' : 'drops'} · ${totalHumans} humans verified · ${totalBots} bots blocked`,
    badge: { label: 'Devnet test funds', tone: 'neutral' },
    onRefresh: () => fetchDrops(),
  })

  const body = el('div', 'stack-md')

  if (data.drops.length === 0) {
    const emptyShell = el('div', 'shell')
    const emptyPanel = el('div', 'panel pad-card stack-sm')
    emptyPanel.append(
      el('h2', 'card-heading', 'No active drops yet'),
      el(
        'p',
        'card-desc',
        'Create a drop on Vouch to protect your waitlist or event pass against automated wallets.',
      ),
    )
    if (canOpenLinks()) {
      const actions = el('div', 'actions')
      actions.append(
        glassButton(
          'Open Vouch',
          () => openExternal(data.vouchUrl),
          createArrowUpRight(),
        ),
      )
      emptyPanel.append(actions)
    }
    emptyShell.append(emptyPanel)
    body.append(emptyShell)
  } else {
    const grid = el('div', 'drops-grid')
    for (const drop of data.drops) {
      const shell = el('article', 'shell')
      const panel = el('div', 'panel')

      // Card header
      const header = el('div', 'card-head')
      const titleBlock = el('div', 'min-w-0 stack-2xs')
      titleBlock.append(
        el('h3', 'card-heading truncate', drop.title),
        el('p', 'card-desc', drop.priceSummary),
      )
      header.append(
        titleBlock,
        statusPill(
          drop.type === 'EVENT_PASS' ? 'Event pass' : 'Waitlist',
          'neutral',
        ),
      )
      panel.append(header)

      // Supply meter section
      const meterSection = el('div', 'card-section stack-xs')
      if (drop.remaining === null) {
        meterSection.append(
          el('p', 'card-desc', `${drop.maxSupply} total supply`),
        )
      } else {
        const claimed = Math.max(0, drop.maxSupply - drop.remaining)
        const pct =
          drop.maxSupply > 0
            ? Math.min(100, Math.round((claimed / drop.maxSupply) * 100))
            : 0
        const supplyRow = el('div', 'supply-row')
        supplyRow.append(
          el('span', 'supply-num mono', String(drop.remaining)),
          el('span', 'supply-of mono', `of ${drop.maxSupply} left`),
        )
        const track = el('div', 'meter-track')
        track.setAttribute('role', 'progressbar')
        track.setAttribute('aria-valuenow', String(claimed))
        track.setAttribute('aria-valuemax', String(drop.maxSupply))
        const fill = el('div', 'meter-fill')
        fill.style.width = `${Math.max(pct, claimed > 0 ? 4 : 0)}%`
        track.append(fill)
        meterSection.append(supplyRow, track)
      }
      panel.append(meterSection)

      // Hairline key-value telemetry list (matches Vouch DropCard)
      const kv = el('dl', 'data-list')
      const rows: Array<[string, string]> = [
        [
          'Humans verified',
          drop.humans !== null ? String(drop.humans) : '—',
        ],
        ['Bots blocked', drop.bots !== null ? String(drop.bots) : '—'],
      ]
      for (const [label, value] of rows) {
        const row = el('div', 'data-row')
        row.append(
          el('dt', 'data-label', label),
          el('dd', 'data-val mono', value),
        )
        kv.append(row)
      }
      panel.append(kv)

      shell.append(panel)

      // Shell footer with Glaze glass primary + flat Spool Blink button
      const foot = el('div', 'shell-foot')
      if (canOpenLinks()) {
        const actions = el('div', 'actions')
        actions.append(
          glassButton(
            'Claim drop',
            () => openExternal(drop.dropUrl),
            createArrowUpRight(),
          ),
          flatButton(
            'Open Blink',
            () => openExternal(drop.blinkUrl),
            createBoltIcon(),
          ),
        )
        foot.append(actions)
      } else {
        foot.append(el('span', 'mono', `/drop/${drop.slug}`))
      }
      shell.append(foot)
      grid.append(shell)
    }
    body.append(grid)
  }

  renderFrame(
    top,
    body,
    'Onchain & market data powered by CoinGecko API',
    'Verified humans claim at face value',
  )
}

function renderWalletCheck(data: WalletCheckPayload) {
  activeTab = 'wallet'
  walletDraft = data.wallet
  const tone = toneForVerdict(data.verdict)

  const top = renderTopBar({
    subtitle: `${data.walletShort} · ${data.reused ? 'Fresh cached proof' : 'Live CoinGecko mainnet read'}`,
    badge: { label: data.plainStatus, tone, dot: true },
    onRefresh: () => fetchWallet(data.wallet),
  })

  const stack = el('div', 'stack-md')

  // Main reputation card shell
  const shell = el('div', 'shell')
  const panel = el('div', 'panel')

  // Score hero + meter
  const hero = el('div', 'score-hero')
  const scoreWrap = el('div', 'score-num-wrap')
  scoreWrap.append(
    el('span', 'score-big mono', String(data.score)),
    el('span', 'score-denom mono', '/ 100'),
  )
  const scoreMeta = el('div', 'stack-2xs text-right')
  scoreMeta.append(
    el('div', 'card-heading', 'Vouch Score'),
    el('div', 'card-desc', 'Calculated by Vouch from mainnet history'),
  )
  hero.append(scoreWrap, scoreMeta)
  panel.append(hero)

  const meterWrap = el('div', 'card-section')
  const track = el('div', 'meter-track')
  const fill = el('div', `meter-fill meter-${tone}`)
  fill.style.width = `${Math.max(0, Math.min(100, data.score))}%`
  track.append(fill)
  meterWrap.append(track)
  panel.append(meterWrap)

  // Three pillars
  const pillars = el('div', 'pillars-grid')
  const pillarList: Array<[string, number, string]> = [
    ['Holdings', data.pillars.holdings, 'Liquid balance depth'],
    ['Activity', data.pillars.activity, 'Timing & counterparties'],
    ['Trading', data.pillars.trading, 'Pool diversity & PnL'],
  ]
  for (const [label, pts, hint] of pillarList) {
    const box = el('div', 'pillar-box')
    box.append(
      el('div', 'pillar-top', label),
      el('div', 'pillar-val mono', `${pts} pts`),
      el('div', 'pillar-hint', hint),
    )
    pillars.append(box)
  }
  panel.append(pillars)

  // CoinGecko SHA-256 Proof table
  if (data.calls.length > 0) {
    const proofSection = el('div', 'proof-section')
    const proofHead = el('div', 'proof-head')
    proofHead.append(
      el('span', 'section-kicker', 'Verifiable CoinGecko Proof'),
      el('span', 'mono proof-count', `${data.calls.length} signed reads`),
    )
    proofSection.append(proofHead)

    const list = el('div', 'data-list')
    for (const c of data.calls.slice(0, 4)) {
      const row = el('div', 'data-row')
      row.append(
        el('span', 'data-label mono truncate', c.endpoint),
        el(
          'span',
          'data-val mono',
          `${c.httpStatus} · ${c.sha256Short} · ${c.durationMs}ms`,
        ),
      )
      list.append(row)
    }
    proofSection.append(list)
    panel.append(proofSection)
  }

  shell.append(panel)

  const foot = el('div', 'shell-foot')
  const footLeft = el('span', 'mono', `Proof ${data.proofId.slice(0, 14)}…`)
  const actions = el('div', 'actions')
  if (canOpenLinks()) {
    actions.append(
      glassButton(
        'Open full proof',
        () => openExternal(data.links.proofUrl),
        createArrowUpRight(),
      ),
    )
  }
  if (canCallTools()) {
    actions.append(flatButton('Check another', () => renderLookupPrompt('wallet')))
  }
  foot.append(footLeft, actions)
  shell.append(foot)
  stack.append(shell)

  renderFrame(
    top,
    stack,
    'Onchain & market data powered by CoinGecko API',
    'Calculated by Vouch',
  )
}

function renderPassReceipt(data: PassReceiptPayload) {
  activeTab = 'pass'
  passDraft = data.receiptAddress
  const tone = data.valid ? toneForVerdict(data.verdict) : 'fail'

  const top = renderTopBar({
    subtitle: data.valid
      ? 'Verified on-chain Solana ClaimReceipt'
      : (data.reason ?? 'Receipt could not be verified on chain'),
    badge: {
      label: data.valid ? (data.plainStatus ?? 'Valid pass') : 'Not valid',
      tone,
      dot: true,
    },
    onRefresh: () => fetchPass(data.receiptAddress),
  })

  const shell = el('div', 'shell')
  const panel = el('div', 'panel')

  const header = el('div', 'card-head')
  const left = el('div', 'min-w-0 stack-2xs')
  left.append(
    el('h2', 'card-heading', data.dropTitle ?? 'Vouch Pass'),
    el(
      'p',
      'card-desc',
      data.valid
        ? 'On-chain proof of human entry'
        : (data.reason ?? 'No valid Vouch pass exists at this address.'),
    ),
  )
  header.append(left, statusPill(data.valid ? 'Verified' : 'Invalid', tone, true))
  panel.append(header)

  const kv = el('dl', 'data-list')
  const rows: Array<[string, string]> = [
    [
      'Receipt',
      data.receiptAddress.length > 16
        ? `${data.receiptAddress.slice(0, 8)}…${data.receiptAddress.slice(-6)}`
        : data.receiptAddress,
    ],
  ]
  if (data.walletShort) rows.push(['Holder', data.walletShort])
  if (data.priceClass) rows.push(['Price class', data.priceClass])
  if (data.claimedAt) {
    rows.push(['Claimed', new Date(data.claimedAt).toLocaleString()])
  }
  for (const [k, v] of rows) {
    const row = el('div', 'data-row')
    row.append(el('dt', 'data-label', k), el('dd', 'data-val mono', v))
    kv.append(row)
  }
  panel.append(kv)
  shell.append(panel)

  const foot = el('div', 'shell-foot')
  const actions = el('div', 'actions')
  if (canOpenLinks()) {
    actions.append(
      glassButton(
        'Open door check',
        () => openExternal(data.links.checkUrl),
        createArrowUpRight(),
      ),
    )
    if (data.links.dropUrl) {
      actions.append(
        flatButton('Open drop', () => openExternal(data.links.dropUrl!)),
      )
    }
  }
  if (canCallTools()) {
    actions.append(flatButton('Check another', () => renderLookupPrompt('pass')))
  }
  foot.append(el('span', undefined, 'Solana Devnet'), actions)
  shell.append(foot)

  renderFrame(top, shell, 'Solana Devnet · Vouch Pass')
}

function handleResult(result: {
  structuredContent?: unknown
  isError?: boolean
  content?: Array<{ type: string; text?: string }>
}) {
  const sc = result.structuredContent as VouchAppPayload | undefined
  if (result.isError || !sc || typeof sc !== 'object' || !('kind' in sc)) {
    const fallbackText =
      result.content?.find(c => c.type === 'text')?.text ??
      'No structured Vouch data returned.'
    renderError(fallbackText)
    return
  }
  lastPayload = sc
  if (sc.kind === 'wallet_check') renderWalletCheck(sc)
  else if (sc.kind === 'drops_feed') renderDropsFeed(sc)
  else if (sc.kind === 'pass_receipt') renderPassReceipt(sc)
  else renderError('Unsupported Vouch payload.')
}

// Register all handlers before connect() so no initial notification is missed.
app.ontoolinput = () => {
  renderLoading('Loading live Vouch data…')
}
app.ontoolresult = res => {
  handleResult(res)
}
app.ontoolcancelled = () => {
  if (!lastPayload) renderError('Request was cancelled.')
}
app.onhostcontextchanged = ctx => {
  applyContext(ctx)
}

renderLoading('Connecting to Vouch…')
void app.connect().then(() => {
  applyContext(app.getHostContext())
})
