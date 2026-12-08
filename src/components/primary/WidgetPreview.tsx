'use client'

import { useState, useSyncExternalStore } from 'react'
import {
  VouchReputation,
  isValidSiteKey,
  type VouchWidgetResult,
} from '@/components/VouchReputation'
import { Badge } from '@/components/glaze/ui/badge'
import { Button } from '@/components/glaze/ui/button'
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
import { Field, FieldDescription, FieldLabel } from '@/components/glaze/ui/field'
import { Input } from '@/components/glaze/ui/input'
import { Status } from '@/components/glaze/ui/status'

const subscribeNone = () => () => {}
const readOrigin = () => window.location.origin

function snippetHtml(origin: string, key: string): string {
  return `<div
  data-vouch-site="${key}"
  data-vouch-callback="onVouch"
></div>
<script src="${origin}/vouch-widget.js" async></script>
<script>
  function onVouch(detail) {
    if (detail.type === 'result') {
      // Send detail.token to your server and confirm with POST /api/widget/verify.
    }
  }
</script>`
}

function snippetReact(origin: string, key: string): string {
  return `import { VouchReputation } from './VouchReputation'

export function Gate() {
  return (
    <VouchReputation
      siteKey="${key}"
      vouchOrigin="${origin}"
      onResult={(detail) => {
        if (detail.type === 'result') {
          // Confirm detail.token on your server via POST /api/widget/verify.
        }
      }}
    />
  )
}`
}

function snippetRegister(origin: string): string {
  return `bun --conditions react-server scripts/register-widget-site.ts \\
  --owner <YOUR_WALLET_ADDRESS> \\
  --name "My App" \\
  --origin "${origin}"`
}

function snippetVerify(origin: string): string {
  return `curl -X POST "${origin}/api/widget/verify" \\
  -H "Content-Type: application/json" \\
  -H "Authorization: Bearer $VOUCH_SITE_SECRET" \\
  -d '{"token":"<TOKEN_FROM_BROWSER>"}'`
}

/**
 * Interactive preview and copy-ready embed guide for the cross-site Vouch reputation widget.
 * When a registered site key is entered, mounts the real iframe and surfaces its messages live.
 */
export function WidgetPreview() {
  const origin = useSyncExternalStore(
    subscribeNone,
    readOrigin,
    () => 'https://vouch.example',
  )
  const [siteKeyInput, setSiteKeyInput] = useState('')
  const [activeKey, setActiveKey] = useState('')
  const [events, setEvents] = useState<VouchWidgetResult[]>([])

  const trimmed = siteKeyInput.trim()
  const displayKey = trimmed && isValidSiteKey(trimmed) ? trimmed : 'vs_your_site_key'
  const canPreview = isValidSiteKey(trimmed)

  function loadPreview(e: React.FormEvent) {
    e.preventDefault()
    if (!canPreview) return
    setEvents([])
    setActiveKey(trimmed)
  }

  return (
    <div className='grid gap-8 lg:grid-cols-12 lg:items-start'>
      {/* Left: Live iframe preview */}
      <div className='flex flex-col gap-6 lg:col-span-5 lg:sticky lg:top-20'>
        <Card aria-labelledby='widget-preview-heading'>
          <CardHeader>
            <CardTitle>
              <h2 id='widget-preview-heading' className='type-label'>
                Live preview
              </h2>
            </CardTitle>
            <CardDescription>
              Paste a site key registered for{' '}
              <span className='mono text-text-1'>{origin}</span> to mount the
              real iframe here.
            </CardDescription>
            <CardAction>
              <Badge>{activeKey ? 'Mounted' : 'Ready'}</Badge>
            </CardAction>
          </CardHeader>
          <CardContent className='flex flex-col gap-4'>
            <form onSubmit={loadPreview} className='flex flex-col gap-3'>
              <Field name='siteKey'>
                <FieldLabel>Site key</FieldLabel>
                <Input
                  value={siteKeyInput}
                  onChange={e => setSiteKeyInput(e.target.value)}
                  placeholder='vs_...'
                  autoComplete='off'
                  autoCapitalize='off'
                  spellCheck={false}
                  mono
                />
                <FieldDescription>
                  Create one with the command on the right, including this page
                  origin or your external app origin.
                </FieldDescription>
              </Field>
              <div className='flex items-center gap-2'>
                <Button type='submit' size='sm' disabled={!canPreview}>
                  Load preview
                </Button>
                {activeKey ? (
                  <Button
                    type='button'
                    size='sm'
                    variant='secondary'
                    onClick={() => {
                      setActiveKey('')
                      setEvents([])
                    }}
                  >
                    Clear
                  </Button>
                ) : null}
              </div>
            </form>

            {activeKey ? (
              <div className='rounded-panel border border-line bg-field p-3'>
                <VouchReputation
                  key={activeKey}
                  siteKey={activeKey}
                  vouchOrigin={origin}
                  onResult={detail =>
                    setEvents(prev => [detail, ...prev].slice(0, 5))
                  }
                />
              </div>
            ) : (
              <div className='flex flex-col gap-2 rounded-panel border border-line-faint bg-field p-4'>
                <Status status='idle' size='sm'>
                  Waiting for a site key
                </Status>
                <p className='type-body-sm text-text-2'>
                  The widget fails closed for unregistered sites so other pages
                  cannot frame your check. Register a site key to see it live
                  here or inside an external app.
                </p>
              </div>
            )}
          </CardContent>
          {events.length > 0 ? (
            <CardContent flush>
              <div className='flex flex-col gap-2 px-3 py-3'>
                <p className='type-label-sm text-text-2'>Host messages</p>
                <ul className='flex flex-col gap-1.5'>
                  {events.map((ev, i) => (
                    <li
                      key={`${ev.type}-${i}`}
                      className='flex items-center justify-between gap-2 type-caption'
                    >
                      <Status
                        status={
                          ev.type === 'result'
                            ? 'ok'
                            : ev.type === 'unavailable'
                              ? 'warn'
                              : 'fail'
                        }
                        size='sm'
                      >
                        {ev.type}
                      </Status>
                      <span className='mono truncate text-text-2'>
                        {ev.type === 'result'
                          ? `${ev.token.slice(0, 18)}…`
                          : ev.site}
                      </span>
                    </li>
                  ))}
                </ul>
              </div>
            </CardContent>
          ) : null}
          <CardFooter>
            <CardMeta>Cookieless iframe · strict origin check</CardMeta>
          </CardFooter>
        </Card>
      </div>

      {/* Right: 3-step external app integration */}
      <div className='flex flex-col gap-6 lg:col-span-7'>
        <Card>
          <CardHeader>
            <CardTitle>1. Register your external app</CardTitle>
            <CardDescription>
              Each host origin is pinned in the frame policy. Pass every origin
              that will embed the widget.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <CodeBlock
              code={snippetRegister(origin)}
              filename='Register a site'
              language='bash'
              copyLabel='Copy registration command'
            />
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>2. Embed on your site</CardTitle>
            <CardDescription>
              Drop the script tag into any HTML page, or mount the React
              component in a React app.
            </CardDescription>
          </CardHeader>
          <CardContent className='flex flex-col gap-4'>
            <CodeBlock
              code={snippetHtml(origin, displayKey)}
              filename='HTML snippet'
              language='text'
              copyLabel='Copy HTML snippet'
            />
            <CodeBlock
              code={snippetReact(origin, displayKey)}
              filename='React component'
              language='tsx'
              copyLabel='Copy React snippet'
            />
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>3. Confirm the result on your server</CardTitle>
            <CardDescription>
              Never trust browser messages alone. Exchange the one-use token on
              your backend with your site secret.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <CodeBlock
              code={snippetVerify(origin)}
              filename='Server verification'
              language='bash'
              copyLabel='Copy verification command'
            />
          </CardContent>
          <CardFooter>
            <CardMeta>
              Each token verifies once and expires after a few minutes.
            </CardMeta>
          </CardFooter>
        </Card>
      </div>
    </div>
  )
}
