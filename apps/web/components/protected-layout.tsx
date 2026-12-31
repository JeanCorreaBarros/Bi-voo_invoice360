"use client"

import { useEffect, useState } from "react"
import { useRouter, usePathname } from "next/navigation"
import { PlcLoader } from "./plc-loader"
import { AccessGuard } from "./access-guard"
import { useAuth } from "@/lib/auth-context"

// Se leen sin iniciar sesión.
const PUBLIC_PATHS = ["/manual", "/recuperar"]

export function ProtectedLayout({ children }: { children: React.ReactNode }) {
  const router = useRouter()
  const pathname = usePathname()
  const isPublic = PUBLIC_PATHS.includes(pathname ?? "")
  const [isAuthenticated, setIsAuthenticated] = useState(false)
  const [isLoading, setIsLoading] = useState(true)
  const { user, isLoading: loadingUser } = useAuth()

  useEffect(() => {
    if (!pathname || !router) return

    // No proteger la ruta de login
    if (pathname === "/" || isPublic) {
      setIsLoading(false)
      setIsAuthenticated(true)
      return
    }

    // Validar token en cada navegación
    const token = sessionStorage.getItem("token")

    if (!token) {
      // No hay token, redirigir a login
      router.replace("/")
      return
    }

    // Si hay token, permitir acceso
    setIsAuthenticated(true)
    setIsLoading(false)
  }, [pathname, router, isPublic])

  // Sesión vencida o usuario desactivado: vuelve al ingreso.
  const noSession = !loadingUser && !user && pathname !== "/" && !isPublic
  useEffect(() => {
    if (noSession) router.replace("/")
  }, [noSession, router])

  // Escuchar el evento popstate (navegación hacia atrás)
  useEffect(() => {
    if (typeof window === "undefined" || !router) return

    const handlePopState = () => {
      const token = sessionStorage.getItem("token")

      // Si no hay token y no estamos en login, redirigir
      if (!token && pathname !== "/" && !isPublic) {
        router.replace("/")
      }
    }

    window.addEventListener("popstate", handlePopState)
    return () => window.removeEventListener("popstate", handlePopState)
  }, [pathname, router])

  // Para la ruta de login, no mostrar loader
  if (pathname === "/") {
    return <AccessGuard>{children}</AccessGuard>
  }

  // Para otras rutas, mostrar loader mientras valida
  if (isLoading || loadingUser || noSession) {
    return <PlcLoader />
  }

  // Si no está autenticado y no es login, no mostrar nada (redirigiendo)
  if (!isAuthenticated) {
    return <PlcLoader />
  }

  return <AccessGuard>{children}</AccessGuard>
}
