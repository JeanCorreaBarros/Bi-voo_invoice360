"use client"

import { Rocket } from "lucide-react"
import { useBranding } from "@/lib/branding-context"

/**
 * Logo de la empresa donde antes había un cohete fijo. Si la empresa no ha
 * subido logo se mantiene el cohete: es preferible al hueco vacío.
 */
export function BrandMark({
  className = "",
  iconClassName = "",
  alt,
}: {
  className?: string
  iconClassName?: string
  alt?: string
}) {
  const { logoUrl, name } = useBranding()

  if (logoUrl) {
    return (
      // Fondo blanco: los logos suelen venir con fondo transparente pensados
      // para papel, y sobre la caja oscura del sidebar se pierden.
      // eslint-disable-next-line @next/next/no-img-element
      <img
        src={logoUrl}
        alt={alt ?? name}
        className={`w-full h-full object-contain bg-white rounded-[10px] p-0.5 ${className}`}
      />
    )
  }

  return <Rocket className={iconClassName || className} strokeWidth={2.5} />
}
