"use client"

import { useEffect, useState } from "react"
import toast from "react-hot-toast"
import { MailCheck } from "lucide-react"
import { Button } from "@/components/ui/button"
import { errorText } from "@/components/opening-balances"
import { FIELD, LABEL } from "@/components/party-fields"
import { apiJson } from "@/lib/api-client"

type Saved = { email: string; fromName: string | null; provider: string; providerName: string; host: string; port: number; username: string; verifiedAt: string } | null

const GMAIL = /@(gmail|googlemail)\.com$/i
const YAHOO = /@(yahoo\.|ymail\.com)/i
const APPLE = /@(icloud|me|mac)\.com$/i

const COMPANY = {
  path: "email-settings",
  about: "Desde este correo salen las facturas, cotizaciones y notas de tu empresa. Escribe el correo y su clave: lo demás lo busca Bi360.",
  removeQuestion: "¿Quitar este correo? Bi360 deja de enviar documentos hasta que agregues otro.",
  nameLabel: "Nombre que ve el cliente", nameHint: "Si lo dejas vacío, el nombre de tu empresa",
}

/** Correo desde el que se envía: basta el correo y la clave. Sirve para la empresa y para la plataforma. */
export function EmailSettings(props: Partial<typeof COMPANY>) {
  const { path, about, removeQuestion, nameLabel, nameHint } = { ...COMPANY, ...props }
  const [saved, setSaved] = useState<Saved | undefined>(undefined)
  const [form, setForm] = useState({ email: "", password: "", fromName: "", host: "", port: "465", username: "" })
  const [manual, setManual] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState("")
  const [loadError, setLoadError] = useState("")

  const apply = (s: Saved) => {
    const own = s?.provider === "OTHER"
    setSaved(s)
    setManual(false)
    setForm({
      email: s?.email ?? "", password: "", fromName: s?.fromName ?? "",
      host: own ? s!.host : "", port: String(own ? s!.port : 465), username: own && s!.username !== s!.email ? s!.username : "",
    })
  }
  useEffect(() => { apiJson(path).then((r) => apply(r.data)).catch((e) => setLoadError(errorText(e))) }, [path])

  const save = async (e: React.FormEvent) => {
    e.preventDefault()
    setBusy(true)
    setError("")
    try {
      const { host, port, username, ...basic } = form
      apply((await apiJson(path, { method: "PUT", body: JSON.stringify(manual ? { ...basic, host, port, username } : basic) })).data)
      toast.success("Correo listo. Te enviamos un mensaje de prueba")
    } catch (err) {
      const message = errorText(err)
      setError(message)
      const { server, needsServer } = (err as { body?: { server?: { host: string; port: number }; needsServer?: boolean } }).body ?? {}
      if (server) setForm({ ...form, host: server.host, port: String(server.port), username: "" })
      if (server || needsServer) setManual(true)
    } finally { setBusy(false) }
  }

  const remove = async () => {
    if (!window.confirm(removeQuestion)) return
    setBusy(true)
    try { apply((await apiJson(path, { method: "DELETE" })).data); toast.success("Correo quitado") }
    catch (err) { toast.error(errorText(err)) }
    finally { setBusy(false) }
  }

  if (loadError) return <p className="text-sm text-red-600">{loadError}</p>
  if (saved === undefined) return <p className="text-sm text-gray-500">Cargando...</p>
  const appPassword = GMAIL.test(form.email) ? "Google" : YAHOO.test(form.email) ? "Yahoo" : APPLE.test(form.email) ? "Apple" : null
  const set = (patch: Partial<typeof form>) => setForm({ ...form, ...patch })

  return (
    <form onSubmit={save} className="space-y-5 max-w-2xl">
      <p className="text-sm text-gray-600">{about}</p>
      {saved && (
        <div className="flex flex-wrap items-center gap-3 rounded-2xl border border-emerald-200 bg-emerald-50 p-4 text-sm">
          <MailCheck className="h-5 w-5 text-emerald-700 shrink-0" />
          <p className="min-w-0 flex-1 text-emerald-900 break-words"><b>{saved.email}</b> está listo para enviar ({saved.providerName}).</p>
          <Button type="button" size="sm" variant="ghost" className="text-red-600" onClick={remove} disabled={busy}>Quitar</Button>
        </div>
      )}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
        <div>
          <label htmlFor="mail-address" className={LABEL}>Correo</label>
          <input id="mail-address" type="email" required value={form.email} onChange={(e) => set({ email: e.target.value })} className={FIELD} placeholder="ventas@tuempresa.com" autoComplete="off" />
        </div>
        <div>
          <label htmlFor="mail-password" className={LABEL}>{appPassword ? "Contraseña de aplicación" : "Clave del correo"}</label>
          <input id="mail-password" type="password" required={!saved || saved.email !== form.email.trim().toLowerCase()} value={form.password} onChange={(e) => set({ password: e.target.value })} className={FIELD}
            autoComplete="new-password" placeholder={saved ? "Guardada. Escribe otra para cambiarla" : ""} />
        </div>
        <div className="sm:col-span-2">
          <label htmlFor="mail-name" className={LABEL}>{nameLabel} <span className="font-normal text-gray-500">(opcional)</span></label>
          <input id="mail-name" maxLength={120} value={form.fromName} onChange={(e) => set({ fromName: e.target.value })} className={FIELD} placeholder={nameHint} />
        </div>
      </div>
      {appPassword && (
        <div className="rounded-2xl bg-amber-50 border border-amber-200 p-4 text-sm text-amber-900">
          <p><b>{appPassword} no acepta la clave normal.</b> Pide una contraseña de aplicación en la cuenta de ese correo y pégala aquí.</p>
          {appPassword === "Google" && (
            <p className="mt-1">Con la verificación en dos pasos activa, entra a <a href="https://myaccount.google.com/apppasswords" target="_blank" rel="noreferrer" className="font-semibold underline">myaccount.google.com/apppasswords</a>, escribe «Bi360» y copia las 16 letras.</p>
          )}
        </div>
      )}
      <div>
        <button type="button" onClick={() => setManual(!manual)} aria-expanded={manual} className="text-sm font-semibold text-[hsl(209,79%,35%)] hover:underline">
          {manual ? "Buscar el servidor automáticamente" : "Mi correo usa otro servidor"}
        </button>
        {manual && (
          <div className="mt-3 grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div className="sm:col-span-2">
              <label htmlFor="mail-host" className={LABEL}>Servidor de salida (SMTP)</label>
              <input id="mail-host" required value={form.host} onChange={(e) => set({ host: e.target.value })} className={FIELD} placeholder="mail.tuempresa.com" />
            </div>
            <div>
              <label htmlFor="mail-port" className={LABEL}>Puerto</label>
              <select id="mail-port" value={form.port} onChange={(e) => set({ port: e.target.value })} className={FIELD}>
                {["465", "587", "2525", "25"].map((p) => <option key={p}>{p}</option>)}
              </select>
            </div>
            <div className="sm:col-span-3">
              <label htmlFor="mail-user" className={LABEL}>Usuario <span className="font-normal text-gray-500">(solo si no es el mismo correo)</span></label>
              <input id="mail-user" value={form.username} onChange={(e) => set({ username: e.target.value })} className={FIELD} autoComplete="off" />
            </div>
          </div>
        )}
      </div>
      {error && <p role="alert" className="text-sm text-red-600">{error}</p>}
      <div>
        <Button type="submit" disabled={busy} className="bg-[hsl(209,79%,27%)] hover:bg-[hsl(209,79%,32%)] text-white">{busy ? "Probando..." : "Guardar y probar"}</Button>
        <p className="text-xs text-gray-500 mt-2">Se guarda solo si funciona: te llega un mensaje de prueba a ese mismo correo. La clave queda cifrada y nadie la puede ver.</p>
      </div>
    </form>
  )
}
