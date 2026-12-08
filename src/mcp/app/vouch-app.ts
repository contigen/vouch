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

const app = new App({ name: 'Vouch', version: '1.0.0' }, {}, { autoResize: true })
const root = document.getElementById('app') as HTMLElement

let lastPayload: VouchAppPayload | null = null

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

function createMark(): SVGSVGElement {
  const ns = 'http://www.w3.org/2000/svg'
  const svg = document.createElementNS(ns, 'svg')
  svg.setAttribute('width', '16')
  svg.setAttribute('height', '16')
  svg.setAttribute('viewBox', '0 0 18 18')
  svg.setAttribute('fill', 'none')
  svg.setAttribute('aria-hidden', 'true')
  const p1 = document.createElementNS(ns, 'path')
  p1.setAttribute('d', 'M3.25 4.25L7.9 13.75L14.75 4.25')
  p1.setAttribute('stroke', 'currentColor')
  p1.setAttribute('stroke-width', '1.75')
  p1.setAttribute('stroke-linecap', 'round')
  p1.setAttribute('stroke-linejoin', 'round')
  const p2 = document.createElementNS(ns, 'path')
  p2.setAttribute('d', 'M10.8 4.25L7.9 8.6')
  p2.setAttribute('stroke', 'currentColor')
  p2.setAttribute('stroke-width', '1.4')
  p2.setAttribute('stroke-linecap', 'round')
  p2.setAttribute('opacity', '0.45')
  svg.append(p1, p2)
  return svg
}

function canOpenLinks(): boolean {
  return Boolean(app.getHostCapabilities()?.openLinks)
}

function canCallTools(): boolean {
  return Boolean(app.getHostCapabilities()?.serverTools)
}

function actionButton(
  label: string,
  primary: boolean,
  onClick: () => void,
): HTMLButtonElement {
  const btn = el(
    'button',
    primary ? 'btn btn-primary' : 'btn btn-secondary',
    label,
  )
  btn.type = 'button'
  btn.addEventListener('click', onClick)
  return btn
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

function cardShell(titleText: string, subtitleText: string, badge?: { label: string; tone: 'ok' | 'warn' | 'fail' | 'neutral' }) {
  const card = el('section', 'card')
  const header = el('header', 'card-header')
  const brandRow = el('div', 'brand-row')
  const titleWrap = el('div', 'brand-title')
  titleWrap.append(createMark(), el('span', 'title', titleText))
  brandRow.append(titleWrap)
  if (badge) {
    brandRow.append(el('span', `pill pill-${badge.tone}`, badge.label))
  }
  header.append(brandRow)
  if (subtitleText) {
    header.append(el('p', 'subtitle', subtitleText))
  }
  card.append(header)
  return card
}

function renderLoading(message: string) {
  root.replaceChildren()
  const card = cardShell('Vouch', message, { label: 'Checking', tone: 'neutral' })
  const body = el('div', 'card-body')
  body.append(el('div', 'skeleton'), el('div', 'skeleton short'))
  card.append(body)
  root.append(card)
}

function renderError(message: string) {
  root.replaceChildren()
  const card = cardShell('Vouch', 'Unable to render result', {
    label: 'Unavailable',
    tone: 'warn',
  })
  const body = el('div', 'card-body')
  body.append(el('p', 'muted', message))
  card.append(body)
  root.append(card)
}

function renderWalletCheck(data: WalletCheckPayload) {
  root.replaceChildren()
  const tone = toneForVerdict(data.verdict)
  const card = cardShell('Vouch Reputation', data.walletShort, {
    label: data.plainStatus,
    tone,
  })

  const body = el('div', 'card-body')

  // Score hero row
  const scoreRow = el('div', 'score-row')
  const scoreBlock = el('div', 'score-block')
  scoreBlock.append(
    el('span', 'score-value mono', String(data.score)),
    el('span', 'score-max mono', '/ 100'),
  )
  const metaBlock = el('div', 'score-meta')
  metaBlock.append(
    el('div', 'meta-label', 'Human Authenticity Score'),
    el(
      'div',
      'meta-sub',
      data.reused ? 'Reused fresh CoinGecko proof' : 'Live CoinGecko mainnet read',
    ),
  )
  scoreRow.append(scoreBlock, metaBlock)
  body.append(scoreRow)

  // Three pillars
  const pillars = el('div', 'grid-3')
  const items: [string, number][] = [
    ['Holdings', data.pillars.holdings],
    ['Activity', data.pillars.activity],
    ['Trading', data.pillars.trading],
  ]
  for (const [label, pts] of items) {
    const stat = el('div', 'stat-box')
    stat.append(el('span', 'stat-label', label), el('span', 'stat-val mono', `${pts} pts`))
    pillars.append(stat)
  }
  body.append(pillars)

  // SHA-256 Proof trail
  if (data.calls.length > 0) {
    const proofBox = el('div', 'proof-box')
    proofBox.append(
      el('div', 'section-label', `Verifiable CoinGecko Proof (${data.calls.length} calls)`),
    )
    const list = el('ul', 'proof-list')
    for (const c of data.calls.slice(0, 4)) {
      const li = el('li', 'proof-row')
      li.append(
        el('span', 'proof-ep mono', c.endpoint),
        el('span', 'proof-hash mono', `${c.httpStatus} · ${c.sha256Short}`),
      )
      list.append(li)
    }
    proofBox.append(list)
    body.append(proofBox)
  }

  // Interactive actions
  const actions = el('div', 'actions')
  if (canOpenLinks()) {
    actions.append(
      actionButton('Open full proof', true, () => openExternal(data.links.proofUrl)),
    )
  }
  if (canCallTools()) {
    actions.append(
      actionButton('Refresh check', false, () => {
        renderLoading(`Re-checking ${data.walletShort}…`)
        void app
          .callServerTool({
            name: 'check_wallet_reputation',
            arguments: { wallet: data.wallet },
          })
          .then(res => handleResult(res))
          .catch(() => renderError('Could not refresh wallet reputation right now.'))
      }),
    )
  }
  if (actions.childElementCount > 0) body.append(actions)

  card.append(body)
  card.append(
    el(
      'footer',
      'card-footer',
      'Onchain & market data powered by CoinGecko API · Calculated by Vouch',
    ),
  )
  root.append(card)
}

function renderDropsFeed(data: DropsFeedPayload) {
  root.replaceChildren()
  const card = cardShell(
    'Vouch Live Drops',
    `${data.totalActive} active ${data.totalActive === 1 ? 'drop' : 'drops'} · Humans claim at face value`,
    { label: 'Devnet', tone: 'neutral' },
  )

  const body = el('div', 'card-body')
  if (data.drops.length === 0) {
    body.append(el('p', 'muted', 'No active drops are published yet.'))
  } else {
    const list = el('div', 'drops-list')
    for (const d of data.drops) {
      const row = el('article', 'drop-item')
      const top = el('div', 'drop-top')
      top.append(
        el('div', 'drop-title', d.title),
        el(
          'span',
          'pill pill-neutral',
          d.type === 'EVENT_PASS' ? 'Event pass' : 'Waitlist',
        ),
      )
      row.append(top)

      const sub = el(
        'div',
        'drop-meta',
        [
          d.priceSummary,
          d.remaining !== null
            ? `${d.remaining}/${d.maxSupply} left`
            : `${d.maxSupply} supply`,
          d.humans !== null && d.bots !== null
            ? `${d.humans} humans · ${d.bots} bots blocked`
            : '',
        ]
          .filter(Boolean)
          .join(' · '),
      )
      row.append(sub)

      if (canOpenLinks()) {
        const btns = el('div', 'actions compact')
        btns.append(
          actionButton('Claim on Vouch', true, () => openExternal(d.dropUrl)),
          actionButton('Solana Blink', false, () => openExternal(d.blinkUrl)),
        )
        row.append(btns)
      }
      list.append(row)
    }
    body.append(list)
  }

  if (canCallTools()) {
    const footerActions = el('div', 'actions')
    footerActions.append(
      actionButton('Refresh drops', false, () => {
        renderLoading('Refreshing live drops…')
        void app
          .callServerTool({ name: 'list_live_drops', arguments: {} })
          .then(res => handleResult(res))
          .catch(() => renderError('Could not refresh drops right now.'))
      }),
    )
    body.append(footerActions)
  }

  card.append(body)
  card.append(
    el('footer', 'card-footer', 'Onchain & market data powered by CoinGecko API'),
  )
  root.append(card)
}

function renderPassReceipt(data: PassReceiptPayload) {
  root.replaceChildren()
  const badge = data.valid
    ? { label: data.plainStatus ?? 'Valid pass', tone: toneForVerdict(data.verdict) }
    : { label: 'Not valid', tone: 'fail' as const }

  const card = cardShell(
    data.dropTitle ?? 'Vouch Pass',
    data.valid ? 'Verified on-chain receipt' : (data.reason ?? 'Receipt not found on chain'),
    badge,
  )

  const body = el('div', 'card-body')
  const dl = el('dl', 'kv-list')
  const rows: [string, string][] = [
    ['Receipt', `${data.receiptAddress.slice(0, 6)}…${data.receiptAddress.slice(-6)}`],
  ]
  if (data.walletShort) rows.push(['Holder', data.walletShort])
  if (data.priceClass) rows.push(['Tier', data.priceClass])
  if (data.claimedAt) rows.push(['Claimed', new Date(data.claimedAt).toLocaleString()])

  for (const [k, v] of rows) {
    const item = el('div', 'kv-row')
    item.append(el('dt', 'kv-k', k), el('dd', 'kv-v mono', v))
    dl.append(item)
  }
  body.append(dl)

  if (canOpenLinks()) {
    const actions = el('div', 'actions')
    actions.append(
      actionButton('Open pass verification', true, () =>
        openExternal(data.links.checkUrl),
      ),
    )
    if (data.links.dropUrl) {
      actions.append(
        actionButton('Open drop', false, () => openExternal(data.links.dropUrl!)),
      )
    }
    body.append(actions)
  }

  card.append(body)
  card.append(el('footer', 'card-footer', 'Solana Devnet · Vouch Pass'))
  root.append(card)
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
