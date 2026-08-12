"use client"

import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from "react"
import { DEFAULT_APP_NAME, fetchTenantBranding, getTenantSlug, type TenantBranding } from "./tenant"

interface BrandingValue {
  /** Nombre a mostrar en login, navbar y sidebar. */
  name: string
  /** Razón social de la empresa, o null en el dominio raíz. */
  businessName: string | null
  /** Logo de la empresa, o null si no ha subido ninguno. */
  logoUrl: string | null
  primaryColor: string | null
  /** true mientras se resuelve el subdominio: evita pintar "Bi360" y cambiarlo. */
  isLoading: boolean
  /** false en el dominio raíz (plataforma), true en el subdominio de una empresa. */
  isTenant: boolean
  /** El subdominio no corresponde a ninguna empresa activa. */
  notFound: boolean
  /** Vuelve a pedir el branding. Se llama tras cambiar logo o nombre. */
  refresh: () => void
}

const FALLBACK: BrandingValue = {
  name: DEFAULT_APP_NAME,
  businessName: null,
  logoUrl: null,
  primaryColor: null,
  isLoading: false,
  isTenant: false,
  notFound: false,
  refresh: () => {},
}

const BrandingContext = createContext<BrandingValue>(FALLBACK)

/**
 * Resuelve una sola vez el branding de la empresa del subdominio y lo reparte
 * a toda la app. Antes cada pantalla lo pedía por su cuenta; centralizarlo
 * evita que el login, el navbar y el sidebar muestren cosas distintas.
 */
export function BrandingProvider({ children }: { children: ReactNode }) {
  const [branding, setBranding] = useState<TenantBranding | null | undefined>(undefined)
  const [slug, setSlug] = useState<string | null | undefined>(undefined)
  // Se incrementa para forzar una relectura sin recargar la página.
  const [reloadKey, setReloadKey] = useState(0)

  useEffect(() => {
    const current = getTenantSlug()
    setSlug(current)

    if (!current) {
      setBranding(null)
      return
    }

    let cancelled = false
    fetchTenantBranding(current).then((data) => {
      if (!cancelled) setBranding(data)
    })

    return () => {
      cancelled = true
    }
  }, [reloadKey])

  const refresh = useCallback(() => setReloadKey((k) => k + 1), [])

  const isTenant = slug !== undefined && slug !== null
  const isLoading = slug === undefined || (isTenant && branding === undefined)

  const value: BrandingValue = {
    // El nombre comercial que se le puso a la app manda; si no hay, la razón
    // social; y en el dominio raíz, Bi360.
    name: branding?.appName || branding?.businessName || DEFAULT_APP_NAME,
    businessName: branding?.businessName ?? null,
    logoUrl: branding?.logoUrl ?? null,
    primaryColor: branding?.primaryColor ?? null,
    isLoading,
    isTenant,
    notFound: isTenant && branding === null,
    refresh,
  }

  return <BrandingContext.Provider value={value}>{children}</BrandingContext.Provider>
}

export function useBranding(): BrandingValue {
  return useContext(BrandingContext)
}
