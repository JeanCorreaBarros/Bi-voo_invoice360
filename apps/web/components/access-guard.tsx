"use client"

import type { ReactNode } from "react"
import { usePathname, useRouter } from "next/navigation"
import { KeyRound } from "lucide-react"
import { DashboardHeader, navItems } from "@/components/dashboard-header"
import { MobileBottomNav } from "@/components/mobile-bottom-nav"
import { useAuth } from "@/lib/auth-context"
import { canOpen } from "@/lib/access"
import { visibleNavItems, type NavUser } from "@/lib/nav-access"

/** En vez de una pantalla llena de errores, dice qué falta y a dónde sí puede ir. */
export function AccessGuard({ children }: { children: ReactNode }) {
  const pathname = usePathname() || "/"
  const router = useRouter()
  const user = useAuth().user as (NavUser & { name?: string }) | null

  if (canOpen(pathname, user)) return <>{children}</>

  const options = visibleNavItems(navItems, user)
  return (
    <div className="min-h-screen bg-[#F8FAFC] flex flex-col">
      <DashboardHeader />
      <main className="flex-1 w-full max-w-3xl mx-auto p-4 md:p-8 pb-24 lg:pb-8">
        <div className="bg-white border border-gray-100 rounded-2xl p-6 md:p-8 space-y-5">
          <div className="space-y-1.5">
            <h1 className="text-xl font-bold text-gray-900 flex items-center gap-2">
              {pathname !== "/" && <KeyRound className="h-5 w-5 text-gray-400" />}
              {pathname === "/" ? `Hola${user?.name ? `, ${user.name}` : ""}` : "No tienes acceso a esta pantalla"}
            </h1>
            <p className="text-sm text-gray-600">
              {pathname === "/" ? "Elige a dónde quieres ir." : "Pídele al administrador de tu empresa que agregue el permiso a tu rol. Mientras tanto, puedes ir a:"}
            </p>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
            {options.map((item) => (
              <button
                key={item.label}
                type="button"
                onClick={() => router.push(item.href)}
                className="flex items-center gap-3 px-4 h-12 rounded-xl border border-gray-200 text-sm font-semibold text-gray-800 hover:bg-gray-50"
              >
                <item.icon className="h-4 w-4 text-[hsl(209,79%,35%)]" /> {item.label}
              </button>
            ))}
          </div>
        </div>
      </main>
      <MobileBottomNav />
    </div>
  )
}
