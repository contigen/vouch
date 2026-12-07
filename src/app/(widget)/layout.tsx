import type { ReactNode } from 'react'

/**
 * Layout for the embeddable widget. It adds no header, footer or demo banner: the widget
 * lives in a host site's iframe. The root layout still supplies the Glaze scope and the
 * wallet providers.
 */
export default function WidgetLayout({ children }: { children: ReactNode }) {
  return <>{children}</>
}
