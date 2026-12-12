'use client'

import { useState, useSyncExternalStore } from 'react'
import { Badge } from '@/components/glaze/ui/badge'
import {
  Card,
  CardAction,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardMeta,
  CardTitle,
} from '@/components/glaze/ui/card'
import { CodeBlock } from '@/components/glaze/ui/code-block'
import {
  DataList,
  DataListItem,
  DataListLabel,
  DataListValue,
} from '@/components/glaze/ui/data-list'
import {
  SegmentedControl,
  SegmentedControlItem,
} from '@/components/glaze/ui/segmented-control'
import { Status } from '@/components/glaze/ui/status'

type AssistantId = 'claude' | 'chatgpt' | 'antigravity' | 'cursor'

const subscribeNone = () => () => {}
const readOrigin = () => window.location.origin

function antigravityConfig(mcpUrl: string): string {
  return `{
  "mcpServers": {
    "vouch": {
      "serverUrl": "${mcpUrl}"
    }
  }
}`
}

function cursorConfig(mcpUrl: string): string {
  return `{
  "mcpServers": {
    "vouch": {
      "url": "${mcpUrl}"
    }
  }
}`
}

const STARTER_PROMPTS: ReadonlyArray<{
  label: string
  prompt: string
  outcome: string
}> = [
  {
    label: 'Browse live drops',
    prompt: 'Show me the live Vouch drops',
    outcome:
      'Opens interactive drop cards with live supply, human vs. bot counts, and links to claim on Vouch or as a Solana Blink.',
  },
  {
    label: 'Check a wallet score',
    prompt:
      'Check Vouch reputation for 86xCnPeV69n6t3DnyGvkKobf9FdN2H9oiVDdaMpo2MMY',
    outcome:
      'Displays the Human Authenticity Tier, 0-100 score breakdown, and verifiable CoinGecko proof.',
  },
  {
    label: 'Verify a Vouch Pass',
    prompt: 'Inspect Vouch pass <receipt address>',
    outcome:
      'Reads the on-chain receipt and renders a verifiable Vouch Pass card with holder and claim time.',
  },
]

/**
 * Consumer-friendly guide for connecting Vouch's MCP App and live event feed to
 * Claude, ChatGPT, Antigravity, or Cursor. Pure static client island; zero secrets required.
 */
export function AgentsConnect({ defaultOrigin }: { defaultOrigin: string }) {
  const origin = useSyncExternalStore(
    subscribeNone,
    readOrigin,
    () => defaultOrigin,
  )
  const [assistant, setAssistant] = useState<AssistantId>('claude')
  const mcpUrl = `${origin}/api/mcp`

  return (
    <div className='grid gap-8 lg:grid-cols-12 lg:items-start'>
      {/* Left: 1-click endpoint + trust posture */}
      <div className='flex flex-col gap-6 lg:col-span-5 lg:sticky lg:top-20'>
        <Card aria-labelledby='agents-endpoint-heading'>
          <CardHeader>
            <CardTitle>
              <h2 id='agents-endpoint-heading' className='type-label'>
                Connection address
              </h2>
            </CardTitle>
            <CardDescription>
              Paste this address into any assistant that supports MCP Apps.
            </CardDescription>
            <CardAction>
              <Status status='ok' size='sm'>
                Live
              </Status>
            </CardAction>
          </CardHeader>
          <CardContent className='flex flex-col gap-3'>
            <CodeBlock
              code={mcpUrl}
              filename='Vouch MCP endpoint'
              language='text'
              defaultWrap
              wrapToggle={false}
              copyLabel='Copy Vouch MCP address'
            />
          </CardContent>
          <CardContent flush>
            <DataList className='px-3 py-1'>
              <DataListItem className='rule-row flex-row items-center justify-between'>
                <DataListLabel>Account needed</DataListLabel>
                <DataListValue className='justify-end'>None</DataListValue>
              </DataListItem>
              <DataListItem className='rule-row flex-row items-center justify-between'>
                <DataListLabel>Wallet access</DataListLabel>
                <DataListValue className='justify-end'>
                  Read-only checks
                </DataListValue>
              </DataListItem>
              <DataListItem className='rule-row flex-row items-center justify-between'>
                <DataListLabel>Live alerts</DataListLabel>
                <DataListValue className='justify-end'>
                  Claims, surges &amp; new drops
                </DataListValue>
              </DataListItem>
            </DataList>
          </CardContent>
          <CardFooter className='items-start'>
            <p className='me-auto pe-3 py-0.5 whitespace-normal overflow-visible type-caption text-text-2'>
              Your assistant never sees private keys. Claims always sign in your
              own wallet.
            </p>
          </CardFooter>
        </Card>
      </div>

      {/* Right: Assistant setup switcher + starter prompts */}
      <div className='flex flex-col gap-6 lg:col-span-7'>
        <Card aria-labelledby='agents-setup-heading'>
          <CardHeader>
            <CardTitle>
              <h2 id='agents-setup-heading' className='type-label'>
                Connect your assistant
              </h2>
            </CardTitle>
            <CardDescription>
              Pick where you chat to see the quickest setup.
            </CardDescription>
            <CardAction>
              <Badge>Interactive cards</Badge>
            </CardAction>
          </CardHeader>
          <CardContent className='flex flex-col gap-5'>
            <SegmentedControl
              value={assistant}
              onValueChange={v => {
                if (v) setAssistant(v as AssistantId)
              }}
              aria-label='Choose an AI assistant'
            >
              <SegmentedControlItem value='claude'>Claude</SegmentedControlItem>
              <SegmentedControlItem value='chatgpt'>
                ChatGPT
              </SegmentedControlItem>
              <SegmentedControlItem value='antigravity'>
                Antigravity
              </SegmentedControlItem>
              <SegmentedControlItem value='cursor'>Cursor</SegmentedControlItem>
            </SegmentedControl>

            {assistant === 'claude' ? (
              <ol className='flex flex-col gap-2.5 type-body-sm text-text-2'>
                <li>
                  <span className='font-medium text-text-1'>1.</span> Open{' '}
                  <span className='font-medium text-text-1'>
                    Plugins → Add → Add custom connector
                  </span>{' '}
                  in Claude web or desktop (also under{' '}
                  <span className='font-medium text-text-1'>
                    Settings → Plugins → Browse plugins
                  </span>
                  ).
                </li>
                <li>
                  <span className='font-medium text-text-1'>2.</span> Name it{' '}
                  <span className='font-medium text-text-1'>Vouch</span>, paste
                  the connection address on the left, and click{' '}
                  <span className='font-medium text-text-1'>Add</span>.
                </li>
                <li>
                  <span className='font-medium text-text-1'>3.</span> Start a
                  chat and ask for live drops or any wallet score. Vouch cards
                  render right inside the reply.
                </li>
              </ol>
            ) : null}

            {assistant === 'chatgpt' ? (
              <ol className='flex flex-col gap-2.5 type-body-sm text-text-2'>
                <li>
                  <span className='font-medium text-text-1'>1.</span> Open{' '}
                  <span className='font-medium text-text-1'>Plugins</span>{' '}
                  (<span className='mono text-text-1'>chatgpt.com/plugins</span>
                  ) or{' '}
                  <span className='font-medium text-text-1'>
                    Settings → Apps &amp; Connectors
                  </span>
                  . If custom servers are hidden, turn on{' '}
                  <span className='font-medium text-text-1'>Developer mode</span>{' '}
                  in Settings first.
                </li>
                <li>
                  <span className='font-medium text-text-1'>2.</span> Click{' '}
                  <span className='font-medium text-text-1'>
                    + → Add custom MCP server
                  </span>
                  , name it{' '}
                  <span className='font-medium text-text-1'>Vouch</span>, paste
                  the connection address on the left, choose{' '}
                  <span className='font-medium text-text-1'>
                    No authentication
                  </span>
                  , and create.
                </li>
                <li>
                  <span className='font-medium text-text-1'>3.</span> Enable{' '}
                  <span className='font-medium text-text-1'>Vouch</span> and
                  start a chat to browse drops, check wallet scores, and inspect
                  passes.
                </li>
              </ol>
            ) : null}

            {assistant === 'antigravity' ? (
              <div className='flex flex-col gap-3'>
                <p className='type-body-sm text-text-2'>
                  Run one command with the Antigravity CLI to register Vouch
                  globally:
                </p>
                <CodeBlock
                  code={`agy mcp add vouch ${mcpUrl}`}
                  filename='Antigravity CLI'
                  language='bash'
                  defaultWrap
                  wrapToggle={false}
                  copyLabel='Copy Antigravity CLI command'
                />
                <p className='type-body-sm text-text-2'>
                  Or open{' '}
                  <span className='font-medium text-text-1'>
                    Customizations → Installed → MCP Servers
                  </span>{' '}
                  and add this to{' '}
                  <span className='mono text-text-1'>
                    ~/.gemini/config/mcp_config.json
                  </span>{' '}
                  (gives you inline cards and the{' '}
                  <span className='font-medium text-text-1'>Vouch Drops</span>{' '}
                  side pane):
                </p>
                <CodeBlock
                  code={antigravityConfig(mcpUrl)}
                  filename='mcp_config.json'
                  language='json'
                  defaultWrap
                  wrapToggle={false}
                  copyLabel='Copy Antigravity config'
                />
              </div>
            ) : null}

            {assistant === 'cursor' ? (
              <div className='flex flex-col gap-3'>
                <p className='type-body-sm text-text-2'>
                  Open{' '}
                  <span className='font-medium text-text-1'>
                    Cursor Settings → Tools &amp; MCP → Add Custom MCP
                  </span>{' '}
                  (or edit{' '}
                  <span className='mono text-text-1'>~/.cursor/mcp.json</span>{' '}
                  globally /{' '}
                  <span className='mono text-text-1'>.cursor/mcp.json</span> per
                  project):
                </p>
                <CodeBlock
                  code={cursorConfig(mcpUrl)}
                  filename='mcp.json'
                  language='json'
                  defaultWrap
                  wrapToggle={false}
                  copyLabel='Copy Cursor config'
                />
              </div>
            ) : null}
          </CardContent>
        </Card>

        <Card aria-labelledby='agents-prompts-heading'>
          <CardHeader>
            <CardTitle>
              <h2 id='agents-prompts-heading' className='type-label'>
                Try asking right away
              </h2>
            </CardTitle>
            <CardDescription>
              Copy any starter prompt into your connected assistant.
            </CardDescription>
          </CardHeader>
          <CardContent className='flex flex-col gap-4'>
            {STARTER_PROMPTS.map(item => (
              <div key={item.label} className='flex flex-col gap-1.5'>
                <CodeBlock
                  code={item.prompt}
                  filename={item.label}
                  language='text'
                  defaultWrap
                  wrapToggle={false}
                  copyLabel={`Copy prompt: ${item.label}`}
                />
                <p className='type-caption text-text-2'>{item.outcome}</p>
              </div>
            ))}
          </CardContent>
          <CardFooter>
            <CardMeta>
              Onchain &amp; market data powered by CoinGecko API
            </CardMeta>
          </CardFooter>
        </Card>
      </div>
    </div>
  )
}
