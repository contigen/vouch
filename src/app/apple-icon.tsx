import { ImageResponse } from 'next/og'

export const size = {
  width: 180,
  height: 180,
}
export const contentType = 'image/png'

export default function AppleIcon() {
  return new ImageResponse(
    (
      <div
        style={{
          width: '100%',
          height: '100%',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          background: '#050505',
          borderRadius: 40,
          border: '2px solid rgba(255, 255, 255, 0.12)',
        }}
      >
        <svg
          width='104'
          height='104'
          viewBox='0 0 18 18'
          fill='none'
        >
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
      </div>
    ),
    { ...size },
  )
}
