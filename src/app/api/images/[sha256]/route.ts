import { apiError, newRequestId } from '@/lib/request'
import { isImageHash, loadImage } from '@/lib/images'

export async function GET(
  _request: Request,
  { params }: { params: Promise<{ sha256: string }> },
) {
  const requestId = await newRequestId()
  const { sha256 } = await params
  const id = sha256.toLowerCase()
  if (!isImageHash(id)) return apiError(requestId, 'not_found', 404, 'Not found.')

  let image
  try {
    image = await loadImage(id)
  } catch {
    return apiError(requestId, 'service_unavailable', 503, 'The service is unavailable. Try again shortly.', {
      'Retry-After': '30',
    })
  }
  if (!image) return apiError(requestId, 'not_found', 404, 'Not found.')

  // Content-addressed, so the bytes behind this URL never change.
  return new Response(Buffer.from(image.bytes), {
    status: 200,
    headers: {
      'Content-Type': image.mime,
      'Content-Length': String(image.bytes.length),
      'Cache-Control': 'public, max-age=31536000, immutable',
      'X-Content-Type-Options': 'nosniff',
      'Access-Control-Allow-Origin': '*',
      'Cross-Origin-Resource-Policy': 'cross-origin',
      ETag: `"${id}"`,
    },
  })
}
