import React from "react"
import type { Metadata, Viewport } from "next"
import { Inter } from "next/font/google"
import { headers } from "next/headers"

import "./globals.css"

import { ClientProviders } from "@/components/client-providers"
import { ProtectedLayout } from "@/components/protected-layout"
import { HotToaster } from "@/components/hot-toaster"
import { AiChatBubble } from "@/components/ai-chat-bubble"
import { parseTenantSlug, resolveAssetUrl } from "@/lib/tenant"

const _inter = Inter({ subsets: ["latin"], variable: "--font-inter" })

const DEFAULT_METADATA: Metadata = {
  title: "Bi360 by Bi-voo",
  description: "Sistema de facturación y gestión de cobros — Bi360 by Bi-voo",
  manifest: "/manifest.json",
  appleWebApp: {
    capable: true,
    statusBarStyle: "black-translucent",
    title: "Bi360",
  },
  icons: {
    icon: "/icon.ico",
    apple: "/icon.ico",
  },
}

/**
 * Título y favicon de la pestaña, resueltos por subdominio.
 *
 * Va en el servidor a propósito: inyectarlos desde el cliente no funciona
 * —Next vuelve a colocar los suyos después y el navegador se queda con el
 * último— y manipular esos <link> a mano rompe React al desmontarlos.
 */
export async function generateMetadata(): Promise<Metadata> {
  const host = (await headers()).get("host") ?? ""
  const slug = parseTenantSlug(host)

  if (!slug) return DEFAULT_METADATA

  try {
    const apiUrl = process.env.NEXT_PUBLIC_API_URL
    const res = await fetch(`${apiUrl}public/tenants/${encodeURIComponent(slug)}`, {
      // El branding cambia poco; un minuto de caché evita pegarle a la API en
      // cada navegación sin que un cambio de logo tarde en verse.
      next: { revalidate: 60 },
    })

    if (!res.ok) return DEFAULT_METADATA

    const { data } = await res.json()
    if (!data) return DEFAULT_METADATA

    const logo = resolveAssetUrl(data.logoUrl)
    const title = data.businessName || data.appName

    return {
      ...DEFAULT_METADATA,
      title,
      description: `Sistema de facturación y gestión de cobros — ${title}`,
      appleWebApp: {
        capable: true,
        statusBarStyle: "black-translucent",
        title: data.appName || title,
      },
      // Sin logo se conserva el icono por defecto.
      icons: logo ? { icon: logo, apple: logo } : DEFAULT_METADATA.icons,
    }
  } catch {
    // Si la API no responde, la pestaña no es motivo para tumbar la página.
    return DEFAULT_METADATA
  }
}

export const viewport: Viewport = {
  themeColor: "#181c27",
  width: "device-width",
  initialScale: 1,
}

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode
}>) {
  return (
    <html lang="es" className={_inter.variable} suppressHydrationWarning>
      <body className="font-sans antialiased min-h-screen">
        <ClientProviders>
          <ProtectedLayout>{children}</ProtectedLayout>
          <AiChatBubble />
        </ClientProviders>
        <HotToaster />
      </body>
    </html>
  )
}
