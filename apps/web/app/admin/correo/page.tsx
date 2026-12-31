"use client"

import { useEffect, useState } from "react"
import { DashboardHeader } from "@/components/dashboard-header"
import { EmailSettings } from "@/components/email-settings"
import { MobileBottomNav } from "@/components/mobile-bottom-nav"
import { useCan } from "@/lib/access"
import { apiJson } from "@/lib/api-client"

/** Correo de la plataforma: por aquí salen los enlaces para recuperar la contraseña. */
export default function PlatformEmailPage() {
  const allowed = useCan()("platform.companies.manage")
  const [address, setAddress] = useState<string | null>(null)
  useEffect(() => { if (allowed) apiJson("admin/email").then((r) => setAddress(r.webAddress)).catch(() => {}) }, [allowed])

  return (
    <div className="min-h-screen bg-gray-50 flex flex-col">
      <DashboardHeader />
      <main className="flex-1 p-4 md:p-6 lg:p-8 pb-28 lg:pb-8">
        <div className="max-w-2xl mx-auto space-y-6">
          <div>
            <h1 className="text-xl sm:text-2xl font-bold text-gray-900">Correo de la plataforma</h1>
            <p className="text-sm text-gray-600">Por aquí salen los enlaces para recuperar la contraseña de los administradores de Bi360 y de las empresas que no han conectado su propio correo.</p>
          </div>
          {!allowed ? <p className="text-sm text-gray-600">Tu usuario no tiene permiso para ver esta página.</p> : (
            <div className="rounded-2xl border border-gray-200 bg-white p-5 space-y-5">
              <EmailSettings path="admin/email" about="Escribe el correo y su clave: lo demás lo busca Bi360." removeQuestion="¿Quitar este correo? Las empresas sin correo propio dejan de recibir los enlaces para recuperar la contraseña."
                nameLabel="Nombre que ve la persona" nameHint="Si lo dejas vacío, Bi360" />
              {address && <p className="border-t border-gray-100 pt-4 text-sm text-gray-600 break-words">Los enlaces abren en <b>{address}</b> y en la dirección de cada empresa.</p>}
            </div>
          )}
        </div>
      </main>
      <MobileBottomNav />
    </div>
  )
}
