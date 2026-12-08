import { ImageResponse } from 'next/og'
import { readFile } from 'node:fs/promises'
import { join } from 'node:path'

export const alt = 'Vouch — Human-verified drops on Solana'
export const size = {
  width: 1200,
  height: 630,
}
export const contentType = 'image/png'

async function loadOptionalFont(filename: string): Promise<ArrayBuffer | null> {
  try {
    const buf = await readFile(join(process.cwd(), 'public/fonts/glaze', filename))
    return buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength)
  } catch {
    return null
  }
}

const CAPSULES: ReadonlyArray<'human' | 'bot' | 'open'> = [
  'human',
  'human',
  'human',
  'human',
  'bot',
  'human',
  'human',
  'bot',
  'human',
  'human',
  'human',
  'bot',
  'open',
  'open',
  'open',
  'open',
  'open',
  'open',
]

const TIERS = [
  {
    name: 'Verified human',
    note: 'History matches a real person',
    badge: 'Listed price',
    color: '#4ade80',
  },
  {
    name: 'New wallet',
    note: 'Refundable deposit or referral',
    badge: 'Deposit',
    color: '#fbbf24',
  },
  {
    name: 'Looks automated',
    note: 'Higher price funds cashback',
    badge: 'Blocked',
    color: '#f87171',
  },
] as const

export default async function OpenGraphImage() {
  const [regular, semibold] = await Promise.all([
    loadOptionalFont('PPNeueMontreal-Regular.otf'),
    loadOptionalFont('PPNeueMontreal-Semibold.otf'),
  ])

  const fonts: NonNullable<ConstructorParameters<typeof ImageResponse>[1]>['fonts'] = []
  if (regular) {
    fonts.push({
      name: 'VouchSans',
      data: regular,
      weight: 400,
      style: 'normal',
    })
  }
  if (semibold) {
    fonts.push({
      name: 'VouchSans',
      data: semibold,
      weight: 600,
      style: 'normal',
    })
  }

  return new ImageResponse(
    (
      <div
        style={{
          width: '100%',
          height: '100%',
          display: 'flex',
          flexDirection: 'column',
          justifyContent: 'space-between',
          background: '#050505',
          color: '#f5f5f4',
          padding: '48px 56px',
          fontFamily: fonts.length > 0 ? 'VouchSans, sans-serif' : 'sans-serif',
        }}
      >
        {/* Top architectural bar */}
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            borderBottom: '1px solid rgba(255, 255, 255, 0.08)',
            paddingBottom: '22px',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
            <svg width='26' height='26' viewBox='0 0 18 18' fill='none'>
              <path
                d='M3.25 4.25L7.9 13.75L14.75 4.25'
                stroke='#FFFFFF'
                strokeWidth='1.75'
                strokeLinecap='round'
                strokeLinejoin='round'
              />
              <path
                d='M10.8 4.25L7.9 8.6'
                stroke='rgba(255, 255, 255, 0.45)'
                strokeWidth='1.4'
                strokeLinecap='round'
              />
            </svg>
            <span
              style={{
                fontSize: 24,
                fontWeight: 600,
                letterSpacing: '-0.02em',
              }}
            >
              Vouch
            </span>
          </div>
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: '10px',
              fontSize: 16,
              color: 'rgba(255, 255, 255, 0.58)',
            }}
          >
            <span>Human-verified drops on Solana</span>
          </div>
        </div>

        {/* Main split stage */}
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: '48px',
            flex: 1,
            paddingTop: '28px',
            paddingBottom: '28px',
          }}
        >
          {/* Left editorial statement */}
          <div
            style={{
              display: 'flex',
              flexDirection: 'column',
              gap: '20px',
              width: '540px',
            }}
          >
            <div
              style={{
                fontSize: 54,
                lineHeight: 1.08,
                fontWeight: 400,
                letterSpacing: '-0.03em',
                color: '#f5f5f4',
              }}
            >
              Prove you&apos;re a real person and claim the drop.
            </div>
            <div
              style={{
                fontSize: 21,
                lineHeight: 1.45,
                color: 'rgba(255, 255, 255, 0.62)',
              }}
            >
              Free 20-second wallet check. Verified people get in first; bots
              put down a deposit or fund human cashback.
            </div>
          </div>

          {/* Right Glaze x Flux protection card */}
          <div
            style={{
              display: 'flex',
              flexDirection: 'column',
              width: '480px',
              borderRadius: '18px',
              background: '#111111',
              border: '1px solid rgba(255, 255, 255, 0.10)',
              padding: '5px',
            }}
          >
            <div
              style={{
                display: 'flex',
                flexDirection: 'column',
                borderRadius: '13px',
                background: '#171717',
                border: '1px solid rgba(255, 255, 255, 0.08)',
                overflow: 'hidden',
              }}
            >
              {/* Card header */}
              <div
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  padding: '18px 20px 14px 20px',
                }}
              >
                <div style={{ display: 'flex', flexDirection: 'column', gap: '3px' }}>
                  <span style={{ fontSize: 17, fontWeight: 600, color: '#f5f5f4' }}>
                    Drop protection
                  </span>
                  <span style={{ fontSize: 14, color: 'rgba(255, 255, 255, 0.55)' }}>
                    Live gate rules on Solana
                  </span>
                </div>
                <span
                  style={{
                    fontSize: 14,
                    color: '#4ade80',
                  }}
                >
                  Active
                </span>
              </div>

              {/* Capsule strip */}
              <div
                style={{
                  display: 'flex',
                  gap: '5px',
                  padding: '4px 20px 18px 20px',
                }}
              >
                {CAPSULES.map((tone, i) => (
                  <div
                    key={i}
                    style={{
                      flex: 1,
                      height: '28px',
                      borderRadius: '999px',
                      background:
                        tone === 'bot'
                          ? '#ef6c57'
                          : tone === 'human'
                            ? 'rgba(255, 255, 255, 0.45)'
                            : 'rgba(255, 255, 255, 0.10)',
                    }}
                  />
                ))}
              </div>

              {/* Tier hairline rows */}
              <div
                style={{
                  display: 'flex',
                  flexDirection: 'column',
                  borderTop: '1px solid rgba(255, 255, 255, 0.08)',
                }}
              >
                {TIERS.map((t, i) => (
                  <div
                    key={t.name}
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      padding: '13px 20px',
                      borderTop:
                        i > 0 ? '1px solid rgba(255, 255, 255, 0.06)' : 'none',
                    }}
                  >
                    <div style={{ display: 'flex', flexDirection: 'column', gap: '2px' }}>
                      <span style={{ fontSize: 15, color: '#f5f5f4' }}>
                        {t.name}
                      </span>
                      <span
                        style={{
                          fontSize: 13,
                          color: 'rgba(255, 255, 255, 0.52)',
                        }}
                      >
                        {t.note}
                      </span>
                    </div>
                    <span style={{ fontSize: 14, color: t.color }}>
                      {t.badge}
                    </span>
                  </div>
                ))}
              </div>
            </div>

            {/* Shell foot */}
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                padding: '10px 16px',
                fontSize: 13,
                color: 'rgba(255, 255, 255, 0.55)',
              }}
            >
              <span>Public history only · No ID upload</span>
              <span style={{ color: '#f5f5f4' }}>vouch</span>
            </div>
          </div>
        </div>

        {/* Bottom Flux-inspired economic loop hairline bar */}
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            borderTop: '1px solid rgba(255, 255, 255, 0.08)',
            paddingTop: '18px',
            fontSize: 15,
            color: 'rgba(255, 255, 255, 0.48)',
          }}
        >
          <span>the protection loop</span>
          <span>connect → verify → claim → cashback</span>
        </div>
      </div>
    ),
    {
      ...size,
      ...(fonts.length > 0 ? { fonts } : {}),
    },
  )
}
