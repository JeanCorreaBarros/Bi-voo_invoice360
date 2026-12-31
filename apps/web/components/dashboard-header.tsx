"use client"

import { useState, useEffect } from "react"
import { useAuth } from "@/lib/auth-context"
import { isMasterUser, visibleNavItems } from "@/lib/nav-access"
import { useBranding } from "@/lib/branding-context"
import { BrandMark } from "@/components/brand-mark"
import { useRouter, usePathname } from "next/navigation"
import { motion, AnimatePresence } from "framer-motion"

import {
  FileText,
  CreditCard,
  ShoppingCart,
  Calculator,
  Percent,
  BookOpen,
  BookMarked,
  LogOut,
  ChevronDown,
  Menu,
  X,
  BarChart3,
  Settings,
  HelpCircle,
  Users,
  Tags,
  Mail,
  ChevronRight,
  DollarSign,
  Building2,
  LayoutDashboard,
  Layers,
  ScrollText,
  Palette,
  Rocket,
  User,
  Boxes,
  LifeBuoy,
  FileMinus,
  FilePlus2,
  FileStack,
  Store,
  ClipboardList,
  FileCheck2,
  Receipt,
  Wallet,
  ClipboardCheck,
  FileInput,
  SendHorizontal, Truck,
  Repeat,
  Briefcase,
  IdCard,
} from "lucide-react"

import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu"

/* ─────────────────────────────────────────────
   NAV DATA
───────────────────────────────────────────── */
export const navItems = [
  { icon: FileText, label: "Facturas", section: "principal", href: "/", module: "invoicing" },
  { icon: ClipboardList, label: "Cotizaciones", section: "gestion", href: "/cotizaciones", module: "invoicing" },
  { icon: FileCheck2, label: "Prefacturas", section: "gestion", href: "/prefacturas", module: "invoicing" },
  { icon: Repeat, label: "Facturas recurrentes", section: "gestion", href: "/recurrentes", module: "invoicing" },
  { icon: Truck, label: "Remisiones", section: "gestion", href: "/remisiones", module: "invoicing" },
  { icon: SendHorizontal, label: "Envíos a la DIAN", section: "gestion", href: "/envios-dian", anyModule: ["invoicing", "pos"] },
  { icon: ShoppingCart, label: "Compras", section: "gestion", href: "/compras", module: "purchases" },
  { icon: Receipt, label: "Gastos", section: "gestion", href: "/gastos", module: "purchases" },
  { icon: Wallet, label: "Cuentas por pagar", section: "gestion", href: "/cuentas-por-pagar", module: "purchases" },
  { icon: ClipboardCheck, label: "Órdenes de compra", section: "gestion", href: "/ordenes-compra", module: "purchases" },
  { icon: FileInput, label: "Facturas recibidas", section: "gestion", href: "/facturas-recibidas", module: "purchases" },
  { icon: BookOpen, label: "Contabilidad", section: "principal", href: "/contabilidad", permission: "accounting.entry.read", module: "accounting" },
  { icon: Boxes, label: "Inventario", section: "principal", href: "/inventario", module: "inventory" },
  { icon: Briefcase, label: "Servicios", section: "principal", href: "/inventario/catalogo" },
  { icon: Store, label: "POS", section: "principal", href: "/pos", permission: "pos.sell", module: "pos" },
  { icon: DollarSign, label: "Cartera", section: "gestion", href: "/cartera", module: "receivables" },
  { icon: Percent, label: "Comisiones", section: "gestion", href: "/comisiones", anyModule: ["invoicing", "pos"] },
  { icon: BarChart3, label: "Reportes", section: "gestion", href: "/reportes", module: "reports" },
  { icon: Users, label: "Clientes", section: "gestion", href: "/clientes" },
  { icon: Tags, label: "Listas de precios", section: "gestion", href: "/listas-precios", anyModule: ["invoicing", "pos", "inventory"] },
  { icon: Calculator, label: "Proveedores", section: "gestion", href: "/proveedores", module: "purchases" },
  { icon: Percent, label: "Retenciones", section: "gestion", href: "/retenciones", anyModule: ["purchases", "accounting"] },
  { icon: IdCard, label: "Nómina", section: "gestion", href: "/nomina", module: "payroll" },
  { icon: FileMinus, label: "Notas Crédito", section: "gestion", href: "/notas-credito", module: "documents" },
  { icon: FilePlus2, label: "Notas Débito", section: "gestion", href: "/notas-debito", module: "documents" },
  { icon: FileStack, label: "Documento Soporte", section: "gestion", href: "/documento-soporte", module: "documents" },
  { icon: LayoutDashboard, label: "Panel", section: "gestion", href: "/", permission: "platform.companies.read" },
  { icon: CreditCard, label: "Usuarios", section: "gestion", href: "/usuarios", masterPermission: "platform.users.manage" },
  { icon: Settings, label: "Configuración", section: "otros", href: "/configuracion" },
  { icon: BookMarked, label: "Manual", section: "otros", href: "/manual" },
  { icon: HelpCircle, label: "Centro de Ayuda", section: "otros", href: "/ayuda" },
  { icon: Building2, label: "Empresas", section: "otros", href: "/admin/empresas", permission: "platform.companies.manage" },
  { icon: Layers, label: "Planes", section: "otros", href: "/admin/planes", permission: "platform.plans.manage" },
  { icon: ScrollText, label: "Fabricante", section: "otros", href: "/admin/fabricante", permission: "platform.companies.manage" },
  { icon: Mail, label: "Correo", section: "otros", href: "/admin/correo", permission: "platform.companies.manage" },
  { icon: LifeBuoy, label: "Soporte", section: "otros", href: "/admin/soporte", permission: "platform.support.manage" },
  { icon: Palette, label: "Diseño login", section: "otros", href: "/admin/login-design", permission: "platform.branding.manage" },
]

const SECTIONS = [
  { key: "principal", label: "Principal" },
  { key: "gestion", label: "Gestión" },
  { key: "otros", label: "Otros" },
]

// Bottom nav tabs (mobile only)
const mainTabs = [
  { icon: FileText, label: "Facturas", href: "/", module: "invoicing" },
  { icon: DollarSign, label: "Cartera", href: "/cartera", module: "receivables" },
  { icon: ShoppingCart, label: "Compras", href: "/compras", module: "purchases" },
  { icon: Users, label: "Clientes", href: "/clientes" },
]

/* ─────────────────────────────────────────────
   SHARED HELPERS
───────────────────────────────────────────── */
function useIsActive() {
  const pathname = usePathname()
  return (href: string) =>
    pathname === href || (href !== "/" && pathname?.startsWith(href))
}

/* ─────────────────────────────────────────────
   DESKTOP SIDEBAR
───────────────────────────────────────────── */
function DesktopSidebar({
  open,
  onClose,
}: {
  open: boolean
  onClose: () => void
}) {
  const { user, logout } = useAuth()
  const { name: brandName } = useBranding()
  const router = useRouter()
  const isActive = useIsActive()

  const navigate = (href: string) => {
    onClose()
    router.push(href)
  }

  const handleLogout = () => {
    onClose()
    logout()
    router.push("/")
  }

  const userInitial = user?.name?.charAt(0)?.toUpperCase() || "U"

  return (
    <AnimatePresence>
      {open && (
        <div className="hidden lg:flex fixed inset-0 z-50">
          {/* Backdrop */}
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.2 }}
            className="fixed inset-0 bg-black/60 backdrop-blur-sm"
            onClick={onClose}
          />

          {/* Panel */}
          <motion.aside
            initial={{ x: "-100%" }}
            animate={{ x: 0 }}
            exit={{ x: "-100%" }}
            transition={{ type: "spring", stiffness: 320, damping: 32 }}
            className="fixed left-0 top-0 bottom-0 w-72 flex flex-col z-50"
            style={{ background: "hsl(228,16%,8%)" }}
            role="navigation"
            aria-label="Menú completo"
          >
            {/* Header */}
            <div className="flex items-center justify-between px-4 py-4 border-b border-white/5">
              <div className="flex items-center gap-3 min-w-0">
                <div className="w-10 h-10 rounded-[14px] bg-[#1a1f2c] flex items-center justify-center border border-white/10 shadow-[inset_0_1px_1px_rgba(255,255,255,0.05)]">
                  <BrandMark iconClassName="w-5 h-5 text-[hsl(209,79%,55%)]" />
                </div>
                <div className="min-w-0">
                  <p title={brandName} className="text-white font-bold text-sm leading-tight truncate">{brandName}</p>
                  <p className="text-[hsl(228,5%,45%)] text-[10px]">by Bi-voo</p>
                </div>
              </div>
              <button
                type="button"
                onClick={onClose}
                className="p-1.5 rounded-lg text-[hsl(228,5%,45%)] hover:text-white hover:bg-white/5 transition-colors"
                aria-label="Cerrar menú"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            {/* Nav sections */}
            <div className="flex-1 overflow-y-auto py-3 px-2 space-y-5">
              {SECTIONS.map((section) => {
                const items = visibleNavItems(navItems, user).filter((i) => i.section === section.key)
                // La cuenta master deja secciones enteras vacías: sin esto
                // quedaría el título "Principal" sin nada debajo.
                if (items.length === 0) return null
                return (
                  <div key={section.key}>
                    <p className="text-[10px] font-bold uppercase tracking-widest text-[hsl(228,5%,35%)] px-3 mb-1.5">
                      {section.label}
                    </p>
                    <div className="flex flex-col gap-0.5">
                      {items.map((item, idx) => {
                        const active = isActive(item.href)
                        return (
                          <motion.button
                            key={item.label}
                            type="button"
                            onClick={() => navigate(item.href)}
                            initial={{ opacity: 0, x: -8 }}
                            animate={{ opacity: 1, x: 0 }}
                            transition={{ delay: idx * 0.03 + 0.05 }}
                            className={`flex items-center gap-3 px-3 py-2.5 rounded-xl text-sm transition-all duration-150 text-left w-full ${active
                              ? "bg-[hsl(209,79%,35%,0.15)] text-[hsl(209,79%,65%)] font-semibold"
                              : "text-[hsl(228,5%,60%)] hover:text-white hover:bg-white/5"
                              }`}
                          >
                            <item.icon
                              className={`h-[18px] w-[18px] shrink-0 ${active ? "stroke-[2.5]" : ""}`}
                            />
                            <span className="flex-1">{item.label}</span>
                            {active && (
                              <div className="w-1.5 h-1.5 rounded-full bg-[hsl(209,79%,55%)] shrink-0" />
                            )}
                          </motion.button>
                        )
                      })}
                    </div>
                  </div>
                )
              })}
            </div>

            {/* User footer */}
            <div className="p-3 border-t border-white/5 space-y-1.5">
              <div className="flex items-center gap-3 px-3 py-2.5 rounded-xl bg-white/5">
                <div className="w-9 h-9 rounded-full bg-[hsl(209,79%,35%,0.2)] flex items-center justify-center shrink-0">
                  <span className="text-[hsl(209,79%,65%)] text-sm font-bold">
                    {userInitial}
                  </span>
                </div>
                <div className="flex flex-col min-w-0 flex-1">
                  <span className="text-sm text-white font-semibold truncate leading-tight">
                    {user?.name || "Usuario"}
                  </span>
                  <span className="text-[11px] text-[hsl(228,5%,45%)]">
                    {user?.roles?.[0] || "Rol"}
                  </span>
                </div>
                <ChevronRight className="h-4 w-4 text-[hsl(228,5%,35%)] shrink-0" />
              </div>
              <button
                type="button"
                onClick={handleLogout}
                className="flex items-center gap-3 w-full px-3 py-2.5 rounded-xl text-sm text-[hsl(0,65%,60%)] hover:bg-[hsl(0,84%,60%,0.08)] transition-colors"
              >
                <LogOut className="h-[18px] w-[18px] shrink-0" />
                Cerrar sesión
              </button>
            </div>
          </motion.aside>
        </div>
      )}
    </AnimatePresence>
  )
}

/* ─────────────────────────────────────────────
   DASHBOARD HEADER  (desktop sticky top bar)
───────────────────────────────────────────── */
export function DashboardHeader() {
  const { user, logout } = useAuth()
  const { name: brandName } = useBranding()
  const router = useRouter()
  const [sidebarOpen, setSidebarOpen] = useState(false)
  const isActive = useIsActive()

  const handleNavigation = (href: string) => router.push(href)
  const handleLogout = () => { logout(); router.push("/") }

  return (
    <>
      <header className="sticky top-0 z-40 border-b border-border bg-white">
        <div className="flex items-center justify-between px-4 lg:px-6 h-14">

          {/* Left: hamburger + logo + nav */}
          <div className="flex items-center gap-4">
            {/* Hamburger — desktop only */}
            <button
              type="button"
              onClick={() => setSidebarOpen(!sidebarOpen)}
              className="hidden lg:flex items-center justify-center w-9 h-9 rounded-lg hover:bg-gray-100 transition-colors text-gray-600"
              aria-label="Abrir menú"
            >
              {sidebarOpen ? <X className="h-5 w-5" /> : <Menu className="h-5 w-5" />}
            </button>

            {/* Logo */}
            <div className="flex items-center gap-2 min-w-0 max-w-[15rem]">
              <div className="w-9 h-9 rounded-lg bg-[hsl(209,79%,35%,0.1)] hidden sm:flex items-center justify-center p-1 border border-border shrink-0">
                <BrandMark iconClassName="w-5 h-5 text-[hsl(209,79%,35%)]" />
              </div>
              <span title={brandName} className="text-[hsl(209,79%,27%)] font-bold text-sm font-sans truncate">
                {brandName}
              </span>
            </div>

            {/* Desktop inline nav */}
            <nav className="hidden lg:flex items-center gap-1 ml-4" aria-label="Navegación principal">
              {visibleNavItems(navItems, user)
                .filter((item) => item.section === "principal")
                .map((item) => {
                  const active = isActive(item.href)
                  return (
                    <button
                      key={item.label}
                      type="button"
                      onClick={() => handleNavigation(item.href)}
                      className={`flex items-center gap-2 px-3 py-1.5 rounded-lg text-sm font-medium transition-all duration-150 ${active
                        ? "bg-[hsl(209,79%,35%)] text-white shadow-sm"
                        : "text-gray-500 hover:text-white hover:bg-[hsl(209,79%,35%)]"
                        }`}
                    >
                      <item.icon className="h-4 w-4" />
                      {item.label}
                    </button>
                  )
                })}
            </nav>
          </div>

          {/* Right: user chip + logout — desktop only */}
          <div className="hidden lg:flex items-center gap-2">
            <DropdownMenu>
              <DropdownMenuTrigger className="focus:outline-none">
                <div className="flex items-center gap-2 px-3 py-1.5 rounded-lg bg-[hsl(209,79%,35%)] hover:bg-[hsl(209,79%,30%)] transition-colors cursor-pointer">
                  <div className="w-6 h-6 rounded-full bg-white flex items-center justify-center">
                    <span className="text-[hsl(209,79%,27%)] text-xs font-bold">
                      {user?.name?.charAt(0)?.toUpperCase() || "U"}
                    </span>
                  </div>
                  <span className="text-sm text-white font-medium">{user?.name || "Usuario"}</span>
                  <ChevronDown className="h-3 w-3 text-white/70" />
                </div>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="w-64 p-0 overflow-hidden">
                <div className="flex items-center gap-3 px-4 py-3.5 bg-[hsl(209,79%,35%,0.06)]">
                  <div className="w-10 h-10 rounded-full bg-[hsl(209,79%,35%)] flex items-center justify-center shrink-0">
                    <span className="text-white text-sm font-bold">
                      {user?.name?.charAt(0)?.toUpperCase() || "U"}
                    </span>
                  </div>
                  <div className="min-w-0">
                    <p className="text-sm font-bold text-gray-900 truncate">{user?.name || "Usuario"}</p>
                    <p className="text-xs text-gray-500 truncate">{user?.email || ""}</p>
                  </div>
                </div>
                <div className="p-1.5">
                  <DropdownMenuItem onClick={() => handleNavigation("/perfil")} className="cursor-pointer rounded-lg">
                    <User className="mr-2 h-4 w-4" />
                    <span>Mi Perfil</span>
                  </DropdownMenuItem>
                  <DropdownMenuItem onClick={() => handleNavigation("/configuracion")} className="cursor-pointer rounded-lg">
                    <Settings className="mr-2 h-4 w-4" />
                    <span>Configuración</span>
                  </DropdownMenuItem>
                  {isMasterUser(user) ? (
                    user?.permissions?.includes("platform.support.manage") && (
                      <DropdownMenuItem
                        onClick={() => handleNavigation("/admin/soporte")}
                        className="cursor-pointer rounded-lg"
                      >
                        <LifeBuoy className="mr-2 h-4 w-4" />
                        <span>Soporte</span>
                      </DropdownMenuItem>
                    )
                  ) : (
                    <DropdownMenuItem
                      onClick={() => handleNavigation("/ayuda")}
                      className="cursor-pointer rounded-lg"
                    >
                      <HelpCircle className="mr-2 h-4 w-4" />
                      <span>Centro de Ayuda</span>
                    </DropdownMenuItem>
                  )}
                  <DropdownMenuSeparator />
                  <DropdownMenuItem onClick={handleLogout} className="cursor-pointer rounded-lg text-red-600 focus:text-red-600 focus:bg-red-50">
                    <LogOut className="mr-2 h-4 w-4" />
                    <span>Cerrar Sesión</span>
                  </DropdownMenuItem>
                </div>
              </DropdownMenuContent>
            </DropdownMenu>
          </div>
        </div>
      </header>

      <DesktopSidebar open={sidebarOpen} onClose={() => setSidebarOpen(false)} />
    </>
  )
}

/* ─────────────────────────────────────────────
   MOBILE BOTTOM NAV
───────────────────────────────────────────── */
export function MobileBottomNav() {
  const { user, logout } = useAuth()
  const { name: brandName } = useBranding()
  const [sidebarOpen, setSidebarOpen] = useState(false)
  const router = useRouter()
  const isActive = useIsActive()

  useEffect(() => {
    document.body.style.overflow = sidebarOpen ? "hidden" : ""
    return () => { document.body.style.overflow = "" }
  }, [sidebarOpen])

  const navigate = (href: string) => {
    setSidebarOpen(false)
    router.push(href)
  }

  const userInitial = user?.name?.charAt(0)?.toUpperCase() || "U"

  return (
    <>
      {/* Bottom bar */}
      <nav
        className="fixed bottom-0 left-0 right-0 z-40 lg:hidden"
        style={{ paddingBottom: "env(safe-area-inset-bottom)" }}
        aria-label="Navegación principal móvil"
      >
        <div className="absolute inset-0 bg-[hsl(228,14%,7%,0.96)] backdrop-blur-xl border-t border-white/5" />

        <div className="relative flex items-center justify-around h-16 px-1">
          {mainTabs.map((tab) => {
            const active = isActive(tab.href)
            return (
              <button
                key={tab.label}
                type="button"
                onClick={() => navigate(tab.href)}
                className="relative flex flex-col items-center justify-center gap-0.5 flex-1 h-full transition-all duration-200"
                aria-current={active ? "page" : undefined}
              >
                {active && (
                  <motion.div
                    layoutId="mobile-nav-pill"
                    className="absolute inset-x-1.5 top-1.5 h-10 rounded-2xl bg-[hsl(209,79%,35%,0.18)]"
                    transition={{ type: "spring", stiffness: 400, damping: 35 }}
                  />
                )}
                <tab.icon
                  className={`relative h-5 w-5 transition-all duration-200 ${active ? "text-[hsl(209,79%,65%)] stroke-[2.5]" : "text-[hsl(228,5%,45%)]"
                    }`}
                />
                <span
                  className={`relative text-[10px] transition-all duration-200 ${active ? "text-[hsl(209,79%,65%)] font-semibold" : "text-[hsl(228,5%,45%)] font-normal"
                    }`}
                >
                  {tab.label}
                </span>
              </button>
            )
          })}

          {/* More */}
          <button
            type="button"
            onClick={() => setSidebarOpen(true)}
            className="flex flex-col items-center justify-center gap-0.5 flex-1 h-full text-[hsl(228,5%,45%)] hover:text-[hsl(228,5%,65%)] transition-colors"
            aria-label="Ver más opciones"
          >
            <Menu className="h-5 w-5" />
            <span className="text-[10px] font-normal">Más</span>
          </button>
        </div>
      </nav>

      {/* Mobile sidebar */}
      <AnimatePresence>
        {sidebarOpen && (
          <div className="fixed inset-0 z-50 lg:hidden">
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              transition={{ duration: 0.2 }}
              className="absolute inset-0 bg-black/60 backdrop-blur-sm"
              onClick={() => setSidebarOpen(false)}
            />

            <motion.aside
              initial={{ x: "-100%" }}
              animate={{ x: 0 }}
              exit={{ x: "-100%" }}
              transition={{ type: "spring", stiffness: 320, damping: 32 }}
              className="absolute left-0 top-0 bottom-0 w-[280px] flex flex-col"
              style={{ background: "hsl(228,16%,8%)" }}
              role="navigation"
              aria-label="Menú completo"
            >
              {/* Header */}
              <div className="flex items-center justify-between px-4 py-4 border-b border-white/5">
                <div className="flex items-center gap-3 min-w-0">
                  <div className="w-10 h-10 rounded-[14px] bg-[#1a1f2c] flex items-center justify-center border border-white/10 shadow-[inset_0_1px_1px_rgba(255,255,255,0.05)]">
                    <BrandMark iconClassName="w-5 h-5 text-[hsl(209,79%,55%)]" />
                  </div>
                  <div className="min-w-0">
                    <p title={brandName} className="text-white font-bold text-sm leading-tight truncate">{brandName}</p>
                    <p className="text-[hsl(228,5%,45%)] text-[10px]">by Bi-voo</p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setSidebarOpen(false)}
                  className="p-1.5 rounded-lg text-[hsl(228,5%,45%)] hover:text-white hover:bg-white/5 transition-colors"
                >
                  <X className="h-5 w-5" />
                </button>
              </div>

              {/* Nav */}
              <div className="flex-1 overflow-y-auto py-3 px-2 space-y-5">
                {SECTIONS.map((section) => {
                  const items = visibleNavItems(navItems, user).filter((i) => i.section === section.key)
                  if (items.length === 0) return null
                  return (
                    <div key={section.key}>
                      <p className="text-[10px] font-bold uppercase tracking-widest text-[hsl(228,5%,35%)] px-3 mb-1.5">
                        {section.label}
                      </p>
                      <div className="flex flex-col gap-0.5">
                        {items.map((item, idx) => {
                          const active = isActive(item.href)
                          return (
                            <motion.button
                              key={item.label}
                              type="button"
                              onClick={() => navigate(item.href)}
                              initial={{ opacity: 0, x: -8 }}
                              animate={{ opacity: 1, x: 0 }}
                              transition={{ delay: idx * 0.03 + 0.05 }}
                              className={`flex items-center gap-3 px-3 py-2.5 rounded-xl text-sm transition-all duration-150 text-left w-full ${active
                                ? "bg-[hsl(209,79%,35%,0.15)] text-[hsl(209,79%,65%)] font-semibold"
                                : "text-[hsl(228,5%,60%)] hover:text-white hover:bg-white/5"
                                }`}
                            >
                              <item.icon className={`h-[18px] w-[18px] shrink-0 ${active ? "stroke-[2.5]" : ""}`} />
                              <span className="flex-1">{item.label}</span>
                              {active && (
                                <div className="w-1.5 h-1.5 rounded-full bg-[hsl(209,79%,55%)] shrink-0" />
                              )}
                            </motion.button>
                          )
                        })}
                      </div>
                    </div>
                  )
                })}
              </div>

              {/* Footer */}
              <div className="p-3 border-t border-white/5 space-y-1.5">
                <div className="flex items-center gap-3 px-3 py-2.5 rounded-xl bg-white/5">
                  <div className="w-9 h-9 rounded-full bg-[hsl(209,79%,35%,0.2)] flex items-center justify-center shrink-0">
                    <span className="text-[hsl(209,79%,65%)] text-sm font-bold">{userInitial}</span>
                  </div>
                  <div className="flex flex-col min-w-0 flex-1">
                    <span className="text-sm text-white font-semibold truncate leading-tight">
                      {user?.name || "Usuario"}
                    </span>
                    <span className="text-[11px] text-[hsl(228,5%,45%)]">{user?.roles?.[0] || "Rol"}</span>
                  </div>
                  <ChevronRight className="h-4 w-4 text-[hsl(228,5%,35%)] shrink-0" />
                </div>
                <button
                  type="button"
                  onClick={() => { setSidebarOpen(false); logout(); router.push("/") }}
                  className="flex items-center gap-3 w-full px-3 py-2.5 rounded-xl text-sm text-[hsl(0,65%,60%)] hover:bg-[hsl(0,84%,60%,0.08)] transition-colors"
                >
                  <LogOut className="h-[18px] w-[18px] shrink-0" />
                  Cerrar sesión
                </button>
              </div>
            </motion.aside>
          </div>
        )}
      </AnimatePresence>
    </>
  )
}